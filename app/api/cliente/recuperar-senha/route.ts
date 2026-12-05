import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  hashCustomerCpf,
  hashRecoveryKey,
  isSameCustomerOrigin,
  normalizeCpf,
  safeHashEqual,
} from "@/lib/customer-auth";
import { createSupabaseAdminClient, createSupabasePublicClient } from "@/lib/supabase-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const responseHeaders = { "Cache-Control": "no-store" };
const recoveryResponse = {
  mensagem: "Se os dados corresponderem a uma conta, enviaremos um link de recuperação para o e-mail informado.",
};
const requestWindowMs = 15 * 60 * 1000;
const ipWindowMs = 60 * 60 * 1000;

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

  let body: { action?: unknown; email?: unknown; cpf?: unknown; accessToken?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ erro: "Envie os dados em JSON válido." }, 400);
  }

  if (body.action === "request") {
    if (!emailIsValid(body.email)) {
      return json({ erro: "Informe um e-mail válido." }, 400);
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
          select: { id: true, cpfHash: true, authUserId: true },
        }) : null;
        const identityMatches = Boolean(
          customer?.cpfHash && cpf && safeHashEqual(customer.cpfHash, hashCustomerCpf(cpf)),
        );
        const reset = await transaction.customerRecoveryRequest.create({
          data: {
            customerId: identityMatches ? customer?.id : null,
            emailHash,
            ipHash,
            expiresAt: new Date(now.getTime() + 15 * 60 * 1000),
          },
          select: { id: true },
        });
        return {
          limited: false as const,
          requestId: reset.id,
          customer: identityMatches ? customer : null,
        };
      });

      if (recovery.limited) return json(recoveryResponse, 202);
      if (recovery.customer) {
        try {
          const admin = createSupabaseAdminClient();
          let authUserId = recovery.customer.authUserId;
          if (!authUserId) {
            const { data, error: createError } = await admin.auth.admin.createUser({
              email,
              password: randomBytes(48).toString("base64url"),
              email_confirm: true,
            });
            if (createError || !data.user) throw createError ?? new Error("Supabase não retornou o usuário criado.");
            authUserId = data.user.id;

            const linked = await prisma.customer.updateMany({
              where: { id: recovery.customer.id, authUserId: null },
              data: { authUserId, passwordHash: null },
            });
            if (linked.count !== 1) {
              const { error: deleteError } = await admin.auth.admin.deleteUser(authUserId);
              if (deleteError) console.error("Falha ao remover usuário Supabase duplicado da recuperação:", deleteError);
              const latestCustomer = await prisma.customer.findUnique({
                where: { id: recovery.customer.id },
                select: { authUserId: true },
              });
              authUserId = latestCustomer?.authUserId ?? null;
            }
          }

          if (!authUserId) throw new Error("Não foi possível vincular o usuário do cliente ao Supabase.");
          const { error: recoveryError } = await createSupabasePublicClient().auth.resetPasswordForEmail(email, {
            redirectTo: new URL("/cliente/recuperar-senha", request.url).toString(),
          });
          if (recoveryError) throw recoveryError;
        } catch (mailError) {
          await prisma.customerRecoveryRequest.update({
            where: { id: recovery.requestId },
            data: { consumedAt: new Date() },
          });
          console.error("Falha ao iniciar a recuperação pelo Supabase Auth:", mailError);
        }
      }
      return json(recoveryResponse, 202);
    } catch (error) {
      console.error("Falha ao iniciar a recuperação da conta:", error);
      return json({ erro: "Não foi possível iniciar a recuperação agora." }, 503);
    }
  }

  if (body.action === "complete") {
    if (typeof body.accessToken !== "string" || body.accessToken.length > 8192) {
      return json({ erro: "O link de recuperação é inválido ou expirou." }, 400);
    }
    try {
      const { data, error: verifyError } = await createSupabasePublicClient().auth.getUser(body.accessToken);
      const authUser = data.user;
      if (verifyError || !authUser?.email) return json({ erro: "O link de recuperação é inválido ou expirou." }, 400);
      const customer = await prisma.customer.findUnique({
        where: { email: authUser.email.toLowerCase() },
        select: { id: true, authUserId: true },
      });
      if (!customer || customer.authUserId !== authUser.id) {
        return json({ erro: "O link de recuperação é inválido ou expirou." }, 400);
      }
      await prisma.customer.update({
        where: { id: customer.id },
        data: { sessionVersion: { increment: 1 } },
      });
      return json({ mensagem: "Senha redefinida. Entre com sua nova senha." });
    } catch (error) {
      console.error("Falha ao concluir a recuperação do cliente:", error);
      return json({ erro: "Não foi possível redefinir a senha agora." }, 503);
    }
  }

  return json({ erro: "Ação de recuperação inválida." }, 400);
}
