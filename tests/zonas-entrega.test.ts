import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bairroJaCadastrado,
  buracosDeCobertura,
  chaveBairro,
  coberturaPercentual,
  conflitoComIntervalo,
  detectarConflitos,
  encontrarZonaPorBairro,
  formatarCep,
  FORTALEZA_CEP,
  mensagemConflito,
  normalizarBairro,
  selecionarZonaLocal,
  sobreposicaoEntre,
  type FaixaEntrega,
} from "../lib/zonas-entrega";

function faixa(parcial: Partial<FaixaEntrega>): FaixaEntrega {
  return {
    id: parcial.id ?? parcial.name ?? "x",
    name: "Faixa",
    postalCodeStart: "60000000",
    postalCodeEnd: "60099999",
    priceInCents: 1000,
    active: true,
    ...parcial,
  };
}

describe("formatarCep", () => {
  it("formata 8 dígitos como 00000-000", () => {
    assert.equal(formatarCep("60000000"), "60000-000");
    assert.equal(formatarCep("61599999"), "61599-999");
  });
  it("mantém entrada inválida como veio", () => {
    assert.equal(formatarCep("123"), "123");
  });
});

describe("sobreposicaoEntre", () => {
  it("retorna o trecho cruzado", () => {
    assert.deepEqual(
      sobreposicaoEntre({ start: "60000000", end: "60199999" }, { start: "60100000", end: "60399999" }),
      { start: "60100000", end: "60199999" },
    );
  });
  it("faixas encostadas não se sobrepõem", () => {
    assert.equal(
      sobreposicaoEntre({ start: "60000000", end: "60099999" }, { start: "60100000", end: "60199999" }),
      null,
    );
  });
});

describe("detectarConflitos", () => {
  it("acha pares de faixas ativas sobrepostas e ignora inativas", () => {
    const conflitos = detectarConflitos([
      faixa({ id: "1", name: "Centro", postalCodeStart: "60000000", postalCodeEnd: "60199999" }),
      faixa({ id: "2", name: "Aldeota", postalCodeStart: "60100000", postalCodeEnd: "60299999" }),
      faixa({ id: "3", name: "Antiga", postalCodeStart: "60050000", postalCodeEnd: "60059999", active: false }),
      faixa({ id: "4", name: "Sul", postalCodeStart: "60800000", postalCodeEnd: "60899999" }),
    ]);
    assert.equal(conflitos.length, 1);
    assert.equal(conflitos[0].a.name, "Centro");
    assert.equal(conflitos[0].b.name, "Aldeota");
    assert.deepEqual(conflitos[0].sobreposicao, { start: "60100000", end: "60199999" });
  });
});

describe("conflitoComIntervalo", () => {
  const faixas = [
    faixa({ id: "1", name: "Centro", postalCodeStart: "60000000", postalCodeEnd: "60199999", priceInCents: 1200 }),
  ];
  it("nomeia a faixa que bloqueia Fortaleza inteira", () => {
    const conflito = conflitoComIntervalo(faixas, FORTALEZA_CEP);
    assert.equal(conflito?.faixa.name, "Centro");
    assert.deepEqual(conflito?.sobreposicao, { start: "60000000", end: "60199999" });
  });
  it("ignora a própria faixa em edição", () => {
    assert.equal(
      conflitoComIntervalo(faixas, { start: "60000000", end: "60199999" }, "1"),
      null,
    );
  });
  it("sem cruzamento, sem conflito", () => {
    assert.equal(conflitoComIntervalo(faixas, { start: "60200000", end: "61599999" }), null);
  });
});

describe("buracosDeCobertura e coberturaPercentual", () => {
  it("sem faixas, Fortaleza inteira é um buraco só", () => {
    assert.deepEqual(buracosDeCobertura([]), [FORTALEZA_CEP]);
    assert.equal(coberturaPercentual([]), 0);
  });
  it("faixa única de Fortaleza cobre 100%, sem buracos", () => {
    const faixas = [faixa({ name: "Fortaleza", postalCodeStart: "60000000", postalCodeEnd: "61599999" })];
    assert.deepEqual(buracosDeCobertura(faixas), []);
    assert.equal(coberturaPercentual(faixas), 100);
  });
  it("faixas seguidas cobrem tudo sem conflito", () => {
    const faixas = [
      faixa({ id: "1", postalCodeStart: "60000000", postalCodeEnd: "60799999" }),
      faixa({ id: "2", postalCodeStart: "60800000", postalCodeEnd: "61599999" }),
    ];
    assert.deepEqual(buracosDeCobertura(faixas), []);
    assert.equal(detectarConflitos(faixas).length, 0);
  });
  it("calcula buracos entre faixas e nas pontas", () => {
    const faixas = [
      faixa({ id: "1", postalCodeStart: "60100000", postalCodeEnd: "60299999" }),
      faixa({ id: "2", postalCodeStart: "60800000", postalCodeEnd: "60899999" }),
    ];
    assert.deepEqual(buracosDeCobertura(faixas), [
      { start: "60000000", end: "60099999" },
      { start: "60300000", end: "60799999" },
      { start: "60900000", end: "61599999" },
    ]);
    const cobertura = coberturaPercentual(faixas);
    assert.ok(cobertura > 0 && cobertura < 100);
  });
  it("faixa fora de Fortaleza não conta para a cobertura", () => {
    const faixas = [faixa({ postalCodeStart: "61600000", postalCodeEnd: "61999999" })];
    assert.deepEqual(buracosDeCobertura(faixas), [FORTALEZA_CEP]);
  });
  it("faixa inativa não cobre", () => {
    const faixas = [faixa({ postalCodeStart: "60000000", postalCodeEnd: "61599999", active: false })];
    assert.equal(coberturaPercentual(faixas), 0);
  });
});

describe("mensagemConflito", () => {
  it("nomeia faixa, intervalo, preço e trecho sobreposto", () => {
    const mensagem = mensagemConflito(
      faixa({ name: "Centro", postalCodeStart: "60000000", postalCodeEnd: "60199999", priceInCents: 1200 }),
      { start: "60000000", end: "60199999" },
    );
    assert.match(mensagem, /Centro/);
    assert.match(mensagem, /60000-000 a 60199-999/);
    assert.match(mensagem, /12,00/);
  });
});

describe("normalizarBairro", () => {
  it("remove acento, caixa e espaços repetidos", () => {
    assert.equal(normalizarBairro("  Parque   Santa Maria "), "parque santa maria");
    assert.equal(normalizarBairro("JOSÉ DE ALENCAR"), "jose de alencar");
    assert.equal(normalizarBairro("Álvaro Weyne"), "alvaro weyne");
  });
  it("remove o prefixo genérico bairro", () => {
    assert.equal(normalizarBairro("Bairro Aldeota"), "aldeota");
  });
  it("vazio continua vazio", () => {
    assert.equal(normalizarBairro("   "), "");
  });
});

describe("entrega por bairro", () => {
  const zonas = [
    faixa({ id: "1", name: "Aldeota", neighborhood: "aldeota", postalCodeStart: null, postalCodeEnd: null, priceInCents: 1200 }),
    faixa({ id: "2", name: "Centro", neighborhood: null, postalCodeStart: "60000000", postalCodeEnd: "60099999", priceInCents: 800 }),
    faixa({ id: "3", name: "Meireles", neighborhood: "meireles", postalCodeStart: null, postalCodeEnd: null, active: false }),
  ];

  it("casa o bairro do CEP ignorando acento e caixa", () => {
    assert.equal(encontrarZonaPorBairro(zonas, "ALDEOTA")?.priceInCents, 1200);
    assert.equal(selecionarZonaLocal(zonas, "Aldeota", "60150000")?.id, "1");
  });

  it("zona legada sem neighborhood casa pelo nome", () => {
    assert.equal(encontrarZonaPorBairro(zonas, "centro")?.id, "2");
  });

  it("bairro inativo não entrega local", () => {
    assert.equal(encontrarZonaPorBairro(zonas, "Meireles"), null);
    assert.equal(selecionarZonaLocal(zonas, "Meireles", "60170000"), null);
  });

  it("bairro não cadastrado sem faixa legada = sem entrega local", () => {
    assert.equal(selecionarZonaLocal(zonas, "Messejana", "60840000"), null);
  });

  it("fallback legado: faixa antiga cobre CEP de bairro não cadastrado", () => {
    assert.equal(selecionarZonaLocal(zonas, "Jacarecanga", "60050000")?.id, "2");
  });

  it("bairro cadastrado vence a faixa legada", () => {
    const comFaixa = [
      faixa({ id: "9", name: "Fortaleza", neighborhood: null, postalCodeStart: "60000000", postalCodeEnd: "61599999", priceInCents: 1500 }),
      ...zonas,
    ];
    assert.equal(selecionarZonaLocal(comFaixa, "Aldeota", "60150000")?.priceInCents, 1200);
  });

  it("duplicidade detecta bairro existente, ativo ou não, exceto o próprio", () => {
    assert.equal(bairroJaCadastrado(zonas, "aldeota")?.id, "1");
    assert.equal(bairroJaCadastrado(zonas, "Meireles")?.id, "3");
    assert.equal(bairroJaCadastrado(zonas, "Centro")?.id, "2");
    assert.equal(bairroJaCadastrado(zonas, "Aldeota", "1"), null);
    assert.equal(bairroJaCadastrado(zonas, "Messejana"), null);
  });
});

describe("aliases de bairro (SIMDA x nome que o CEP retorna)", () => {
  const oficiais = [
    "Sapiranga Coité", "São Gerardo Alagadiço", "Rachel de Queiroz",
    "Bairro de Lourdes", "Conjunto Ceará I", "Jóquei Clube",
    "Manoel Dias Branco", "Praia do Futuro I", "Prefeito José Walter",
    "Vila Manoel Sátiro", "Cidade dos Funcionários",
  ].map((name, i) => faixa({
    id: `a${i}`, name, neighborhood: chaveBairro(name),
    postalCodeStart: null, postalCodeEnd: null, priceInCents: 1000 + i,
  }));

  it("chaveBairro aplica alias dos dois lados", () => {
    assert.equal(chaveBairro("Sapiranga"), "sapiranga coite");
    assert.equal(chaveBairro("Sapiranga Coité"), "sapiranga coite");
    assert.equal(chaveBairro("Bairro de Lourdes"), "bairro de lourdes");
    assert.equal(chaveBairro("Lourdes"), "bairro de lourdes");
    assert.equal(chaveBairro("Aldeota"), "aldeota");
  });

  it("bairro do CEP casa com o cadastro oficial via alias", () => {
    const casos: Array<[string, string]> = [
      ["Sapiranga", "Sapiranga Coité"],
      ["São Gerardo", "São Gerardo Alagadiço"],
      ["Alagadiço", "São Gerardo Alagadiço"],
      ["Dendê", "Rachel de Queiroz"],
      ["De Lourdes", "Bairro de Lourdes"],
      ["Lourdes", "Bairro de Lourdes"],
      ["Conjunto Ceará", "Conjunto Ceará I"],
      ["Jockey Clube", "Jóquei Clube"],
      ["Manuel Dias Branco", "Manoel Dias Branco"],
      ["Praia do Futuro", "Praia do Futuro I"],
      ["Praia do Futuro II", "Praia do Futuro I"],
      ["José Walter", "Prefeito José Walter"],
      ["Manoel Sátiro", "Vila Manoel Sátiro"],
      ["Cidade dos Funcionários", "Cidade dos Funcionários"],
    ];
    for (const [doCep, oficial] of casos) {
      assert.equal(encontrarZonaPorBairro(oficiais, doCep)?.name, oficial, doCep);
    }
  });

  it("alias também vale no lado cadastrado", () => {
    const zonas = [faixa({
      id: "s", name: "Sapiranga", neighborhood: "sapiranga",
      postalCodeStart: null, postalCodeEnd: null,
    })];
    assert.equal(encontrarZonaPorBairro(zonas, "Sapiranga Coité")?.id, "s");
  });

  it("match exato vence o alias (Praia do Futuro II cadastrado separado)", () => {
    const zonas = [
      ...oficiais,
      faixa({
        id: "pf2", name: "Praia do Futuro II", neighborhood: "praia do futuro ii",
        postalCodeStart: null, postalCodeEnd: null, priceInCents: 2500,
      }),
    ];
    assert.equal(encontrarZonaPorBairro(zonas, "Praia do Futuro II")?.id, "pf2");
    assert.equal(encontrarZonaPorBairro(zonas, "Praia do Futuro")?.name, "Praia do Futuro I");
  });

  it("duplicidade enxerga alias", () => {
    assert.equal(bairroJaCadastrado(oficiais, "Sapiranga")?.name, "Sapiranga Coité");
    assert.equal(bairroJaCadastrado(oficiais, "Dendê")?.name, "Rachel de Queiroz");
    assert.equal(bairroJaCadastrado(oficiais, "Messejana"), null);
  });
});

describe("lista oficial de bairros de Fortaleza (SIMDA)", () => {
  it("117 bairros, sem duplicados normalizados, em ordem alfabética", async () => {
    const { BAIRROS_FORTALEZA } = await import("../lib/bairros-fortaleza");
    assert.equal(BAIRROS_FORTALEZA.length, 117);
    const chaves = BAIRROS_FORTALEZA.map((bairro) => chaveBairro(bairro));
    assert.equal(new Set(chaves).size, BAIRROS_FORTALEZA.length);
    const ordenada = [...BAIRROS_FORTALEZA].sort((a, b) => a.localeCompare(b, "pt-BR"));
    assert.deepEqual(BAIRROS_FORTALEZA, ordenada);
    assert.ok(BAIRROS_FORTALEZA.includes("Bairro de Lourdes"));
    assert.ok(BAIRROS_FORTALEZA.includes("Sapiranga Coité"));
  });
});
