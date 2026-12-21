CREATE TABLE "export_jobs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenantId" VARCHAR(80) NOT NULL,
  "organizationId" VARCHAR(80),
  "requestedBy" VARCHAR(80) NOT NULL,
  "requestedByRole" VARCHAR(30) NOT NULL,
  "patientIds" JSONB NOT NULL,
  "fromDate" DATE,
  "toDate" DATE,
  "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
  "fileName" VARCHAR(200),
  "filePath" TEXT,
  "fileSize" INTEGER,
  "error" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "startedAt" TIMESTAMPTZ(6),
  "completedAt" TIMESTAMPTZ(6),
  "expiresAt" TIMESTAMPTZ(6),
  CONSTRAINT "export_jobs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "export_jobs_tenantId_status_createdAt_idx"
  ON "export_jobs"("tenantId", "status", "createdAt");
CREATE INDEX "export_jobs_requestedBy_createdAt_idx"
  ON "export_jobs"("requestedBy", "createdAt");
