-- Track whether the registration/welcome notification has been sent.
ALTER TABLE "customers" ADD COLUMN "welcome_sent_at" TIMESTAMP(3);

-- Existing customers were already onboarded; don't spam them with a welcome message.
UPDATE "customers" SET "welcome_sent_at" = "created_at" WHERE "welcome_sent_at" IS NULL;
