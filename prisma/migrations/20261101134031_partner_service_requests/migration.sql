-- CreateTable
CREATE TABLE "partner_service_requests" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "partnerOrgId" UUID NOT NULL,
    "requestedBy" UUID NOT NULL,
    "scopesJson" JSONB NOT NULL,
    "note" TEXT NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "acceptedBy" UUID,
    "acceptedAt" TIMESTAMPTZ(6),
    "assignmentId" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_service_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "partner_service_requests_partnerOrgId_status_createdAt_idx" ON "partner_service_requests"("partnerOrgId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "partner_service_requests_patientId_createdAt_idx" ON "partner_service_requests"("patientId", "createdAt");

-- AddForeignKey
ALTER TABLE "partner_service_requests" ADD CONSTRAINT "partner_service_requests_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_service_requests" ADD CONSTRAINT "partner_service_requests_partnerOrgId_fkey" FOREIGN KEY ("partnerOrgId") REFERENCES "partner_organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
