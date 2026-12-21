CREATE TABLE IF NOT EXISTS "family_alert_deferrals" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "patientId" UUID NOT NULL,
  "recipientUserId" UUID NOT NULL,
  "alertId" UUID NOT NULL,
  "scheduledAt" TIMESTAMPTZ(6) NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sentAt" TIMESTAMPTZ(6),
  CONSTRAINT "family_alert_deferrals_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "family_alert_deferrals_alertId_recipientUserId_key"
  ON "family_alert_deferrals"("alertId", "recipientUserId");
CREATE INDEX IF NOT EXISTS "family_alert_deferrals_status_scheduledAt_idx"
  ON "family_alert_deferrals"("status", "scheduledAt");
