CREATE TABLE "organization_branding" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "organizationId" VARCHAR(80) NOT NULL,
    "logo" BYTEA NOT NULL,
    "mimeType" VARCHAR(50) NOT NULL,
    "updatedBy" UUID NOT NULL,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "organization_branding_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "organization_branding_organizationId_key" ON "organization_branding"("organizationId");
CREATE INDEX "organization_branding_tenantId_organizationId_idx" ON "organization_branding"("tenantId", "organizationId");
