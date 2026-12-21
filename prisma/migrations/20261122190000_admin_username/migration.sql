ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "username" VARCHAR(64);
CREATE UNIQUE INDEX IF NOT EXISTS "users_tenantId_username_key" ON "users"("tenantId", "username");
