ALTER TABLE "patient_transfer_requests" ADD COLUMN "followUpEscalatedAt" TIMESTAMPTZ(6);
ALTER TABLE "patient_transfer_requests" ADD COLUMN "followUpEscalationCount" INTEGER NOT NULL DEFAULT 0;
