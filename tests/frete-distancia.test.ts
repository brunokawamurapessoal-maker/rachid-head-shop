import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  ConfigFormulaFrete,
  calcularFrete,
  decidirEntregaLocal,
  haversineKm,
  parseCoordenadasBrasilApi,
  parseDistanciaOsrmKm,
} from "../lib/frete-distancia";
import { FaixaEntrega } from "../lib/zonas-entrega";

const base = {
  distanciaKm: 10,
  consumoKmPorLitro: 10,
  precoCombustivelCentavos: 600,
  idaEVolta: true,
  taxaFixaCentavos: 0,
  margemPercentual: 0,
  minimoCentavos: 0,
  arredondamentoCentavos: 50,
};

describe("calcularFrete", () => {
  test("ida e volta: 10 km, 10 km/L, R$ 6,00/L = 20 km, 2 L, R$ 12,00", () => {
    const resultado = calcularFrete(base);
    assert.equal(resultado?.kmConsiderados, 20);
    assert.equal(resultado?.litros, 2);
    assert.equal(resultado?.custoCombustivelCentavos, 1200);
    assert.equal(resultado?.totalCentavos, 1200);
  });

  test("só ida cobra metade dos km", () => {
    const resultado = calcularFrete({ ...base, idaEVolta: false });
    assert.equal(resultado?.kmConsiderados, 10);
    assert.equal(resultado?.totalCentavos, 600);
  });

  test("taxa fixa e margem entram antes do arredondamento", () => {
    // (1200 + 500) × 1,10 = 1870 → arredonda p/ cima em R$ 0,50 = 1900.
    const resultado = calcularFrete({ ...base, taxaFixaCentavos: 500, margemPercentual: 10 });
    assert.equal(resultado?.totalCentavos, 1900);
  });

  test("valor mínimo vence cálculo menor", () => {
    const resultado = calcularFrete({ ...base, distanciaKm: 1, minimoCentavos: 1500 });
    assert.equal(resultado?.totalCentavos, 1500);
  });

  test("arredondamentos de R$ 0,10 e R$ 1,00", () => {
    const parametros = { ...base, distanciaKm: 3.3, idaEVolta: false };
    // 3,3 km ÷ 10 km/L × 600 = 198 centavos.
    assert.equal(calcularFrete({ ...parametros, arredondamentoCentavos: 10 })?.totalCentavos, 200);
    assert.equal(calcularFrete({ ...parametros, arredondamentoCentavos: 100 })?.totalCentavos, 200);
    assert.equal(calcularFrete({ ...parametros, arredondamentoCentavos: 50 })?.totalCentavos, 200);
  });

  test("distância zero com mínimo cobra o mínimo", () => {
    assert.equal(calcularFrete({ ...base, distanciaKm: 0, minimoCentavos: 800 })?.totalCentavos, 800);
  });

  test("entradas inválidas retornam null", () => {
    assert.equal(calcularFrete({ ...base, distanciaKm: -1 }), null);
    assert.equal(calcularFrete({ ...base, consumoKmPorLitro: 0 }), null);
    assert.equal(calcularFrete({ ...base, precoCombustivelCentavos: 0 }), null);
    assert.equal(calcularFrete({ ...base, taxaFixaCentavos: -100 }), null);
    assert.equal(calcularFrete({ ...base, margemPercentual: -5 }), null);
    assert.equal(calcularFrete({ ...base, minimoCentavos: -1 }), null);
    assert.equal(calcularFrete({ ...base, arredondamentoCentavos: 0 }), null);
    assert.equal(calcularFrete({ ...base, distanciaKm: Number.NaN }), null);
  });
});

describe("haversine e parsers de distância", () => {
  test("1 grau de latitude ≈ 111,2 km", () => {
    const distancia = haversineKm({ latitude: 0, longitude: 0 }, { latitude: 1, longitude: 0 });
    assert.ok(Math.abs(distancia - 111.195) < 0.1, `distância ${distancia}`);
  });

  test("mesmo ponto = 0 km", () => {
    const ponto = { latitude: -3.71722, longitude: -38.54306 };
    assert.equal(haversineKm(ponto, ponto), 0);
  });

  test("parseCoordenadasBrasilApi lê location.coordinates como texto", () => {
    const coordenadas = parseCoordenadasBrasilApi({
      cep: "60191365",
      location: { type: "Point", coordinates: { latitude: "-3.71722", longitude: "-38.54306" } },
    });
    assert.deepEqual(coordenadas, { latitude: -3.71722, longitude: -38.54306 });
    assert.equal(parseCoordenadasBrasilApi({ location: { coordinates: {} } }), null);
    assert.equal(parseCoordenadasBrasilApi({}), null);
    assert.equal(parseCoordenadasBrasilApi(null), null);
  });

  test("parseDistanciaOsrmKm converte metros para km", () => {
    assert.equal(parseDistanciaOsrmKm({ routes: [{ distance: 12345 }] }), 12.345);
    assert.equal(parseDistanciaOsrmKm({ routes: [] }), null);
    assert.equal(parseDistanciaOsrmKm({}), null);
  });
});

const formulaAtiva: ConfigFormulaFrete = {
  ativo: true,
  consumoKmPorLitro: 10,
  precoCombustivelCentavos: 600,
  idaEVolta: true,
  taxaFixaCentavos: 0,
  margemPercentual: 0,
  minimoCentavos: 0,
  arredondamentoCentavos: 50,
};

function zona(parcial: Partial<FaixaEntrega>): FaixaEntrega {
  return {
    name: "Aldeota",
    neighborhood: "aldeota",
    postalCodeStart: null,
    postalCodeEnd: null,
    priceInCents: 1000,
    active: true,
    ...parcial,
  };
}

describe("decidirEntregaLocal (precedência)", () => {
  test("automático vence valor manual quando há distância", () => {
    const decisao = decidirEntregaLocal({
      zonas: [zona({})],
      bairro: "Aldeota",
      cep: "60150000",
      formula: formulaAtiva,
      distanciaKm: 10,
      fonteDistancia: "rota",
    });
    assert.equal(decisao.tipo, "automatico");
    if (decisao.tipo === "automatico") {
      assert.equal(decisao.priceInCents, 1200);
      assert.equal(decisao.nome, "Aldeota");
      assert.equal(decisao.calculo.litros, 2);
    }
  });

  test("distância cadastrada usa a fórmula mesmo com automático desmarcado", () => {
    const decisao = decidirEntregaLocal({
      zonas: [zona({ distanceKm: 5 })],
      bairro: "Aldeota",
      cep: "60150000",
      formula: { ...formulaAtiva, ativo: false },
      distanciaKm: null,
    });
    assert.equal(decisao.tipo, "distancia_cadastrada");
    if (decisao.tipo === "distancia_cadastrada") {
      // 5 km ida e volta = 10 km ÷ 10 km/L = 1 L × R$ 6,00.
      assert.equal(decisao.priceInCents, 600);
      assert.equal(decisao.fonteDistancia, "cadastrada");
    }
  });

  test("distância cadastrada vence a rota automática", () => {
    const decisao = decidirEntregaLocal({
      zonas: [zona({ distanceKm: 5 })],
      bairro: "Aldeota",
      cep: "60150000",
      formula: formulaAtiva,
      distanciaKm: 10,
      fonteDistancia: "rota",
    });
    assert.equal(decisao.tipo, "distancia_cadastrada");
    if (decisao.tipo === "distancia_cadastrada") assert.equal(decisao.priceInCents, 600);
  });

  test("distância cadastrada sem parâmetros cai para a reserva; inativo bloqueia", () => {
    assert.deepEqual(decidirEntregaLocal({
      zonas: [zona({ distanceKm: 5 })], bairro: "Aldeota", cep: "60150000",
      formula: null, distanciaKm: null,
    }), { tipo: "manual", nome: "Aldeota", priceInCents: 1000 });

    assert.equal(decidirEntregaLocal({
      zonas: [zona({ distanceKm: 5, active: false })], bairro: "Aldeota",
      cep: "60150000", formula: formulaAtiva, distanciaKm: null,
    }).tipo, "inativo");
  });

  test("automático vale para bairro sem cadastro manual", () => {
    const decisao = decidirEntregaLocal({
      zonas: [],
      bairro: "Messejana",
      cep: "60840000",
      formula: formulaAtiva,
      distanciaKm: 15,
    });
    assert.equal(decisao.tipo, "automatico");
    if (decisao.tipo === "automatico") assert.equal(decisao.nome, "Messejana");
  });

  test("bairro cadastrado inativo bloqueia mesmo com automático", () => {
    const decisao = decidirEntregaLocal({
      zonas: [zona({ active: false })],
      bairro: "Aldeota",
      cep: "60150000",
      formula: formulaAtiva,
      distanciaKm: 10,
    });
    assert.equal(decisao.tipo, "inativo");
  });

  test("sem distância, cai para o valor manual do bairro", () => {
    const decisao = decidirEntregaLocal({
      zonas: [zona({})],
      bairro: "Aldeota",
      cep: "60150000",
      formula: formulaAtiva,
      distanciaKm: null,
    });
    assert.deepEqual(decisao, { tipo: "manual", nome: "Aldeota", priceInCents: 1000 });
  });

  test("fórmula desligada usa o manual; sem cadastro, legado; sem nada, nenhum", () => {
    const desligada = { ...formulaAtiva, ativo: false };
    assert.equal(decidirEntregaLocal({
      zonas: [zona({})], bairro: "Aldeota", cep: "60150000",
      formula: desligada, distanciaKm: 10,
    }).tipo, "manual");

    const legada = zona({
      name: "Faixa antiga", neighborhood: null,
      postalCodeStart: "60000000", postalCodeEnd: "61599999", priceInCents: 700,
    });
    assert.deepEqual(decidirEntregaLocal({
      zonas: [legada], bairro: "Messejana", cep: "60840000",
      formula: null, distanciaKm: null,
    }), { tipo: "legado", nome: "Faixa antiga", priceInCents: 700 });

    assert.equal(decidirEntregaLocal({
      zonas: [], bairro: "Messejana", cep: "60840000",
      formula: null, distanciaKm: null,
    }).tipo, "nenhum");
  });
});
