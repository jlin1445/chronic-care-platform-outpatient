CREATE TYPE "TransferStatus" AS ENUM ('pending', 'released', 'accepted', 'rejected', 'cancelled');

CREATE TABLE "patient_transfer_requests" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "fromOrgId" VARCHAR(80),
    "toOrgId" VARCHAR(80) NOT NULL,
    "status" "TransferStatus" NOT NULL DEFAULT 'pending',
    "reason" TEXT,
    "requestedBy" UUID NOT NULL,
    "releasedAt" TIMESTAMPTZ(6),
    "releasedBy" UUID,
    "acceptedAt" TIMESTAMPTZ(6),
    "acceptedBy" UUID,
    "rejectedAt" TIMESTAMPTZ(6),
    "rejectedBy" UUID,
    "rejectedReason" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "patient_transfer_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "patient_transfer_requests_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "patient_transfer_requests_tenantId_status_createdAt_idx" ON "patient_transfer_requests"("tenantId", "status", "createdAt");
CREATE INDEX "patient_transfer_requests_tenantId_toOrgId_status_idx" ON "patient_transfer_requests"("tenantId", "toOrgId", "status");
