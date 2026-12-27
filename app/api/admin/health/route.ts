import { NextRequest, NextResponse } from "next/server";
import { isValidAdminSession } from "@/lib/admin-auth";
import { fetchSupabaseUsage } from "@/lib/health";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type DatabaseRow = {
  database_name: string;
  database_size_bytes: bigint;
  server_started_at: Date;
  max_connections: number;
  connections_total: bigint;
  connections_active: bigint;
  connections_idle: bigint;
  cache_hit_ratio: number | null;
  transactions_committed: bigint;
  transactions_rolled_back: bigint;
  stats_reset_at: Date | null;
};

type TableRow = {
  table_name: string;
  total_bytes: bigint;
  table_bytes: bigint;
  index_bytes: bigint;
  estimated_rows: bigint;
};

const toNumber = (value: bigint | number | null | undefined) =>
  value === null || value === undefined ? null : Number(value);

export async function GET(request: NextRequest) {
  if (!isValidAdminSession(request)) {
    return NextResponse.json({ erro: "Faça login para acessar esta área." }, { status: 401 });
  }

  const startedAt = Date.now();
  try {
    const [databaseRows, tableRows, categories, products, orders, customers, deliveryZones, usage] =
      await Promise.all([
        prisma.$queryRaw<DatabaseRow[]>`
          SELECT
            current_database() AS database_name,
            pg_database_size(current_database()) AS database_size_bytes,
            pg_postmaster_start_time() AS server_started_at,
            current_setting('max_connections')::int AS max_connections,
            (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()) AS connections_total,
            (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'active') AS connections_active,
            (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'idle') AS connections_idle,
            (SELECT CASE WHEN (blks_hit + blks_read) > 0
               THEN blks_hit::double precision / (blks_hit + blks_read) * 100 END
             FROM pg_stat_database WHERE datname = current_database()) AS cache_hit_ratio,
            (SELECT xact_commit FROM pg_stat_database WHERE datname = current_database()) AS transactions_committed,
            (SELECT xact_rollback FROM pg_stat_database WHERE datname = current_database()) AS transactions_rolled_back,
            (SELECT stats_reset FROM pg_stat_database WHERE datname = current_database()) AS stats_reset_at
        `,
        prisma.$queryRaw<TableRow[]>`
          SELECT
            relname AS table_name,
            pg_total_relation_size(relid) AS total_bytes,
            pg_relation_size(relid) AS table_bytes,
            pg_indexes_size(relid) AS index_bytes,
            n_live_tup AS estimated_rows
          FROM pg_stat_user_tables
          WHERE schemaname = 'public'
          ORDER BY pg_total_relation_size(relid) DESC
          LIMIT 12
        `,
        prisma.category.count(),
        prisma.product.count(),
        prisma.order.count(),
        prisma.customer.count(),
        prisma.deliveryZone.count(),
        fetchSupabaseUsage(process.env),
      ]);

    const database = databaseRows[0];
    if (!database) throw new Error("O banco não devolveu a leitura de saúde.");

    return NextResponse.json({
      capturedAt: new Date().toISOString(),
      latencyMs: Date.now() - startedAt,
      database: {
        status: "connected",
        name: database.database_name,
        sizeBytes: toNumber(database.database_size_bytes),
        serverStartedAt: database.server_started_at?.toISOString() ?? null,
        maxConnections: database.max_connections,
        connections: {
          total: toNumber(database.connections_total),
          active: toNumber(database.connections_active),
          idle: toNumber(database.connections_idle),
        },
        cacheHitPercent: database.cache_hit_ratio,
        transactionsCommitted: toNumber(database.transactions_committed),
        transactionsRolledBack: toNumber(database.transactions_rolled_back),
        statsResetAt: database.stats_reset_at?.toISOString() ?? null,
      },
      records: { categories, products, orders, customers, deliveryZones },
      tables: tableRows.map((table: TableRow) => ({
        name: table.table_name,
        totalBytes: toNumber(table.total_bytes),
        tableBytes: toNumber(table.table_bytes),
        indexBytes: toNumber(table.index_bytes),
        estimatedRows: toNumber(table.estimated_rows),
      })),
      supabaseUsage: usage,
    });
  } catch (error) {
    console.error("Health do admin falhou:", error);
    return NextResponse.json(
      {
        erro: "Não foi possível ler a saúde do banco agora.",
        detail: error instanceof Error ? error.message : "Erro desconhecido ao consultar o banco.",
        capturedAt: new Date().toISOString(),
      },
      { status: 503 },
    );
  }
}
