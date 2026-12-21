CREATE TABLE IF NOT EXISTS "family_care_tasks" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "familyId" UUID NOT NULL,
  "patientId" UUID NOT NULL,
  "assignedToPatientId" UUID NOT NULL,
  "createdByUserId" UUID NOT NULL,
  "createdByPatientId" UUID NOT NULL,
  "type" VARCHAR(30) NOT NULL,
  "title" VARCHAR(120) NOT NULL,
  "note" TEXT,
  "dueAt" TIMESTAMPTZ(6),
  "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
  "completedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "family_care_tasks_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "family_care_tasks_familyId_status_dueAt_idx"
  ON "family_care_tasks"("familyId", "status", "dueAt");
