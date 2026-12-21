ALTER TABLE "family_care_tasks"
  ADD COLUMN IF NOT EXISTS "reminderCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lastRemindedAt" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "escalatedAt" TIMESTAMPTZ(6);
CREATE INDEX IF NOT EXISTS "family_care_tasks_status_dueAt_idx"
  ON "family_care_tasks"("status", "dueAt");
