ALTER TABLE "referrals"
ADD COLUMN "noShowReason" TEXT,
ADD COLUMN "rebookStatus" VARCHAR(20),
ADD COLUMN "rebookPreferredAt" TIMESTAMPTZ(6),
ADD COLUMN "rebookNote" TEXT,
ADD COLUMN "rebookRequestedAt" TIMESTAMPTZ(6);
