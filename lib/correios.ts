/**
 * Integração com as APIs oficiais dos Correios (Busca CEP, Preços e Prazos).
 *
 * SOMENTE SERVIDOR: este módulo lê credenciais de variáveis de ambiente e
 * nunca deve ser importado por componentes de cliente ("use client"). As
 * credenciais e o token nunca são logados nem devolvidos em respostas.
 *
 * As APIs oficiais exigem contrato com os Correios (exceto Clube Correios):
 * é preciso contratar os serviços 86738 (Busca CEP), 38202 (Preços) e 38210
 * (Prazos), ter conta PJ no Meu Correios e gerar o código de acesso (ou a
 * chave de subdelegação) no CWS. Sem isso, deixe as variáveis vazias: a
 * integração fica desligada e a loja segue com ViaCEP/BrasilAPI, entrega
 * local por faixa de CEP e entrega terceirizada pelo WhatsApp.
 *
 * Manuais oficiais:
 * - Busca CEP: https://www.correios.com.br/atendimento/developers/manuais/manual-api-busca-cep
 * - Preços:    https://www.correios.com.br/atendimento/developers/manuais/manual-api-preco-1
 * - Prazos:    https://www.correios.com.br/atendimento/developers/manuais/manual-api-prazo
 * - Token:     https://www.correios.com.br/atendimento/developers/manuais/manual-uso-da-api-token
 *
 * Os formatos de requisição/resposta seguem esses manuais, mas o parsing é
 * defensivo (nomes de campo alternativos, preço como "12,34" ou número etc.)
 * porque só dá para confirmar o contrato exato testando em homologação com
 * as credenciais reais da loja. Valide em homologação antes de produção.
 */

import {
  CepAddress,
  FetchLike,
  fetchComTimeout,
  normalizeCep,
  parseCorreiosEndereco,
} from "./cep";
import { ShippingCode, codigoFreteCorreios } from "./shipping-shared";

export type CorreiosAmbiente = "producao" | "homologacao";

export type CorreiosServico = {
  /** Nome exibido ao cliente, ex.: "PAC", "SEDEX". */
  nome: string;
  /** Código do serviço no contrato da loja, ex.: "03298". */
  codigo: string;
};

export type PacoteCorreios = {
  pesoGramas: number;
  comprimentoCm: number;
  larguraCm: number;
  alturaCm: number;
};

export type CorreiosConfig = {
  ambiente: CorreiosAmbiente;
  usuario: string;
  codigoAcesso: string;
  cartaoPostagem: string;
  contrato: string;
  dr: string;
  /** Chave de subdelegação: quando presente, é usada direto como Bearer. */
  chaveAcesso: string;
  /** CEP de origem reserva; o CEP da loja no admin tem prioridade. */
  cepOrigem: string | null;
  servicos: CorreiosServico[];
  /** Pacote padrão da cotação; `null` se alguma medida configurada é inválida. */
  pacote: PacoteCorreios | null;
  timeoutMs: number;
  urls: {
    /** Base do serviço de token, ex.: https://api.correios.com.br/token/v1/autentica */
    tokenBase: string;
    /** Base da Busca CEP; o CEP vai no final: {cepBase}/{cep} */
    cepBase: string;
    /** Endpoint de preços (lote nacional). */
    preco: string;
    /** Endpoint de prazos (lote nacional). */
    prazo: string;
  };
};

export type CorreiosErrorCode =
  | "nao_configurado"
  | "autenticacao"
  | "nao_encontrado"
  | "indisponivel"
  | "resposta_invalida";

/** Erro tipado da integração; a mensagem nunca contém credencial nem token. */
export class CorreiosError extends Error {
  readonly code: CorreiosErrorCode;
  readonly status?: number;

  constructor(code: CorreiosErrorCode, message: string, status?: number) {
    super(message);
    this.name = "CorreiosError";
    this.code = code;
    this.status = status;
  }
}

type Env = Record<string, string | undefined>;

function envTexto(env: Env, nome: string): string {
  return (env[nome] ?? "").trim();
}

function semBarraFinal(url: string): string {
  return url.replace(/\/+$/, "");
}

/**
 * Interpreta `CORREIOS_SERVICOS` no formato `NOME:CODIGO,NOME:CODIGO`
 * (ex.: `PAC:03298,SEDEX:03220` — códigos apenas de exemplo; use os códigos
 * do contrato da loja). Aceita `;` como separador e `=` no lugar de `:`.
 * Entradas inválidas ou repetidas são ignoradas.
 */
export function parseServicosCorreios(value: string | undefined): CorreiosServico[] {
  if (!value) return [];
  const servicos: CorreiosServico[] = [];
  const codigosVistos = new Set<string>();
  for (const parte of value.split(/[,;]/)) {
    const entrada = parte.trim();
    if (!entrada) continue;
    const separador = entrada.includes(":") ? ":" : entrada.includes("=") ? "=" : null;
    if (!separador) continue;
    const [nomeBruto, ...resto] = entrada.split(separador);
    const nome = nomeBruto.trim().replace(/\s+/g, " ");
    const codigo = resto.join(separador).trim();
    if (!nome || !/^[A-Za-z0-9-]{2,20}$/.test(codigo)) continue;
    if (codigosVistos.has(codigo)) continue;
    codigosVistos.add(codigo);
    servicos.push({ nome, codigo });
  }
  return servicos;
}

/**
 * Pacote padrão usado na cotação enquanto os produtos não têm peso/dimensões
 * próprios. Os valores abaixo são só um ponto de partida para itens pequenos:
 * ajuste pelas variáveis `CORREIOS_PESO_GRAMAS`, `CORREIOS_COMPRIMENTO_CM`,
 * `CORREIOS_LARGURA_CM` e `CORREIOS_ALTURA_CM` medindo a caixa real da loja,
 * senão o preço cotado não bate com o cobrado na postagem.
 *
 * Variável presente mas inválida (texto, zero, negativa) desliga a cotação
 * (`null`) em vez de cair no padrão silenciosamente.
 */
export const PACOTE_PADRAO: PacoteCorreios = {
  pesoGramas: 500,
  comprimentoCm: 20,
  larguraCm: 15,
  alturaCm: 5,
};

function parseMedida(env: Env, nome: string, padrao: number): number | null {
  const bruto = envTexto(env, nome);
  if (!bruto) return padrao;
  const valor = Number(bruto.replace(",", "."));
  return Number.isFinite(valor) && valor > 0 ? valor : null;
}

function parsePacote(env: Env): PacoteCorreios | null {
  const pesoGramas = parseMedida(env, "CORREIOS_PESO_GRAMAS", PACOTE_PADRAO.pesoGramas);
  const comprimentoCm = parseMedida(env, "CORREIOS_COMPRIMENTO_CM", PACOTE_PADRAO.comprimentoCm);
  const larguraCm = parseMedida(env, "CORREIOS_LARGURA_CM", PACOTE_PADRAO.larguraCm);
  const alturaCm = parseMedida(env, "CORREIOS_ALTURA_CM", PACOTE_PADRAO.alturaCm);
  if (pesoGramas === null || comprimentoCm === null || larguraCm === null || alturaCm === null) {
    return null;
  }
  return { pesoGramas, comprimentoCm, larguraCm, alturaCm };
}

const BASE_PRODUCAO = "https://api.correios.com.br";
const BASE_HOMOLOGACAO = "https://apihom.correios.com.br";

/** Lê a configuração dos Correios das variáveis de ambiente. */
export function getCorreiosConfig(env: Env = process.env): CorreiosConfig {
  const ambiente: CorreiosAmbiente =
    envTexto(env, "CORREIOS_AMBIENTE").toLocaleLowerCase("pt-BR") === "homologacao"
      ? "homologacao"
      : "producao";
  const base = semBarraFinal(
    envTexto(env, "CORREIOS_API_BASE_URL") ||
      (ambiente === "homologacao" ? BASE_HOMOLOGACAO : BASE_PRODUCAO),
  );
  const timeoutBruto = Number(envTexto(env, "CORREIOS_TIMEOUT_MS"));
  return {
    ambiente,
    usuario: envTexto(env, "CORREIOS_USUARIO"),
    codigoAcesso: envTexto(env, "CORREIOS_CODIGO_ACESSO"),
    cartaoPostagem: envTexto(env, "CORREIOS_CARTAO_POSTAGEM"),
    contrato: envTexto(env, "CORREIOS_CONTRATO"),
    dr: envTexto(env, "CORREIOS_DR"),
    chaveAcesso: envTexto(env, "CORREIOS_CHAVE_ACESSO"),
    cepOrigem: normalizeCep(envTexto(env, "CORREIOS_CEP_ORIGEM")),
    servicos: parseServicosCorreios(env.CORREIOS_SERVICOS),
    pacote: parsePacote(env),
    timeoutMs: Number.isFinite(timeoutBruto) && timeoutBruto >= 1000 ? timeoutBruto : 8000,
    urls: {
      tokenBase: semBarraFinal(envTexto(env, "CORREIOS_TOKEN_BASE_URL") || `${base}/token/v1/autentica`),
      cepBase: semBarraFinal(envTexto(env, "CORREIOS_CEP_BASE_URL") || `${base}/cep/v2/enderecos`),
      preco: envTexto(env, "CORREIOS_PRECO_URL") || `${base}/preco/v1/nacional`,
      // O manual de prazos cita bases v1 e v3 conforme o serviço contratado;
      // se a loja for orientada a usar outra, basta apontar CORREIOS_PRAZO_URL.
      prazo: envTexto(env, "CORREIOS_PRAZO_URL") || `${base}/prazo/v1/nacional`,
    },
  };
}

/**
 * A integração está utilizável? Precisa de uma forma de autenticação:
 * chave de subdelegação, ou usuário + código de acesso + (cartão de postagem
 * ou contrato) para gerar o token. Serviços/pacote/origem são exigidos só
 * para cotar preço/prazo, não para buscar CEP.
 */
export function correiosConfigurado(config: CorreiosConfig): boolean {
  if (config.chaveAcesso) return true;
  return Boolean(
    config.usuario && config.codigoAcesso && (config.cartaoPostagem || config.contrato),
  );
}

type TokenCacheEntry = { token: string; expiraEmMs: number };

const tokenCache = new Map<string, TokenCacheEntry>();
const tokenEmAndamento = new Map<string, Promise<string>>();

/** Limpa o cache de token (usado em testes e após um 401). */
export function limparCacheTokenCorreios(): void {
  tokenCache.clear();
  tokenEmAndamento.clear();
}

function chaveCacheToken(config: CorreiosConfig): string {
  // Sem segredo na chave: ambiente + usuário + tipo/número do vínculo.
  const vinculo = config.cartaoPostagem
    ? `cartao:${config.cartaoPostagem}`
    : `contrato:${config.contrato}`;
  return `${config.ambiente}|${config.usuario}|${vinculo}`;
}

function extrairToken(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const data = payload as Record<string, unknown>;
  for (const campo of ["token", "access_token", "accessToken", "jwt"]) {
    if (typeof data[campo] === "string" && data[campo]) return data[campo];
  }
  return null;
}

function extrairExpiracaoMs(payload: unknown, agoraMs: number): number {
  const margemMs = 60_000;
  const padraoMs = agoraMs + 30 * 60_000 - margemMs;
  if (!payload || typeof payload !== "object") return padraoMs;
  const data = payload as Record<string, unknown>;
  for (const campo of ["expiraEm", "expiresAt", "expiracao", "validade"]) {
    const valor = data[campo];
    if (typeof valor === "string") {
      const instante = Date.parse(valor);
      if (Number.isFinite(instante) && instante > agoraMs) return instante - margemMs;
    }
    if (typeof valor === "number" && valor > agoraMs) return valor - margemMs;
  }
  for (const campo of ["expiresIn", "expires_in", "expiraEmSegundos"]) {
    const valor = data[campo];
    const segundos = typeof valor === "number" ? valor : Number(valor);
    if (Number.isFinite(segundos) && segundos > 0) {
      return agoraMs + segundos * 1000 - margemMs;
    }
  }
  return padraoMs;
}

export type CorreiosDeps = {
  config?: CorreiosConfig;
  fetchFn?: FetchLike;
  now?: () => number;
};

function resolverDeps(deps: CorreiosDeps): Required<CorreiosDeps> {
  return {
    config: deps.config ?? getCorreiosConfig(),
    fetchFn: deps.fetchFn ?? fetch,
    now: deps.now ?? Date.now,
  };
}

/**
 * Obtém o Bearer token: chave de subdelegação direto, ou token gerado com
 * Basic `idCorreios:código de acesso` no endpoint de cartão de postagem
 * (preferido, pois já carrega contrato/DR) ou de contrato, com corpo
 * `{ numero: ... }`. O token fica em cache em memória até perto de expirar;
 * em serverless o cache vale por instância, o que é suficiente.
 */
async function obterToken(config: CorreiosConfig, fetchFn: FetchLike, now: () => number): Promise<string> {
  if (config.chaveAcesso) return config.chaveAcesso;
  if (!correiosConfigurado(config)) {
    throw new CorreiosError("nao_configurado", "Integração com os Correios não configurada.");
  }
  const chave = chaveCacheToken(config);
  const emCache = tokenCache.get(chave);
  if (emCache && emCache.expiraEmMs > now()) return emCache.token;
  const emAndamento = tokenEmAndamento.get(chave);
  if (emAndamento) return emAndamento;

  const promessa = (async () => {
    const usaCartao = Boolean(config.cartaoPostagem);
    const url = `${config.urls.tokenBase}/${usaCartao ? "cartaopostagem" : "contrato"}`;
    const numero = usaCartao ? config.cartaoPostagem : config.contrato;
    const basic = Buffer.from(`${config.usuario}:${config.codigoAcesso}`, "utf8").toString("base64");
    let response: Response;
    try {
      response = await fetchComTimeout(fetchFn, url, {
        method: "POST",
        cache: "no-store",
        headers: {
          Authorization: `Basic ${basic}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ numero }),
      }, config.timeoutMs);
    } catch {
      throw new CorreiosError("indisponivel", "Não foi possível autenticar nos Correios agora.");
    }
    if (!response.ok) {
      throw new CorreiosError(
        response.status === 401 || response.status === 403 ? "autenticacao" : "indisponivel",
        "Não foi possível autenticar nos Correios agora.",
        response.status,
      );
    }
    const payload: unknown = await response.json().catch(() => null);
    const token = extrairToken(payload);
    if (!token) {
      throw new CorreiosError("resposta_invalida", "Resposta de autenticação dos Correios inválida.");
    }
    tokenCache.set(chave, { token, expiraEmMs: extrairExpiracaoMs(payload, now()) });
    return token;
  })();

  tokenEmAndamento.set(chave, promessa);
  try {
    return await promessa;
  } finally {
    tokenEmAndamento.delete(chave);
  }
}

/**
 * Chamada autenticada aos Correios. Se o token em cache tiver expirado no
 * servidor (401), limpa o cache e tenta uma única vez com token novo.
 * A chave de subdelegação não é renovável aqui: 401 com ela é erro final.
 */
async function chamarCorreios(
  config: CorreiosConfig,
  fetchFn: FetchLike,
  now: () => number,
  url: string,
  init: RequestInit,
): Promise<Response> {
  const executar = async (token: string) => {
    try {
      return await fetchComTimeout(fetchFn, url, {
        ...init,
        cache: "no-store",
        headers: {
          Accept: "application/json",
          ...(init.headers ?? {}),
          Authorization: `Bearer ${token}`,
        },
      }, config.timeoutMs);
    } catch {
      throw new CorreiosError("indisponivel", "Correios indisponível no momento.");
    }
  };

  const token = await obterToken(config, fetchFn, now);
  const response = await executar(token);
  if (response.status !== 401 || config.chaveAcesso) return response;
  tokenCache.delete(chaveCacheToken(config));
  const tokenNovo = await obterToken(config, fetchFn, now);
  return executar(tokenNovo);
}

/**
 * Busca o endereço de um CEP na API oficial Busca CEP (serviço 86738):
 * `GET {cepBase}/{cep}` com Bearer.
 * Retorna `null` quando os Correios respondem 404 (CEP não encontrado) e
 * lança {@link CorreiosError} para qualquer outra falha, para a cadeia de
 * provedores seguir para ViaCEP/BrasilAPI.
 */
export async function buscarEnderecoCorreios(
  cep: string,
  deps: CorreiosDeps = {},
): Promise<CepAddress | null> {
  const { config, fetchFn, now } = resolverDeps(deps);
  const cepLimpo = normalizeCep(cep);
  if (!cepLimpo) throw new CorreiosError("resposta_invalida", "CEP inválido para consulta nos Correios.");
  if (!correiosConfigurado(config)) {
    throw new CorreiosError("nao_configurado", "Integração com os Correios não configurada.");
  }
  const response = await chamarCorreios(
    config, fetchFn, now, `${config.urls.cepBase}/${cepLimpo}`, { method: "GET" },
  );
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new CorreiosError(
      response.status === 401 || response.status === 403 ? "autenticacao" : "indisponivel",
      "Não foi possível consultar o CEP nos Correios agora.",
      response.status,
    );
  }
  const payload: unknown = await response.json().catch(() => null);
  const endereco = parseCorreiosEndereco(payload, cepLimpo);
  if (!endereco) {
    throw new CorreiosError("resposta_invalida", "Resposta da Busca CEP dos Correios inválida.");
  }
  return endereco;
}

/**
 * Converte um preço dos Correios para centavos inteiros.
 * Aceita número (12.34), "12,34", "1.234,56", "12.34" e "R$ 12,34".
 * Retorna `null` para valores ilegíveis ou negativos.
 */
export function parsePrecoCorreiosCentavos(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) : null;
  }
  if (typeof value !== "string") return null;
  let texto = value.trim().replace(/^R\$\s*/i, "").replace(/\s+/g, "");
  if (!texto || texto.startsWith("-")) return null;
  if (texto.includes(",")) {
    // Formato brasileiro: ponto é milhar, vírgula é decimal.
    texto = texto.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(texto)) {
    // "1.234" sem vírgula: milhar, não decimal.
    texto = texto.replace(/\./g, "");
  }
  if (!/^\d+(\.\d+)?$/.test(texto)) return null;
  const valor = Number(texto);
  return Number.isFinite(valor) ? Math.round(valor * 100) : null;
}

function registro(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function itensDaResposta(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.map(registro).filter((item): item is Record<string, unknown> => item !== null);
  }
  const data = registro(payload);
  if (!data) return [];
  for (const campo of ["itens", "parametrosProduto", "parametrosPrazo", "resultado", "resultados"]) {
    const lista = data[campo];
    if (Array.isArray(lista)) {
      return lista.map(registro).filter((item): item is Record<string, unknown> => item !== null);
    }
  }
  return [data];
}

function codigoDoItem(item: Record<string, unknown>): string {
  for (const campo of ["coProduto", "codigoProduto", "coServico", "codigoServico", "servico"]) {
    const valor = item[campo];
    if (typeof valor === "string" && valor.trim()) return valor.trim();
    if (typeof valor === "number") return String(valor);
  }
  return "";
}

function temErro(item: Record<string, unknown>): boolean {
  for (const campo of ["txErro", "msgErro", "mensagemErro", "erro"]) {
    const valor = item[campo];
    if (typeof valor === "string" && valor.trim()) return true;
  }
  return false;
}

/** Extrai o preço (centavos) de um item da resposta da API de Preços. */
export function extrairPrecoCentavos(item: Record<string, unknown>): number | null {
  for (const campo of ["pcFinal", "vlPreco", "precoFinal", "pcPreco", "preco", "valor", "pcBase"]) {
    if (item[campo] !== undefined && item[campo] !== null && item[campo] !== "") {
      const preco = parsePrecoCorreiosCentavos(item[campo]);
      if (preco !== null) return preco;
    }
  }
  return null;
}

/** Extrai o prazo em dias de um item da resposta da API de Prazos. */
export function extrairPrazoDias(item: Record<string, unknown>): number | null {
  for (const campo of ["prazoEntrega", "nuPrazo", "prazo", "qtPrazo", "diasUteis", "prazoDias"]) {
    const valor = item[campo];
    if (typeof valor === "number" && Number.isFinite(valor) && valor >= 0) {
      return Math.round(valor);
    }
    if (typeof valor === "string") {
      const encontrado = valor.match(/\d+/);
      if (encontrado) return Number(encontrado[0]);
    }
  }
  return null;
}

/**
 * Mapeia a resposta em lote (preços ou prazos) por código de serviço.
 * Quando a resposta traz um único item sem código e só um serviço foi
 * pedido, o item é atribuído a esse serviço.
 */
function mapearPorServico<T>(
  payload: unknown,
  servicos: CorreiosServico[],
  extrair: (item: Record<string, unknown>) => T | null,
): Map<string, T> {
  const itens = itensDaResposta(payload);
  const mapa = new Map<string, T>();
  for (const item of itens) {
    if (temErro(item)) continue;
    const valor = extrair(item);
    if (valor === null) continue;
    let codigo = codigoDoItem(item);
    if (!codigo && itens.length === 1 && servicos.length === 1) codigo = servicos[0].codigo;
    if (codigo) mapa.set(codigo, valor);
  }
  return mapa;
}

export type CotacaoCorreios = {
  servico: CorreiosServico;
  /** Código de frete da loja, ex.: "CORREIOS_PAC". */
  codigoFrete: ShippingCode;
  precoCentavos: number;
  /** Prazo em dias úteis informado pelos Correios; `null` = a confirmar. */
  prazoDias: number | null;
};

export type CotarCorreiosInput = {
  cepOrigem: string;
  cepDestino: string;
  pacote: PacoteCorreios;
  servicos: CorreiosServico[];
};

/**
 * Cota preço (API Preços, serviço 38202) e prazo (API Prazos, serviço 38210)
 * em paralelo para os serviços configurados, usando o pacote informado.
 *
 * - Serviço sem preço na resposta (ou com erro) é omitido; os demais seguem.
 * - Se só o prazo falhar, o serviço volta com `prazoDias: null`
 *   ("prazo a confirmar") em vez de sumir.
 * - Se o preço falhar por completo, retorna lista vazia — quem chama mantém
 *   entrega local/terceirizada. Nunca lança por falha dos Correios; só lança
 *   {@link CorreiosError} para entrada inválida (CEP/pacote/serviços).
 */
export async function cotarCorreios(
  input: CotarCorreiosInput,
  deps: CorreiosDeps = {},
): Promise<CotacaoCorreios[]> {
  const { config, fetchFn, now } = resolverDeps(deps);
  const cepOrigem = normalizeCep(input.cepOrigem);
  const cepDestino = normalizeCep(input.cepDestino);
  if (!cepOrigem || !cepDestino) {
    throw new CorreiosError("resposta_invalida", "CEP de origem ou destino inválido para cotação.");
  }
  if (!input.servicos.length) {
    throw new CorreiosError("nao_configurado", "Nenhum serviço dos Correios configurado para cotação.");
  }
  const { pacote } = input;
  if (!(pacote.pesoGramas > 0 && pacote.comprimentoCm > 0 && pacote.larguraCm > 0 && pacote.alturaCm > 0)) {
    throw new CorreiosError("resposta_invalida", "Pacote inválido para cotação nos Correios.");
  }
  if (!correiosConfigurado(config)) {
    throw new CorreiosError("nao_configurado", "Integração com os Correios não configurada.");
  }

  const corpoPreco = {
    idLote: "1",
    parametrosProduto: input.servicos.map((servico) => ({
      coProduto: servico.codigo,
      ...(config.contrato ? { nuContrato: config.contrato } : {}),
      ...(config.dr ? { nuDR: /^\d+$/.test(config.dr) ? Number(config.dr) : config.dr } : {}),
      cepOrigem,
      cepDestino,
      psObjeto: String(Math.round(pacote.pesoGramas)),
      // tpObjeto "2" = caixa/pacote no manual da API de Preços.
      tpObjeto: "2",
      comprimento: String(Math.round(pacote.comprimentoCm)),
      largura: String(Math.round(pacote.larguraCm)),
      altura: String(Math.round(pacote.alturaCm)),
    })),
  };
  const corpoPrazo = {
    idLote: "1",
    parametrosPrazo: input.servicos.map((servico) => ({
      coProduto: servico.codigo,
      cepOrigem,
      cepDestino,
    })),
  };

  const postJson = async (url: string, corpo: unknown): Promise<unknown> => {
    const response = await chamarCorreios(config, fetchFn, now, url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
    });
    if (!response.ok) {
      throw new CorreiosError(
        response.status === 401 || response.status === 403 ? "autenticacao" : "indisponivel",
        "Cotação dos Correios indisponível no momento.",
        response.status,
      );
    }
    return response.json().catch(() => null);
  };

  const [precoResultado, prazoResultado] = await Promise.allSettled([
    postJson(config.urls.preco, corpoPreco),
    postJson(config.urls.prazo, corpoPrazo),
  ]);
  if (precoResultado.status === "rejected") return [];
  const precos = mapearPorServico(precoResultado.value, input.servicos, extrairPrecoCentavos);
  const prazos = prazoResultado.status === "fulfilled"
    ? mapearPorServico(prazoResultado.value, input.servicos, extrairPrazoDias)
    : new Map<string, number>();

  const codigosFreteUsados = new Set<string>();
  const cotacoes: CotacaoCorreios[] = [];
  for (const servico of input.servicos) {
    const precoCentavos = precos.get(servico.codigo);
    if (precoCentavos === undefined) continue;
    let codigoFrete = codigoFreteCorreios(servico.nome);
    if (codigosFreteUsados.has(codigoFrete)) {
      // Nomes diferentes que sanitizam igual (ex.: "PAC" e "PÁC"): diferencia
      // pelo código do serviço para não colidir no checkout/pedido.
      codigoFrete = codigoFreteCorreios(`${servico.nome} ${servico.codigo}`);
    }
    codigosFreteUsados.add(codigoFrete);
    cotacoes.push({
      servico,
      codigoFrete,
      precoCentavos,
      prazoDias: prazos.get(servico.codigo) ?? null,
    });
  }
  return cotacoes.sort((a, b) => a.precoCentavos - b.precoCentavos);
}
