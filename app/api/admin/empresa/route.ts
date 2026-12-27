import { NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest, isValidAdminSession } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fields = ["name", "legalName", "document", "email", "phone", "whatsapp", "postalCode", "address", "city", "state", "instagram"] as const;
type StoreField = (typeof fields)[number];
type StoreInput = Record<StoreField, string>;

/**
 * Parâmetros do cálculo automático do frete por distância
 * (admin → Entregas → “Cálculo do frete”). Todos opcionais no PATCH:
 * campo ausente mantém o valor salvo; `null` limpa consumo/preço/origem
 * (volta ao padrão do código na cotação).
 */
type DeliveryInput = {
  deliveryFormulaEnabled?: boolean;
  deliveryOriginAddress?: string | null;
  deliveryOriginPostalCode?: string | null;
  vehicleConsumptionKmPerLiter?: number | null;
  fuelPriceInCents?: number | null;
  deliveryRoundTrip?: boolean;
  deliveryFixedFeeInCents?: number;
  deliveryMarginPercent?: number;
  deliveryMinimumFeeInCents?: number;
  deliveryRoundingInCents?: number;
};

function parseDelivery(body: Record<string, unknown>): { value: DeliveryInput } | { error: string } {
  const value: DeliveryInput = {};

  for (const field of ["deliveryFormulaEnabled", "deliveryRoundTrip"] as const) {
    if (body[field] !== undefined) {
      if (typeof body[field] !== "boolean") return { error: "Configuração de entrega inválida." };
      value[field] = body[field] as boolean;
    }
  }

  if (body.deliveryOriginAddress !== undefined) {
    if (body.deliveryOriginAddress !== null && typeof body.deliveryOriginAddress !== "string") {
      return { error: "Informe o endereço de origem da entrega." };
    }
    const address = typeof body.deliveryOriginAddress === "string"
      ? body.deliveryOriginAddress.trim()
      : null;
    if (address && address.length > 200) {
      return { error: "O endereço de origem pode ter no máximo 200 caracteres." };
    }
    value.deliveryOriginAddress = address || null;
  }

  if (body.deliveryOriginPostalCode !== undefined) {
    if (body.deliveryOriginPostalCode !== null && typeof body.deliveryOriginPostalCode !== "string") {
      return { error: "Informe o CEP de origem da entrega." };
    }
    const digits = typeof body.deliveryOriginPostalCode === "string"
      ? body.deliveryOriginPostalCode.replace(/\D/g, "")
      : "";
    if (digits && digits.length !== 8) {
      return { error: "O CEP de origem deve ter 8 dígitos." };
    }
    value.deliveryOriginPostalCode = digits || null;
  }

  // Consumo do veículo: 1 a 50 km/L (ou null enquanto não preenchido).
  if (body.vehicleConsumptionKmPerLiter !== undefined) {
    const consumption = body.vehicleConsumptionKmPerLiter;
    if (consumption !== null &&
      (typeof consumption !== "number" || !Number.isFinite(consumption) ||
        consumption < 1 || consumption > 50)) {
      return { error: "Informe o consumo do veículo entre 1 e 50 km/L." };
    }
    value.vehicleConsumptionKmPerLiter = consumption as number | null;
  }

  // Preço do combustível: até R$ 50,00/L, em centavos (ou null).
  if (body.fuelPriceInCents !== undefined) {
    const fuel = body.fuelPriceInCents;
    if (fuel !== null &&
      (typeof fuel !== "number" || !Number.isInteger(fuel) || fuel <= 0 || fuel > 5000)) {
      return { error: "Informe o preço do combustível entre R$ 0,01 e R$ 50,00 por litro." };
    }
    value.fuelPriceInCents = fuel as number | null;
  }

  for (const field of ["deliveryFixedFeeInCents", "deliveryMinimumFeeInCents"] as const) {
    if (body[field] !== undefined) {
      const amount = body[field];
      if (typeof amount !== "number" || !Number.isInteger(amount) || amount < 0 || amount > 100000) {
        return { error: "Taxa fixa e valor mínimo devem ficar entre R$ 0,00 e R$ 1.000,00." };
      }
      value[field] = amount;
    }
  }

  if (body.deliveryMarginPercent !== undefined) {
    const margin = body.deliveryMarginPercent;
    if (typeof margin !== "number" || !Number.isFinite(margin) || margin < 0 || margin > 500) {
      return { error: "Informe a margem entre 0% e 500%." };
    }
    value.deliveryMarginPercent = margin;
  }

  if (body.deliveryRoundingInCents !== undefined) {
    const rounding = body.deliveryRoundingInCents;
    if (rounding !== 10 && rounding !== 50 && rounding !== 100) {
      return { error: "O arredondamento deve ser R$ 0,10, R$ 0,50 ou R$ 1,00." };
    }
    value.deliveryRoundingInCents = rounding;
  }

  return { value };
}

async function getOrCreateSettings() {
  return prisma.storeSettings.upsert({
    where: { id: "main" },
    create: { id: "main" },
    update: {},
  });
}

export async function GET(request: NextRequest) {
  if (!isValidAdminSession(request)) {
    return NextResponse.json({ erro: "Faça login para acessar esta área." }, { status: 401 });
  }
  try {
    const settings = await getOrCreateSettings();
    return NextResponse.json({ settings }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Falha ao carregar dados da empresa:", error);
    return NextResponse.json({ erro: "Não foi possível carregar os dados da empresa." }, { status: 503 });
  }
}

export async function PATCH(request: NextRequest) {
  if (!isValidAdminSession(request)) {
    return NextResponse.json({ erro: "Faça login para acessar esta área." }, { status: 401 });
  }
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ erro: "Origem da solicitação inválida." }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ erro: "Envie os dados em JSON válido." }, { status: 400 });
  }

  const values = {} as StoreInput;
  for (const field of fields) {
    const value = body[field];
    if (typeof value !== "string") {
      return NextResponse.json({ erro: "Preencha corretamente os dados da empresa." }, { status: 400 });
    }
    const trimmed = value.trim();
    if (trimmed.length > 200) {
      return NextResponse.json({ erro: "Cada campo pode ter no máximo 200 caracteres." }, { status: 400 });
    }
    values[field] = trimmed;
  }
  if (values.name.length < 2 || values.city.length < 2 || values.state.length !== 2) {
    return NextResponse.json({ erro: "Informe o nome da loja, a cidade e a UF com duas letras." }, { status: 400 });
  }
  if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) {
    return NextResponse.json({ erro: "Informe um e-mail válido." }, { status: 400 });
  }

  const delivery = parseDelivery(body);
  if ("error" in delivery) {
    return NextResponse.json({ erro: delivery.error }, { status: 400 });
  }
  // Ligar o cálculo automático exige a base da fórmula preenchida.
  if (delivery.value.deliveryFormulaEnabled) {
    const current = await getOrCreateSettings().catch(() => null);
    const consumption = delivery.value.vehicleConsumptionKmPerLiter ??
      current?.vehicleConsumptionKmPerLiter ?? null;
    const fuel = delivery.value.fuelPriceInCents ?? current?.fuelPriceInCents ?? null;
    if (!consumption || !fuel) {
      return NextResponse.json({
        erro: "Para ativar o cálculo automático, preencha o consumo do veículo (km/L) e o preço do combustível (R$/L).",
      }, { status: 400 });
    }
  }

  try {
    const settings = await prisma.storeSettings.upsert({
      where: { id: "main" },
      create: { id: "main", ...values, ...delivery.value },
      update: { ...values, ...delivery.value },
    });
    return NextResponse.json({ settings });
  } catch (error) {
    console.error("Falha ao atualizar dados da empresa:", error);
    return NextResponse.json({ erro: "Não foi possível salvar os dados da empresa." }, { status: 503 });
  }
}
