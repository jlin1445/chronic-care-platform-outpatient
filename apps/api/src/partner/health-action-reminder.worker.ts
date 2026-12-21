import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { AuthUser } from '../common/auth.types';
import { StoreService } from '../store/store.service';
import { PartnerService } from './partner.service';

// Must be a UUID because partner follow-up task IDs/actor columns are UUIDs.
// The previous external-style ID caused the worker to fail every run.
const HEALTH_ACTION_SYSTEM_ACTOR = '00000000-0000-4000-8000-000000000001';

/**
 * Runs the health-action follow-up scan automatically. It is idempotent per
 * patient/week because PartnerService checks existing health_action tasks.
 * Disable with HEALTH_ACTION_REMINDER_WORKER_ENABLED=false.
 */
@Injectable()
export class HealthActionReminderWorker
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(HealthActionReminderWorker.name);
  private timer?: NodeJS.Timeout;
  private initial?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly store: StoreService,
    private readonly partners: PartnerService,
  ) {}

  onModuleInit(): void {
    if (process.env.HEALTH_ACTION_REMINDER_WORKER_ENABLED === 'false') {
      this.logger.log('health action reminder worker disabled');
      return;
    }
    const intervalMs = Math.max(
      60_000,
      Number(process.env.HEALTH_ACTION_REMINDER_INTERVAL_MS ?? 21_600_000),
    );
    this.initial = setTimeout(() => void this.tick(), 30_000);
    this.initial.unref?.();
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.timer.unref?.();
    this.logger.log(
      `health action reminder worker enabled, interval=${intervalMs}ms`,
    );
  }

  onModuleDestroy(): void {
    if (this.initial) clearTimeout(this.initial);
    if (this.timer) clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const actor: AuthUser = {
        sub: HEALTH_ACTION_SYSTEM_ACTOR,
        userId: HEALTH_ACTION_SYSTEM_ACTOR,
        tenantId: 'guangzhou-tianhe',
        role: 'sys_admin',
        name: '健康行动随访系统',
        tokenVersion: 0,
      };
      const organizations = (await this.store.listPartnerOrganizations()).filter(
        (org) => org.status === 'active',
      );
      let created = 0;
      for (const org of organizations) {
        try {
          const result = await this.partners.createHealthActionReminders(
            org.id,
            undefined,
            actor,
          );
          created += result.created;
        } catch (error) {
          this.logger.warn(
            `health action reminder failed for ${org.id}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
      if (created) {
        this.logger.log(`health action reminder created ${created} task(s)`);
      }
    } finally {
      this.running = false;
    }
  }
}
