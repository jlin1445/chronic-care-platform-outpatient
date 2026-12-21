-- CreateTable
CREATE TABLE "partner_engagements" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "partnerOrgId" UUID NOT NULL,
    "assignmentId" UUID NOT NULL,
    "type" VARCHAR(30) NOT NULL,
    "outcome" VARCHAR(30) NOT NULL,
    "note" TEXT NOT NULL,
    "nextAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_engagements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner_escalations" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "partnerOrgId" UUID NOT NULL,
    "assignmentId" UUID NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "urgency" VARCHAR(20) NOT NULL,
    "note" TEXT NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'open',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_escalations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "partner_engagements_partnerOrgId_patientId_createdAt_idx" ON "partner_engagements"("partnerOrgId", "patientId", "createdAt");

-- CreateIndex
CREATE INDEX "partner_escalations_partnerOrgId_status_createdAt_idx" ON "partner_escalations"("partnerOrgId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "partner_escalations_tenantId_status_createdAt_idx" ON "partner_escalations"("tenantId", "status", "createdAt");

-- AddForeignKey
ALTER TABLE "partner_engagements" ADD CONSTRAINT "partner_engagements_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_engagements" ADD CONSTRAINT "partner_engagements_partnerOrgId_fkey" FOREIGN KEY ("partnerOrgId") REFERENCES "partner_organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_engagements" ADD CONSTRAINT "partner_engagements_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "service_assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_escalations" ADD CONSTRAINT "partner_escalations_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_escalations" ADD CONSTRAINT "partner_escalations_partnerOrgId_fkey" FOREIGN KEY ("partnerOrgId") REFERENCES "partner_organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_escalations" ADD CONSTRAINT "partner_escalations_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "service_assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
