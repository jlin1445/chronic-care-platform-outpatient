-- CreateTable
CREATE TABLE "lifestyle_records" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "domain" VARCHAR(30) NOT NULL,
    "dataJson" JSONB NOT NULL,
    "recordedAt" TIMESTAMPTZ(6) NOT NULL,
    "source" VARCHAR(30) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lifestyle_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lifestyle_records_patientId_recordedAt_idx" ON "lifestyle_records"("patientId", "recordedAt");

-- CreateIndex
CREATE INDEX "lifestyle_records_patientId_domain_recordedAt_idx" ON "lifestyle_records"("patientId", "domain", "recordedAt");

-- AddForeignKey
ALTER TABLE "lifestyle_records" ADD CONSTRAINT "lifestyle_records_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
