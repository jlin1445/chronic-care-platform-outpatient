-- CreateTable
CREATE TABLE "login_events" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "userId" UUID,
    "phoneHash" CHAR(64) NOT NULL,
    "phoneMask" VARCHAR(20) NOT NULL,
    "role" VARCHAR(30),
    "result" VARCHAR(20) NOT NULL,
    "reason" VARCHAR(100),
    "ip" VARCHAR(64),
    "userAgent" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "login_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "login_events_tenantId_createdAt_idx" ON "login_events"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "login_events_tenantId_phoneHash_createdAt_idx" ON "login_events"("tenantId", "phoneHash", "createdAt");
