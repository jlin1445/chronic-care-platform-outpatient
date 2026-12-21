-- Audit export reason for analytics and other sensitive exports.
ALTER TABLE "audit_logs" ADD COLUMN "reason" TEXT;
