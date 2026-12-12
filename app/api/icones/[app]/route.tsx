import { ImageResponse } from "next/og";
import { NextRequest, NextResponse } from "next/server";
import { validarPedidoIcone, type AppIcone } from "@/lib/icones-apps";

/* Ícones dos apps instaláveis gerados no servidor (PNG dinâmico).
   Identidade: fundo creme, círculo verde sálvia profundo com monograma R,
   folha oval genérica tipo louro/sálvia e distintivo terracota por app
   (loja = sacola, cliente = pessoa, admin = engrenagem).
   GET /api/icones/<loja|cliente|admin>?size=180|192|512[&maskable=1] */

const CREME = "#F5F7F1";
const SALVIA = "#3F5D4A";
const SALVIA_CLARO = "#DCE8DA";
const TERRACOTA = "#B4653F";

function Distintivo({ app, tamanho }: { app: AppIcone; tamanho: number }) {
  const d = tamanho * 0.27;
  const glifo = d * 0.62;
  return (
    <div
      style={{
        position: "absolute",
        right: tamanho * 0.1,
        bottom: tamanho * 0.1,
        width: d,
        height: d,
        borderRadius: d / 2,
        backgroundColor: TERRACOTA,
        border: `${Math.max(3, tamanho * 0.012)}px solid ${CREME}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <svg width={glifo} height={glifo} viewBox="0 0 100 100">
        {app === "loja" && (
          <>
            <path
              d="M32 38 V30 a18 18 0 0 1 36 0 v8"
              fill="none"
              stroke={CREME}
              strokeWidth="9"
            />
            <rect x="18" y="36" width="64" height="50" rx="10" fill={CREME} />
          </>
        )}
        {app === "cliente" && (
          <>
            <circle cx="50" cy="34" r="19" fill={CREME} />
            <path d="M14 92 a36 30 0 0 1 72 0 Z" fill={CREME} />
          </>
        )}
        {app === "admin" && (
          <>
            {[0, 45, 90, 135, 180, 225, 270, 315].map((angulo) => (
              <rect
                key={angulo}
                x="42"
                y="6"
                width="16"
                height="26"
                rx="5"
                fill={CREME}
                transform={`rotate(${angulo} 50 50)`}
              />
            ))}
            <circle cx="50" cy="50" r="27" fill={CREME} />
            <circle cx="50" cy="50" r="12" fill={TERRACOTA} />
          </>
        )}
      </svg>
    </div>
  );
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ app: string }> },
) {
  const { app } = await params;
  const pedido = validarPedidoIcone(
    app,
    request.nextUrl.searchParams.get("size"),
    request.nextUrl.searchParams.get("maskable"),
  );
  if (!pedido.ok) {
    return NextResponse.json({ erro: pedido.erro }, { status: pedido.status });
  }

  const { size, maskable } = pedido;
  const circulo = size * (maskable ? 0.58 : 0.67);

  return new ImageResponse(
    (
      <div
        style={{
          width: size,
          height: size,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: maskable ? SALVIA : CREME,
          position: "relative",
        }}
      >
        <div
          style={{
            width: maskable ? size : size * 0.96,
            height: maskable ? size : size * 0.96,
            borderRadius: maskable ? 0 : size * 0.23,
            backgroundColor: CREME,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            position: "relative",
          }}
        >
          <div
            style={{
              width: circulo,
              height: circulo,
              borderRadius: circulo / 2,
              backgroundColor: SALVIA,
              border: `${Math.max(2, size * 0.008)}px solid ${SALVIA_CLARO}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              position: "relative",
            }}
          >
            <div
              style={{
                fontFamily: "Georgia, 'Times New Roman', serif",
                fontSize: circulo * 0.62,
                fontWeight: 700,
                color: CREME,
                lineHeight: 1,
              }}
            >
              R
            </div>
            {/* Folha oval genérica tipo louro/sálvia */}
            <svg
              width={circulo * 0.3}
              height={circulo * 0.42}
              viewBox="0 0 60 84"
              style={{
                position: "absolute",
                top: -circulo * 0.1,
                right: circulo * 0.04,
                transform: "rotate(24deg)",
              }}
            >
              <path
                d="M30 2 C52 22 54 58 30 82 C6 58 8 22 30 2Z"
                fill={SALVIA_CLARO}
                stroke={SALVIA}
                strokeWidth="3"
              />
              <line x1="30" y1="10" x2="30" y2="74" stroke={SALVIA} strokeWidth="3" />
            </svg>
          </div>
          <Distintivo app={pedido.app} tamanho={size} />
        </div>
      </div>
    ),
    {
      width: size,
      height: size,
      headers: {
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    },
  );
}
