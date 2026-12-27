-- Fórmula do frete local por distância: migração apenas aditiva, segura
-- para o preview compartilhar o banco de produção. Nenhum dado é apagado
-- ou alterado; o cálculo nasce desligado (deliveryFormulaEnabled = false)
-- e o valor manual de cada bairro continua valendo até o Bruno ativar.
ALTER TABLE "StoreSettings" ADD COLUMN "deliveryFormulaEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "StoreSettings" ADD COLUMN "deliveryOriginAddress" TEXT;
ALTER TABLE "StoreSettings" ADD COLUMN "deliveryOriginPostalCode" TEXT;
ALTER TABLE "StoreSettings" ADD COLUMN "vehicleConsumptionKmPerLiter" DOUBLE PRECISION;
ALTER TABLE "StoreSettings" ADD COLUMN "fuelPriceInCents" INTEGER;
ALTER TABLE "StoreSettings" ADD COLUMN "deliveryRoundTrip" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "StoreSettings" ADD COLUMN "deliveryFixedFeeInCents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "StoreSettings" ADD COLUMN "deliveryMarginPercent" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "StoreSettings" ADD COLUMN "deliveryMinimumFeeInCents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "StoreSettings" ADD COLUMN "deliveryRoundingInCents" INTEGER NOT NULL DEFAULT 50;
