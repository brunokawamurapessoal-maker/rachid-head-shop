-- Entregas por bairro: migração apenas aditiva, segura para o preview
-- compartilhar o banco de produção. Nenhum dado é apagado ou alterado;
-- as zonas antigas por faixa de CEP continuam valendo como fallback.
ALTER TABLE "DeliveryZone" ADD COLUMN "neighborhood" TEXT;
ALTER TABLE "DeliveryZone" ALTER COLUMN "postalCodeStart" DROP NOT NULL;
ALTER TABLE "DeliveryZone" ALTER COLUMN "postalCodeEnd" DROP NOT NULL;
CREATE UNIQUE INDEX "DeliveryZone_neighborhood_key" ON "DeliveryZone"("neighborhood") WHERE "neighborhood" IS NOT NULL;
CREATE INDEX "DeliveryZone_active_neighborhood_idx" ON "DeliveryZone"("active", "neighborhood");
