-- CreateTable
CREATE TABLE "patient_invites" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "phoneHash" CHAR(64) NOT NULL,
    "phoneEnc" BYTEA NOT NULL,
    "organizationId" VARCHAR(80) NOT NULL,
    "diseasesJson" JSONB NOT NULL,
    "codeHash" CHAR(64) NOT NULL,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "usedAt" TIMESTAMPTZ(6),
    "revokedAt" TIMESTAMPTZ(6),
    "createdBy" UUID NOT NULL,
    "patientId" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_invites_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "patient_invites_tenantId_phoneHash_usedAt_idx" ON "patient_invites"("tenantId", "phoneHash", "usedAt");

-- CreateIndex
CREATE INDEX "patient_invites_tenantId_expiresAt_idx" ON "patient_invites"("tenantId", "expiresAt");
