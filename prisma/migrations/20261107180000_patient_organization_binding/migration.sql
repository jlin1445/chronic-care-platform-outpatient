ALTER TABLE "patients" ADD COLUMN "organizationId" VARCHAR(80);
CREATE INDEX "patients_tenantId_organizationId_idx" ON "patients"("tenantId", "organizationId");
