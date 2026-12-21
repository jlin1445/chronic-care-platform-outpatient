-- Service packages and patient service subscriptions.

ALTER TABLE "patient_invites"
  ADD COLUMN IF NOT EXISTS "serviceTier" VARCHAR(10) NOT NULL DEFAULT 'free',
  ADD COLUMN IF NOT EXISTS "servicePackageId" UUID,
  ADD COLUMN IF NOT EXISTS "servicePackageCode" VARCHAR(40),
  ADD COLUMN IF NOT EXISTS "servicePackageName" VARCHAR(100);

CREATE TABLE IF NOT EXISTS "service_packages" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenantId" UUID NOT NULL,
  "code" VARCHAR(40) NOT NULL,
  "name" VARCHAR(100) NOT NULL,
  "durationMonths" SMALLINT NOT NULL,
  "benefitsJson" JSONB NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'active',
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "service_packages_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "service_packages_tenantId_code_key"
  ON "service_packages"("tenantId", "code");
CREATE INDEX IF NOT EXISTS "service_packages_tenantId_status_sortOrder_idx"
  ON "service_packages"("tenantId", "status", "sortOrder");

CREATE TABLE IF NOT EXISTS "patient_service_subscriptions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenantId" UUID NOT NULL,
  "patientId" UUID NOT NULL,
  "tier" VARCHAR(10) NOT NULL DEFAULT 'free',
  "packageId" UUID,
  "packageCode" VARCHAR(40),
  "packageName" VARCHAR(100),
  "startAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endAt" TIMESTAMPTZ(6),
  "status" VARCHAR(20) NOT NULL DEFAULT 'free',
  "renewalReminderAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "patient_service_subscriptions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "patient_service_subscriptions_patientId_key"
  ON "patient_service_subscriptions"("patientId");
CREATE INDEX IF NOT EXISTS "patient_service_subscriptions_tenantId_status_endAt_idx"
  ON "patient_service_subscriptions"("tenantId", "status", "endAt");
