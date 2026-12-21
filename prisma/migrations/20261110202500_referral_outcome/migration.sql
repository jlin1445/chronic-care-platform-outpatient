ALTER TABLE "referrals"
ADD COLUMN "diagnosis" TEXT,
ADD COLUMN "treatment" TEXT,
ADD COLUMN "medicationPlan" TEXT,
ADD COLUMN "returnPlan" TEXT,
ADD COLUMN "followUpAt" TIMESTAMPTZ(6);
