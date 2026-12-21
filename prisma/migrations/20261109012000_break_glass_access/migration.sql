CREATE TABLE "break_glass_access" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "patientId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "organizationId" VARCHAR(80),
  "reason" VARCHAR(500) NOT NULL,
  "startsAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMPTZ(6) NOT NULL,
  "revokedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "break_glass_access_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "break_glass_access_patientId_userId_expiresAt_idx"
ON "break_glass_access"("patientId", "userId", "expiresAt");

CREATE INDEX "break_glass_access_tenantId_expiresAt_idx"
ON "break_glass_access"("tenantId", "expiresAt");

ALTER TABLE "break_glass_access"
ADD CONSTRAINT "break_glass_access_patientId_fkey"
FOREIGN KEY ("patientId") REFERENCES "patients"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
