ALTER TABLE "patient_transfer_requests" ADD COLUMN "handoverAcknowledgedAt" TIMESTAMPTZ(6);
ALTER TABLE "patient_transfer_requests" ADD COLUMN "handoverAcknowledgedBy" UUID;
