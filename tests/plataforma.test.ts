import assert from "node:assert/strict";
import test from "node:test";
import {
  canAccess, couponDiscountCents, etaMinutes, haversineKm, integrationStatus,
  loyaltyPoints, recommendations, simulateMargin,
} from "../lib/plataforma";

test("papéis: motoboy só vê entregas, proprietário vê tudo", () => {
  assert.equal(canAccess("motoboy", "entregas atribuídas"), true);
  assert.equal(canAccess("motoboy", "relatórios"), false);
  assert.equal(canAccess("proprietario", "mensalidade"), true);
});

test("cupom, fidelidade e simulador de margem", () => {
  assert.equal(couponDiscountCents(10000, 10, 500), 500);
  assert.equal(loyaltyPoints(25990), 25);
  const sim = simulateMargin({ priceCents: 10000, costCents: 5000, feePercent: 5, taxPercent: 5, deliveryFeeCents: 500, volume: 100 });
  assert.equal(sim.unitProfitCents, 3500);
  assert.equal(sim.monthlyProfitCents, 350000);
  assert.equal(sim.suggestedPriceCents(30), 9167);
});

test("rastreio: distância e ETA", () => {
  const km = haversineKm({ lat: -3.71722, lng: -38.54306 }, { lat: -3.72722, lng: -38.54306 });
  assert.ok(km > 1 && km < 1.3);
  assert.equal(etaMinutes(12, 24), 30);
});

test("recomendações e integrações honestas sem credencial", () => {
  const recs = recommendations({ lowStock: [{ name: "Produto A", stock: 0, minStock: 5 }], noCostCount: 2, pendingOrders: 1, repeatCustomers: 0, totalCustomers: 9 });
  assert.ok(recs.length >= 3);
  const status = integrationStatus({});
  assert.ok(status.every((item) => !item.connected && item.missing.length > 0));
});
