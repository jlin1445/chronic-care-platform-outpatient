ALTER TABLE "organization_profile_changes"
    ADD COLUMN IF NOT EXISTS "lastRemindedAt" TIMESTAMPTZ(6),
    ADD COLUMN IF NOT EXISTS "remindedCount" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "escalatedAt" TIMESTAMPTZ(6);
CREATE INDEX IF NOT EXISTS "organization_profile_changes_pending_age_idx"
    ON "organization_profile_changes"("tenantId", "status", "requestedAt");