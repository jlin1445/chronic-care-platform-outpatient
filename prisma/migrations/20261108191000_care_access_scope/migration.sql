ALTER TABLE "patient_care_access"
ADD COLUMN "dataScopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "purpose" VARCHAR(30) NOT NULL DEFAULT 'care',
ADD COLUMN "expiresAt" TIMESTAMPTZ(6);

UPDATE "patient_care_access"
SET "dataScopes" = ARRAY['all']::TEXT[]
WHERE cardinality("dataScopes") = 0;
