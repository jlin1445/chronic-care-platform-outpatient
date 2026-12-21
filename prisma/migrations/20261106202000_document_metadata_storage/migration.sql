ALTER TYPE "DocumentType" ADD VALUE IF NOT EXISTS 'imaging_report';
ALTER TYPE "DocumentType" ADD VALUE IF NOT EXISTS 'outpatient_record';
ALTER TYPE "DocumentType" ADD VALUE IF NOT EXISTS 'physical_exam';

ALTER TABLE "documents" ADD COLUMN "metadata" JSONB;
ALTER TABLE "documents" ADD COLUMN "data" BYTEA;
