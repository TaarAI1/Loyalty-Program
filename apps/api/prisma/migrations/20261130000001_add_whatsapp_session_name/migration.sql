-- Optional WAHA session name (defaults to Taar_Consulting in application code)
ALTER TABLE "whatsapp_config" ADD COLUMN IF NOT EXISTS "session_name" VARCHAR(100);
