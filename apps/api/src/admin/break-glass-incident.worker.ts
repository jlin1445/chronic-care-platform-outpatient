import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { BreakGlassAuditService } from './break-glass-audit.service';

@Injectable()
export class BreakGlassIncidentWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private initial?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly audit: BreakGlassAuditService) {}

  onModuleInit() {
    if (process.env.BREAK_GLASS_ESCALATION_WORKER === 'false') return;
    this.initial = setTimeout(() => void this.tick(), 10_000);
    this.timer = setInterval(() => void this.tick(), 60_000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.initial) clearTimeout(this.initial);
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await this.audit.escalateOverdue();
    } catch {
      // Retry on the next interval; the in-app queue remains unaffected.
    } finally {
      this.running = false;
    }
  }
}
