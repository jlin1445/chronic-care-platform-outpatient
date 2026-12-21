import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ClinicianService } from './clinician.service';

/**
 * Scans overdue S2 follow-up prompts and assigns the on-call clinician.
 * The worker is off by default so unit/e2e tests do not race with fixtures.
 */
@Injectable()
export class S2FollowUpWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(S2FollowUpWorker.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly clinician: ClinicianService) {}

  onModuleInit(): void {
    if (process.env.S2_WORKER_ENABLED !== 'true') {
      this.logger.log('S2 follow-up worker disabled');
      return;
    }
    const intervalMs = Math.max(
      10_000,
      Number(process.env.S2_WORKER_INTERVAL_MS ?? 60_000),
    );
    this.logger.log(`S2 follow-up worker enabled, interval=${intervalMs}ms`);
    this.timer = setInterval(() => {
      void this.tick();
    }, intervalMs);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    try {
      const result = await this.clinician.runFollowUpEscalations();
      if (result.escalated.length) {
        this.logger.log(
          `S2 follow-up scan: scanned=${result.scanned} ` +
            `overdue=${result.overdue} escalated=${result.escalated.length}`,
        );
      }
    } catch (error) {
      this.logger.error(
        `S2 follow-up scan failed: ${
          error instanceof Error ? error.message : 'unknown'
        }`,
      );
    }
  }
}
