CREATE TABLE IF NOT EXISTS "partner_follow_up_tasks" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "patientId" UUID NOT NULL,
  "partnerOrgId" UUID NOT NULL,
  "assignmentId" UUID,
  "memberId" UUID,
  "prescriptionId" UUID,
  "source" VARCHAR(30) NOT NULL,
  "title" VARCHAR(120) NOT NULL,
  "note" TEXT NOT NULL,
  "dueAt" TIMESTAMPTZ(6) NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
  "outcome" VARCHAR(30),
  "completionNote" TEXT,
  "completedAt" TIMESTAMPTZ(6),
  "createdBy" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_follow_up_tasks_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "partner_follow_up_tasks_partnerOrgId_memberId_status_dueAt_idx" ON "partner_follow_up_tasks"("partnerOrgId", "memberId", "status", "dueAt");
CREATE INDEX IF NOT EXISTS "partner_follow_up_tasks_patientId_status_idx" ON "partner_follow_up_tasks"("patientId", "status");
