import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { MaintenanceService } from './maintenance.service';

@Injectable()
export class OrganizationProfileReviewWorker
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(OrganizationProfileReviewWorker.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly maintenance: MaintenanceService) {}

  onModuleInit(): void {
    if (process.env.ORG_PROFILE_REVIEW_WORKER_ENABLED === 'false') {
      this.logger.log('organization profile review worker disabled');
      return;
    }
    const intervalMs = Math.max(
      60_000,
      Number(process.env.ORG_PROFILE_REVIEW_WORKER_INTERVAL_MS ?? 3_600_000),
    );
    this.logger.log(
      `organization profile review worker enabled, interval=${intervalMs}ms`,
    );
    this.timer = setInterval(() => {
      void this.tick();
    }, intervalMs);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    try {
      const result = await this.maintenance.runProfileReviewReminders();
      if (result.reminded || result.escalated) {
        this.logger.log(
          `profile review SLA scan: scanned=${result.scanned} ` +
            `reminded=${result.reminded} escalated=${result.escalated}`,
        );
      }
    } catch (error) {
      this.logger.error(
        `profile review SLA scan failed: ${
          error instanceof Error ? error.message : 'unknown'
        }`,
      );
    }
  }
}
