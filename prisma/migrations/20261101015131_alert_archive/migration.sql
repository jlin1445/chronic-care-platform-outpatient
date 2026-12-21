-- AlterTable
ALTER TABLE "alerts" ADD COLUMN     "archivedAt" TIMESTAMPTZ(6),
ADD COLUMN     "testData" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "alerts_status_archivedAt_idx" ON "alerts"("status", "archivedAt");
