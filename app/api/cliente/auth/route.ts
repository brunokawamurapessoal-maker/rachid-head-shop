import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  createCustomerSession,
  CUSTOMER_SESSION_COOKIE,
  CUSTOMER_SESSION_MAX_AGE,
  getCustomerIdFromSession,
  hashCustomerCpf,
  isSameCustomerOrigin,
  normalizeCpf,
  verifyCustomerPassword,
} from "@/lib/customer-auth";
import { createSupabaseAdminClient, createSupabasePublicClient } from "@/lib/supabase-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function findSupabaseAuthUserByEmail(
  supabaseAdmin: ReturnType<typeof createSupabaseAdminClient>,
  email: string,
) {
  const perPage = 1000;
  let page = 1;

  while (true) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage });
    if (error) throw error;

    const user = data.users.find((candidate) => candidate.email?.toLowerCase() === email);
    if (user) return user;
    if (page >= data.lastPage) return null;
    page++;
  }
}

export async function GET(request: NextRequest) {
  const customerId = await getCustomerIdFromSession(request);
  if (!customerId) return NextResponse.json({ authenticated: false }, { headers: { "Cache-Control": "no-store" } });

  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { id: true, name: true, email: true, phone: true },
  });
  if (!customer) return NextResponse.json({ authenticated: false }, { headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ authenticated: true, customer }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  if (!isSameCustomerOrigin(request)) {
    return NextResponse.json({ erro: "Origem da solicitação inválida." }, { status: 403 });
  }
  if (!process.env.CUSTOMER_SESSION_SECRET || process.env.CUSTOMER_SESSION_SECRET.length < 32) {
    return NextResponse.json({ erro: "A área do cliente ainda não está configurada." }, { status: 503 });
  }

  let body: { action?: unknown; name?: unknown; email?: unknown; phone?: unknown; cpf?: unknown; password?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ erro: "Envie os dados em JSON válido." }, { status: 400 });
  }

  if (typeof body.action !== "string" || (body.action !== "register" && body.action !== "login")) {
    return NextResponse.json({ erro: "Selecione entrar ou criar conta." }, { status: 400 });
  }
  if (typeof body.email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email) || body.email.length > 254) {
    return NextResponse.json({ erro: "Informe um e-mail válido." }, { status: 400 });
  }
  if (typeof body.password !== "string" || body.password.length < 12 || body.password.length > 256) {
    return NextResponse.json({ erro: "A senha deve ter entre 12 e 256 caracteres." }, { status: 400 });
  }

  const email = body.email.trim().toLowerCase();
  try {
    const supabaseAdmin = createSupabaseAdminClient();
    let customer;
    if (body.action === "register") {
      if (typeof body.name !== "string" || body.name.trim().length < 2 || body.name.length > 120) {
        return NextResponse.json({ erro: "Informe seu nome completo." }, { status: 400 });
      }
      if (typeof body.phone !== "string" || body.phone.replace(/\D/g, "").length < 10 || body.phone.length > 30) {
        return NextResponse.json({ erro: "Informe um telefone com DDD." }, { status: 400 });
      }
      const cpf = normalizeCpf(body.cpf);
      if (!cpf) {
        return NextResponse.json({ erro: "Informe um CPF válido." }, { status: 400 });
      }
      const { data: authUser, error: createAuthError } = await supabaseAdmin.auth.admin.createUser({
        email,
        password: body.password,
        email_confirm: true,
      });
      if (createAuthError || !authUser.user) {
        if (createAuthError) console.error("Falha ao criar usuário no Supabase Auth:", createAuthError);
        return NextResponse.json({ erro: "Não foi possível criar a conta com esses dados. Confira as informações ou faça login." }, { status: 409 });
      }

      try {
        customer = await prisma.customer.create({
          data: {
            name: body.name.trim(),
            email,
            phone: body.phone.trim(),
            authUserId: authUser.user.id,
            passwordHash: null,
            cpfHash: hashCustomerCpf(cpf),
          },
          select: { id: true, name: true, email: true, phone: true, sessionVersion: true },
        });
      } catch (createCustomerError) {
        const { error: deleteAuthError } = await supabaseAdmin.auth.admin.deleteUser(authUser.user.id);
        if (deleteAuthError) console.error("Falha ao limpar usuário Supabase após erro no cadastro Prisma:", deleteAuthError);
        throw createCustomerError;
      }
    } else {
      const { data: signIn } = await createSupabasePublicClient().auth.signInWithPassword({
        email,
        password: body.password,
      });
      let existing = await prisma.customer.findUnique({ where: { email } });
      if (signIn.user) {
        if (!existing) {
          console.error("Usuário do Supabase Auth sem cadastro correspondente no Prisma:", signIn.user.id);
          return NextResponse.json({ erro: "Não foi possível acessar a conta agora." }, { status: 503 });
        }
        if (existing.authUserId && existing.authUserId !== signIn.user.id) {
          console.error("Vínculo Supabase divergente para cliente:", existing.id);
          return NextResponse.json({ erro: "Não foi possível acessar a conta agora." }, { status: 503 });
        }
        if (!existing.authUserId) {
          existing = await prisma.customer.update({
            where: { id: existing.id },
            data: { authUserId: signIn.user.id, passwordHash: null },
          });
        }
      } else {
        if (!existing || existing.authUserId || !existing.passwordHash ||
          !(await verifyCustomerPassword(body.password, existing.passwordHash))) {
          return NextResponse.json({ erro: "E-mail ou senha incorretos." }, { status: 401 });
        }

        let migratedAuthUserId: string;
        try {
          const { data: migratedUser, error: migrationError } = await supabaseAdmin.auth.admin.createUser({
            email,
            password: body.password,
            email_confirm: true,
          });
          if (migrationError?.code === "email_exists") {
            const existingAuthUser = await findSupabaseAuthUserByEmail(supabaseAdmin, email);
            if (!existingAuthUser) throw migrationError;

            const { data: updatedUser, error: updateError } = await supabaseAdmin.auth.admin.updateUserById(
              existingAuthUser.id,
              { password: body.password, email_confirm: true },
            );
            if (updateError || !updatedUser.user) {
              throw updateError ?? new Error("Supabase não retornou o usuário atualizado.");
            }
            migratedAuthUserId = updatedUser.user.id;
          } else {
            if (migrationError || !migratedUser.user) {
              throw migrationError ?? new Error("Supabase não retornou o usuário criado.");
            }
            migratedAuthUserId = migratedUser.user.id;
          }
        } catch (migrationError) {
          console.error("Falha ao migrar conta legada para Supabase Auth:", migrationError);
          return NextResponse.json({ erro: "Não foi possível migrar sua conta agora. Tente novamente." }, { status: 503 });
        }

        existing = await prisma.customer.update({
          where: { id: existing.id },
          data: { authUserId: migratedAuthUserId, passwordHash: null },
        });
      }
      customer = {
        id: existing.id,
        name: existing.name,
        email: existing.email,
        phone: existing.phone,
        sessionVersion: existing.sessionVersion,
      };
    }

    const response = NextResponse.json({
      authenticated: true,
      customer: { id: customer.id, name: customer.name, email: customer.email, phone: customer.phone },
    }, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set(CUSTOMER_SESSION_COOKIE, createCustomerSession(customer.id, customer.sessionVersion), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: CUSTOMER_SESSION_MAX_AGE,
    });
    return response;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      return NextResponse.json({ erro: "Não foi possível criar a conta com esses dados. Confira as informações ou faça login." }, { status: 409 });
    }
    console.error("Falha na autenticação do cliente:", error);
    return NextResponse.json({ erro: "Não foi possível acessar a conta agora." }, { status: 503 });
  }
}

export async function DELETE(request: NextRequest) {
  if (!isSameCustomerOrigin(request)) {
    return NextResponse.json({ erro: "Origem da solicitação inválida." }, { status: 403 });
  }
  const response = NextResponse.json({ authenticated: false });
  response.cookies.set(CUSTOMER_SESSION_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}
