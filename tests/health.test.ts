import assert from "node:assert/strict";
import test from "node:test";
import { fetchSupabaseUsage, formatBytes, formatPercent, percentOf } from "../lib/health";

test("formatBytes formata tamanhos reais sem inventar", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(1536), "1,50 KB");
  assert.equal(formatBytes(500 * 1024 * 1024), "500 MB");
  assert.equal(formatBytes(null), "—");
});

test("percentOf limita entre 0 e 100", () => {
  assert.equal(percentOf(250, 500), 50);
  assert.equal(percentOf(900, 500), 100);
  assert.equal(percentOf(10, 0), null);
  assert.equal(formatPercent(0.5), "0,50%");
});

test("uso do Supabase sem configuração volta honesto", async () => {
  const usage = await fetchSupabaseUsage({});
  assert.deepEqual(usage, {
    status: "not_configured",
    missing: ["RACHID_USAGE_TOKEN", "RACHID_SUPABASE_ORG_ID"],
  });
});

test("uso do Supabase devolve o erro real da API", async () => {
  const fakeFetch = async () =>
    new Response(JSON.stringify({ message: "This endpoint is not available yet" }), { status: 403 });
  const usage = await fetchSupabaseUsage(
    { RACHID_USAGE_TOKEN: "token-de-teste", RACHID_SUPABASE_ORG_ID: "org-teste" },
    fakeFetch as typeof fetch,
  );
  assert.deepEqual(usage, {
    status: "error",
    httpStatus: 403,
    message: "This endpoint is not available yet",
  });
});
