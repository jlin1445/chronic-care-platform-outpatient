import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PatientTransferService } from './transfer.service';

@Injectable()
export class TransferFollowUpWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TransferFollowUpWorker.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly transfers: PatientTransferService) {}

  onModuleInit(): void {
    if (process.env.TRANSFER_WORKER_ENABLED !== 'true') {
      this.logger.log('Transfer follow-up worker disabled');
      return;
    }
    const intervalMs = Math.max(
      60_000,
      Number(process.env.TRANSFER_WORKER_INTERVAL_MS ?? 3_600_000),
    );
    this.logger.log(`Transfer follow-up worker enabled, interval=${intervalMs}ms`);
    this.timer = setInterval(() => {
      void this.tick();
    }, intervalMs);
    void this.tick();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    try {
      const result = await this.transfers.escalateOverdue();
      if (result.escalated) {
        this.logger.log(
          `Transfer follow-up scan: scanned=${result.scanned} escalated=${result.escalated}`,
        );
      }
    } catch (error) {
      this.logger.error(
        `Transfer follow-up scan failed: ${
          error instanceof Error ? error.message : 'unknown'
        }`,
      );
    }
  }
}
