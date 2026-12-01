-- AlterTable
ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "transaction_type" VARCHAR(20) NOT NULL DEFAULT 'sale';
ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "original_retailpro_id" VARCHAR(100);
ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "points_reversed" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "redeem_points_restored" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_original_retailpro_id" ON "transactions"("original_retailpro_id");
