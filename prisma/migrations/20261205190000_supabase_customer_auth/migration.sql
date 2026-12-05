ALTER TABLE "Customer"
  ALTER COLUMN "passwordHash" DROP NOT NULL,
  ADD COLUMN "authUserId" TEXT;

CREATE UNIQUE INDEX "Customer_authUserId_key" ON "Customer"("authUserId");
