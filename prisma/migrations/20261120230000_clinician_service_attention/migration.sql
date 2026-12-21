ALTER TABLE "partner_follow_up_tasks"
  ADD COLUMN IF NOT EXISTS "clinicianAttention" VARCHAR(20),
  ADD COLUMN IF NOT EXISTS "clinicianNote" TEXT,
  ADD COLUMN IF NOT EXISTS "clinicianReviewedAt" TIMESTAMPTZ(6);
