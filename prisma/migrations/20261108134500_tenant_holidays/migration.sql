CREATE TABLE "tenant_holidays" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "name" VARCHAR(40) NOT NULL,
    "kind" VARCHAR(20) NOT NULL DEFAULT 'holiday',
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tenant_holidays_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "tenant_holidays_tenantId_date_key" ON "tenant_holidays"("tenantId", "date");
CREATE INDEX "tenant_holidays_tenantId_date_idx" ON "tenant_holidays"("tenantId", "date");
