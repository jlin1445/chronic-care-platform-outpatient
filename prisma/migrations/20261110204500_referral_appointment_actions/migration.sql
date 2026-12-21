ALTER TABLE "referrals"
ADD COLUMN "appointmentStatus" VARCHAR(20),
ADD COLUMN "patientConfirmedAt" TIMESTAMPTZ(6),
ADD COLUMN "appointmentCancelledAt" TIMESTAMPTZ(6),
ADD COLUMN "appointmentCancelReason" TEXT,
ADD COLUMN "appointmentRemindedAt" TIMESTAMPTZ(6);
