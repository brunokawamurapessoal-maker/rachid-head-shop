import { NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest, isValidAdminSession } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!isValidAdminSession(request)) {
    return NextResponse.json({ erro: "Faça login para acessar esta área." }, { status: 401 });
  }
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ erro: "Origem da solicitação inválida." }, { status: 403 });
  }

  const { id } = await context.params;
  try {
    const category = await prisma.category.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!category) {
      return NextResponse.json({ erro: "Categoria não encontrada." }, { status: 404 });
    }

    const productCount = await prisma.product.count({ where: { categoryId: id } });
    if (productCount > 0) {
      return NextResponse.json({
        erro: "Mova ou exclua os produtos desta categoria antes de removê-la.",
      }, { status: 409 });
    }

    await prisma.category.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2003") {
      return NextResponse.json({
        erro: "Mova ou exclua os produtos desta categoria antes de removê-la.",
      }, { status: 409 });
    }
    console.error("Falha ao excluir categoria:", error);
    return NextResponse.json({ erro: "Não foi possível excluir a categoria." }, { status: 503 });
  }
}
