CREATE TABLE IF NOT EXISTS "organization_favorites" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "userId" VARCHAR(80) NOT NULL,
    "organizationId" VARCHAR(80) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    CONSTRAINT "organization_favorites_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "organization_favorites_tenant_user_org_key"
    ON "organization_favorites"("tenantId", "userId", "organizationId");
CREATE INDEX IF NOT EXISTS "organization_favorites_user_idx"
    ON "organization_favorites"("tenantId", "userId", "createdAt");