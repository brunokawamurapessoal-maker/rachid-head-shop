import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest, isValidAdminSession } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!isValidAdminSession(request)) {
    return NextResponse.json({ erro: "Faça login para acessar esta área." }, { status: 401 });
  }
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ erro: "Origem da solicitação inválida." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ erro: "Envie os dados da categoria em JSON válido." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ erro: "Dados da categoria inválidos." }, { status: 400 });
  }

  const input = body as Record<string, unknown>;
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const icon = typeof input.icon === "string" && input.icon.trim() ? input.icon.trim() : "📦";
  if (name.length < 2 || name.length > 80) {
    return NextResponse.json({ erro: "O nome da categoria deve ter de 2 a 80 caracteres." }, { status: 400 });
  }
  if (icon.length > 16) {
    return NextResponse.json({ erro: "O ícone deve ter no máximo 16 caracteres." }, { status: 400 });
  }

  try {
    const existing = await prisma.category.findFirst({
      where: { name: { equals: name, mode: "insensitive" } },
      select: { id: true, name: true, icon: true },
    });
    if (existing) {
      return NextResponse.json({ category: existing, created: false }, { status: 200 });
    }

    const category = await prisma.category.create({
      data: { id: randomUUID(), name, icon },
    });
    return NextResponse.json({ category, created: true }, { status: 201 });
  } catch (error) {
    console.error("Falha ao criar categoria:", error);
    return NextResponse.json({ erro: "Não foi possível criar a categoria." }, { status: 503 });
  }
}

export async function DELETE(request: NextRequest) {
  if (!isValidAdminSession(request)) {
    return NextResponse.json({ erro: "Faça login para acessar esta área." }, { status: 401 });
  }
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ erro: "Origem da solicitação inválida." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ erro: "Envie os identificadores das categorias em JSON válido." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ erro: "Seleção de categorias inválida." }, { status: 400 });
  }

  const rawIds = (body as Record<string, unknown>).ids;
  if (!Array.isArray(rawIds) || rawIds.length < 2 || rawIds.length > 1000) {
    return NextResponse.json({ erro: "Selecione de 2 a 1000 categorias para excluir." }, { status: 400 });
  }
  const ids = rawIds.filter((id: unknown): id is string =>
    typeof id === "string" && id.trim().length > 0 && id.length <= 128,
  );
  const uniqueIds = [...new Set(ids)];
  if (ids.length !== rawIds.length || uniqueIds.length < 2) {
    return NextResponse.json({ erro: "Seleção de categorias inválida." }, { status: 400 });
  }

  try {
    const deletedCount = await prisma.$transaction(async (transaction) => {
      const categories = await transaction.category.findMany({
        where: { id: { in: uniqueIds } },
        select: { id: true, _count: { select: { products: true } } },
      });
      if (categories.length !== uniqueIds.length) {
        return { error: "not-found" as const };
      }
      if (categories.some((category) => category._count.products > 0)) {
        return { error: "not-empty" as const };
      }

      const result = await transaction.category.deleteMany({ where: { id: { in: uniqueIds } } });
      return { count: result.count };
    });

    if ("error" in deletedCount && deletedCount.error === "not-found") {
      return NextResponse.json({ erro: "Uma ou mais categorias não foram encontradas." }, { status: 404 });
    }
    if ("error" in deletedCount && deletedCount.error === "not-empty") {
      return NextResponse.json({
        erro: "Todas as categorias selecionadas precisam estar vazias. Remova da seleção as categorias com produtos.",
      }, { status: 409 });
    }
    return NextResponse.json({ deletedCount: deletedCount.count });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error.code === "P2003" || error.code === "P2014")) {
      return NextResponse.json({
        erro: "Uma categoria selecionada recebeu produtos e não pode ser excluída.",
      }, { status: 409 });
    }
    console.error("Falha ao excluir categorias em lote:", error);
    return NextResponse.json({ erro: "Não foi possível excluir as categorias selecionadas." }, { status: 503 });
  }
}
