-- AlterTable
ALTER TABLE "users" ADD COLUMN     "accessNote" VARCHAR(500),
ADD COLUMN     "accessStatus" VARCHAR(20),
ADD COLUMN     "accessSyncedAt" TIMESTAMPTZ(6);
