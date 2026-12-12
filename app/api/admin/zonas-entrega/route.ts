import { NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest, isValidAdminSession } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { bairroJaCadastrado, chaveBairro, normalizarBairro } from "@/lib/zonas-entrega";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Entregas por bairro: o admin cadastra só bairro + valor. O cliente digita
 * o CEP, o sistema identifica o bairro e busca o valor atribuído a ele.
 * Não há mais CEP de entrada/saída no cadastro; zonas antigas por faixa
 * continuam no banco e valem como fallback na cotação (transição).
 */

function authorize(request: NextRequest) {
  if (!isValidAdminSession(request)) return NextResponse.json({ erro: "Faça login para acessar esta área." }, { status: 401 });
  if (!isSameOriginRequest(request)) return NextResponse.json({ erro: "Origem da solicitação inválida." }, { status: 403 });
  return null;
}

function parseZone(body: unknown) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Dados do bairro de entrega inválidos." } as const;
  const input = body as Record<string, unknown>;
  const rawName = typeof input.neighborhood === "string" && input.neighborhood.trim()
    ? input.neighborhood
    : typeof input.name === "string" ? input.name : "";
  const name = rawName.trim().replace(/\s+/g, " ");
  const price = input.price;
  if (name.length < 2 || name.length > 80) return { error: "O nome do bairro deve ter de 2 a 80 caracteres." } as const;
  if (!normalizarBairro(name)) return { error: "Informe o nome do bairro." } as const;
  if (typeof price !== "number" || !Number.isFinite(price) || price < 0 || price > 10000) {
    return { error: "Informe um valor entre R$ 0,00 e R$ 10.000,00." } as const;
  }
  if (typeof input.active !== "boolean") return { error: "Informe se o bairro está ativo." } as const;
  return {
    value: {
      name,
      // Chave canônica (normalizada + alias): "Sapiranga" grava
      // "sapiranga coite", casando com o bairro oficial da lista.
      neighborhood: chaveBairro(name),
      // Cadastro novo é por bairro: sem CEP de entrada/saída.
      postalCodeStart: null,
      postalCodeEnd: null,
      priceInCents: Math.round(price * 100),
      active: input.active,
    },
  } as const;
}

/** Bairro já cadastrado (ativo ou não), nomeando o existente no 409. */
async function duplicidade(bairro: string, excludeId?: string) {
  const zonas = await prisma.deliveryZone.findMany({
    select: {
      id: true, name: true, neighborhood: true,
      postalCodeStart: true, postalCodeEnd: true, priceInCents: true, active: true,
    },
  });
  return bairroJaCadastrado(zonas, bairro, excludeId);
}

function duplicidadeResponse(existente: NonNullable<Awaited<ReturnType<typeof duplicidade>>>) {
  const valor = (existente.priceInCents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
  return NextResponse.json(
    {
      erro: `O bairro “${existente.name}” já está cadastrado (${valor}, ${existente.active ? "ativo" : "inativo"}). Edite o cadastro existente em vez de criar outro.`,
      conflito: { bairro: existente },
    },
    { status: 409 },
  );
}

export async function GET(request: NextRequest) {
  if (!isValidAdminSession(request)) return NextResponse.json({ erro: "Faça login para acessar esta área." }, { status: 401 });
  try {
    const zones = await prisma.deliveryZone.findMany({ orderBy: [{ name: "asc" }] });
    return NextResponse.json({ zones }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Falha ao carregar bairros de entrega:", error);
    return NextResponse.json({ erro: "Não foi possível carregar os bairros de entrega." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const denied = authorize(request);
  if (denied) return denied;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ erro: "Envie os dados em JSON válido." }, { status: 400 });
  }
  const parsed = parseZone(body);
  if ("error" in parsed) return NextResponse.json({ erro: parsed.error }, { status: 400 });
  try {
    const existente = await duplicidade(parsed.value.name);
    if (existente) return duplicidadeResponse(existente);
    const zone = await prisma.deliveryZone.create({ data: parsed.value });
    return NextResponse.json({ zone }, { status: 201 });
  } catch (error) {
    // Índice único parcial do bairro normalizado (corrida entre cadastros).
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      return NextResponse.json({ erro: `O bairro “${parsed.value.name}” já está cadastrado.` }, { status: 409 });
    }
    console.error("Falha ao criar bairro de entrega:", error);
    return NextResponse.json({ erro: "Não foi possível cadastrar o bairro." }, { status: 503 });
  }
}

export async function PATCH(request: NextRequest) {
  const denied = authorize(request);
  if (denied) return denied;
  let body: { id?: unknown; zone?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ erro: "Envie os dados em JSON válido." }, { status: 400 });
  }
  if (typeof body.id !== "string") return NextResponse.json({ erro: "Bairro de entrega inválido." }, { status: 400 });
  const parsed = parseZone(body.zone);
  if ("error" in parsed) return NextResponse.json({ erro: parsed.error }, { status: 400 });
  try {
    const existente = await duplicidade(parsed.value.name, body.id);
    if (existente) return duplicidadeResponse(existente);
    const zone = await prisma.deliveryZone.update({ where: { id: body.id }, data: parsed.value });
    return NextResponse.json({ zone });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2025") {
      return NextResponse.json({ erro: "Bairro de entrega não encontrado." }, { status: 404 });
    }
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      return NextResponse.json({ erro: `O bairro “${parsed.value.name}” já está cadastrado.` }, { status: 409 });
    }
    console.error("Falha ao atualizar bairro de entrega:", error);
    return NextResponse.json({ erro: "Não foi possível atualizar o bairro." }, { status: 503 });
  }
}
