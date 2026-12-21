ALTER TABLE "patient_transfer_requests" ADD COLUMN "handoverJson" JSONB;
ALTER TABLE "patient_transfer_requests" ADD COLUMN "handoverSignedAt" TIMESTAMPTZ(6);
ALTER TABLE "patient_transfer_requests" ADD COLUMN "handoverSignedBy" UUID;
