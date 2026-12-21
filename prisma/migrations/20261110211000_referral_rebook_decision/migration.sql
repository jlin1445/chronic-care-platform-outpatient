ALTER TABLE "referrals"
ADD COLUMN "rebookDecidedAt" TIMESTAMPTZ(6),
ADD COLUMN "rebookDeclineReason" TEXT,
ADD COLUMN "rebookRemindedAt" TIMESTAMPTZ(6);
