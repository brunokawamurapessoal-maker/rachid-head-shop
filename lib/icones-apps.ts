/* Validação pura dos ícones dinâmicos dos apps instaláveis.
   Os PNGs são gerados no servidor por app/api/icones/[app]/route.tsx
   (next/og), então nenhum binário precisa ir para o repositório. */

export const APPS_ICONE = ["loja", "cliente", "admin"] as const;
export type AppIcone = (typeof APPS_ICONE)[number];

export const TAMANHOS_ICONE = [180, 192, 512] as const;
export type TamanhoIcone = (typeof TAMANHOS_ICONE)[number];

export type PedidoIcone =
  | { ok: true; app: AppIcone; size: TamanhoIcone; maskable: boolean }
  | { ok: false; status: 400 | 404; erro: string };

export function validarPedidoIcone(
  app: string,
  sizeParam: string | null,
  maskableParam: string | null = null,
): PedidoIcone {
  if (!(APPS_ICONE as readonly string[]).includes(app)) {
    return { ok: false, status: 404, erro: "App não encontrado." };
  }
  const size = sizeParam === null ? 192 : Number(sizeParam);
  if (!(TAMANHOS_ICONE as readonly number[]).includes(size)) {
    return {
      ok: false,
      status: 400,
      erro: "Tamanho inválido. Use size=180, 192 ou 512.",
    };
  }
  if (maskableParam !== null && maskableParam !== "0" && maskableParam !== "1") {
    return { ok: false, status: 400, erro: "Parâmetro maskable inválido. Use 0 ou 1." };
  }
  return {
    ok: true,
    app: app as AppIcone,
    size: size as TamanhoIcone,
    maskable: maskableParam === "1",
  };
}

export function urlIcone(app: AppIcone, size: TamanhoIcone, maskable = false): string {
  return `/api/icones/${app}?size=${size}${maskable ? "&maskable=1" : ""}`;
}
