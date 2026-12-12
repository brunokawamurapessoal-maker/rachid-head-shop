/**
 * Consulta de endereço por CEP com cadeia de provedores.
 *
 * Ordem usada pela loja (montada em `lib/shipping.ts`):
 * 1. API oficial Busca CEP dos Correios — só quando há credenciais/contrato
 *    configurados (ver `lib/correios.ts`);
 * 2. ViaCEP (gratuito, sem chave);
 * 3. BrasilAPI (gratuito, sem chave).
 *
 * O resultado distingue três situações, porque a mensagem para o cliente é
 * diferente em cada uma:
 * - `found`: algum provedor achou o CEP;
 * - `not_found`: TODOS os provedores consultados disseram que o CEP não
 *   existe — aí sim é "CEP não encontrado";
 * - `unavailable`: pelo menos um provedor falhou (rede, timeout, 5xx) e
 *   nenhum achou — não dá para afirmar que o CEP não existe, então a loja
 *   pede para tentar de novo em vez de culpar o CEP do cliente.
 *
 * Este módulo não lê variáveis de ambiente nem acessa o banco; o provedor dos
 * Correios é injetado por quem chama. Assim a cadeia inteira é testável com
 * `fetch` mockado.
 */

export type CepAddress = {
  /** CEP formatado como veio do provedor (ex.: "60000-000") ou só dígitos. */
  postalCode: string;
  street: string;
  neighborhood: string;
  city: string;
  /** UF em maiúsculas (ex.: "CE"). */
  state: string;
};

export type CepSource = "correios" | "viacep" | "brasilapi";

export type CepLookupResult =
  | { status: "found"; address: CepAddress; source: CepSource }
  | { status: "not_found" }
  | { status: "unavailable" };

export type CepProvider = {
  source: CepSource;
  lookup: (cep: string) => Promise<CepLookupResult>;
};

/** Extrai os 8 dígitos do CEP; retorna `null` se não houver exatamente 8. */
export function normalizeCep(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const digits = String(value).replace(/\D/g, "");
  return digits.length === 8 ? digits : null;
}

/** Formata 8 dígitos como "60000-000"; devolve a entrada se não for um CEP. */
export function formatCep(value: string): string {
  const digits = normalizeCep(value);
  return digits ? `${digits.slice(0, 5)}-${digits.slice(5)}` : value;
}

function texto(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function montarEndereco(
  cepConsultado: string,
  campos: { postalCode?: unknown; street?: unknown; neighborhood?: unknown; city?: unknown; state?: unknown },
): CepAddress | null {
  const city = texto(campos.city);
  const state = texto(campos.state).toUpperCase();
  // Sem cidade/UF não dá para decidir faixa local nem cotar: trata como
  // resposta inválida do provedor (indisponível), não como CEP inexistente.
  if (!city || state.length !== 2) return null;
  return {
    postalCode: texto(campos.postalCode) || formatCep(cepConsultado),
    street: texto(campos.street),
    neighborhood: texto(campos.neighborhood),
    city,
    state,
  };
}

/**
 * Interpreta a resposta do ViaCEP.
 * Retorna o endereço, `"not_found"` quando o ViaCEP responde `erro: true`,
 * ou `null` para resposta inesperada/incompleta.
 */
export function parseViaCep(payload: unknown, cepConsultado: string): CepAddress | "not_found" | null {
  if (!payload || typeof payload !== "object") return null;
  const data = payload as Record<string, unknown>;
  if (data.erro === true || data.erro === "true") return "not_found";
  return montarEndereco(cepConsultado, {
    postalCode: data.cep,
    street: data.logradouro,
    neighborhood: data.bairro,
    city: data.localidade,
    state: data.uf,
  });
}

/**
 * Interpreta a resposta da BrasilAPI (`/api/cep/v2/{cep}`):
 * campos `cep`, `state`, `city`, `neighborhood`, `street`.
 * Erros vêm com `type`/`message` (e HTTP 404 para CEP inexistente, tratado
 * por quem faz a requisição).
 */
export function parseBrasilApi(payload: unknown, cepConsultado: string): CepAddress | null {
  if (!payload || typeof payload !== "object") return null;
  const data = payload as Record<string, unknown>;
  return montarEndereco(cepConsultado, {
    postalCode: data.cep,
    street: data.street,
    neighborhood: data.neighborhood,
    city: data.city,
    state: data.state,
  });
}

/**
 * Interpreta a resposta da API Busca CEP dos Correios
 * (`GET /cep/v2/enderecos/{cep}`): campos `cep`, `uf`, `localidade`,
 * `logradouro`, `bairro`. Aceita também a resposta embrulhada em lista ou em
 * `enderecos`/`itens`, por defesa — o formato exato deve ser confirmado em
 * homologação com as credenciais da loja.
 */
export function parseCorreiosEndereco(payload: unknown, cepConsultado: string): CepAddress | null {
  let data: unknown = payload;
  if (Array.isArray(data)) data = data[0];
  if (data && typeof data === "object") {
    const registro = data as Record<string, unknown>;
    const lista = registro.enderecos ?? registro.itens ?? registro.resultado;
    if (Array.isArray(lista)) data = lista[0];
  }
  if (!data || typeof data !== "object") return null;
  const endereco = data as Record<string, unknown>;
  return montarEndereco(cepConsultado, {
    postalCode: endereco.cep,
    street: endereco.logradouro,
    neighborhood: endereco.bairro,
    city: endereco.localidade ?? endereco.cidade,
    state: endereco.uf ?? endereco.estado,
  });
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const CEP_TIMEOUT_MS = 5000;

/** `fetch` com timeout; nunca lança por status HTTP, só por rede/timeout. */
export async function fetchComTimeout(
  fetchFn: FetchLike,
  url: string,
  init: RequestInit = {},
  timeoutMs: number = CEP_TIMEOUT_MS,
): Promise<Response> {
  return fetchFn(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
}

async function lerJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** Provedor ViaCEP: `GET https://viacep.com.br/ws/{cep}/json/`. */
export function viaCepProvider(fetchFn: FetchLike = fetch, timeoutMs: number = CEP_TIMEOUT_MS): CepProvider {
  return {
    source: "viacep",
    async lookup(cep) {
      try {
        const response = await fetchComTimeout(
          fetchFn,
          `https://viacep.com.br/ws/${cep}/json/`,
          { cache: "no-store", headers: { Accept: "application/json" } },
          timeoutMs,
        );
        if (!response.ok) return { status: "unavailable" };
        const parsed = parseViaCep(await lerJson(response), cep);
        if (parsed === "not_found") return { status: "not_found" };
        if (!parsed) return { status: "unavailable" };
        return { status: "found", address: parsed, source: "viacep" };
      } catch {
        return { status: "unavailable" };
      }
    },
  };
}

/** Provedor BrasilAPI: `GET https://brasilapi.com.br/api/cep/v2/{cep}`. */
export function brasilApiProvider(fetchFn: FetchLike = fetch, timeoutMs: number = CEP_TIMEOUT_MS): CepProvider {
  return {
    source: "brasilapi",
    async lookup(cep) {
      try {
        const response = await fetchComTimeout(
          fetchFn,
          `https://brasilapi.com.br/api/cep/v2/${cep}`,
          { cache: "no-store", headers: { Accept: "application/json" } },
          timeoutMs,
        );
        if (response.status === 404) return { status: "not_found" };
        if (!response.ok) return { status: "unavailable" };
        const parsed = parseBrasilApi(await lerJson(response), cep);
        if (!parsed) return { status: "unavailable" };
        return { status: "found", address: parsed, source: "brasilapi" };
      } catch {
        return { status: "unavailable" };
      }
    },
  };
}

/**
 * Percorre os provedores em ordem e devolve o primeiro endereço encontrado.
 * Só conclui `not_found` se todos responderem que o CEP não existe; qualquer
 * falha no caminho (sem nenhum acerto) vira `unavailable`.
 */
export async function lookupCepChain(cep: string, providers: CepProvider[]): Promise<CepLookupResult> {
  let algumIndisponivel = providers.length === 0;
  for (const provider of providers) {
    let result: CepLookupResult;
    try {
      result = await provider.lookup(cep);
    } catch {
      result = { status: "unavailable" };
    }
    if (result.status === "found") return result;
    if (result.status === "unavailable") algumIndisponivel = true;
  }
  return algumIndisponivel ? { status: "unavailable" } : { status: "not_found" };
}
