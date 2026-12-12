/**
 * Distância de entrega origem → destino (somente servidor).
 *
 * Coordenadas dos CEPs via BrasilAPI CEP v2 (`location.coordinates`),
 * distância de rota via OSRM público (driving). Se a rota falhar, estima
 * pela linha reta (haversine) × FATOR_VIARIO. Se nem coordenadas houver,
 * retorna `null` e a cotação cai para o valor manual do bairro — a
 * distância nunca quebra a venda.
 *
 * Caches em memória por instância: coordenadas por CEP (24h) e distância
 * por par origem/destino (24h). Em serverless cada instância tem o seu.
 */

import { FetchLike, fetchComTimeout, normalizeCep } from "@/lib/cep";
import {
  Coordenadas,
  FATOR_VIARIO,
  haversineKm,
  parseCoordenadasBrasilApi,
  parseDistanciaOsrmKm,
} from "@/lib/frete-distancia";

export type DistanciaEntrega = {
  distanciaKm: number;
  /** "rota" = trajeto real (OSRM); "estimada" = linha reta × fator viário. */
  fonte: "rota" | "estimada";
};

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 500;
const COORDENADAS_TIMEOUT_MS = 4000;
const ROTA_TIMEOUT_MS = 4000;

const coordenadasCache = new Map<string, { coordenadas: Coordenadas | null; expiraEmMs: number }>();
const distanciaCache = new Map<string, { distancia: DistanciaEntrega | null; expiraEmMs: number }>();

function lerCache<T>(cache: Map<string, { expiraEmMs: number } & Record<string, unknown>>, chave: string): T | undefined {
  const entrada = cache.get(chave);
  if (!entrada) return undefined;
  if (entrada.expiraEmMs <= Date.now()) {
    cache.delete(chave);
    return undefined;
  }
  return entrada as T;
}

function guardarCache<T extends { expiraEmMs: number }>(cache: Map<string, T>, chave: string, valor: T) {
  if (cache.size >= CACHE_MAX) {
    const maisAntigo = cache.keys().next().value;
    if (maisAntigo) cache.delete(maisAntigo);
  }
  cache.set(chave, valor);
}

async function buscarCoordenadas(cep: string, fetchFn: FetchLike): Promise<Coordenadas | null> {
  const emCache = lerCache<{ coordenadas: Coordenadas | null }>(coordenadasCache, cep);
  if (emCache) return emCache.coordenadas;

  let coordenadas: Coordenadas | null = null;
  try {
    const response = await fetchComTimeout(
      fetchFn,
      `https://brasilapi.com.br/api/cep/v2/${cep}`,
      { cache: "no-store", headers: { Accept: "application/json" } },
      COORDENADAS_TIMEOUT_MS,
    );
    if (response.ok) {
      coordenadas = parseCoordenadasBrasilApi(await response.json().catch(() => null));
    }
  } catch {
    coordenadas = null;
  }
  guardarCache(coordenadasCache, cep, { coordenadas, expiraEmMs: Date.now() + CACHE_TTL_MS });
  return coordenadas;
}

async function buscarRotaKm(
  origem: Coordenadas,
  destino: Coordenadas,
  fetchFn: FetchLike,
): Promise<number | null> {
  try {
    const caminho =
      `${origem.longitude},${origem.latitude};${destino.longitude},${destino.latitude}`;
    const response = await fetchComTimeout(
      fetchFn,
      `https://router.project-osrm.org/route/v1/driving/${caminho}?overview=false`,
      { cache: "no-store", headers: { Accept: "application/json" } },
      ROTA_TIMEOUT_MS,
    );
    if (!response.ok) return null;
    return parseDistanciaOsrmKm(await response.json().catch(() => null));
  } catch {
    return null;
  }
}

/**
 * Distância de ida (km) do CEP de origem ao CEP de destino, ou `null`
 * quando não foi possível obter coordenadas de algum dos dois.
 */
export async function distanciaEntregaKm(
  cepOrigem: string,
  cepDestino: string,
  fetchFn: FetchLike = fetch,
): Promise<DistanciaEntrega | null> {
  const origem = normalizeCep(cepOrigem);
  const destino = normalizeCep(cepDestino);
  if (!origem || !destino) return null;
  if (origem === destino) return { distanciaKm: 0, fonte: "rota" };

  const chave = `${origem}>${destino}`;
  const emCache = lerCache<{ distancia: DistanciaEntrega | null }>(distanciaCache, chave);
  if (emCache) return emCache.distancia;

  const [coordenadasOrigem, coordenadasDestino] = await Promise.all([
    buscarCoordenadas(origem, fetchFn),
    buscarCoordenadas(destino, fetchFn),
  ]);

  let distancia: DistanciaEntrega | null = null;
  if (coordenadasOrigem && coordenadasDestino) {
    const rotaKm = await buscarRotaKm(coordenadasOrigem, coordenadasDestino, fetchFn);
    distancia = rotaKm !== null
      ? { distanciaKm: rotaKm, fonte: "rota" }
      : {
          distanciaKm: haversineKm(coordenadasOrigem, coordenadasDestino) * FATOR_VIARIO,
          fonte: "estimada",
        };
  }

  guardarCache(distanciaCache, chave, { distancia, expiraEmMs: Date.now() + CACHE_TTL_MS });
  return distancia;
}
