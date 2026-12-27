import { NextRequest, NextResponse } from "next/server";
import { isValidAdminSession } from "@/lib/admin-auth";
import { integrationStatus, recommendations } from "@/lib/plataforma";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Agregados reais da loja atual para a fundação do sistema geral (preview).
// Entidades novas (equipe, cupom, campanha, motoboy, billing) ainda não têm
// tabela: a tela as trata como simulação rotulada até a migração aprovada.
export async function GET(request: NextRequest) {
  if (!isValidAdminSession(request)) {
    return NextResponse.json({ erro: "Faça login para acessar esta área." }, { status: 401 });
  }
  try {
    const [orders, products, customers] = await Promise.all([
      prisma.order.findMany({
        where: { isTest: false },
        select: { id: true, status: true, customerEmail: true, totalInCents: true, shippingInCents: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 500,
      }),
      prisma.product.findMany({
        select: { id: true, name: true, stock: true, minStock: true, costInCents: true, priceInCents: true, active: true },
      }),
      prisma.customer.count(),
    ]);

    const byStatus: Record<string, number> = {};
    const ordersByCustomer = new Map<string, number>();
    let revenueCents = 0;
    let deliveryFeesCents = 0;
    for (const order of orders) {
      byStatus[order.status] = (byStatus[order.status] ?? 0) + 1;
      ordersByCustomer.set(order.customerEmail, (ordersByCustomer.get(order.customerEmail) ?? 0) + 1);
      if (order.status !== "cancelado") {
        revenueCents += order.totalInCents - order.shippingInCents;
        deliveryFeesCents += order.shippingInCents;
      }
    }
    const repeatCustomers = [...ordersByCustomer.values()].filter((count) => count > 1).length;
    const lowStock = products
      .filter((product: { active: boolean; stock: number; minStock: number }) => product.active && product.stock <= product.minStock)
      .map((product: { name: string; stock: number; minStock: number }) => ({ name: product.name, stock: product.stock, minStock: product.minStock }));
    const noCostCount = products.filter((product: { active: boolean; costInCents: number | null }) => product.active && !product.costInCents).length;

    return NextResponse.json({
      capturedAt: new Date().toISOString(),
      store: { slug: "rachid-head-shop", name: "Rachid Head Shop", status: "ativa" },
      ordersByStatus: byStatus,
      revenueCents,
      deliveryFeesCents,
      customers,
      repeatCustomers,
      lowStock,
      noCostCount,
      recommendations: recommendations({
        lowStock,
        noCostCount,
        pendingOrders: byStatus.pendente ?? 0,
        repeatCustomers,
        totalCustomers: customers,
      }),
      integrations: integrationStatus(process.env),
    });
  } catch (error) {
    console.error("Plataforma do admin falhou:", error);
    return NextResponse.json(
      { erro: "Não foi possível ler os dados da plataforma agora.", detail: error instanceof Error ? error.message : "Erro desconhecido." },
      { status: 503 },
    );
  }
}
