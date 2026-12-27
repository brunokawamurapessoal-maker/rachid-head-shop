import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isSupabaseAuthConfigured } from "@/lib/supabase-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const supabaseAuth = isSupabaseAuthConfigured() ? "configured" : "not_configured";
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok", database: "connected", supabaseAuth });
  } catch (error) {
    console.error("Health check do banco falhou:", error);
    return NextResponse.json(
      { status: "error", database: "unavailable", supabaseAuth },
      { status: 503 },
    );
  }
}
