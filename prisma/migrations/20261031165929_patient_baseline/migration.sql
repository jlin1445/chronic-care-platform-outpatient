-- CreateTable
CREATE TABLE "patient_baselines" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "heightCm" DECIMAL(5,2),
    "weightKg" DECIMAL(5,2),
    "smokingStatus" VARCHAR(20),
    "alcoholUse" VARCHAR(30),
    "allergiesJson" JSONB,
    "familyHistoryJson" JSONB,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "patient_baselines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "patient_baselines_patientId_key" ON "patient_baselines"("patientId");

-- AddForeignKey
ALTER TABLE "patient_baselines" ADD CONSTRAINT "patient_baselines_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
