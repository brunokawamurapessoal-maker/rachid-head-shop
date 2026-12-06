import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isCustomerRecoveryEmailConfigured, sendCustomerPasswordRecoveryEmail } from "@/lib/customer-mail";
import {
  hashCustomerCpf,
  hashRecoveryKey,
  isSameCustomerOrigin,
  normalizeCpf,
  safeHashEqual,
} from "@/lib/customer-auth";
import { createSupabaseAdminClient, findSupabaseAuthUserByEmail } from "@/lib/supabase-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const responseHeaders = { "Cache-Control": "no-store" };
const recoveryResponse = {
  mensagem: "Se os dados corresponderem a uma conta, enviaremos um link de recuperação para o e-mail informado.",
};
const requestWindowMs = 15 * 60 * 1000;
const ipWindowMs = 60 * 60 * 1000;
const tokenLifetimeMs = 15 * 60 * 1000;

function emailIsValid(value: unknown): value is string {
  return typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function requestIp(request: NextRequest) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return request.headers.get("x-real-ip")?.trim() || forwarded || "unknown";
}

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: responseHeaders });
}

export async function POST(request: NextRequest) {
  if (!isSameCustomerOrigin(request)) {
    return json({ erro: "Origem da solicitação inválida." }, 403);
  }
  if (!process.env.CUSTOMER_SESSION_SECRET || process.env.CUSTOMER_SESSION_SECRET.length < 32) {
    return json({ erro: "A recuperação de conta ainda não está configurada." }, 503);
  }

  let body: { action?: unknown; email?: unknown; cpf?: unknown; token?: unknown; password?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ erro: "Envie os dados em JSON válido." }, 400);
  }

  if (body.action === "request") {
    if (!emailIsValid(body.email)) {
      return json({ erro: "Informe um e-mail válido." }, 400);
    }
    if (!isCustomerRecoveryEmailConfigured()) {
      return json({ erro: "A recuperação de conta ainda não está configurada. Verifique as variáveis SMTP no servidor." }, 503);
    }
    try {
      const email = body.email.trim().toLowerCase();
      const emailHash = hashRecoveryKey("email", email);
      const ipHash = hashRecoveryKey("ip", requestIp(request));
      const now = new Date();
      const cpf = normalizeCpf(body.cpf);
      const recovery = await prisma.$transaction(async (transaction) => {
        await transaction.customerRecoveryRequest.deleteMany({
          where: { createdAt: { lt: new Date(now.getTime() - 24 * 60 * 60 * 1000) } },
        });
        const [emailRequests, ipRequests] = await Promise.all([
          transaction.customerRecoveryRequest.count({
            where: { emailHash, createdAt: { gte: new Date(now.getTime() - requestWindowMs) } },
          }),
          transaction.customerRecoveryRequest.count({
            where: { ipHash, createdAt: { gte: new Date(now.getTime() - ipWindowMs) } },
          }),
        ]);
        if (emailRequests >= 3 || ipRequests >= 10) return { limited: true as const };

        const customer = cpf ? await transaction.customer.findUnique({
          where: { email },
          select: { id: true, cpfHash: true },
        }) : null;
        const identityMatches = Boolean(
          customer?.cpfHash && cpf && safeHashEqual(customer.cpfHash, hashCustomerCpf(cpf)),
        );
        const matchedCustomer = identityMatches ? customer : null;
        const token = matchedCustomer ? randomBytes(32).toString("base64url") : null;
        if (matchedCustomer) {
          await transaction.customerRecoveryRequest.updateMany({
            where: { customerId: matchedCustomer.id, consumedAt: null, expiresAt: { gt: now } },
            data: { consumedAt: now },
          });
        }
        const reset = await transaction.customerRecoveryRequest.create({
          data: {
            customerId: matchedCustomer?.id ?? null,
            emailHash,
            ipHash,
            tokenHash: token ? hashRecoveryKey("token", token) : null,
            expiresAt: new Date(now.getTime() + tokenLifetimeMs),
          },
          select: { id: true },
        });
        return {
          limited: false as const,
          requestId: reset.id,
          customer: matchedCustomer ? { ...matchedCustomer, token } : null,
        };
      });

      if (recovery.limited) return json(recoveryResponse, 202);
      if (recovery.customer?.token) {
        try {
          const recoveryUrl = new URL("/cliente/recuperar-senha", request.url);
          recoveryUrl.hash = new URLSearchParams({ token: recovery.customer.token }).toString();
          await sendCustomerPasswordRecoveryEmail(email, recoveryUrl.toString());
        } catch (mailError) {
          await prisma.customerRecoveryRequest.updateMany({
            where: { id: recovery.requestId, consumedAt: null },
            data: { consumedAt: new Date() },
          });
          const error = mailError && typeof mailError === "object" ? mailError as { code?: unknown; responseCode?: unknown } : {};
          console.error("Falha ao enviar e-mail de recuperação do cliente:", {
            code: typeof error.code === "string" ? error.code : undefined,
            responseCode: typeof error.responseCode === "number" ? error.responseCode : undefined,
          });
        }
      }
      return json(recoveryResponse, 202);
    } catch (error) {
      console.error("Falha ao iniciar a recuperação da conta:", error);
      return json({ erro: "Não foi possível iniciar a recuperação agora." }, 503);
    }
  }

  if (body.action === "complete") {
    if (typeof body.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(body.token)) {
      return json({ erro: "O link de recuperação é inválido ou expirou." }, 400);
    }
    if (typeof body.password !== "string" || body.password.length < 12 || body.password.length > 256) {
      return json({ erro: "A senha deve ter entre 12 e 256 caracteres." }, 400);
    }
    try {
      const now = new Date();
      const tokenHash = hashRecoveryKey("token", body.token);
      const claimed = await prisma.$transaction(async (transaction) => {
        const recovery = await transaction.customerRecoveryRequest.findFirst({
          where: { tokenHash, consumedAt: null, expiresAt: { gt: now }, customerId: { not: null } },
          select: { id: true, customerId: true },
        });
        if (!recovery?.customerId) return null;

        const consumed = await transaction.customerRecoveryRequest.updateMany({
          where: { id: recovery.id, tokenHash, consumedAt: null, expiresAt: { gt: now } },
          data: { consumedAt: now, attempts: { increment: 1 } },
        });
        if (consumed.count !== 1) return null;

        const customer = await transaction.customer.update({
          where: { id: recovery.customerId },
          data: { sessionVersion: { increment: 1 } },
          select: { id: true, email: true, authUserId: true },
        });
        return customer;
      });

      if (!claimed) return json({ erro: "O link de recuperação é inválido ou expirou." }, 400);

      const admin = createSupabaseAdminClient();
      let authUserId = claimed.authUserId;
      if (authUserId) {
        const { data, error } = await admin.auth.admin.updateUserById(authUserId, { password: body.password });
        if (error || !data.user) throw error ?? new Error("Supabase não retornou o usuário atualizado.");
      } else {
        const { data, error } = await admin.auth.admin.createUser({
          email: claimed.email,
          password: body.password,
          email_confirm: true,
        });
        if (error?.code === "email_exists") {
          const existingUser = await findSupabaseAuthUserByEmail(admin, claimed.email);
          if (!existingUser) throw error;
          const { data: updated, error: updateError } = await admin.auth.admin.updateUserById(
            existingUser.id,
            { password: body.password, email_confirm: true },
          );
          if (updateError || !updated.user) throw updateError ?? new Error("Supabase não retornou o usuário atualizado.");
          authUserId = updated.user.id;
        } else {
          if (error || !data.user) throw error ?? new Error("Supabase não retornou o usuário criado.");
          authUserId = data.user.id;
        }
        const linked = await prisma.customer.updateMany({
          where: { id: claimed.id, authUserId: null },
          data: { authUserId, passwordHash: null },
        });
        if (linked.count !== 1) {
          const current = await prisma.customer.findUnique({
            where: { id: claimed.id },
            select: { authUserId: true },
          });
          if (current?.authUserId !== authUserId) {
            throw new Error("Não foi possível vincular a conta recuperada ao Supabase.");
          }
        }
      }

      return json({ mensagem: "Senha redefinida. Entre com sua nova senha." });
    } catch (error) {
      console.error("Falha ao concluir a recuperação do cliente:", error);
      return json({ erro: "Não foi possível redefinir a senha agora." }, 503);
    }
  }

  return json({ erro: "Ação de recuperação inválida." }, 400);
}
