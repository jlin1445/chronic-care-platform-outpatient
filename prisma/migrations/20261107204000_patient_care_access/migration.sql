ALTER TABLE "patients" ADD COLUMN "residentOrgId" VARCHAR(80);
UPDATE "patients" SET "residentOrgId" = "organizationId" WHERE "residentOrgId" IS NULL;

CREATE TABLE "patient_care_access" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "organizationId" VARCHAR(80) NOT NULL,
    "userId" UUID,
    "role" VARCHAR(30) NOT NULL DEFAULT 'co_manager',
    "status" VARCHAR(20) NOT NULL DEFAULT 'active',
    "grantedBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMPTZ(6),
    CONSTRAINT "patient_care_access_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "patient_care_access_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "patient_care_access_tenantId_patientId_status_idx" ON "patient_care_access"("tenantId", "patientId", "status");
CREATE INDEX "patient_care_access_tenantId_organizationId_status_idx" ON "patient_care_access"("tenantId", "organizationId", "status");
