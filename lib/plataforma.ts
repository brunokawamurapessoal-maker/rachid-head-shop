// Fundação do sistema geral (preview): regras puras e testáveis.
// Entidades novas ainda não têm tabela no banco de produção; a tela guarda
// simulações no aparelho, rotuladas, até a migração multi-loja ser aprovada.

export type Role = "proprietario" | "gerente" | "operador" | "motoboy";
export const ROLES: { id: Role; label: string; modules: string[] }[] = [
  { id: "proprietario", label: "Proprietário", modules: ["tudo", "equipe", "mensalidade", "integrações", "health"] },
  { id: "gerente", label: "Gerente", modules: ["pedidos", "produtos", "estoque", "clientes", "campanhas", "relatórios", "entregas"] },
  { id: "operador", label: "Operador", modules: ["pedidos", "produtos", "clientes", "atendimento"] },
  { id: "motoboy", label: "Motoboy", modules: ["entregas atribuídas", "rastreio"] },
];
export const canAccess = (role: Role, module: string) =>
  ROLES.find((entry) => entry.id === role)?.modules.some((item) => item === "tudo" || item === module) ?? false;

export const ORDER_STAGES = [
  ["pendente", "Novo"], ["confirmado", "Confirmado"], ["em_preparacao", "Preparando"],
  ["enviado", "Saiu para entrega"], ["concluido", "Entregue"], ["cancelado", "Cancelado"],
] as const;

export const FUNNEL_STAGES = ["Novo contato", "Conversando", "Orçamento", "Pedido feito", "Recompra"] as const;
export const ORIGINS = ["Loja online", "WhatsApp", "Anúncio", "Campanha", "Balcão", "Indicação", "Vitrine"] as const;

export function couponDiscountCents(subtotalCents: number, percent: number, maxCents = 0) {
  const raw = Math.round(subtotalCents * Math.min(100, Math.max(0, percent)) / 100);
  return maxCents > 0 ? Math.min(raw, maxCents) : raw;
}

export function loyaltyPoints(totalCents: number, centsPerPoint = 1000) {
  return Math.floor(Math.max(0, totalCents) / Math.max(1, centsPerPoint));
}

export function simulateMargin(input: {
  priceCents: number; costCents: number; feePercent: number; taxPercent: number;
  deliveryFeeCents: number; volume: number;
}) {
  const fees = Math.round(input.priceCents * (input.feePercent + input.taxPercent) / 100);
  const unitProfit = input.priceCents - input.costCents - fees - input.deliveryFeeCents;
  return {
    feesCents: fees,
    unitProfitCents: unitProfit,
    marginPercent: input.priceCents > 0 ? (unitProfit / input.priceCents) * 100 : 0,
    monthlyProfitCents: unitProfit * Math.max(0, input.volume),
    suggestedPriceCents: (targetMarginPercent: number) => {
      const denominator = 1 - (input.feePercent + input.taxPercent + targetMarginPercent) / 100;
      return denominator > 0 ? Math.ceil((input.costCents + input.deliveryFeeCents) / denominator) : 0;
    },
  };
}

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (value: number) => value * Math.PI / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function etaMinutes(distanceKm: number, averageSpeedKmh = 24) {
  return Math.max(1, Math.round(distanceKm / Math.max(1, averageSpeedKmh) * 60));
}

export type Recommendation = { title: string; detail: string; severity: "alta" | "media" | "baixa" };
export function recommendations(input: {
  lowStock: { name: string; stock: number; minStock: number }[];
  noCostCount: number;
  pendingOrders: number;
  repeatCustomers: number;
  totalCustomers: number;
}): Recommendation[] {
  const list: Recommendation[] = [];
  if (input.pendingOrders > 0) list.push({ title: `${input.pendingOrders} pedido(s) aguardando confirmação`, detail: "Confirmar rápido reduz cancelamento e melhora a fila de entrega.", severity: "alta" });
  for (const product of input.lowStock.slice(0, 3)) list.push({ title: `Repor ${product.name}`, detail: `Estoque ${product.stock}, mínimo ${product.minStock}. Já está na lista de compras.`, severity: product.stock === 0 ? "alta" : "media" });
  if (input.noCostCount > 0) list.push({ title: `${input.noCostCount} produto(s) sem custo cadastrado`, detail: "Sem custo, margem e simulador ficam incompletos. Cadastre o custo para o lucro ser real.", severity: "media" });
  if (input.totalCustomers > 0 && input.repeatCustomers / input.totalCustomers < 0.3) list.push({ title: "Recompra baixa na base", detail: "Campanha de retorno com cupom e opt-in pode trazer cliente antigo de volta.", severity: "baixa" });
  if (!list.length) list.push({ title: "Operação sem alerta crítico", detail: "Nenhuma regra disparou nesta leitura dos dados reais.", severity: "baixa" });
  return list;
}

export function integrationStatus(env: Record<string, string | undefined>) {
  const has = (...names: string[]) => names.every((name) => Boolean(env[name]?.trim()));
  return [
    { id: "mercado-pago", label: "Mercado Pago / pagamento online confirmado", connected: has("MERCADO_PAGO_ACCESS_TOKEN"), missing: ["MERCADO_PAGO_ACCESS_TOKEN"] },
    { id: "whatsapp-oficial", label: "WhatsApp oficial (API da Meta)", connected: has("WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"), missing: ["WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"] },
    { id: "api-webhooks", label: "API pública + webhooks assinados", connected: has("PLATFORM_API_SECRET"), missing: ["PLATFORM_API_SECRET"] },
    { id: "correios", label: "Correios oficial", connected: has("CORREIOS_CODIGO_ACESSO"), missing: ["contrato Correios + CORREIOS_CODIGO_ACESSO"] },
    { id: "nota-fiscal", label: "Nota fiscal (emissor parceiro)", connected: has("NF_PROVIDER_TOKEN"), missing: ["NF_PROVIDER_TOKEN"] },
  ].map((item) => ({ ...item, missing: item.connected ? [] : item.missing }));
}
