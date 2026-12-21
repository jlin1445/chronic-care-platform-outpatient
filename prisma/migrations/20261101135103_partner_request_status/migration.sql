-- AlterTable
ALTER TABLE "partner_service_requests" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMPTZ(6),
ADD COLUMN     "cancelledBy" UUID,
ADD COLUMN     "completedAt" TIMESTAMPTZ(6),
ADD COLUMN     "rejectReason" TEXT,
ADD COLUMN     "rejectedAt" TIMESTAMPTZ(6),
ADD COLUMN     "rejectedBy" UUID;
