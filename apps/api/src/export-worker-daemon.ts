import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { hostname } from 'node:os';
import { AppModule } from './app.module';
import { StoreService } from './store/store.service';
import { ClinicianService } from './clinician/clinician.service';
import { DataImportService } from './data-import/data-import.service';
import { AuthUser } from './common/auth.types';
import { Role } from './store/store.types';

// The worker must not run API cron jobs. These flags are read when the
// application context instantiates the worker providers.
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  const store = app.get(StoreService);
  const clinician = app.get(ClinicianService);
  const dataImport = app.get(DataImportService);
  const workerId = `${hostname()}:${process.pid}`;
  const heartbeat = setInterval(() => {
    void store.touchWorkerHeartbeat(workerId).catch(() => undefined);
  }, 10_000);
  heartbeat.unref?.();
  await store.touchWorkerHeartbeat(workerId).catch(() => undefined);
  let stopping = false;

  const stop = () => {
    stopping = true;
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);

  while (!stopping) {
    let importJob: Awaited<
      ReturnType<typeof store.claimNextImportJob>
    >;
    try {
      importJob = await store.claimNextImportJob();
    } catch (error) {
      console.error(
        '[export-worker-daemon] import claim failed:',
        error instanceof Error ? error.message : error,
      );
      await sleep(10_000);
      continue;
    }
    if (importJob) {
      console.log(`[export-worker-daemon] claimed import ${importJob.id}`);
      try {
        if (!importJob.fileData) throw new Error('导入文件为空');
        const user: AuthUser = {
          sub: importJob.requestedBy,
          userId: importJob.requestedBy,
          tenantId: importJob.tenantId,
          organizationId: importJob.organizationId,
          role: importJob.requestedByRole as Role,
          name: '导入任务',
          tokenVersion: 0,
        };
        const result = await dataImport.commit(user, {
          buffer: importJob.fileData,
          originalname: importJob.fileName,
          mimetype: importJob.mimeType,
        } as any);
        await store.completeImportJob(importJob.id, {
          result,
          batchId: result.batchId,
        });
      } catch (error) {
        await store
          .failImportJob(
            importJob.id,
            error instanceof Error ? error.message : 'import worker failed',
          )
          .catch(() => undefined);
      }
      continue;
    }

    let job: Awaited<ReturnType<typeof store.claimNextExportJob>>;
    try {
      job = await store.claimNextExportJob();
    } catch (error) {
      console.error(
        '[export-worker-daemon] export claim failed:',
        error instanceof Error ? error.message : error,
      );
      await sleep(10_000);
      continue;
    }
    if (!job) {
      await sleep(5_000);
      continue;
    }
    console.log(`[export-worker-daemon] claimed export ${job.id}`);

    try {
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
          job.id,
          error instanceof Error ? error.message : 'export worker failed',
        )
        .catch(() => undefined);
    }
  }

  clearInterval(heartbeat);
  await app.close();
}

void main().catch((error) => {
  console.error(
    '[export-worker-daemon]',
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
});
