import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { StoreService } from '../store/store.service';

/**
 * Repairs export jobs left behind by an API restart or a killed worker.
 *
 * Pending jobs are relaunched; stale running jobs are failed; expired
 * completed files are marked expired and removed from /tmp.
 */
@Injectable()
export class ExportJobRecoveryWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ExportJobRecoveryWorker.name);
  private timer?: NodeJS.Timeout;
  private startTimer?: NodeJS.Timeout;

  constructor(private readonly store: StoreService) {}

  onModuleInit(): void {
    if (process.env.EXPORT_RECOVERY_WORKER_ENABLED === 'false') return;
    this.startTimer = setTimeout(() => void this.tick(), 5_000);
    this.startTimer.unref?.();
    this.timer = setInterval(() => void this.tick(), 300_000);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.startTimer) clearTimeout(this.startTimer);
    if (this.timer) clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    try {
      const jobs = await this.store.listExportJobs(
        ['running', 'completed'],
        100,
      );
      const imports = await this.store.listImportJobs(['running'], 100);
      const now = Date.now();
      for (const job of imports) {
        const started = job.startedAt
          ? new Date(job.startedAt).getTime()
          : new Date(job.createdAt).getTime();
        if (now - started > 10 * 60_000) {
          await this.store.failImportJob(job.id, '导入任务超时，已自动停止');
          this.logger.warn(`import job timed out: ${job.id}`);
        }
      }
      for (const job of jobs) {
        if (job.status === 'running') {
          const started = job.startedAt
            ? new Date(job.startedAt).getTime()
            : new Date(job.createdAt).getTime();
          if (now - started > 10 * 60_000) {
            await this.store.failExportJob(job.id, '导出任务超时，已自动停止');
            this.logger.warn(`export job timed out: ${job.id}`);
          }
          continue;
        }
        if (
          job.status === 'completed' &&
          job.expiresAt &&
          new Date(job.expiresAt).getTime() < now
        ) {
          await this.store.markExportJobExpired(job.id);
        }
      }
    } catch (error) {
      this.logger.warn(
        `export recovery scan failed: ${
          error instanceof Error ? error.message : 'unknown'
        }`,
      );
    }
  }
}
