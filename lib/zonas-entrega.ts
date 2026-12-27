/**
 * Entrega local por bairro + verificação legada de faixas de CEP.
 * Módulo puro (sem Prisma/banco), usado pela cotação, pela API do admin,
 * pelo painel de Entregas e pelos testes.
 *
 * Modelo atual (decisão do Bruno): o admin cadastra bairro + distância de
 * ida a partir da loja; o valor da entrega é o resultado da fórmula de
 * frete sobre essa distância (priceInCents é só reserva/legado). O cliente
 * digita o CEP, o sistema identifica o bairro (ViaCEP/BrasilAPI) e busca o
 * cadastro daquele bairro — sem CEP de entrada/saída.
 * As funções de faixa/conflito/cobertura abaixo ficam apenas para o
 * fallback de transição das zonas antigas e para os testes.
 */

export type FaixaEntrega = {
  id?: string;
  name: string;
  /** Bairro normalizado; nulo/ausente nas zonas legadas por faixa. */
  neighborhood?: string | null;
  /** Legado: faixa de CEP. Nulo nas zonas novas, que são por bairro. */
  postalCodeStart?: string | null;
  postalCodeEnd?: string | null;
  priceInCents: number;
  /** Distância de ida da loja ao bairro (km); nula nos cadastros antigos. */
  distanceKm?: number | null;
  active: boolean;
};

/**
 * Normaliza um nome de bairro para comparação: sem acento, minúsculo,
 * espaços colapsados e sem o prefixo genérico "bairro ". É a chave gravada
 * em `DeliveryZone.neighborhood` e aplicada ao bairro que o CEP retorna,
 * para "Aldeota", "ALDEOTA" e " aldeota " casarem com o mesmo cadastro.
 */
export function normalizarBairro(bairro: string): string {
  return bairro
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/[.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^bairro\s+/, "");
}

/**
 * Aliases de bairro (chaves e valores já normalizados): o nome que o CEP
 * retorna nem sempre é o nome oficial da lista do SIMDA/Prefeitura. Ex.:
 * o CEP pode retornar "Sapiranga" para o bairro cadastrado como
 * "Sapiranga Coité", ou "Dendê" para "Rachel de Queiroz".
 */
export const ALIASES_BAIRRO: Record<string, string> = {
  "sapiranga": "sapiranga coite",
  "sao gerardo": "sao gerardo alagadico",
  "alagadico": "sao gerardo alagadico",
  "dende": "rachel de queiroz",
  "de lourdes": "bairro de lourdes",
  "lourdes": "bairro de lourdes",
  "conjunto ceara": "conjunto ceara i",
  "jockey clube": "joquei clube",
  "manuel dias branco": "manoel dias branco",
  "praia do futuro": "praia do futuro i",
  "praia do futuro ii": "praia do futuro i",
  "jose walter": "prefeito jose walter",
  "manoel satiro": "vila manoel satiro",
};

/**
 * Chave canônica do bairro: normalizada e com alias aplicado. É a chave
 * gravada em `DeliveryZone.neighborhood` e aplicada ao bairro do CEP.
 * Note que normalizarBairro("Bairro de Lourdes") = "de lourdes", que o
 * alias leva de volta a "bairro de lourdes".
 */
export function chaveBairro(bairro: string): string {
  const normalizado = normalizarBairro(bairro);
  return ALIASES_BAIRRO[normalizado] ?? normalizado;
}

function chaveDaZona(zona: FaixaEntrega): string {
  return zona.neighborhood ? normalizarBairro(zona.neighborhood) : normalizarBairro(zona.name);
}

/**
 * Zona ativa do bairro informado, ou null. Casa pelo `neighborhood`
 * normalizado; zonas legadas sem `neighborhood` casam pelo `name`
 * normalizado (ex.: faixa antiga chamada "Centro" vale para o bairro
 * Centro até o Bruno recadastrar por bairro).
 * Match exato tem prioridade sobre alias: se "Praia do Futuro II" estiver
 * cadastrado separado, ele vence o alias para "Praia do Futuro I".
 */
export function encontrarZonaPorBairro<T extends FaixaEntrega>(
  zonas: T[],
  bairro: string | null | undefined,
): T | null {
  const alvo = normalizarBairro(bairro ?? "");
  if (!alvo) return null;
  const ativas = zonas.filter((zona) => zona.active);
  const exata = ativas.find((zona) => chaveDaZona(zona) === alvo);
  if (exata) return exata;
  const alvoCanonico = chaveBairro(bairro ?? "");
  return ativas.find((zona) => chaveBairro(chaveDaZona(zona)) === alvoCanonico) ?? null;
}

/** Zona já cadastrada para o bairro (ativa ou não), exceto o próprio id. */
export function bairroJaCadastrado<T extends FaixaEntrega>(
  zonas: T[],
  bairro: string,
  excludeId?: string,
): T | null {
  const alvo = normalizarBairro(bairro);
  if (!alvo) return null;
  const candidatas = zonas.filter((zona) => !excludeId || zona.id !== excludeId);
  const exata = candidatas.find((zona) => chaveDaZona(zona) === alvo);
  if (exata) return exata;
  const alvoCanonico = chaveBairro(bairro);
  return candidatas.find((zona) => chaveBairro(chaveDaZona(zona)) === alvoCanonico) ?? null;
}

/**
 * Seleção da entrega local: primeiro pelo bairro que o CEP retornou;
 * se nenhum bairro casar, fallback legado para a faixa de CEP antiga ativa
 * que contém o CEP (transição — produção não quebra antes de o Bruno
 * cadastrar os bairros; depois disso, bairro sem cadastro = sem entrega
 * local e o pedido segue pela terceirizada no WhatsApp).
 */
export function selecionarZonaLocal<T extends FaixaEntrega>(
  zonas: T[],
  bairro: string | null | undefined,
  cep: string,
): T | null {
  const porBairro = encontrarZonaPorBairro(zonas, bairro);
  if (porBairro) return porBairro;
  const digitos = cep.replace(/\D/g, "");
  if (!/^\d{8}$/.test(digitos)) return null;
  return zonas.find((zona) =>
    zona.active &&
    !!zona.postalCodeStart && !!zona.postalCodeEnd &&
    digitos >= zona.postalCodeStart && digitos <= zona.postalCodeEnd,
  ) ?? null;
}

export type IntervaloCep = { start: string; end: string };

export type ConflitoFaixas = {
  a: FaixaEntrega;
  b: FaixaEntrega;
  sobreposicao: IntervaloCep;
};

/** Intervalo de CEPs de Fortaleza: todos os bairros da cidade. */
export const FORTALEZA_CEP: IntervaloCep = { start: "60000000", end: "61599999" };

export function formatarCep(cep: string): string {
  const digitos = cep.replace(/\D/g, "");
  if (!/^\d{8}$/.test(digitos)) return cep;
  return `${digitos.slice(0, 5)}-${digitos.slice(5)}`;
}

function paraNumero(cep: string): number {
  return Number(cep.replace(/\D/g, ""));
}

function paraCep(numero: number): string {
  return String(numero).padStart(8, "0");
}

function faixaValida(
  faixa: FaixaEntrega,
): faixa is FaixaEntrega & { postalCodeStart: string; postalCodeEnd: string } {
  return !!faixa.postalCodeStart && !!faixa.postalCodeEnd &&
    /^\d{8}$/.test(faixa.postalCodeStart) &&
    /^\d{8}$/.test(faixa.postalCodeEnd) &&
    faixa.postalCodeStart <= faixa.postalCodeEnd;
}

/** Trecho em que duas faixas se cruzam, ou null se não houver cruzamento. */
export function sobreposicaoEntre(a: IntervaloCep, b: IntervaloCep): IntervaloCep | null {
  const start = a.start > b.start ? a.start : b.start;
  const end = a.end < b.end ? a.end : b.end;
  return start <= end ? { start, end } : null;
}

/**
 * Conflitos entre faixas ativas (pares que se sobrepõem). Faixas inativas
 * não conflitam. Serve para revelar dados legados sobrepostos no painel.
 */
export function detectarConflitos(faixas: FaixaEntrega[]): ConflitoFaixas[] {
  const ativas = faixas.filter((faixa) => faixa.active).filter(faixaValida);
  const conflitos: ConflitoFaixas[] = [];
  for (let i = 0; i < ativas.length; i += 1) {
    for (let j = i + 1; j < ativas.length; j += 1) {
      const sobreposicao = sobreposicaoEntre(
        { start: ativas[i].postalCodeStart, end: ativas[i].postalCodeEnd },
        { start: ativas[j].postalCodeStart, end: ativas[j].postalCodeEnd },
      );
      if (sobreposicao) conflitos.push({ a: ativas[i], b: ativas[j], sobreposicao });
    }
  }
  return conflitos;
}

/**
 * Primeira faixa ativa que conflita com o intervalo informado (ignorando a
 * própria faixa em edição, via excludeId), com o trecho sobreposto.
 */
export function conflitoComIntervalo(
  faixas: FaixaEntrega[],
  intervalo: IntervaloCep,
  excludeId?: string,
): { faixa: FaixaEntrega; sobreposicao: IntervaloCep } | null {
  for (const faixa of faixas) {
    if (!faixa.active || !faixaValida(faixa)) continue;
    if (excludeId && faixa.id === excludeId) continue;
    const sobreposicao = sobreposicaoEntre(
      { start: faixa.postalCodeStart, end: faixa.postalCodeEnd },
      intervalo,
    );
    if (sobreposicao) return { faixa, sobreposicao };
  }
  return null;
}

/**
 * Buracos de cobertura dentro do intervalo alvo (padrão: Fortaleza inteira),
 * considerando só faixas ativas. Retorna intervalos ordenados, sem sobrepor.
 */
export function buracosDeCobertura(
  faixas: FaixaEntrega[],
  alvo: IntervaloCep = FORTALEZA_CEP,
): IntervaloCep[] {
  const alvoInicio = paraNumero(alvo.start);
  const alvoFim = paraNumero(alvo.end);
  const cobertos = faixas
    .filter((faixa) => faixa.active)
    .filter(faixaValida)
    .map((faixa) => ({
      inicio: Math.max(paraNumero(faixa.postalCodeStart), alvoInicio),
      fim: Math.min(paraNumero(faixa.postalCodeEnd), alvoFim),
    }))
    .filter((trecho) => trecho.inicio <= trecho.fim)
    .sort((a, b) => a.inicio - b.inicio);

  const buracos: IntervaloCep[] = [];
  let cursor = alvoInicio;
  for (const trecho of cobertos) {
    if (trecho.inicio > cursor) {
      buracos.push({ start: paraCep(cursor), end: paraCep(trecho.inicio - 1) });
    }
    cursor = Math.max(cursor, trecho.fim + 1);
    if (cursor > alvoFim) break;
  }
  if (cursor <= alvoFim) {
    buracos.push({ start: paraCep(cursor), end: paraCep(alvoFim) });
  }
  return buracos;
}

/** Percentual do intervalo alvo coberto por faixas ativas (0–100, 1 casa). */
export function coberturaPercentual(
  faixas: FaixaEntrega[],
  alvo: IntervaloCep = FORTALEZA_CEP,
): number {
  const total = paraNumero(alvo.end) - paraNumero(alvo.start) + 1;
  const descoberto = buracosDeCobertura(faixas, alvo).reduce(
    (soma, buraco) => soma + (paraNumero(buraco.end) - paraNumero(buraco.start) + 1),
    0,
  );
  return Math.round(((total - descoberto) / total) * 1000) / 10;
}

function formatarPreco(priceInCents: number): string {
  return (priceInCents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

/**
 * Mensagem clara de conflito para o admin: nomeia a faixa ativa que já cobre
 * o trecho, com intervalo, preço e o trecho exato da sobreposição.
 */
export function mensagemConflito(
  faixaConflitante: FaixaEntrega,
  sobreposicao: IntervaloCep,
): string {
  return (
    `Conflito com a faixa ativa “${faixaConflitante.name}” ` +
    `(${formatarCep(faixaConflitante.postalCodeStart ?? "")} a ${formatarCep(faixaConflitante.postalCodeEnd ?? "")}, ` +
    `${formatarPreco(faixaConflitante.priceInCents)}): ` +
    `o trecho ${formatarCep(sobreposicao.start)} a ${formatarCep(sobreposicao.end)} já está coberto por ela. ` +
    `Desative ou edite essa faixa, ou ajuste os CEPs para não se cruzarem.`
  );
}
