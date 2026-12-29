import type { NextConfig } from "next";

// Headers de segurança (correções 1.1 de 29/12/2026).
// CSP ajustado às origens reais da Rachid:
// - scripts/estilos/fontes do próprio domínio (next/font é self-hosted);
//   'unsafe-inline' fica por enquanto porque o Next injeta script/estilo
//   inline — tirar isso é etapa seguinte, com prova logada.
// - imagens de produto e chamadas do navegador ao Supabase do projeto
//   (storage público + auth no cliente): https://*.supabase.co.
// - ViaCEP é chamado só no servidor; WhatsApp (wa.me) é link de saída,
//   não origem de script/conexão — nenhum dos dois entra no CSP.
// - em preview da Vercel, libera só a barra de ferramentas da Vercel
//   (vercel.live); em produção ela não é liberada.
const isProduction = process.env.NODE_ENV === "production";
const isVercelPreview =
  Boolean(process.env.VERCEL_ENV) && process.env.VERCEL_ENV !== "production";

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isVercelPreview ? " https://vercel.live" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.supabase.co",
  "font-src 'self' data:",
  `connect-src 'self' https://*.supabase.co wss://*.supabase.co${isVercelPreview ? " https://vercel.live" : ""}`,
  "media-src 'self' blob: data:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  `frame-src ${isVercelPreview ? "https://vercel.live" : "'none'"}`,
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  ...(isProduction ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    // Geolocalização liberada só para o próprio domínio: a tela do
    // entregador (/entregador) compartilha a posição do aparelho.
    // Câmera/microfone/pagamento não são usados por nenhuma tela.
    key: "Permissions-Policy",
    value:
      "camera=(), microphone=(), geolocation=(self), payment=(), usb=(), bluetooth=(), serial=(), hid=(), midi=(), magnetometer=(), gyroscope=(), accelerometer=(), interest-cohort=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  // HSTS continua o que a Vercel já entrega no domínio; não duplicar aqui.
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
