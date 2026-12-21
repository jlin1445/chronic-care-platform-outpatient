CREATE TABLE "data_import_batches" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenantId" VARCHAR(80) NOT NULL,
  "organizationId" VARCHAR(80),
  "uploadedBy" VARCHAR(80) NOT NULL,
  "fileName" VARCHAR(255) NOT NULL,
  "sourceType" VARCHAR(20) NOT NULL DEFAULT 'excel',
  "status" VARCHAR(20) NOT NULL DEFAULT 'completed',
  "totalRows" INTEGER NOT NULL DEFAULT 0,
  "importedRows" INTEGER NOT NULL DEFAULT 0,
  "skippedRows" INTEGER NOT NULL DEFAULT 0,
  "errorRows" INTEGER NOT NULL DEFAULT 0,
  "importedIds" JSONB NOT NULL DEFAULT '[]',
  "rolledBackAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "data_import_batches_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "data_import_batches_tenantId_organizationId_createdAt_idx"
  ON "data_import_batches"("tenantId", "organizationId", "createdAt");
