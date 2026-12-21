-- AlterEnum
ALTER TYPE "ConsentPurpose" ADD VALUE 'partner_service';

-- CreateTable
CREATE TABLE "partner_organizations" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "apiKeyHash" CHAR(64) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_assignments" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "partnerOrgId" UUID NOT NULL,
    "scopesJson" JSONB NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'active',
    "startsAt" TIMESTAMPTZ(6) NOT NULL,
    "endsAt" TIMESTAMPTZ(6),
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "partner_organizations_apiKeyHash_key" ON "partner_organizations"("apiKeyHash");

-- CreateIndex
CREATE INDEX "partner_organizations_tenantId_status_idx" ON "partner_organizations"("tenantId", "status");

-- CreateIndex
CREATE INDEX "service_assignments_tenantId_patientId_status_idx" ON "service_assignments"("tenantId", "patientId", "status");

-- CreateIndex
CREATE INDEX "service_assignments_partnerOrgId_status_idx" ON "service_assignments"("partnerOrgId", "status");

-- AddForeignKey
ALTER TABLE "service_assignments" ADD CONSTRAINT "service_assignments_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_assignments" ADD CONSTRAINT "service_assignments_partnerOrgId_fkey" FOREIGN KEY ("partnerOrgId") REFERENCES "partner_organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
