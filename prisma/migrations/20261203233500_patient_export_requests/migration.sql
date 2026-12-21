CREATE TABLE "patient_export_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenantId" VARCHAR(80) NOT NULL,
  "organizationId" VARCHAR(80),
  "requestedBy" VARCHAR(80) NOT NULL,
  "patientIds" JSONB NOT NULL,
  "fromDate" DATE,
  "toDate" DATE,
  "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
  "reviewedBy" VARCHAR(80),
  "reviewedAt" TIMESTAMPTZ(6),
  "reviewNote" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "patient_export_requests_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "patient_export_requests_tenantId_status_createdAt_idx"
  ON "patient_export_requests"("tenantId", "status", "createdAt");
CREATE INDEX "patient_export_requests_requestedBy_createdAt_idx"
  ON "patient_export_requests"("requestedBy", "createdAt");
