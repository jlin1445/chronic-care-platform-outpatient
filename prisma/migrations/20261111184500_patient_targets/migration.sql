CREATE TABLE "patient_targets" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "patientId" UUID NOT NULL,
  "ldlTarget" DECIMAL(6, 2),
  "uricAcidTarget" DECIMAL(8, 1),
  "note" TEXT,
  "updatedBy" UUID,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "patient_targets_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "patient_targets_patientId_key" ON "patient_targets"("patientId");
ALTER TABLE "patient_targets" ADD CONSTRAINT "patient_targets_patientId_fkey"
FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
