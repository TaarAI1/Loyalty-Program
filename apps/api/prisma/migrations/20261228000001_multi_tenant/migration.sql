-- Multi-tenant foundation: shared database, tenant_id on every business row.

CREATE TABLE IF NOT EXISTS "tenants" (
  "id" UUID NOT NULL,
  "name" VARCHAR(150) NOT NULL,
  "slug" VARCHAR(80) NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'active',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "tenants_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "tenants_slug_key" ON "tenants"("slug");

CREATE TABLE IF NOT EXISTS "tenant_api_keys" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "name" VARCHAR(100) NOT NULL,
  "key_hash" VARCHAR(128) NOT NULL,
  "key_prefix" VARCHAR(16) NOT NULL,
  "last_used_at" TIMESTAMP(3),
  "revoked_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "tenant_api_keys_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "tenant_api_keys_tenant_id_idx" ON "tenant_api_keys"("tenant_id");
CREATE INDEX IF NOT EXISTS "tenant_api_keys_key_hash_idx" ON "tenant_api_keys"("key_hash");

ALTER TABLE "tenant_api_keys"
  ADD CONSTRAINT "tenant_api_keys_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "tenants" ("id", "name", "slug", "status")
VALUES ('00000000-0000-4000-8000-000000000001', 'Default Client', 'default', 'active')
ON CONFLICT ("id") DO NOTHING;

-- Add tenant_id as nullable, backfill, then enforce NOT NULL.
ALTER TABLE "loyalty_tiers" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "customer_notes" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "transaction_items" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "points_ledger" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "points_expiry" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "whatsapp_config" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "sms_config" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "email_config" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "oracle_config" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "notification_logs" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "forensic_alerts" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "points_rules" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "audit_log" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "webhook_logs" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "survey_questions" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "survey_forms" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "survey_form_questions" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "pending_surveys" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "form_assignments" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
ALTER TABLE "form_responses" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;

UPDATE "loyalty_tiers" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "customers" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "customer_notes" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "transactions" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "transaction_items" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "points_ledger" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "points_expiry" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "whatsapp_config" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "sms_config" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "email_config" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "oracle_config" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "notification_logs" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "forensic_alerts" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "points_rules" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "campaigns" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "users" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL AND "role" <> 'platform_admin';
UPDATE "audit_log" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "webhook_logs" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "survey_questions" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "survey_forms" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "survey_form_questions" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "devices" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "pending_surveys" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "form_assignments" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "form_responses" SET "tenant_id" = '00000000-0000-4000-8000-000000000001' WHERE "tenant_id" IS NULL;

ALTER TABLE "loyalty_tiers" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "customers" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "customer_notes" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "transactions" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "transaction_items" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "points_ledger" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "points_expiry" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "whatsapp_config" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "sms_config" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "email_config" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "oracle_config" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "notification_logs" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "forensic_alerts" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "points_rules" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "campaigns" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "audit_log" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "webhook_logs" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "survey_questions" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "survey_forms" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "survey_form_questions" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "devices" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "pending_surveys" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "form_assignments" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "form_responses" ALTER COLUMN "tenant_id" SET NOT NULL;

-- Drop global unique constraints that would collide across tenants.
DROP INDEX IF EXISTS "loyalty_tiers_name_key";
DROP INDEX IF EXISTS "customers_retailpro_id_key";
DROP INDEX IF EXISTS "customers_mobile_country_key";
DROP INDEX IF EXISTS "idx_retailpro_id";
DROP INDEX IF EXISTS "transactions_retailpro_transaction_id_key";
DROP INDEX IF EXISTS "form_responses_transaction_id_key";

CREATE UNIQUE INDEX "loyalty_tiers_tenant_id_name_key" ON "loyalty_tiers"("tenant_id", "name");
CREATE UNIQUE INDEX "customers_tenant_id_mobile_number_country_code_key" ON "customers"("tenant_id", "mobile_number", "country_code");
CREATE UNIQUE INDEX "customers_tenant_id_retailpro_id_key" ON "customers"("tenant_id", "retailpro_id");
CREATE UNIQUE INDEX "transactions_tenant_id_retailpro_transaction_id_key" ON "transactions"("tenant_id", "retailpro_transaction_id");
CREATE UNIQUE INDEX "form_responses_tenant_id_transaction_id_key" ON "form_responses"("tenant_id", "transaction_id") WHERE "transaction_id" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "transactions_retailpro_transaction_id_idx" ON "transactions"("retailpro_transaction_id");

CREATE UNIQUE INDEX "whatsapp_config_tenant_id_key" ON "whatsapp_config"("tenant_id");
CREATE UNIQUE INDEX "sms_config_tenant_id_key" ON "sms_config"("tenant_id");
CREATE UNIQUE INDEX "email_config_tenant_id_key" ON "email_config"("tenant_id");
CREATE UNIQUE INDEX "oracle_config_tenant_id_key" ON "oracle_config"("tenant_id");

CREATE INDEX IF NOT EXISTS "loyalty_tiers_tenant_id_idx" ON "loyalty_tiers"("tenant_id");
CREATE INDEX IF NOT EXISTS "customers_tenant_id_idx" ON "customers"("tenant_id");
CREATE INDEX IF NOT EXISTS "customer_notes_tenant_id_idx" ON "customer_notes"("tenant_id");
CREATE INDEX IF NOT EXISTS "transactions_tenant_id_idx" ON "transactions"("tenant_id");
CREATE INDEX IF NOT EXISTS "transaction_items_tenant_id_idx" ON "transaction_items"("tenant_id");
CREATE INDEX IF NOT EXISTS "points_ledger_tenant_id_idx" ON "points_ledger"("tenant_id");
CREATE INDEX IF NOT EXISTS "points_expiry_tenant_id_idx" ON "points_expiry"("tenant_id");
CREATE INDEX IF NOT EXISTS "notification_logs_tenant_id_idx" ON "notification_logs"("tenant_id");
CREATE INDEX IF NOT EXISTS "forensic_alerts_tenant_id_idx" ON "forensic_alerts"("tenant_id");
CREATE INDEX IF NOT EXISTS "points_rules_tenant_id_idx" ON "points_rules"("tenant_id");
CREATE INDEX IF NOT EXISTS "campaigns_tenant_id_idx" ON "campaigns"("tenant_id");
CREATE INDEX IF NOT EXISTS "users_tenant_id_idx" ON "users"("tenant_id");
CREATE INDEX IF NOT EXISTS "audit_log_tenant_id_idx" ON "audit_log"("tenant_id");
CREATE INDEX IF NOT EXISTS "webhook_logs_tenant_id_idx" ON "webhook_logs"("tenant_id");
CREATE INDEX IF NOT EXISTS "survey_questions_tenant_id_idx" ON "survey_questions"("tenant_id");
CREATE INDEX IF NOT EXISTS "survey_forms_tenant_id_idx" ON "survey_forms"("tenant_id");
CREATE INDEX IF NOT EXISTS "survey_form_questions_tenant_id_idx" ON "survey_form_questions"("tenant_id");
CREATE INDEX IF NOT EXISTS "devices_tenant_id_idx" ON "devices"("tenant_id");
CREATE INDEX IF NOT EXISTS "pending_surveys_tenant_id_idx" ON "pending_surveys"("tenant_id");
CREATE INDEX IF NOT EXISTS "form_assignments_tenant_id_idx" ON "form_assignments"("tenant_id");
CREATE INDEX IF NOT EXISTS "form_responses_tenant_id_idx" ON "form_responses"("tenant_id");

ALTER TABLE "users"
  ADD CONSTRAINT "users_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Config rows are no longer singleton id=1. Keep existing ids; new tenants get new serial ids.
ALTER TABLE "whatsapp_config" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "sms_config" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "email_config" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "oracle_config" ALTER COLUMN "id" DROP DEFAULT;

CREATE SEQUENCE IF NOT EXISTS "whatsapp_config_id_seq";
CREATE SEQUENCE IF NOT EXISTS "sms_config_id_seq";
CREATE SEQUENCE IF NOT EXISTS "email_config_id_seq";
CREATE SEQUENCE IF NOT EXISTS "oracle_config_id_seq";

SELECT setval('whatsapp_config_id_seq', COALESCE((SELECT MAX(id) FROM "whatsapp_config"), 1));
SELECT setval('sms_config_id_seq', COALESCE((SELECT MAX(id) FROM "sms_config"), 1));
SELECT setval('email_config_id_seq', COALESCE((SELECT MAX(id) FROM "email_config"), 1));
SELECT setval('oracle_config_id_seq', COALESCE((SELECT MAX(id) FROM "oracle_config"), 1));

ALTER TABLE "whatsapp_config" ALTER COLUMN "id" SET DEFAULT nextval('whatsapp_config_id_seq');
ALTER TABLE "sms_config" ALTER COLUMN "id" SET DEFAULT nextval('sms_config_id_seq');
ALTER TABLE "email_config" ALTER COLUMN "id" SET DEFAULT nextval('email_config_id_seq');
ALTER TABLE "oracle_config" ALTER COLUMN "id" SET DEFAULT nextval('oracle_config_id_seq');

ALTER SEQUENCE "whatsapp_config_id_seq" OWNED BY "whatsapp_config"."id";
ALTER SEQUENCE "sms_config_id_seq" OWNED BY "sms_config"."id";
ALTER SEQUENCE "email_config_id_seq" OWNED BY "email_config"."id";
ALTER SEQUENCE "oracle_config_id_seq" OWNED BY "oracle_config"."id";
