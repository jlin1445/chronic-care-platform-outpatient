ALTER TABLE "partner_follow_up_tasks"
  ADD COLUMN IF NOT EXISTS "patientRating" INTEGER,
  ADD COLUMN IF NOT EXISTS "patientFeedback" TEXT,
  ADD COLUMN IF NOT EXISTS "ratedAt" TIMESTAMPTZ(6);
