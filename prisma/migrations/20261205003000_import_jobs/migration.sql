CREATE TABLE "import_jobs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenantId" VARCHAR(80) NOT NULL,
  "organizationId" VARCHAR(80),
  "requestedBy" VARCHAR(80) NOT NULL,
  "requestedByRole" VARCHAR(30) NOT NULL,
  "fileName" VARCHAR(200) NOT NULL,
  "mimeType" VARCHAR(120),
  "fileData" BYTEA NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
  "resultJson" JSONB,
  "batchId" VARCHAR(80),
  "error" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "startedAt" TIMESTAMPTZ(6),
  "completedAt" TIMESTAMPTZ(6),
  CONSTRAINT "import_jobs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "import_jobs_tenantId_status_createdAt_idx"
  ON "import_jobs"("tenantId", "status", "createdAt");
CREATE INDEX "import_jobs_requestedBy_createdAt_idx"
  ON "import_jobs"("requestedBy", "createdAt");
