CREATE TABLE "organization_on_call" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "organizationId" VARCHAR(80) NOT NULL,
    "userId" UUID NOT NULL,
    "weekdays" VARCHAR(20) NOT NULL DEFAULT '1,2,3,4,5,6,7',
    "startMinute" INTEGER NOT NULL DEFAULT 0,
    "endMinute" INTEGER NOT NULL DEFAULT 1440,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "organization_on_call_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "organization_on_call_tenantId_organizationId_active_idx" ON "organization_on_call"("tenantId", "organizationId", "active");
CREATE INDEX "organization_on_call_tenantId_userId_active_idx" ON "organization_on_call"("tenantId", "userId", "active");
