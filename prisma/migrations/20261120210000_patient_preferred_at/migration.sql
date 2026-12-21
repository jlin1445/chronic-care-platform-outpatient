ALTER TABLE "partner_follow_up_tasks"
  ADD COLUMN IF NOT EXISTS "patientPreferredAt" TIMESTAMPTZ(6);
