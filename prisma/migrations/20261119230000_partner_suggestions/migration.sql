CREATE TABLE IF NOT EXISTS "partner_suggestions" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "patientId" UUID NOT NULL,
  "partnerOrgId" UUID NOT NULL,
  "assignmentId" UUID NOT NULL,
  "memberId" UUID,
  "type" VARCHAR(20) NOT NULL,
  "title" VARCHAR(120) NOT NULL,
  "contentJson" JSONB NOT NULL,
  "sourceRefsJson" JSONB,
  "status" VARCHAR(24) NOT NULL DEFAULT 'draft',
  "reviewerId" UUID,
  "reviewNote" TEXT,
  "submittedAt" TIMESTAMPTZ(6),
  "signedAt" TIMESTAMPTZ(6),
  "sentAt" TIMESTAMPTZ(6),
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_suggestions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "partner_suggestions_patientId_status_createdAt_idx" ON "partner_suggestions"("patientId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "partner_suggestions_partnerOrgId_memberId_status_idx" ON "partner_suggestions"("partnerOrgId", "memberId", "status");
