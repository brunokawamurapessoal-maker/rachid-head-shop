import { NextRequest, NextResponse } from "next/server";
import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_MAX_AGE,
  createAdminSession,
  isAdminConfigured,
  isSameOriginRequest,
  isValidAdminSession,
  verifyAdminPassword,
} from "@/lib/admin-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Trava de tentativas do login admin (correção 3.2 de 29/12/2026):
// 10 senhas erradas em 15 minutos bloqueiam novas tentativas do mesmo
// endereço por 15 minutos. A contagem vive na memória da instância —
// é uma camada a mais contra força bruta, não substitui senha forte
// nem uma regra de firewall na hospedagem. Acerto limpa a contagem.
const MAX_FAILED_ATTEMPTS = 10;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const failedAttempts = new Map<string, { count: number; firstAt: number }>();

function attemptKey(request: NextRequest) {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = request.headers.get("x-real-ip") || forwarded?.split(",")[0]?.trim();
  return ip || "sem-ip";
}

function isBlocked(key: string) {
  const entry = failedAttempts.get(key);
  if (!entry) return false;
  if (Date.now() - entry.firstAt > ATTEMPT_WINDOW_MS) {
    failedAttempts.delete(key);
    return false;
  }
  return entry.count >= MAX_FAILED_ATTEMPTS;
}

function registerFailure(key: string) {
  const now = Date.now();
  const entry = failedAttempts.get(key);
  if (!entry || now - entry.firstAt > ATTEMPT_WINDOW_MS) {
    failedAttempts.set(key, { count: 1, firstAt: now });
  } else {
    entry.count += 1;
  }
  // Registro sem dado sensível: só o evento e o total na janela.
  console.warn(
    `[admin-auth] tentativa de login recusada (${failedAttempts.get(key)?.count}/${MAX_FAILED_ATTEMPTS} na janela)`,
  );
}

export async function GET(request: NextRequest) {
  return NextResponse.json({
    configured: isAdminConfigured(),
    authenticated: isValidAdminSession(request),
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ erro: "Origem da solicitação inválida." }, { status: 403 });
  }
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { erro: "Configure ADMIN_PASSWORD e ADMIN_SESSION_SECRET no ambiente do servidor." },
      { status: 503 },
    );
  }

  const key = attemptKey(request);
  if (isBlocked(key)) {
    return NextResponse.json(
      { erro: "Muitas tentativas. Aguarde alguns minutos e tente de novo." },
      { status: 429, headers: { "Retry-After": "900", "Cache-Control": "no-store" } },
    );
  }

  let body: { password?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ erro: "Envie a senha em JSON válido." }, { status: 400 });
  }

  if (typeof body.password !== "string" || body.password.length > 256 || !verifyAdminPassword(body.password)) {
    registerFailure(key);
    return NextResponse.json({ erro: "Senha incorreta." }, { status: 401 });
  }
  failedAttempts.delete(key);

  const response = NextResponse.json({ authenticated: true });
  response.cookies.set(ADMIN_SESSION_COOKIE, createAdminSession(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: ADMIN_SESSION_MAX_AGE,
  });
  return response;
}

export async function DELETE(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ erro: "Origem da solicitação inválida." }, { status: 403 });
  }
  const response = NextResponse.json({ authenticated: false });
  response.cookies.set(ADMIN_SESSION_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  return response;
}
