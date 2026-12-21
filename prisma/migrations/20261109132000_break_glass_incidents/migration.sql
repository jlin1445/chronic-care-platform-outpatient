CREATE TABLE "break_glass_incidents" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "breakGlassAccessId" UUID NOT NULL,
  "patientId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "organizationId" VARCHAR(80),
  "riskLevel" VARCHAR(20) NOT NULL,
  "flags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "reason" VARCHAR(500) NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'open',
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "acknowledgedAt" TIMESTAMPTZ(6),
  "acknowledgedBy" UUID,
  "resolvedAt" TIMESTAMPTZ(6),
  "resolvedBy" UUID,
  "resolutionNote" VARCHAR(500),
  CONSTRAINT "break_glass_incidents_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "break_glass_incidents_breakGlassAccessId_key"
ON "break_glass_incidents"("breakGlassAccessId");

CREATE INDEX "break_glass_incidents_tenantId_status_riskLevel_idx"
ON "break_glass_incidents"("tenantId", "status", "riskLevel");

CREATE INDEX "break_glass_incidents_tenantId_createdAt_idx"
ON "break_glass_incidents"("tenantId", "createdAt");

ALTER TABLE "break_glass_incidents"
ADD CONSTRAINT "break_glass_incidents_patientId_fkey"
FOREIGN KEY ("patientId") REFERENCES "patients"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
