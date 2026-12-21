CREATE TABLE IF NOT EXISTS "patient_health_actions" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "patientId" UUID NOT NULL,
  "weekKey" VARCHAR(12) NOT NULL,
  "actionIndex" INTEGER NOT NULL,
  "domain" VARCHAR(80) NOT NULL,
  "action" TEXT NOT NULL,
  "completed" BOOLEAN NOT NULL DEFAULT false,
  "completedAt" TIMESTAMPTZ(6),
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "patient_health_actions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "patient_health_actions_patientId_weekKey_actionIndex_key" ON "patient_health_actions"("patientId", "weekKey", "actionIndex");
CREATE INDEX IF NOT EXISTS "patient_health_actions_patientId_weekKey_idx" ON "patient_health_actions"("patientId", "weekKey");
