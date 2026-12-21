ALTER TYPE "AdminLevel" ADD VALUE IF NOT EXISTS 'street';
ALTER TYPE "AdminLevel" ADD VALUE IF NOT EXISTS 'community';
ALTER TYPE "RoleCode" ADD VALUE IF NOT EXISTS 'district_admin';
ALTER TYPE "RoleCode" ADD VALUE IF NOT EXISTS 'network_admin';
ALTER TYPE "RoleCode" ADD VALUE IF NOT EXISTS 'city_admin';
ALTER TYPE "OrgType" ADD VALUE IF NOT EXISTS 'network';

DO $$ BEGIN
  CREATE TYPE "ServiceLevel" AS ENUM ('tertiary', 'secondary', 'primary', 'none');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

ALTER TABLE "managed_organizations"
  ADD COLUMN "serviceLevel" VARCHAR(30),
  ADD COLUMN "networkId" VARCHAR(80),
  ADD COLUMN "path" TEXT,
  ADD COLUMN "depth" INTEGER;

ALTER TABLE "organizations"
  ADD COLUMN "serviceLevel" "ServiceLevel",
  ADD COLUMN "networkId" VARCHAR(80),
  ADD COLUMN "path" TEXT,
  ADD COLUMN "depth" INTEGER;

CREATE INDEX "managed_organizations_tenantId_networkId_idx" ON "managed_organizations"("tenantId", "networkId");
CREATE INDEX "organizations_tenantId_networkId_idx" ON "organizations"("tenantId", "networkId");
