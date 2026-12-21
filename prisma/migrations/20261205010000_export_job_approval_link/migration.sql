ALTER TABLE "export_jobs" ADD COLUMN "approvalRequestId" VARCHAR(80);
CREATE INDEX "export_jobs_approvalRequestId_idx" ON "export_jobs"("approvalRequestId");
