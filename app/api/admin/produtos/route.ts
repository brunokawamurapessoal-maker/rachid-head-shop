import { NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest, isValidAdminSession } from "@/lib/admin-auth";
import { parseAdminProductInput } from "@/lib/admin-products";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function requireAdmin(request: NextRequest) {
  if (!isValidAdminSession(request)) {
    return NextResponse.json({ erro: "Faça login para acessar esta área." }, { status: 401 });
  }
  return null;
}

export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const [categories, products] = await Promise.all([
      prisma.category.findMany({
        orderBy: { name: "asc" },
        include: { _count: { select: { products: true } } },
      }),
      prisma.product.findMany({
        orderBy: [{ active: "desc" }, { name: "asc" }],
        include: { category: { select: { name: true } } },
      }),
    ]);
    return NextResponse.json({
      categories: categories.map(({ _count, ...category }) => ({
        ...category,
        productCount: _count.products,
      })),
      products,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Falha ao carregar o painel administrativo:", error);
    return NextResponse.json({ erro: "Não foi possível carregar o painel." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ erro: "Origem da solicitação inválida." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ erro: "Envie os dados do produto em JSON válido." }, { status: 400 });
  }
  const parsed = await parseAdminProductInput(body);
  if (!parsed.ok) return NextResponse.json({ erro: parsed.error }, { status: 400 });

  try {
    const product = await prisma.product.create({ data: parsed.value });
    return NextResponse.json({ product }, { status: 201 });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      return NextResponse.json({ erro: "Já existe um produto com esse slug." }, { status: 409 });
    }
    console.error("Falha ao criar produto:", error);
    return NextResponse.json({ erro: "Não foi possível criar o produto." }, { status: 503 });
  }
}

export async function DELETE(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ erro: "Origem da solicitação inválida." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ erro: "Envie os identificadores dos produtos em JSON válido." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ erro: "Seleção de produtos inválida." }, { status: 400 });
  }

  const rawIds = (body as Record<string, unknown>).ids;
  if (!Array.isArray(rawIds) || rawIds.length < 2 || rawIds.length > 1000) {
    return NextResponse.json({ erro: "Selecione de 2 a 1000 produtos para excluir." }, { status: 400 });
  }
  const ids = rawIds.filter((id: unknown): id is string =>
    typeof id === "string" && id.trim().length > 0 && id.length <= 128,
  );
  const uniqueIds = [...new Set(ids)];
  if (ids.length !== rawIds.length || uniqueIds.length < 2) {
    return NextResponse.json({ erro: "Seleção de produtos inválida." }, { status: 400 });
  }

  try {
    const result = await prisma.product.deleteMany({ where: { id: { in: uniqueIds } } });
    if (result.count === 0) {
      return NextResponse.json({ erro: "Nenhum dos produtos selecionados foi encontrado." }, { status: 404 });
    }
    return NextResponse.json({ deletedCount: result.count });
  } catch (error) {
    console.error("Falha ao excluir produtos em lote:", error);
    return NextResponse.json({ erro: "Não foi possível excluir os produtos selecionados." }, { status: 503 });
  }
}
