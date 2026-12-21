import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { StoreService } from '../store/store.service';

@Injectable()
export class ServiceSubscriptionWorker
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(ServiceSubscriptionWorker.name);
  private timer?: NodeJS.Timeout;
  private initial?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly store: StoreService) {}

  onModuleInit() {
    if (process.env.SERVICE_SUBSCRIPTION_WORKER === 'false') return;
    this.initial = setTimeout(() => void this.run(), 45_000);
    this.timer = setInterval(() => void this.run(), 3_600_000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.initial) clearTimeout(this.initial);
    if (this.timer) clearInterval(this.timer);
  }

  async run() {
    if (this.running) return { reminded: 0, expired: 0 };
    this.running = true;
    let reminded = 0;
    let expired = 0;
    try {
      const now = Date.now();
      const patients = new Map(
        (await this.store.listPatients()).map((patient) => [
          patient.id,
          patient,
        ]),
      );
      for (const subscription of await this.store.listPatientServiceSubscriptions()) {
        if (subscription.tier !== 'paid' || subscription.status !== 'active') {
          continue;
        }
        if (!subscription.endAt) continue;
        const endAt = new Date(subscription.endAt).getTime();
        const patient = patients.get(subscription.patientId);
        if (endAt <= now) {
          await this.store.upsertPatientServiceSubscription({
            patientId: subscription.patientId,
            tier: 'free',
            startAt: new Date().toISOString(),
            status: 'free',
          });
          if (patient?.userId) {
            await this.store.addNotification({
              userId: patient.userId,
              title: '服务套餐已到期',
              body: '您的付费服务已到期，现自动转为免费服务。如需继续享受套餐服务，请联系管理机构续费。',
              patientId: patient.id,
              link: '/profile',
            });
          }
          await this.store.addAudit({
            tenantId: subscription.tenantId,
            actorId: '00000000-0000-0000-0000-000000000000',
            actorRole: 'sys_admin',
            action: 'service_subscription.expire',
            resourceType: 'patient_service_subscription',
            resourceId: subscription.id,
            patientId: subscription.patientId,
            purpose: 'admin',
            reason: '付费服务到期未续费，自动转免费',
            result: 'success',
          });
          expired += 1;
          continue;
        }
        if (
          endAt - now <= 14 * 86_400_000 &&
          !subscription.renewalReminderAt
        ) {
          const reminderAt = new Date().toISOString();
          await this.store.upsertPatientServiceSubscription({
            patientId: subscription.patientId,
            tier: 'paid',
            packageId: subscription.packageId,
            packageCode: subscription.packageCode,
            packageName: subscription.packageName,
            startAt: subscription.startAt,
            endAt: subscription.endAt,
            status: 'active',
            benefitFrequencies: subscription.benefitFrequencies,
            renewalReminderAt: reminderAt,
          });
          if (patient?.userId) {
            await this.store.addNotification({
              userId: patient.userId,
              title: '服务套餐续费提醒',
              body: `您的${subscription.packageName ?? '付费'}服务将于 ${subscription.endAt.slice(0, 10)} 到期，请提前联系管理机构续费，避免服务中断。`,
              patientId: patient.id,
              link: '/profile',
            });
          }
          await this.store.addAudit({
            tenantId: subscription.tenantId,
            actorId: '00000000-0000-0000-0000-000000000000',
            actorRole: 'sys_admin',
            action: 'service_subscription.renewal_reminder',
            resourceType: 'patient_service_subscription',
            resourceId: subscription.id,
            patientId: subscription.patientId,
            purpose: 'care',
            reason: '服务到期前两周提醒续费',
            result: 'success',
          });
          reminded += 1;
        }
      }
    } catch (error) {
      this.logger.error(
        `service subscription scan failed: ${
          error instanceof Error ? error.message : 'unknown'
        }`,
      );
    } finally {
      this.running = false;
    }
    return { reminded, expired };
  }
}
