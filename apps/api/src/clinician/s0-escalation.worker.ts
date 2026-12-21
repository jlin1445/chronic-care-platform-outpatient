import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ClinicianService } from './clinician.service';

@Injectable()
export class S0EscalationWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(S0EscalationWorker.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly clinician: ClinicianService) {}

  onModuleInit(): void {
    if (process.env.S0_WORKER_ENABLED !== 'true') {
      this.logger.log('S0 escalation worker disabled');
      return;
    }
    const intervalMs = Math.max(
      10_000,
      Number(process.env.S0_WORKER_INTERVAL_MS ?? 30_000),
    );
    this.logger.log(`S0 escalation worker enabled, interval=${intervalMs}ms`);
    this.timer = setInterval(() => {
      void this.tick();
    }, intervalMs);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    try {
      const result = await this.clinician.runEscalations();
      if (result.notified.length || result.failed) {
        this.logger.log(
          `S0 escalation scan: scanned=${result.scanned} ` +
            `notified=${result.notified.length} failed=${result.failed}`,
        );
      }
    } catch (error) {
      this.logger.error(
        `S0 escalation scan failed: ${
          error instanceof Error ? error.message : 'unknown'
        }`,
      );
    }
  }
}
