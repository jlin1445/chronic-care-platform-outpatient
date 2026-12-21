-- AlterTable
ALTER TABLE "partner_escalations" ADD COLUMN     "resolution" VARCHAR(30),
ADD COLUMN     "resolutionNote" TEXT,
ADD COLUMN     "resolvedAt" TIMESTAMPTZ(6),
ADD COLUMN     "resolvedBy" UUID;
