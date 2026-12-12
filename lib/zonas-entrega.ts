/**
 * Verificação de conflitos e cobertura das faixas de CEP de entrega local.
 * Módulo puro (sem Prisma/banco), usado pela API do admin, pelo painel de
 * Entregas e pelos testes.
 */

export type FaixaEntrega = {
  id?: string;
  name: string;
  postalCodeStart: string;
  postalCodeEnd: string;
  priceInCents: number;
  active: boolean;
};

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

function faixaValida(faixa: FaixaEntrega): boolean {
  return /^\d{8}$/.test(faixa.postalCodeStart) &&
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
  const ativas = faixas.filter((faixa) => faixa.active && faixaValida(faixa));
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
    .filter((faixa) => faixa.active && faixaValida(faixa))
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
    `(${formatarCep(faixaConflitante.postalCodeStart)} a ${formatarCep(faixaConflitante.postalCodeEnd)}, ` +
    `${formatarPreco(faixaConflitante.priceInCents)}): ` +
    `o trecho ${formatarCep(sobreposicao.start)} a ${formatarCep(sobreposicao.end)} já está coberto por ela. ` +
    `Desative ou edite essa faixa, ou ajuste os CEPs para não se cruzarem.`
  );
}
