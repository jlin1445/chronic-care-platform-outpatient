CREATE TABLE "managed_organizations" (
    "id" VARCHAR(80) NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "type" VARCHAR(30) NOT NULL,
    "adminLevel" VARCHAR(30),
    "adminParentId" VARCHAR(80),
    "regionCode" VARCHAR(12) NOT NULL,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "managed_organizations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "managed_organizations_tenantId_id_key" ON "managed_organizations"("tenantId", "id");
CREATE INDEX "managed_organizations_tenantId_adminParentId_idx" ON "managed_organizations"("tenantId", "adminParentId");
