CREATE TABLE "organization_on_call_templates" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "shiftsJson" JSONB NOT NULL,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "organization_on_call_templates_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "organization_on_call_templates_tenantId_createdAt_idx" ON "organization_on_call_templates"("tenantId", "createdAt");
