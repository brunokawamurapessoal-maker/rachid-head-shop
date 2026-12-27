// Health do admin: formatação e leitura honesta do uso do Supabase.
// Nenhum número é inventado: sem token/organização configurados no servidor,
// o uso oficial volta como "não configurado" e a tela mostra o passo que falta.

export const FREE_DATABASE_LIMIT_BYTES = 500 * 1024 * 1024; // 500 MB do plano Free

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const formatted = value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2);
  return `${formatted.replace(".", ",")} ${units[unit]}`;
}

export function percentOf(part: number | null | undefined, total: number | null | undefined): number | null {
  if (!part || !total || !Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return null;
  return Math.min(100, Math.max(0, (part / total) * 100));
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${value.toFixed(value < 1 ? 2 : 1).replace(".", ",")}%`;
}

export type SupabaseUsage =
  | { status: "not_configured"; missing: string[] }
  | { status: "error"; httpStatus: number | null; message: string }
  | { status: "ok"; meters: { name: string; value: number; unit: string | null }[] };

type Env = Record<string, string | undefined>;

export function supabaseUsageConfig(env: Env) {
  const token = env.RACHID_USAGE_TOKEN?.trim() || "";
  const organizationId = env.RACHID_SUPABASE_ORG_ID?.trim() || "";
  const missing: string[] = [];
  if (!token) missing.push("RACHID_USAGE_TOKEN");
  if (!organizationId) missing.push("RACHID_SUPABASE_ORG_ID");
  return { token, organizationId, missing };
}

function extractMeters(payload: unknown): { name: string; value: number; unit: string | null }[] {
  const meters: { name: string; value: number; unit: string | null }[] = [];
  const visit = (node: unknown, path: string) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach((item, index) => visit(item, `${path}[${index}]`));
      return;
    }
    const record = node as Record<string, unknown>;
    const name =
      typeof record.meter === "string" ? record.meter :
      typeof record.name === "string" ? record.name :
      typeof record.metric === "string" ? record.metric : null;
    const value =
      typeof record.value === "number" ? record.value :
      typeof record.usage === "number" ? record.usage :
      typeof record.total === "number" ? record.total : null;
    if (name && value !== null && Number.isFinite(value)) {
      meters.push({ name, value, unit: typeof record.unit === "string" ? record.unit : null });
      return;
    }
    for (const [key, child] of Object.entries(record)) visit(child, path ? `${path}.${key}` : key);
  };
  visit(payload, "");
  return meters;
}

/**
 * Consulta a API oficial de uso do Supabase (organização) no servidor.
 * O token nunca sai do servidor. Em falha, devolve o erro real (status e
 * mensagem do Supabase), sem mascarar com número antigo ou estimado.
 */
export async function fetchSupabaseUsage(
  env: Env,
  fetchImpl: typeof fetch = fetch,
): Promise<SupabaseUsage> {
  const { token, organizationId, missing } = supabaseUsageConfig(env);
  if (missing.length) return { status: "not_configured", missing };

  const meters = ["egress", "database_size", "storage_size", "monthly_active_users"];
  const found: { name: string; value: number; unit: string | null }[] = [];
  let firstError: { httpStatus: number | null; message: string } | null = null;

  for (const meter of meters) {
    try {
      const response = await fetchImpl(
        `https://api.supabase.com/v2/organizations/${encodeURIComponent(organizationId)}/usage/meters/${meter}`,
        {
          headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        },
      );
      const text = await response.text();
      let payload: unknown = null;
      try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }
      if (!response.ok) {
        const message =
          payload && typeof payload === "object" && "message" in payload &&
          typeof (payload as { message: unknown }).message === "string"
            ? (payload as { message: string }).message
            : text.slice(0, 200) || response.statusText;
        firstError ??= { httpStatus: response.status, message };
        continue;
      }
      const extracted = extractMeters(payload);
      if (extracted.length) found.push(...extracted);
      else if (payload && typeof payload === "object") {
        const record = payload as Record<string, unknown>;
        const value = typeof record.value === "number" ? record.value : null;
        if (value !== null) found.push({ name: meter, value, unit: typeof record.unit === "string" ? record.unit : null });
      }
    } catch (error) {
      firstError ??= {
        httpStatus: null,
        message: error instanceof Error ? error.message : "Falha de rede ao consultar o Supabase.",
      };
    }
  }

  if (found.length) return { status: "ok", meters: found };
  return {
    status: "error",
    httpStatus: firstError?.httpStatus ?? null,
    message: firstError?.message ?? "A API de uso do Supabase não devolveu medidores.",
  };
}
