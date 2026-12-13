import { prisma } from "@/lib/prisma";
import {
  CepAddress,
  CepProvider,
  CepSource,
  brasilApiProvider,
  lookupCepChain,
  normalizeCep,
  viaCepProvider,
} from "@/lib/cep";
import {
  CorreiosError,
  PacoteCorreios,
  buscarEnderecoCorreios,
  correiosConfigurado,
  cotarCorreios,
  getCorreiosConfig,
} from "@/lib/correios";
import { ShippingCode } from "@/lib/shipping-shared";
import { distanciaEntregaKm } from "@/lib/distancia-entrega";
import {
  ConfigFormulaFrete,
  ORIGEM_ENTREGA_PADRAO,
  decidirEntregaLocal,
} from "@/lib/frete-distancia";

export type { ShippingCode } from "@/lib/shipping-shared";
export { isShippingCode, rotuloMetodoEnvio } from "@/lib/shipping-shared";

export type ShippingOption = {
  code: ShippingCode;
  name: string;
  priceInCents: number;
  deliveryTime: string;
  free: boolean;
  /** `true` quando o valor ainda será combinado (terceirizada). */
  quotePending: boolean;
  provider: "local" | "correios" | "terceirizada";
  /** Código do serviço no contrato dos Correios, quando aplicável. */
  serviceCode?: string;
  /** Prazo em dias úteis dos Correios; `null` = a confirmar. */
  deliveryDays?: number | null;
  /** Entrega local calculada pela fórmula de distância? */
  calculoAutomatico?: boolean;
  /** Distância de ida considerada na fórmula, em km. */
  distanciaKm?: number;
  /** Km cobrados (ida, ou ida e volta). */
  kmConsiderados?: number;
  /** Litros estimados pela fórmula. */
  litros?: number;
  /** Como a distância foi obtida: rota real ou estimativa. */
  fonteDistancia?: "rota" | "estimada" | "cadastrada" | null;
};

export type QuoteShippingOptions = {
  /**
   * Pacote para cotar nos Correios. Sem isto, usa o pacote padrão das
   * variáveis `CORREIOS_*` — os produtos ainda não têm peso/dimensões
   * próprios, então a cotação é por pacote padrão, não por item do carrinho.
   */
  pacote?: PacoteCorreios;
  /** Desliga a cotação dos Correios nesta chamada (ex.: só validar o CEP). */
  incluirCorreios?: boolean;
};

function normalizeLocation(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("pt-BR");
}

/**
 * Cache curto de endereço por CEP (24h), em memória por instância. Endereço
 * de CEP praticamente não muda e isso poupa chamadas aos provedores no
 * checkout. Em serverless cada instância tem o seu; sem efeito colateral.
 */
const ADDRESS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const ADDRESS_CACHE_MAX = 500;
const addressCache = new Map<string, { address: CepAddress; source: CepSource; expiraEmMs: number }>();

function enderecoEmCache(cep: string) {
  const entrada = addressCache.get(cep);
  if (!entrada) return null;
  if (entrada.expiraEmMs <= Date.now()) {
    addressCache.delete(cep);
    return null;
  }
  return entrada;
}

function guardarEndereco(cep: string, address: CepAddress, source: CepSource) {
  if (addressCache.size >= ADDRESS_CACHE_MAX) {
    const maisAntigo = addressCache.keys().next().value;
    if (maisAntigo) addressCache.delete(maisAntigo);
  }
  addressCache.set(cep, { address, source, expiraEmMs: Date.now() + ADDRESS_CACHE_TTL_MS });
}

async function consultarEndereco(cep: string): Promise<{ address: CepAddress; source: CepSource }> {
  const emCache = enderecoEmCache(cep);
  if (emCache) return emCache;

  const config = getCorreiosConfig();
  const providers: CepProvider[] = [];
  if (correiosConfigurado(config)) {
    providers.push({
      source: "correios",
      async lookup(cepConsultado) {
        try {
          const address = await buscarEnderecoCorreios(cepConsultado, { config });
          return address
            ? { status: "found" as const, address, source: "correios" as const }
            : { status: "not_found" as const };
        } catch {
          // Correios fora do ar/sem permissão não pode travar a consulta:
          // a cadeia segue para ViaCEP/BrasilAPI.
          return { status: "unavailable" as const };
        }
      },
    });
  }
  providers.push(viaCepProvider(), brasilApiProvider());

  const resultado = await lookupCepChain(cep, providers);
  if (resultado.status === "not_found") throw new Error("CEP não encontrado.");
  if (resultado.status === "unavailable") {
    throw new Error("Não foi possível consultar o CEP agora. Tente novamente em instantes.");
  }
  guardarEndereco(cep, resultado.address, resultado.source);
  return { address: resultado.address, source: resultado.source };
}

/**
 * Cota as opções de entrega para um CEP de destino:
 * 1. entrega local: o CEP identifica o bairro. Bairro cadastrado com
 *    distância vale distância cadastrada × fórmula (consumo do veículo ×
 *    preço do combustível), mesmo com o cálculo automático desmarcado —
 *    a caixinha controla só a distância por rota para bairro sem
 *    cadastro, valendo para qualquer bairro da cidade. Bairro cadastrado
 *    inativo bloqueia. Sem distância/parâmetros, vale o valor
 *    manual/reserva do bairro e, na transição, a faixa de CEP legada;
 * 2. serviços dos Correios configurados (preço + prazo), quando a integração
 *    está configurada, há CEP de origem (loja no admin ou
 *    `CORREIOS_CEP_ORIGEM`) e pacote válido — vale para qualquer cidade;
 * 3. entrega terceirizada com valor a combinar pelo WhatsApp, sempre como
 *    fallback (inclusive quando os Correios não estão configurados/falham).
 */
export async function quoteShipping(postalCode: string, opcoes: QuoteShippingOptions = {}) {
  const cleanPostalCode = normalizeCep(postalCode);
  if (!cleanPostalCode) throw new Error("CEP inválido. Informe 8 dígitos.");

  const [{ address, source }, store, zones] = await Promise.all([
    consultarEndereco(cleanPostalCode),
    prisma.storeSettings.findUnique({
      where: { id: "main" },
      select: {
        city: true,
        state: true,
        postalCode: true,
        deliveryFormulaEnabled: true,
        deliveryOriginPostalCode: true,
        vehicleConsumptionKmPerLiter: true,
        fuelPriceInCents: true,
        deliveryRoundTrip: true,
        deliveryFixedFeeInCents: true,
        deliveryMarginPercent: true,
        deliveryMinimumFeeInCents: true,
        deliveryRoundingInCents: true,
      },
    }),
    // Todas as zonas (ativas e inativas): cadastro inativo do bairro
    // precisa bloquear a entrega local automática.
    prisma.deliveryZone.findMany({
      orderBy: [{ name: "asc" }],
    }),
  ]);
  const storeCity = store?.city || "Fortaleza";
  const storeState = store?.state || "CE";
  const isSameCity = normalizeLocation(address.city) === normalizeLocation(storeCity) &&
    address.state.toUpperCase() === storeState.toUpperCase();

  // Parâmetros preenchidos bastam para a distância cadastrada usar a
  // fórmula; `ativo` (caixinha do admin) controla só a rota automática.
  const formula: ConfigFormulaFrete | null =
    store?.vehicleConsumptionKmPerLiter && store.fuelPriceInCents
    ? {
        ativo: store.deliveryFormulaEnabled,
        consumoKmPorLitro: store.vehicleConsumptionKmPerLiter,
        precoCombustivelCentavos: store.fuelPriceInCents,
        idaEVolta: store.deliveryRoundTrip,
        taxaFixaCentavos: store.deliveryFixedFeeInCents,
        margemPercentual: store.deliveryMarginPercent,
        minimoCentavos: store.deliveryMinimumFeeInCents,
        arredondamentoCentavos: store.deliveryRoundingInCents,
      }
    : null;

  // Distância de rota só é buscada quando o automático está ativo e o destino é na
  // cidade da loja; falha de distância nunca quebra a cotação (cai para o
  // valor manual do bairro dentro de decidirEntregaLocal).
  let distancia: Awaited<ReturnType<typeof distanciaEntregaKm>> = null;
  if (formula?.ativo && isSameCity && address.neighborhood.trim()) {
    const cepOrigemEntrega =
      normalizeCep(store?.deliveryOriginPostalCode ?? "") ??
      normalizeCep(store?.postalCode ?? "") ??
      ORIGEM_ENTREGA_PADRAO.postalCode;
    distancia = await distanciaEntregaKm(cepOrigemEntrega, cleanPostalCode).catch(() => null);
  }

  const decisaoLocal = isSameCity
    ? decidirEntregaLocal({
        zonas: zones,
        bairro: address.neighborhood,
        cep: cleanPostalCode,
        formula,
        distanciaKm: distancia?.distanciaKm ?? null,
        fonteDistancia: distancia?.fonte ?? null,
      })
    : { tipo: "nenhum" as const };
  const matchingZone = decisaoLocal.tipo === "automatico" ||
    decisaoLocal.tipo === "distancia_cadastrada" ||
    decisaoLocal.tipo === "manual" || decisaoLocal.tipo === "legado"
    ? decisaoLocal
    : null;

  const options: ShippingOption[] = [];
  if (matchingZone) {
    options.push({
      code: "LOCAL",
      name: `Entrega local · ${matchingZone.nome}`,
      priceInCents: matchingZone.priceInCents,
      deliveryTime: "Prazo a combinar com a loja",
      free: matchingZone.priceInCents === 0,
      quotePending: false,
      provider: "local",
      ...(matchingZone.tipo === "automatico" || matchingZone.tipo === "distancia_cadastrada"
        ? {
            calculoAutomatico: true,
            distanciaKm: Math.round(matchingZone.calculo.distanciaKm * 10) / 10,
            kmConsiderados: Math.round(matchingZone.calculo.kmConsiderados * 10) / 10,
            litros: Math.round(matchingZone.calculo.litros * 100) / 100,
            fonteDistancia: matchingZone.fonteDistancia,
          }
        : { calculoAutomatico: false }),
    });
  }

  const config = getCorreiosConfig();
  const correiosAtivo = correiosConfigurado(config);
  const cepOrigem = normalizeCep(store?.postalCode ?? "") ?? config.cepOrigem;
  const pacote = opcoes.pacote ?? config.pacote;
  if (
    opcoes.incluirCorreios !== false &&
    correiosAtivo &&
    config.servicos.length > 0 &&
    cepOrigem &&
    pacote
  ) {
    try {
      const cotacoes = await cotarCorreios(
        { cepOrigem, cepDestino: cleanPostalCode, pacote, servicos: config.servicos },
        { config },
      );
      for (const cotacao of cotacoes) {
        options.push({
          code: cotacao.codigoFrete,
          name: `Correios ${cotacao.servico.nome}`,
          priceInCents: cotacao.precoCentavos,
          deliveryTime: cotacao.prazoDias === null
            ? "Prazo a confirmar"
            : cotacao.prazoDias <= 1
              ? "Até 1 dia útil"
              : `Até ${cotacao.prazoDias} dias úteis`,
          free: cotacao.precoCentavos === 0,
          quotePending: false,
          provider: "correios",
          serviceCode: cotacao.servico.codigo,
          deliveryDays: cotacao.prazoDias,
        });
      }
    } catch (error) {
      // Falha dos Correios nunca bloqueia a venda: segue local/terceirizada.
      // Loga só o código do erro — nunca credencial, token ou corpo da resposta.
      console.warn(
        "Cotação dos Correios indisponível; mantendo entrega local/terceirizada.",
        error instanceof CorreiosError ? error.code : "erro_desconhecido",
      );
    }
  }

  options.push({
    code: "TERCEIRIZADA",
    name: "Entrega terceirizada",
    priceInCents: 0,
    deliveryTime: "Valor a combinar pelo WhatsApp",
    free: false,
    quotePending: true,
    provider: "terceirizada",
  });

  return {
    address: { ...address, source },
    store: { city: storeCity, state: storeState },
    /** Bairro identificado pelo CEP (como o provedor retornou). */
    neighborhood: address.neighborhood,
    /** Bairro/zona de entrega local que cobre o endereço, ou `null`. */
    localZone: matchingZone?.nome ?? null,
    /** A integração dos Correios tem credenciais configuradas? (sem expor quais) */
    correiosConfigurado: correiosAtivo,
    options,
  };
}
