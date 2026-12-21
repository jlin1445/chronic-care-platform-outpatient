ALTER TABLE "service_packages"
  ADD COLUMN IF NOT EXISTS "benefitFrequenciesJson" JSONB;

ALTER TABLE "patient_service_subscriptions"
  ADD COLUMN IF NOT EXISTS "benefitFrequenciesJson" JSONB;

UPDATE "service_packages"
SET "benefitFrequenciesJson" = (
  SELECT jsonb_object_agg(value, 4)
  FROM jsonb_array_elements_text("benefitsJson") AS value
)
WHERE "benefitFrequenciesJson" IS NULL
  AND jsonb_typeof("benefitsJson") = 'array';
