ALTER TABLE "patient_invites"
  ADD COLUMN IF NOT EXISTS "serviceDurationMonths" SMALLINT;

ALTER TABLE "service_packages"
  ADD COLUMN IF NOT EXISTS "durationOptionsJson" JSONB;

UPDATE "service_packages"
SET "durationOptionsJson" = '[3, 6, 12]'::jsonb
WHERE "durationOptionsJson" IS NULL;
