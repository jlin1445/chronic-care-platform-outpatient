CREATE TABLE IF NOT EXISTS "organization_profiles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "organizationId" VARCHAR(80) NOT NULL,
    "address" TEXT,
    "phone" VARCHAR(80),
    "phoneStatus" VARCHAR(40),
    "serviceArea" VARCHAR(120),
    "directoryNote" TEXT,
    "verifiedAt" TIMESTAMPTZ(6),
    "verifiedBy" VARCHAR(80),
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    CONSTRAINT "organization_profiles_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "organization_profiles_tenantId_organizationId_key"
    ON "organization_profiles"("tenantId", "organizationId");
CREATE INDEX IF NOT EXISTS "organization_profiles_tenantId_idx"
    ON "organization_profiles"("tenantId");