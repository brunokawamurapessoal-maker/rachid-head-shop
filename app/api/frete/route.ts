import { NextRequest, NextResponse } from "next/server";
import { quoteShipping } from "@/lib/shipping";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Consulta de frete por CEP.
 *
 * - `GET /api/frete?cep=60000000` (formato original, mantido)
 * - `POST /api/frete` com `{ "cep": "60000000" }` (para um futuro carrinho;
 *   o peso continua sendo o pacote padrão, pois os produtos ainda não têm
 *   peso/dimensões próprios)
 *
 * Retorna o endereço do CEP, o bairro identificado, a entrega local daquele
 * bairro (se cadastrado) e as
 * opções de entrega: local, Correios (quando configurado) e terceirizada.
 * Nunca expõe credenciais nem configuração dos Correios — no máximo o
 * booleano `correiosConfigurado`.
 */
async function responder(cep: string) {
  try {
    const quote = await quoteShipping(cep);
    return NextResponse.json({
      ...quote.address,
      loja: quote.store,
      bairro: quote.neighborhood,
      zonaLocal: quote.localZone,
      entregaLocal: quote.localZone !== null,
      correiosConfigurado: quote.correiosConfigurado,
      opcoes: quote.options.map((option) => ({
        codigo: option.code,
        nome: option.name,
        preco: option.priceInCents / 100,
        prazo: option.deliveryTime,
        prazoDias: option.deliveryDays ?? null,
        gratis: option.free,
        cotacaoPendente: option.quotePending,
        provedor: option.provider,
        // Conferência do cálculo automático por distância (quando houver):
        calculoAutomatico: option.calculoAutomatico ?? false,
        distanciaKm: option.distanciaKm ?? null,
        kmConsiderados: option.kmConsiderados ?? null,
        litros: option.litros ?? null,
        fonteDistancia: option.fonteDistancia ?? null,
      })),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha ao calcular o frete.";
    const status = message.includes("inválido") ? 400 : message.includes("não encontrado") ? 404 : 502;
    return NextResponse.json({ erro: message }, { status });
  }
}

export async function GET(request: NextRequest) {
  return responder(request.nextUrl.searchParams.get("cep") ?? "");
}

export async function POST(request: NextRequest) {
  let body: { cep?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ erro: "Envie o CEP em JSON válido." }, { status: 400 });
  }
  if (typeof body.cep !== "string" && typeof body.cep !== "number") {
    return NextResponse.json({ erro: "Informe o CEP para calcular o frete." }, { status: 400 });
  }
  return responder(String(body.cep));
}
