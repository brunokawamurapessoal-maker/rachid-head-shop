/* Rachid Head Shop — service worker dos apps instaláveis (loja/cliente/admin).
   Estratégia: rede primeiro para navegação (conteúdo sempre atual);
   cache apenas de assets estáticos (ícones, fontes, JS/CSS com hash).
   Nunca cacheia /api/ nem respostas de pedidos/login. */
const CACHE = "rachid-assets-v1";
const ASSETS_INICIAIS = [
  "/manifest-loja.webmanifest",
  "/manifest-cliente.webmanifest",
  "/manifest-admin.webmanifest",
  "/api/icones/loja?size=192",
  "/api/icones/cliente?size=192",
  "/api/icones/admin?size=192",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS_INICIAIS)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((chaves) => Promise.all(chaves.filter((c) => c !== CACHE).map((c) => caches.delete(c))))
      .then(() => self.clients.claim()),
  );
});

function ehAssetEstatico(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/api/icones/") ||
    url.pathname.endsWith(".webmanifest") ||
    /\.(?:png|jpg|jpeg|webp|svg|ico|woff2?)$/.test(url.pathname)
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return; // nunca cachear API

  if (request.mode === "navigate") {
    // Rede primeiro: página sempre fresca; cache só como reserva offline.
    event.respondWith(
      fetch(request)
        .then((resposta) => {
          const copia = resposta.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copia));
          return resposta;
        })
        .catch(() => caches.match(request).then((r) => r || caches.match("/"))),
    );
    return;
  }

  if (ehAssetEstatico(url)) {
    event.respondWith(
      caches.match(request).then(
        (emCache) =>
          emCache ||
          fetch(request).then((resposta) => {
            if (resposta.ok) {
              const copia = resposta.clone();
              caches.open(CACHE).then((cache) => cache.put(request, copia));
            }
            return resposta;
          }),
      ),
    );
  }
});
