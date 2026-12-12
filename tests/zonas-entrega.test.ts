import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buracosDeCobertura,
  coberturaPercentual,
  conflitoComIntervalo,
  detectarConflitos,
  formatarCep,
  FORTALEZA_CEP,
  mensagemConflito,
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
