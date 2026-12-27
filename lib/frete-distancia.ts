/**
 * Fórmula do frete local por distância + decisão de precedência.
 * Módulo puro (sem Prisma/rede), usado pela cotação no servidor, pelo
 * exemplo ao vivo no admin e pelos testes.
 *
 * Decisão do Bruno: o cálculo parte do endereço da loja
 * (Rua Dr. Gilberto Studart, 2326, CEP 60191-365, Fortaleza/CE) e tem como
 * base o consumo do veículo (km/L) e o preço do combustível (R$/L):
 *
 *   km considerados = distância × (ida e volta ? 2 : 1)
 *   litros          = km considerados ÷ consumo
 *   custo           = litros × preço do combustível
 *   total           = max(mínimo, arredondar p/ cima((custo + taxa fixa)
 *                     × (1 + margem/100), arredondamento))
 */

import {
  FaixaEntrega,
  bairroJaCadastrado,
  encontrarZonaPorBairro,
} from "./zonas-entrega";

/** Origem padrão da loja (editável no admin → Entregas). */
export const ORIGEM_ENTREGA_PADRAO = {
  address: "Rua Dr. Gilberto Studart, 2326",
  postalCode: "60191365",
  city: "Fortaleza",
  state: "CE",
} as const;

/**
 * Fator viário do fallback sem rota: distância em linha reta (haversine)
 * subestima o trajeto urbano; × 1,35 aproxima o caminho real pelas ruas.
 */
export const FATOR_VIARIO = 1.35;

export type ParametrosFormulaFrete = {
  /** Distância de ida, em km (rota ou estimada). */
  distanciaKm: number;
  /** Consumo do veículo, em km por litro. */
  consumoKmPorLitro: number;
  /** Preço do combustível, em centavos por litro. */
  precoCombustivelCentavos: number;
  /** Cobrar ida e volta (padrão) ou só a ida. */
  idaEVolta: boolean;
  /** Taxa fixa somada antes da margem, em centavos. */
  taxaFixaCentavos: number;
  /** Margem percentual sobre (combustível + taxa fixa). */
  margemPercentual: number;
  /** Valor mínimo do frete, em centavos. */
  minimoCentavos: number;
  /** Arredondamento para cima, em centavos (ex.: 50 = R$ 0,50). */
  arredondamentoCentavos: number;
};

export type ResultadoFormulaFrete = {
  distanciaKm: number;
  kmConsiderados: number;
  litros: number;
  custoCombustivelCentavos: number;
  totalCentavos: number;
};

function numeroValido(valor: number, minimo: number, exclusivo = false): boolean {
  return Number.isFinite(valor) && (exclusivo ? valor > minimo : valor >= minimo);
}

/**
 * Aplica a fórmula. Retorna `null` para entradas inválidas (distância
 * negativa, consumo/preço zerados, taxa/margem/mínimo negativos,
 * arredondamento não positivo) — quem chama cai para o valor manual.
 */
export function calcularFrete(parametros: ParametrosFormulaFrete): ResultadoFormulaFrete | null {
  const {
    distanciaKm,
    consumoKmPorLitro,
    precoCombustivelCentavos,
    idaEVolta,
    taxaFixaCentavos,
    margemPercentual,
    minimoCentavos,
    arredondamentoCentavos,
  } = parametros;
  if (
    !numeroValido(distanciaKm, 0) ||
    !numeroValido(consumoKmPorLitro, 0, true) ||
    !numeroValido(precoCombustivelCentavos, 0, true) ||
    !numeroValido(taxaFixaCentavos, 0) ||
    !numeroValido(margemPercentual, 0) ||
    !numeroValido(minimoCentavos, 0) ||
    !numeroValido(arredondamentoCentavos, 0, true)
  ) {
    return null;
  }

  const kmConsiderados = distanciaKm * (idaEVolta ? 2 : 1);
  const litros = kmConsiderados / consumoKmPorLitro;
  const custoCombustivelCentavos = litros * precoCombustivelCentavos;
  const bruto = (custoCombustivelCentavos + taxaFixaCentavos) * (1 + margemPercentual / 100);
  const arredondado = Math.ceil(bruto / arredondamentoCentavos) * arredondamentoCentavos;
  return {
    distanciaKm,
    kmConsiderados,
    litros,
    custoCombustivelCentavos: Math.round(custoCombustivelCentavos),
    totalCentavos: Math.max(Math.round(minimoCentavos), arredondado),
  };
}

export type Coordenadas = { latitude: number; longitude: number };

function coordenadaValida(latitude: number, longitude: number): boolean {
  return Number.isFinite(latitude) && Number.isFinite(longitude) &&
    latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180 &&
    !(latitude === 0 && longitude === 0);
}

/** Distância em linha reta entre dois pontos, em km (fórmula de haversine). */
export function haversineKm(a: Coordenadas, b: Coordenadas): number {
  const raioTerraKm = 6371;
  const rad = (graus: number) => (graus * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const seno =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * raioTerraKm * Math.asin(Math.min(1, Math.sqrt(seno)));
}

/**
 * Extrai as coordenadas da resposta da BrasilAPI CEP v2
 * (`location.coordinates.latitude/longitude`, como texto ou número).
 * Retorna `null` quando ausentes/inválidas.
 */
export function parseCoordenadasBrasilApi(payload: unknown): Coordenadas | null {
  if (!payload || typeof payload !== "object") return null;
  const location = (payload as Record<string, unknown>).location;
  if (!location || typeof location !== "object") return null;
  const coordinates = (location as Record<string, unknown>).coordinates;
  if (!coordinates || typeof coordinates !== "object") return null;
  const registro = coordinates as Record<string, unknown>;
  const latitude = Number(registro.latitude ?? registro.lat);
  const longitude = Number(registro.longitude ?? registro.lon ?? registro.lng);
  return coordenadaValida(latitude, longitude) ? { latitude, longitude } : null;
}

/**
 * Extrai a distância de rota (km) da resposta do OSRM
 * (`routes[0].distance`, em metros). `null` quando ausente/inválida.
 */
export function parseDistanciaOsrmKm(payload: unknown): number | null {
  if (!payload || typeof payload !== "object") return null;
  const routes = (payload as Record<string, unknown>).routes;
  if (!Array.isArray(routes) || routes.length === 0) return null;
  const distanciaMetros = Number((routes[0] as Record<string, unknown>)?.distance);
  return Number.isFinite(distanciaMetros) && distanciaMetros >= 0
    ? distanciaMetros / 1000
    : null;
}

export type ConfigFormulaFrete = Omit<ParametrosFormulaFrete, "distanciaKm"> & {
  /** Cálculo automático ligado no admin. */
  ativo: boolean;
};

export type DecisaoEntregaLocal =
  | {
      tipo: "automatico" | "distancia_cadastrada";
      nome: string;
      priceInCents: number;
      calculo: ResultadoFormulaFrete;
      fonteDistancia: "rota" | "estimada" | "cadastrada" | null;
    }
  | { tipo: "manual" | "legado"; nome: string; priceInCents: number }
  | { tipo: "inativo" | "nenhum" };

/**
 * Precedência do preço da entrega local:
 * 1. bairro cadastrado INATIVO bloqueia a entrega local (respeita a
 *    inativação, mesmo com cálculo automático ligado);
 * 2. bairro cadastrado ativo COM distância + parâmetros da fórmula
 *    preenchidos → fórmula sobre a distância cadastrada. Vale mesmo com
 *    a caixinha "cálculo automático" desmarcada: a distância cadastrada é
 *    o cadastro do Bruno e o valor tem que vir dela × fórmula. A caixinha
 *    controla só o item 3 (rota automática p/ bairro sem cadastro);
 * 3. cálculo automático ativo + distância de rota obtida → fórmula (vale
 *    para qualquer bairro de Fortaleza identificado pelo CEP, mesmo sem
 *    cadastro — é o ponto de ativar todos os bairros);
 * 4. valor manual/reserva do bairro cadastrado ativo (cadastro antigo sem
 *    distância, ou parâmetros da fórmula incompletos);
 * 5. faixa de CEP legada ativa (transição);
 * 6. nenhum → terceirizada pelo WhatsApp.
 * Sem distância/parâmetros cai para o manual/legado, nunca quebra.
 */
export function decidirEntregaLocal<T extends FaixaEntrega>(entrada: {
  zonas: T[];
  bairro: string | null | undefined;
  cep: string;
  formula: ConfigFormulaFrete | null;
  distanciaKm: number | null;
  fonteDistancia?: "rota" | "estimada" | null;
}): DecisaoEntregaLocal {
  const { zonas, bairro, cep, formula, distanciaKm } = entrada;
  const bairroNome = (bairro ?? "").trim();

  const cadastro = bairroNome ? bairroJaCadastrado(zonas, bairroNome) : null;
  if (cadastro && !cadastro.active && cadastro.neighborhood) {
    return { tipo: "inativo" };
  }

  if (
    cadastro?.active && cadastro.neighborhood &&
    cadastro.distanceKm !== null && cadastro.distanceKm !== undefined &&
    formula
  ) {
    const calculo = calcularFrete({ ...formula, distanciaKm: cadastro.distanceKm });
    if (calculo) {
      return {
        tipo: "distancia_cadastrada",
        nome: cadastro.name,
        priceInCents: calculo.totalCentavos,
        calculo,
        fonteDistancia: "cadastrada",
      };
    }
  }

  if (formula?.ativo && bairroNome && distanciaKm !== null) {
    const calculo = calcularFrete({ ...formula, distanciaKm });
    if (calculo) {
      return {
        tipo: "automatico",
        nome: cadastro?.active ? cadastro.name : bairroNome,
        priceInCents: calculo.totalCentavos,
        calculo,
        fonteDistancia: entrada.fonteDistancia ?? null,
      };
    }
  }

  const manual = encontrarZonaPorBairro(zonas, bairroNome);
  if (manual) {
    // Zona legada que casa pelo nome também entra aqui; o tipo distingue
    // cadastro por bairro (neighborhood) de faixa antiga.
    return {
      tipo: manual.neighborhood ? "manual" : "legado",
      nome: manual.name,
      priceInCents: manual.priceInCents,
    };
  }

  const digitos = cep.replace(/\D/g, "");
  if (/^\d{8}$/.test(digitos)) {
    const legada = zonas.find((zona) =>
      zona.active &&
      !!zona.postalCodeStart && !!zona.postalCodeEnd &&
      digitos >= zona.postalCodeStart && digitos <= zona.postalCodeEnd,
    );
    if (legada) return { tipo: "legado", nome: legada.name, priceInCents: legada.priceInCents };
  }

  return { tipo: "nenhum" };
}
