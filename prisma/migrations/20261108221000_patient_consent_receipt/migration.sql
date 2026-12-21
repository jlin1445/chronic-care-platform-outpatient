ALTER TABLE "patient_consents"
ADD COLUMN "recipientOrgId" VARCHAR(80),
ADD COLUMN "recipientUserId" UUID,
ADD COLUMN "dataScopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "expiresAt" TIMESTAMPTZ(6);

ALTER TABLE "patient_care_access"
ADD COLUMN "consentReceiptId" UUID;

CREATE INDEX "patient_consents_patientId_recipientOrgId_idx"
ON "patient_consents"("patientId", "recipientOrgId");
