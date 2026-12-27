import { NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest, isValidAdminSession } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { bairroJaCadastrado, chaveBairro, normalizarBairro } from "@/lib/zonas-entrega";
import { calcularFrete } from "@/lib/frete-distancia";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Entregas por bairro: o admin cadastra bairro + distância de ida a partir
 * da loja (km); o valor da entrega é o resultado da fórmula de frete sobre
 * essa distância. priceInCents é gravado como reserva coerente (o valor
 * calculado no servidor) e segue valendo para cadastro antigo sem
 * distância. Cliente antigo que manda só `price` continua funcionando.
 * O cliente digita o CEP, o sistema identifica o bairro e busca o
 * cadastro dele. Zonas antigas por faixa valem como fallback (transição).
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
  const distanceKm = input.distanceKm;
  if (name.length < 2 || name.length > 80) return { error: "O nome do bairro deve ter de 2 a 80 caracteres." } as const;
  if (!normalizarBairro(name)) return { error: "Informe o nome do bairro." } as const;
  if (
    distanceKm !== undefined && distanceKm !== null &&
    (typeof distanceKm !== "number" || !Number.isFinite(distanceKm) || distanceKm < 0 || distanceKm > 200)
  ) {
    return { error: "Informe a distância da loja até o bairro, entre 0 e 200 km." } as const;
  }
  if (
    price !== undefined && price !== null &&
    (typeof price !== "number" || !Number.isFinite(price) || price < 0 || price > 10000)
  ) {
    return { error: "Informe um valor entre R$ 0,00 e R$ 10.000,00." } as const;
  }
  if ((distanceKm === undefined || distanceKm === null) &&
      (price === undefined || price === null)) {
    return { error: "Informe a distância da loja até o bairro (km)." } as const;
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
      distanceKm: typeof distanceKm === "number" ? distanceKm : null,
      // Reserva: resolvida em resolverPrecoReserva (fórmula > price > existente).
      priceInCents: typeof price === "number" ? Math.round(price * 100) : null,
      active: input.active,
    },
  } as const;
}

type ZonaParseada = NonNullable<ReturnType<typeof parseZone>["value"]>;

/**
 * Valor reserva gravado em priceInCents: com distância + parâmetros da
 * fórmula, o calculado no servidor; sem parâmetros, o `price` enviado;
 * sem nenhum dos dois, o valor já existente (edição). Null quando não há
 * como definir — quem chama responde o erro em pt-BR.
 */
async function resolverPrecoReserva(
  zona: ZonaParseada,
  precoExistenteCentavos?: number,
): Promise<number | null> {
  if (zona.distanceKm !== null) {
    const store = await prisma.storeSettings.findUnique({
      where: { id: "main" },
      select: {
        vehicleConsumptionKmPerLiter: true,
        fuelPriceInCents: true,
        deliveryRoundTrip: true,
        deliveryFixedFeeInCents: true,
        deliveryMarginPercent: true,
        deliveryMinimumFeeInCents: true,
        deliveryRoundingInCents: true,
      },
    });
    if (store?.vehicleConsumptionKmPerLiter && store.fuelPriceInCents) {
      const calculo = calcularFrete({
        distanciaKm: zona.distanceKm,
        consumoKmPorLitro: store.vehicleConsumptionKmPerLiter,
        precoCombustivelCentavos: store.fuelPriceInCents,
        idaEVolta: store.deliveryRoundTrip,
        taxaFixaCentavos: store.deliveryFixedFeeInCents,
        margemPercentual: store.deliveryMarginPercent,
        minimoCentavos: store.deliveryMinimumFeeInCents,
        arredondamentoCentavos: store.deliveryRoundingInCents,
      });
      if (calculo) return calculo.totalCentavos;
    }
  }
  return zona.priceInCents ?? precoExistenteCentavos ?? null;
}

const ERRO_SEM_PARAMETROS =
  "Preencha o consumo do veículo e o preço do combustível no cálculo do frete para o valor sair da distância × fórmula.";

/** Bairro já cadastrado (ativo ou não), nomeando o existente no 409. */
async function duplicidade(bairro: string, excludeId?: string) {
  const zonas = await prisma.deliveryZone.findMany({
    select: {
      id: true, name: true, neighborhood: true,
      postalCodeStart: true, postalCodeEnd: true, distanceKm: true, priceInCents: true, active: true,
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
    const priceInCents = await resolverPrecoReserva(parsed.value);
    if (priceInCents === null) return NextResponse.json({ erro: ERRO_SEM_PARAMETROS }, { status: 400 });
    const zone = await prisma.deliveryZone.create({ data: { ...parsed.value, priceInCents } });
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
    const atual = await prisma.deliveryZone.findUnique({
      where: { id: body.id },
      select: { priceInCents: true },
    });
    if (!atual) return NextResponse.json({ erro: "Bairro de entrega não encontrado." }, { status: 404 });
    const priceInCents = await resolverPrecoReserva(parsed.value, atual.priceInCents);
    if (priceInCents === null) return NextResponse.json({ erro: ERRO_SEM_PARAMETROS }, { status: 400 });
    const zone = await prisma.deliveryZone.update({
      where: { id: body.id },
      data: { ...parsed.value, priceInCents },
    });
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
