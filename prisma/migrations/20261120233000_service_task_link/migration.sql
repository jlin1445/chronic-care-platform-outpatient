ALTER TABLE "partner_follow_up_tasks"
  ADD COLUMN IF NOT EXISTS "serviceTaskId" UUID,
  ADD COLUMN IF NOT EXISTS "clinicianId" UUID;
