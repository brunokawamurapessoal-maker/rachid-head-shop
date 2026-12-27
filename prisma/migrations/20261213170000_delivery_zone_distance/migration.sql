-- Bairro cadastrado passa a ter distância de ida a partir da loja (km);
-- o valor da entrega vira o resultado da fórmula sobre essa distância.
-- Migração apenas aditiva: priceInCents continua como reserva/legado e
-- nenhum dado é apagado ou alterado.
ALTER TABLE "DeliveryZone" ADD COLUMN "distanceKm" DOUBLE PRECISION;
