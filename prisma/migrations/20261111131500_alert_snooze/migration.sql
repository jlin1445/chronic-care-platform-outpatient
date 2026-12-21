ALTER TABLE "alerts"
ADD COLUMN "snoozedUntil" TIMESTAMPTZ(6),
ADD COLUMN "snoozeReason" TEXT;
