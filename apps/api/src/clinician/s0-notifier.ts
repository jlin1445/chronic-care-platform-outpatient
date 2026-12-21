import { Injectable, Logger } from '@nestjs/common';
import { createHmac } from 'node:crypto';

export interface NotificationTarget {
  target: string;
  name: string;
  phone?: string | null;
}

export interface NotificationPayload {
  deliveryId: string;
  alertId: string;
  step: number;
  channel: string;
  target: string;
  targetName: string;
  phone?: string | null;
  attempts: number;
  status: 'queued' | 'sent' | 'failed' | 'simulated';
  simulated?: boolean;
  providerRequestId?: string;
  error?: string;
}

export interface DispatchResult {
  status: 'sent' | 'failed' | 'simulated';
  error?: string;
  providerRequestId?: string;
}

/**
 * UAT notification adapter.
 *
 * Default mode is `console`: it records the notification and logs it, but does
 * not claim that a real SMS/phone/push provider was called. Set
 * S0_NOTIFICATION_MODE=webhook with S0_WEBHOOK_URL to send JSON to an
 * integration gateway. Real providers belong behind this interface.
 */
@Injectable()
export class S0Notifier {
  private readonly logger = new Logger(S0Notifier.name);
  private readonly mode = process.env.S0_NOTIFICATION_MODE ?? 'console';
  private readonly webhookUrl = process.env.S0_WEBHOOK_URL ?? '';
  private readonly webhookSecret = process.env.S0_WEBHOOK_SECRET ?? '';

  constructor() {
    if (this.simulated) {
      this.logger.warn(
        'S0 delivery is SIMULATED: set S0_NOTIFICATION_MODE=webhook and S0_WEBHOOK_URL for real delivery',
      );
    }
  }

  get simulated(): boolean {
    return this.mode !== 'webhook' || !this.webhookUrl;
  }

  async dispatch(
    payload: Omit<NotificationPayload, 'status' | 'error'> & { message: string },
  ): Promise<DispatchResult> {
    const phone = payload.phone ?? null;
    if (this.mode === 'webhook' && this.webhookUrl) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8_000);
        try {
          const body = JSON.stringify(payload);
          const headers: Record<string, string> = {
            'content-type': 'application/json',
            'idempotency-key': payload.deliveryId,
            'x-s0-delivery-id': payload.deliveryId,
            'x-s0-attempt': String(payload.attempts),
          };
          if (this.webhookSecret) {
            headers['x-s0-signature'] = `sha256=${createHmac(
              'sha256',
              this.webhookSecret,
            )
              .update(body)
              .digest('hex')}`;
          }
          const response = await fetch(this.webhookUrl, {
            method: 'POST',
            headers,
            body,
            signal: controller.signal,
          });
          if (!response.ok) {
            return { status: 'failed', error: `webhook_http_${response.status}` };
          }
          let provider: any = null;
          try {
            provider = await response.json();
          } catch {
            provider = null;
          }
          if (provider?.status && provider.status !== 'sent') {
            return {
              status: 'failed',
              error: String(provider.error ?? 'webhook_rejected'),
            };
          }
          return {
            status: 'sent',
            providerRequestId:
              typeof provider?.providerRequestId === 'string'
                ? provider.providerRequestId
                : undefined,
          };
        } finally {
          clearTimeout(timer);
        }
      } catch (error) {
        return {
          status: 'failed',
          error: error instanceof Error ? error.name : 'webhook_error',
        };
      }
    }

    // Console mode is simulated, not delivered. Never report it as `sent`.
    this.logger.log(
      `[S0-NOTIFY:simulated] alert=${payload.alertId} step=${payload.step} ` +
        `channel=${payload.channel} target=${payload.targetName} ` +
        `phone=${phone ?? 'n/a'} message=${payload.message}`,
    );
    return { status: 'simulated' };
  }
}
