CREATE TABLE "external_patient_identifiers" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenantId" VARCHAR(80) NOT NULL,
  "organizationId" VARCHAR(80),
  "patientId" VARCHAR(80) NOT NULL,
  "sourceSystem" VARCHAR(30) NOT NULL DEFAULT 'HIS',
  "externalPatientId" VARCHAR(100) NOT NULL,
  "createdBy" VARCHAR(80),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "external_patient_identifiers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "external_patient_identifiers_tenantId_sourceSystem_externalPatientId_key"
  ON "external_patient_identifiers"("tenantId", "sourceSystem", "externalPatientId");
CREATE INDEX "external_patient_identifiers_patientId_idx"
  ON "external_patient_identifiers"("patientId");
