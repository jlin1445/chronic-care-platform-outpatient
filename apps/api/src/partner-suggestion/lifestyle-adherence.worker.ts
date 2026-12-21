import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PartnerSuggestionService } from './partner-suggestion.service';

/**
 * Daily adherence scan. Disabled by default so tests do not create notifications.
 * Enable with LIFESTYLE_REMINDER_WORKER_ENABLED=true.
 */
@Injectable()
export class LifestyleAdherenceWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LifestyleAdherenceWorker.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly suggestions: PartnerSuggestionService) {}

  onModuleInit(): void {
    if (process.env.LIFESTYLE_REMINDER_WORKER_ENABLED !== 'true') {
      this.logger.log('Lifestyle adherence worker disabled');
      return;
    }
    const intervalMs = Math.max(
      60_000,
      Number(process.env.LIFESTYLE_REMINDER_INTERVAL_MS ?? 6 * 60 * 60 * 1000),
    );
    this.logger.log(`Lifestyle adherence worker enabled, interval=${intervalMs}ms`);
    this.timer = setInterval(() => void this.tick(), intervalMs);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    try {
      const result = await this.suggestions.runAdherenceReminders();
      const appointment = await this.suggestions.runAppointmentReminders();
      if (appointment.reminded) {
        this.logger.log(
          `Appointment reminder scan: scanned=${appointment.scanned} reminded=${appointment.reminded}`,
        );
      }
      const overdue = await this.suggestions.runFollowUpTaskEscalations();
      if (overdue.escalated) {
        this.logger.log(
          `Partner follow-up overdue scan: scanned=${overdue.scanned} escalated=${overdue.escalated}`,
        );
      }
      if (result.reminded) {
        this.logger.log(
          `Lifestyle adherence scan: scanned=${result.scanned} reminded=${result.reminded}`,
        );
      }
    } catch (error) {
      this.logger.error(
        `Lifestyle adherence scan failed: ${
          error instanceof Error ? error.message : 'unknown'
        }`,
      );
    }
  }
}
