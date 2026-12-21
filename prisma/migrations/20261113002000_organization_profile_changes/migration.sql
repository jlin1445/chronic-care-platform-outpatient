CREATE TABLE IF NOT EXISTS "organization_profile_changes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "organizationId" VARCHAR(80) NOT NULL,
    "requestedBy" VARCHAR(80) NOT NULL,
    "requestedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "payload" JSONB NOT NULL,
    "reviewedBy" VARCHAR(80),
    "reviewedAt" TIMESTAMPTZ(6),
    "reviewNote" VARCHAR(500),
    CONSTRAINT "organization_profile_changes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "organization_profile_changes_tenant_status_idx"
    ON "organization_profile_changes"("tenantId", "status", "requestedAt");
CREATE INDEX IF NOT EXISTS "organization_profile_changes_org_idx"
    ON "organization_profile_changes"("tenantId", "organizationId", "requestedAt");