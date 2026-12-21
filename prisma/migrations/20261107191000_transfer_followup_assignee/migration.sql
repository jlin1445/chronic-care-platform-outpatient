ALTER TABLE "patient_transfer_requests" ADD COLUMN "followUpAssignedTo" UUID;
ALTER TABLE "patient_transfer_requests" ADD COLUMN "followUpAssignedAt" TIMESTAMPTZ(6);
CREATE INDEX "patient_transfer_requests_tenantId_followUpAssignedTo_idx" ON "patient_transfer_requests"("tenantId", "followUpAssignedTo");
