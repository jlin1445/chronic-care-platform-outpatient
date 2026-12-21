CREATE TABLE IF NOT EXISTS "organization_recent_visits" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "userId" VARCHAR(80) NOT NULL,
    "organizationId" VARCHAR(80) NOT NULL,
    "visitedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    CONSTRAINT "organization_recent_visits_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "organization_recent_visits_tenant_user_org_key"
    ON "organization_recent_visits"("tenantId", "userId", "organizationId");
CREATE INDEX IF NOT EXISTS "organization_recent_visits_user_idx"
    ON "organization_recent_visits"("tenantId", "userId", "visitedAt");