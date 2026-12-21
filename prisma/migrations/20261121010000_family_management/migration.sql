CREATE TABLE IF NOT EXISTS "family_management_applications" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "patientId" UUID NOT NULL,
  "organizationId" VARCHAR(80),
  "familyId" UUID,
  "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
  "reviewedBy" UUID,
  "reviewedAt" TIMESTAMPTZ(6),
  "rejectReason" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "family_management_applications_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "family_management_applications_tenantId_status_createdAt_idx" ON "family_management_applications"("tenantId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "family_management_applications_patientId_status_idx" ON "family_management_applications"("patientId", "status");

CREATE TABLE IF NOT EXISTS "family_members" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "familyId" UUID NOT NULL,
  "ownerPatientId" UUID NOT NULL,
  "patientId" UUID NOT NULL,
  "relationship" VARCHAR(20) NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'active',
  "createdBy" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "family_members_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "family_members_patientId_key" ON "family_members"("patientId");
CREATE UNIQUE INDEX IF NOT EXISTS "family_members_ownerPatientId_patientId_key" ON "family_members"("ownerPatientId", "patientId");
CREATE INDEX IF NOT EXISTS "family_members_familyId_status_idx" ON "family_members"("familyId", "status");
