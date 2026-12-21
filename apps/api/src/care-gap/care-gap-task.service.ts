import { Injectable } from '@nestjs/common';
import { StoreService } from '../store/store.service';
import { FollowUp, Measurement, LabResultRecord } from '../store/store.types';

type GapResolver = () => boolean;

@Injectable()
export class CareGapTaskService {
  constructor(private readonly store: StoreService) {}

  /**
   * Close care-gap follow-up tasks whose underlying data is now present.
   * Best-effort: caller must not fail the primary clinical write if this fails.
   */
  async reconcile(
    patientId: string,
    actorId: string,
    actorRole: string,
  ): Promise<number> {
    const patient = await this.store.getPatient(patientId);
    if (!patient) return 0;
    const [followUps, measurements, labs] = await Promise.all([
      this.store.listFollowUps(patient.id),
      this.store.listMeasurements(patient.id),
      this.store.listLabResults(patient.id),
    ]);
    const openTasks = followUps.filter(
      (item) =>
        !item.completedAt &&
        item.meta?.taskType === 'care_gap' &&
        item.meta?.gapId,
    );
    if (!openTasks.length) return 0;

    const resolvers = this.resolveGaps(measurements, labs);
    let closed = 0;
    for (const task of openTasks) {
      const gapId = String(task.meta?.gapId ?? '');
      const resolve = resolvers.get(gapId);
      if (!resolve || !resolve()) continue;
      try {
        const closedAt = new Date().toISOString();
        await this.store.updateFollowUp(task.id, {
          completedAt: closedAt,
          outcome: 'completed',
          planChanges: '对应指南随访缺口已补齐，系统自动完成。',
        });
        await this.store.addAudit({
          tenantId: patient.tenantId,
          actorId,
          actorRole: actorRole as never,
          action: 'knowledge.care_gap.task_auto_close',
          resourceType: 'follow_up',
          resourceId: task.id,
          patientId: patient.id,
          purpose: 'care',
          result: 'success',
          reason: JSON.stringify({ gapId, trigger: 'data_submission' }),
        });
        await this.store.addNotification({
          userId: patient.userId,
          title: '复查任务已完成',
          body: `您的复查记录已收到，随访任务“${this.taskLabel(
            task,
          )}”已自动完成。`,
          patientId: patient.id,
          followUpId: task.id,
          link: '/plan',
        });
        closed += 1;
      } catch {
        // Best-effort reconciliation; never block the clinical write.
      }
    }
    return closed;
  }

  private resolveGaps(
    measurements: Measurement[],
    labs: LabResultRecord[],
  ): Map<string, GapResolver> {
    const now = Date.now();
    const daysSince = (value?: string | null): number | null => {
      if (!value) return null;
      const time = new Date(value).getTime();
      if (!Number.isFinite(time)) return null;
      return Math.floor((now - time) / 86_400_000);
    };
    const bp = measurements
      .filter((item) => item.type === 'blood_pressure')
      .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt))[0];
    const systolic = Number((bp?.values as Record<string, unknown>)?.systolic);
    const diastolic = Number((bp?.values as Record<string, unknown>)?.diastolic);
    const hasRecentBp = bp !== undefined && (daysSince(bp.measuredAt) ?? 9999) <= 90;
    const bpControlled =
      hasRecentBp &&
      Number.isFinite(systolic) &&
      Number.isFinite(diastolic) &&
      systolic < 140 &&
      diastolic < 90;
    const labWithin = (pattern: RegExp, days: number) =>
      labs.some((item) => {
        const label = `${item.code ?? ''} ${item.labName ?? ''}`;
        if (!pattern.test(label)) return false;
        return (daysSince(item.collectedAt ?? item.reportedAt ?? item.createdAt) ?? 9999) <= days;
      });
    const hba1c = labWithin(/hba1c|糖化血红蛋白|糖化/i, 180);
    const egfr365 = labWithin(/egfr|肾小球滤过/i, 365);
    const uacr365 = labWithin(
      /uacr|尿微量白蛋白|尿白蛋白|尿肌酐比|尿白蛋白\/肌酐/i,
      365,
    );
    const egfr180 = labWithin(/egfr|肾小球滤过/i, 180);
    const ldl = labWithin(/ldl|低密度脂蛋白/i, 365);

    return new Map<string, GapResolver>([
      ['htn-bp-monitoring', () => hasRecentBp],
      ['htn-uncontrolled', () => bpControlled],
      ['t2dm-hba1c', () => hba1c],
      ['kidney-screening', () => egfr365 && uacr365],
      ['ckd-egfr', () => egfr180],
      ['lipid-ldl', () => ldl],
    ]);
  }

  private taskLabel(task: FollowUp): string {
    return String(task.assessment ?? '')
      .split('\n')[0]
      .replace(/^指南随访缺口：/, '');
  }
}
