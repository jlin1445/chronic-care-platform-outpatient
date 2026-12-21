ALTER TABLE "service_packages"
  ADD COLUMN IF NOT EXISTS "frequency" VARCHAR(30);

UPDATE "service_packages"
SET "frequency" = 'monthly_once'
WHERE "frequency" IS NULL;
