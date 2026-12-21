import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { StoreService } from './store/store.service';
import { ClinicianService } from './clinician/clinician.service';
import { AuthUser } from './common/auth.types';
import { Role } from './store/store.types';

// Do not start unrelated cron/worker loops in the short-lived export process.
for (const key of [
  'MONITOR_ENABLED',
  'S0_WORKER_ENABLED',
  'S2_WORKER_ENABLED',
  'HEALTH_ACTION_REMINDER_WORKER_ENABLED',
  'LIFESTYLE_REMINDER_WORKER_ENABLED',
  'ORG_PROFILE_REVIEW_WORKER_ENABLED',
  'TRANSFER_WORKER_ENABLED',
  'BREAK_GLASS_ESCALATION_WORKER',
  'REFERRAL_APPOINTMENT_WORKER',
  'REFERRAL_NO_SHOW_WORKER',
  'REFERRAL_REBOOK_WORKER',
  'FAMILY_ALERT_DIGEST_WORKER',
  'FAMILY_CARE_TASK_WORKER',
  'FAMILY_WEEKLY_REPORT_WORKER',
  'PLAN_FOLLOWUP_REMINDER_WORKER',
  'SERVICE_SUBSCRIPTION_WORKER',
  'WAIST_RETEST_WORKER',
  'EXPORT_RECOVERY_WORKER_ENABLED',
]) {
  process.env[key] = 'false';
}

async function main() {
  const jobId = process.argv[2];
  if (!jobId) throw new Error('missing export job id');

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  const store = app.get(StoreService);
  const clinician = app.get(ClinicianService);
  try {
    const job = await store.getExportJob(jobId);
    if (!job || job.status !== 'pending') return;
    await store.markExportJobRunning(job.id);
    const user: AuthUser = {
      sub: job.requestedBy,
      userId: job.requestedBy,
      tenantId: job.tenantId,
      organizationId: job.organizationId,
      role: job.requestedByRole as Role,
      name: '导出任务',
      tokenVersion: 0,
    };
    const file = await clinician.exportPatients(
      user,
      job.patientIds,
      job.fromDate,
      job.toDate,
      true,
    );
    await store.completeExportJob(job.id, {
      fileName: file.fileName,
      fileSize: file.buffer.length,
      fileData: file.buffer,
      expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
    });
  } catch (error) {
    await store
      .failExportJob(
        jobId,
        error instanceof Error ? error.message : 'export worker failed',
      )
      .catch(() => undefined);
    throw error;
  } finally {
    await app.close();
  }
}

void main().catch((error) => {
  console.error('[export-worker]', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
