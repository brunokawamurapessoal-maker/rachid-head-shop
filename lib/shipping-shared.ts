/**
 * Tipos e helpers de entrega compartilhados entre servidor e cliente.
 *
 * Este módulo é propositalmente puro (sem Prisma, sem variáveis de ambiente e
 * sem `fetch`) para poder ser importado pelas páginas do cliente/admin sem
 * arrastar código de servidor para o bundle do navegador — e para ser testado
 * isoladamente.
 */

/**
 * Código da opção de entrega salvo em `Order.shippingMethod`.
 *
 * - `LOCAL`: entrega própria da loja, por faixa de CEP cadastrada no admin.
 * - `TERCEIRIZADA`: frete a combinar pelo WhatsApp (fallback sempre presente).
 * - `CORREIOS_<SERVIÇO>`: serviço dos Correios configurado em
 *   `CORREIOS_SERVICOS` (ex.: `CORREIOS_PAC`, `CORREIOS_SEDEX`). O sufixo vem
 *   do nome configurado, sanitizado por {@link codigoFreteCorreios}.
 */
export type ShippingCode = "LOCAL" | "TERCEIRIZADA" | `CORREIOS_${string}`;

const CORREIOS_CODE_PATTERN = /^CORREIOS_[A-Z0-9][A-Z0-9_]{0,39}$/;

/**
 * Valida o formato de um código de entrega vindo do cliente.
 *
 * Isto só confere o formato: quem decide se a opção existe para o CEP do
 * pedido é a recotação no servidor (`quoteShipping`), então um código
 * `CORREIOS_*` forjado que não esteja entre as opções cotadas é rejeitado lá.
 */
export function isShippingCode(value: unknown): value is ShippingCode {
  return value === "LOCAL" || value === "TERCEIRIZADA" ||
    (typeof value === "string" && CORREIOS_CODE_PATTERN.test(value));
}

/** Remove acentos e deixa só letras/números, em maiúsculas, separados por `_`. */
export function sanitizarNomeServico(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32)
    .replace(/_+$/g, "");
}

/**
 * Deriva o código de frete de um serviço dos Correios a partir do nome
 * configurado: "PAC" → `CORREIOS_PAC`, "SEDEX 10" → `CORREIOS_SEDEX_10`.
 * Nome vazio/ilegível cai para `CORREIOS_SERVICO`.
 */
export function codigoFreteCorreios(nomeServico: string): ShippingCode {
  const sufixo = sanitizarNomeServico(nomeServico) || "SERVICO";
  return `CORREIOS_${sufixo}`;
}

/**
 * Rótulo legível do método de envio para admin, área do cliente e WhatsApp.
 * Códigos desconhecidos (pedidos antigos) são exibidos como estão.
 */
export function rotuloMetodoEnvio(code: string): string {
  if (code === "LOCAL") return "Entrega local";
  if (code === "TERCEIRIZADA") return "Entrega terceirizada";
  if (code.startsWith("CORREIOS_")) {
    const servico = code.slice("CORREIOS_".length).replace(/_/g, " ").trim();
    return servico ? `Correios ${servico}` : "Correios";
  }
  return code;
}
