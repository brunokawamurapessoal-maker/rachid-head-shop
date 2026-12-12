import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { urlIcone, validarPedidoIcone } from "../lib/icones-apps";

const raiz = join(__dirname, "..", "..");

type Icone = { src: string; sizes: string; type: string; purpose: string };
type Manifest = {
  name: string;
  short_name: string;
  lang: string;
  start_url: string;
  scope: string;
  display: string;
  theme_color: string;
  background_color: string;
  icons: Icone[];
};

const apps = [
  { slug: "loja", nome: "Rachid Head Shop", start: "/", scope: "/", layout: "app/layout.tsx" },
  { slug: "cliente", nome: "Rachid Cliente", start: "/cliente", scope: "/cliente", layout: "app/cliente/layout.tsx" },
  { slug: "admin", nome: "Rachid Admin", start: "/admin", scope: "/admin", layout: "app/admin/layout.tsx" },
] as const;

describe("apps instaláveis (manifests e ícones dinâmicos)", () => {
  for (const app of apps) {
    it(`${app.slug}: manifest standalone pt-BR com ícones any+maskable via rota`, () => {
      const manifest = JSON.parse(
        readFileSync(join(raiz, "public", `manifest-${app.slug}.webmanifest`), "utf8"),
      ) as Manifest;
      assert.equal(manifest.name, app.nome);
      assert.ok(manifest.short_name.length > 0);
      assert.equal(manifest.lang, "pt-BR");
      assert.equal(manifest.start_url, app.start);
      assert.equal(manifest.scope, app.scope);
      assert.equal(manifest.display, "standalone");
      assert.equal(manifest.theme_color, "#3F5D4A");
      assert.equal(manifest.background_color, "#F5F7F1");

      for (const tamanho of [192, 512] as const) {
        for (const purpose of ["any", "maskable"] as const) {
          const icone = manifest.icons.find(
            (i) => i.sizes === `${tamanho}x${tamanho}` && i.purpose === purpose,
          );
          assert.ok(icone, `ícone ${tamanho} ${purpose} no manifest ${app.slug}`);
          assert.equal(icone.type, "image/png");
          assert.equal(icone.src, urlIcone(app.slug, tamanho, purpose === "maskable"));
        }
      }
      assert.ok(manifest.icons.every((i) => !i.src.endsWith(".png")));
    });

    it(`${app.slug}: layout aponta favicon e apple-touch-icon para a rota`, () => {
      const layout = readFileSync(join(raiz, app.layout), "utf8");
      assert.ok(layout.includes(urlIcone(app.slug, 192)));
      assert.ok(layout.includes(urlIcone(app.slug, 512)));
      assert.ok(layout.includes(urlIcone(app.slug, 180)));
      assert.ok(!layout.includes("/icons/"));
    });
  }

  it("rota de ícones existe e usa ImageResponse com cache longo", () => {
    const rota = join(raiz, "app", "api", "icones", "[app]", "route.tsx");
    assert.ok(existsSync(rota));
    const fonte = readFileSync(rota, "utf8");
    assert.match(fonte, /ImageResponse/);
    assert.match(fonte, /validarPedidoIcone/);
    assert.match(fonte, /max-age=31536000/);
    assert.ok(!existsSync(join(raiz, "public", "icons")));
  });

  it("validação aceita app/size/maskable válidos e rejeita o resto", () => {
    assert.deepEqual(validarPedidoIcone("loja", "192"), {
      ok: true, app: "loja", size: 192, maskable: false,
    });
    assert.deepEqual(validarPedidoIcone("admin", "512", "1"), {
      ok: true, app: "admin", size: 512, maskable: true,
    });
    assert.deepEqual(validarPedidoIcone("cliente", "180", "0"), {
      ok: true, app: "cliente", size: 180, maskable: false,
    });
    assert.deepEqual(validarPedidoIcone("loja", null), {
      ok: true, app: "loja", size: 192, maskable: false,
    });
    const appInvalido = validarPedidoIcone("outro", "192");
    assert.equal(appInvalido.ok, false);
    if (!appInvalido.ok) assert.equal(appInvalido.status, 404);
    for (const size of ["16", "256", "abc", ""]) {
      const pedido = validarPedidoIcone("loja", size);
      assert.equal(pedido.ok, false, `size=${size}`);
      if (!pedido.ok) assert.equal(pedido.status, 400);
    }
    const maskableInvalido = validarPedidoIcone("loja", "192", "sim");
    assert.equal(maskableInvalido.ok, false);
  });

  it("service worker nunca cacheia /api/ e é network-first na navegação", () => {
    const sw = readFileSync(join(raiz, "public", "sw.js"), "utf8");
    assert.match(sw, /startsWith\("\/api\/"\)/);
    assert.match(sw, /request\.mode === "navigate"/);
    assert.match(sw, /fetch\(request\)/);
    assert.ok(!sw.includes("/icons/"));
  });
});
