ALTER TABLE "patient_invites" ADD COLUMN IF NOT EXISTS "pathwayJson" JSONB;
ALTER TABLE "patient_invites" ADD COLUMN IF NOT EXISTS "pathwayVersion" VARCHAR(30);
