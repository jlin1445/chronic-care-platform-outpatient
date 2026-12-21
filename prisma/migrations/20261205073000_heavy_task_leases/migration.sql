CREATE TABLE "heavy_task_leases" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "scope" VARCHAR(30) NOT NULL,
  "key" VARCHAR(160) NOT NULL,
  "holder" VARCHAR(160) NOT NULL,
  "expiresAt" TIMESTAMPTZ(6) NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "heavy_task_leases_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "heavy_task_leases_scope_expiresAt_idx" ON "heavy_task_leases"("scope", "expiresAt");
CREATE INDEX "heavy_task_leases_key_expiresAt_idx" ON "heavy_task_leases"("key", "expiresAt");
