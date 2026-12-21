import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import { StoreService } from '../store/store.service';

@Injectable()
export class ReferralAppointmentWorker
  implements OnModuleInit, OnModuleDestroy
{
  private timer?: NodeJS.Timeout;
  private initial?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly store: StoreService,
    private readonly config: AppConfigService,
  ) {}

  onModuleInit() {
    if (process.env.REFERRAL_APPOINTMENT_WORKER === 'false') return;
    this.initial = setTimeout(() => void this.run(), 15_000);
    this.timer = setInterval(() => void this.run(), 1_800_000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.initial) clearTimeout(this.initial);
    if (this.timer) clearInterval(this.timer);
  }

  async run(): Promise<{ reminded: number }> {
    if (this.running) return { reminded: 0 };
    this.running = true;
    let reminded = 0;
    try {
      const now = Date.now();
      const until = now + 24 * 60 * 60 * 1000;
      for (const referral of await this.store.listAllReferrals()) {
        if (
          !referral.appointmentAt ||
          !['accepted', 'scheduled'].includes(referral.status) ||
          referral.appointmentStatus === 'cancelled' ||
          referral.appointmentRemindedAt
        ) {
          continue;
        }
        const at = new Date(referral.appointmentAt).getTime();
        if (at < now || at > until) continue;
        const patient = await this.store.getPatient(referral.patientId);
        if (!patient) continue;
        const targetOrg = this.config.organizations.find(
          (org) => org.id === referral.toOrgId,
        );
        if (patient.userId) {
          await this.store.addNotification({
            userId: patient.userId,
            title: '转诊预约提醒',
            body: `明天有转诊预约：${new Date(
              referral.appointmentAt,
            ).toLocaleString('zh-CN', {
              timeZone: 'Asia/Shanghai',
            })} 到 ${targetOrg?.name ?? '接收机构'}${
              referral.toDepartment ? ` ${referral.toDepartment}` : ''
            }，请按时就诊。`,
            patientId: patient.id,
          });
        }
        await this.store.updateReferral(referral.id, {
          appointmentRemindedAt: new Date().toISOString(),
        });
        await this.store.addAudit({
          tenantId: patient.tenantId,
          actorId: '00000000-0000-0000-0000-000000000000',
          actorRole: 'sys_admin',
          action: 'referral.appointment_remind',
          resourceType: 'referral',
          resourceId: referral.id,
          patientId: patient.id,
          purpose: 'referral',
          result: 'success',
        });
        reminded += 1;
      }
    } finally {
      this.running = false;
    }
    return { reminded };
  }
}
