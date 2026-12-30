-- Client license window and inactive status.

ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "license_starts_at" TIMESTAMP(3);
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "license_ends_at" TIMESTAMP(3);

UPDATE "tenants"
SET
  "license_starts_at" = COALESCE("license_starts_at", "created_at"),
  "license_ends_at" = COALESCE("license_ends_at", "created_at" + INTERVAL '1 year')
WHERE "license_starts_at" IS NULL OR "license_ends_at" IS NULL;

UPDATE "tenants"
SET "status" = 'inactive'
WHERE "status" = 'suspended';
