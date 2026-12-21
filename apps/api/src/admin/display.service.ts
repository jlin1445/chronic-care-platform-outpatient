import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import { StoreService } from '../store/store.service';
import { AuthUser } from '../common/auth.types';
import {
  OrganizationNode,
  organizationTree,
  scopedOrganizationIds,
} from '../common/org-scope';
import {
  Alert,
  FollowUp,
  Measurement,
  Patient,
} from '../store/store.types';

const DISPLAY_ORG_TYPES = new Set([
  'network',
  'hospital',
  'primary_care',
  'site',
  'clinic',
]);

const DISEASE_LABELS: Record<string, string> = {
  HTN: '高血压',
  hypertension: '高血压',
  T2DM: '2型糖尿病',
  type_2_diabetes: '2型糖尿病',
  type_2_diabetes_mellitus: '2型糖尿病',
  diabetes: '糖尿病',
  dyslipidemia: '血脂异常',
  hyperlipidemia: '血脂异常',
  CKD: '慢性肾脏病',
  chronic_kidney_disease: '慢性肾脏病',
  coronary_heart_disease: '冠心病',
  coronary_artery_disease: '冠心病',
  stroke: '脑卒中',
  copd: '慢性阻塞性肺疾病',
  chronic_obstructive_pulmonary_disease: '慢性阻塞性肺疾病',
  heart_failure: '心力衰竭',
  atrial_fibrillation: '心房颤动',
  obesity: '肥胖症',
  gout: '高尿酸/痛风',
  osteoporosis: '骨质疏松',
};

const MEASUREMENT_LABELS: Record<string, string> = {
  blood_pressure: '血压',
  glucose: '血糖',
  weight: '体重',
  spo2: '血氧',
  symptom: '症状',
  other: '其他检查',
};

type Bundle = {
  patient: Patient;
  measurements: Measurement[];
  followUps: FollowUp[];
  baseline?: {
    heightCm?: number;
    weightKg?: number;
    waistCm?: number;
    sex?: string;
  };
};

type ScopeContext = {
  organizations: OrganizationNode[];
  scope: Set<string> | null;
  ids: Set<string>;
  root?: OrganizationNode;
  tenantWide: boolean;
  label: string;
};

type WindowSummary = {
  bpNumerator: number;
  bpDenominator: number;
  glucoseNumerator: number;
  glucoseDenominator: number;
  followUpNumerator: number;
  followUpDenominator: number;
  alertNumerator: number;
  alertDenominator: number;
  baselineNumerator: number;
  measurementCount: number;
  monitoredPatients: Set<string>;
  followedPatients: Set<string>;
  completedPatients: Set<string>;
  activePatients: Set<string>;
};

@Injectable()
export class DisplayService {
  constructor(
    private readonly store: StoreService,
    private readonly config: AppConfigService,
  ) {}

  private ymd(date: Date): string {
    return date.toISOString().slice(0, 10);
  }

  private pct(numerator: number, denominator: number): number | null {
    if (denominator <= 0) return null;
    return Math.round((numerator / denominator) * 1000) / 10;
  }

  private rateChange(
    current: number | null,
    previous: number | null,
  ): number | null {
    if (current === null || previous === null) return null;
    return Math.round((current - previous) * 10) / 10;
  }

  private async scopeContext(
    user: AuthUser,
    orgId?: string,
  ): Promise<ScopeContext> {
    const organizations = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(organizations, user);
    let root: OrganizationNode | undefined;
    if (orgId) {
      root = organizations.find((org) => org.id === orgId);
      if (!root) throw new NotFoundException('Organization not found');
      if (scope && !scope.has(orgId)) {
        throw new ForbiddenException('Organization is outside your scope');
      }
    } else if (user.organizationId) {
      root = organizations.find((org) => org.id === user.organizationId);
    }
    if (scope && scope.size === 0) {
      return {
        organizations,
        scope,
        ids: new Set(),
        root,
        tenantWide: false,
        label: root?.name ?? '当前机构',
      };
    }
    const ids = new Set<string>();
    if (orgId) {
      const children = new Map<string, string[]>();
      for (const org of organizations) {
        if (!org.adminParentId) continue;
        const list = children.get(org.adminParentId) ?? [];
        list.push(org.id);
        children.set(org.adminParentId, list);
      }
      const queue = [orgId];
      while (queue.length) {
        const id = queue.shift();
        if (!id || ids.has(id)) continue;
        if (scope && !scope.has(id)) continue;
        ids.add(id);
        queue.push(...(children.get(id) ?? []));
      }
    } else if (scope) {
      for (const id of scope) ids.add(id);
    } else {
      for (const org of organizations) ids.add(org.id);
    }
    return {
      organizations,
      scope,
      ids,
      root,
      tenantWide: !scope && !orgId,
      label: !scope && !orgId ? '全部机构' : root?.name ?? '全部机构',
    };
  }

  private orgName(
    organizations: OrganizationNode[],
    id?: string,
  ): string | null {
    if (!id) return null;
    return organizations.find((org) => org.id === id)?.name ?? id;
  }

  private maskName(name: string): string {
    const chars = [...String(name ?? '').trim()];
    if (!chars.length) return '匿名患者';
    if (chars.length === 1) return `${chars[0]}*`;
    return `${chars[0]}${'*'.repeat(Math.max(1, chars.length - 1))}`;
  }

  private maskPhone(phone?: string): string | null {
    const value = String(phone ?? '').trim();
    if (!value) return null;
    if (/^1\d{10}$/.test(value)) {
      return value.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2');
    }
    return value.length > 4
      ? `${value.slice(0, 2)}****${value.slice(-2)}`
      : '****';
  }

  private ageOf(birthDate?: string): number | null {
    if (!birthDate) return null;
    const birth = new Date(birthDate);
    if (Number.isNaN(birth.getTime())) return null;
    return Math.max(
      0,
      Math.floor((Date.now() - birth.getTime()) / (365.25 * 86_400_000)),
    );
  }

  private sexLabel(sex?: string): string {
    return { male: '男', female: '女', unknown: '未知' }[String(sex ?? 'unknown')] ?? '未知';
  }

  private numeric(value: unknown): number | null {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  private latestMeasurement(
    measurements: Measurement[],
    type: string,
    from: Date,
    to: Date,
  ): Measurement | undefined {
    return measurements
      .filter(
        (item) =>
          item.type === type &&
          new Date(item.measuredAt).getTime() >= from.getTime() &&
          new Date(item.measuredAt).getTime() <= to.getTime(),
      )
      .sort(
        (a, b) =>
          new Date(b.measuredAt).getTime() -
          new Date(a.measuredAt).getTime(),
      )[0];
  }

  private bpValue(measurement?: Measurement): {
    systolic: number;
    diastolic: number;
    at: string;
  } | null {
    if (!measurement) return null;
    const systolic = this.numeric(measurement.values.systolic);
    const diastolic = this.numeric(measurement.values.diastolic);
    if (systolic === null || diastolic === null) return null;
    return { systolic, diastolic, at: measurement.measuredAt };
  }

  private glucoseValue(measurement?: Measurement): {
    value: number;
    at: string;
    timing?: string;
  } | null {
    if (!measurement) return null;
    const value = this.numeric(
      measurement.values.value ??
        measurement.values.glucoseMmol ??
        measurement.values.glucose,
    );
    if (value === null || value <= 0) return null;
    return {
      value,
      at: measurement.measuredAt,
      timing: measurement.context?.glucoseTiming
        ? String(measurement.context.glucoseTiming)
        : undefined,
    };
  }

  private async bundlesFor(patients: Patient[]): Promise<Bundle[]> {
    return Promise.all(
      patients.map(async (patient) => {
        const [measurements, followUps, baseline] = await Promise.all([
          this.store.listMeasurements(patient.id),
          this.store.listFollowUps(patient.id),
          this.store.getBaseline(patient.id),
        ]);
        return { patient, measurements, followUps, baseline };
      }),
    );
  }

  private summarizeWindow(
    bundles: Bundle[],
    alerts: Alert[],
    from: Date,
    to: Date,
  ): WindowSummary {
    const result: WindowSummary = {
      bpNumerator: 0,
      bpDenominator: 0,
      glucoseNumerator: 0,
      glucoseDenominator: 0,
      followUpNumerator: 0,
      followUpDenominator: 0,
      alertNumerator: 0,
      alertDenominator: 0,
      baselineNumerator: 0,
      measurementCount: 0,
      monitoredPatients: new Set<string>(),
      followedPatients: new Set<string>(),
      completedPatients: new Set<string>(),
      activePatients: new Set<string>(),
    };
    const fromMs = from.getTime();
    const toMs = to.getTime();
    const inRange = (value?: string) => {
      if (!value) return false;
      const time = new Date(value).getTime();
      return Number.isFinite(time) && time >= fromMs && time <= toMs;
    };
    for (const bundle of bundles) {
      if (bundle.baseline?.heightCm && bundle.baseline?.weightKg) {
        result.baselineNumerator += 1;
      }
      const bp = this.bpValue(
        this.latestMeasurement(
          bundle.measurements,
          'blood_pressure',
          from,
          to,
        ),
      );
      if (bp) {
        result.bpDenominator += 1;
        if (bp.systolic < 140 && bp.diastolic < 90) result.bpNumerator += 1;
      }
      const glucose = this.glucoseValue(
        this.latestMeasurement(bundle.measurements, 'glucose', from, to),
      );
      if (glucose) {
        result.glucoseDenominator += 1;
        if (glucose.value >= 3.9 && glucose.value <= 10) {
          result.glucoseNumerator += 1;
        }
      }
      for (const measurement of bundle.measurements) {
        if (!inRange(measurement.measuredAt)) continue;
        result.measurementCount += 1;
        result.monitoredPatients.add(bundle.patient.id);
      }
      for (const followUp of bundle.followUps) {
        const at = followUp.completedAt ?? followUp.createdAt;
        if (!inRange(at)) continue;
        result.followUpDenominator += 1;
        result.followedPatients.add(bundle.patient.id);
        if (followUp.outcome === 'completed') {
          result.followUpNumerator += 1;
          result.completedPatients.add(bundle.patient.id);
        }
      }
    }
    const patientIds = new Set(bundles.map((bundle) => bundle.patient.id));
    for (const alert of alerts) {
      if (!patientIds.has(alert.patientId) || !inRange(alert.createdAt)) continue;
      result.alertDenominator += 1;
      const respondedAt = alert.closedAt ?? alert.acknowledgedAt;
      if (
        respondedAt &&
        new Date(respondedAt).getTime() <= new Date(alert.slaDueAt).getTime()
      ) {
        result.alertNumerator += 1;
      }
    }
    for (const id of result.monitoredPatients) result.activePatients.add(id);
    for (const id of result.followedPatients) result.activePatients.add(id);
    return result;
  }

  private monthlySeries(
    bundles: Bundle[],
    alerts: Alert[],
    to: Date,
  ): Array<{
    label: string;
    measurements: number;
    followUps: number;
    completed: number;
    alerts: number;
    bpRate: number | null;
    bpNumerator: number;
    bpDenominator: number;
  }> {
    const months = Array.from({ length: 6 }, (_, index) => {
      const start = new Date(
        Date.UTC(to.getUTCFullYear(), to.getUTCMonth() - (5 - index), 1),
      );
      const end = new Date(
        Date.UTC(to.getUTCFullYear(), to.getUTCMonth() - (4 - index), 1),
      );
      return {
        start,
        end,
        label: `${start.getUTCMonth() + 1}月`,
        measurements: 0,
        followUps: 0,
        completed: 0,
        alerts: 0,
        bpNumerator: 0,
        bpDenominator: 0,
      };
    });
    const bucketFor = (at: string) => {
      const time = new Date(at).getTime();
      return months.find(
        (month) => time >= month.start.getTime() && time < month.end.getTime(),
      );
    };
    for (const bundle of bundles) {
      for (const measurement of bundle.measurements) {
        const bucket = bucketFor(measurement.measuredAt);
        if (bucket) bucket.measurements += 1;
      }
      for (const followUp of bundle.followUps) {
        const bucket = bucketFor(followUp.completedAt ?? followUp.createdAt);
        if (!bucket) continue;
        bucket.followUps += 1;
        if (followUp.outcome === 'completed') bucket.completed += 1;
      }
      for (const month of months) {
        const bp = this.bpValue(
          this.latestMeasurement(
            bundle.measurements,
            'blood_pressure',
            month.start,
            new Date(month.end.getTime() - 1),
          ),
        );
        if (!bp) continue;
        month.bpDenominator += 1;
        if (bp.systolic < 140 && bp.diastolic < 90) month.bpNumerator += 1;
      }
    }
    const patientIds = new Set(bundles.map((bundle) => bundle.patient.id));
    for (const alert of alerts) {
      if (!patientIds.has(alert.patientId)) continue;
      const bucket = bucketFor(alert.createdAt);
      if (bucket) bucket.alerts += 1;
    }
    return months.map((month) => ({
      label: month.label,
      measurements: month.measurements,
      followUps: month.followUps,
      completed: month.completed,
      alerts: month.alerts,
      bpRate: this.pct(month.bpNumerator, month.bpDenominator),
      bpNumerator: month.bpNumerator,
      bpDenominator: month.bpDenominator,
    }));
  }

  private baseKpi(
    label: string,
    numerator: number,
    denominator: number,
  ): {
    label: string;
    value: number | null;
    numerator: number;
    denominator: number;
  } {
    return {
      label,
      value: this.pct(numerator, denominator),
      numerator,
      denominator,
    };
  }

  async organizations(user: AuthUser) {
    const context = await this.scopeContext(user);
    const organizations = context.organizations
      .filter(
        (org) =>
          DISPLAY_ORG_TYPES.has(org.type) &&
          (context.scope === null || context.scope.has(org.id)),
      )
      .sort((a, b) => {
        const pathCompare = String(a.path ?? a.id).localeCompare(
          String(b.path ?? b.id),
        );
        return pathCompare || a.name.localeCompare(b.name, 'zh-CN');
      })
      .map((org) => ({
        id: org.id,
        name: org.name,
        type: org.type,
        parentId: org.adminParentId ?? null,
        depth: org.depth ?? 0,
        path: org.path ?? org.id,
      }));
    return {
      canViewAll: user.role === 'sys_admin',
      scope: {
        tenantWide: context.tenantWide,
        label: context.label,
        organizationId: context.root?.id ?? null,
        organizationName: context.root?.name ?? null,
      },
      organizations,
    };
  }

  async overview(
    user: AuthUser,
    orgId?: string,
    fromInput?: string,
    toInput?: string,
  ) {
    const context = await this.scopeContext(user, orgId);
    const to = toInput
      ? new Date(`${toInput}T23:59:59.999+08:00`)
      : new Date();
    const from = fromInput
      ? new Date(`${fromInput}T00:00:00.000+08:00`)
      : new Date(to.getTime() - 89 * 86_400_000);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      throw new BadRequestException('Invalid date range');
    }
    if (from > to) throw new BadRequestException('from must be before to');
    if (to.getTime() - from.getTime() > 366 * 86_400_000) {
      throw new BadRequestException('Date range cannot exceed one year');
    }

    const allPatients = await this.store.listPatients();
    const patients = allPatients.filter(
      (patient) =>
        patient.organizationId && context.ids.has(patient.organizationId),
    );
    const bundles = await this.bundlesFor(patients);
    const allAlerts = await this.store.listAlerts();
    const alerts = allAlerts.filter(
      (alert) =>
        patients.some((patient) => patient.id === alert.patientId) &&
        !alert.archivedAt,
    );
    const current = this.summarizeWindow(bundles, alerts, from, to);
    const duration = to.getTime() - from.getTime();
    const previous = this.summarizeWindow(
      bundles,
      alerts,
      new Date(from.getTime() - duration),
      new Date(from.getTime() - 1),
    );
    const newPatients = patients.filter(
      (patient) =>
        new Date(patient.createdAt).getTime() >= from.getTime() &&
        new Date(patient.createdAt).getTime() <= to.getTime(),
    ).length;

    const clinicalOrgs = context.organizations.filter(
      (org) =>
        context.ids.has(org.id) && DISPLAY_ORG_TYPES.has(org.type),
    );
    const orgWithPatients = new Set(
      patients
        .map((patient) => patient.organizationId)
        .filter((id): id is string => Boolean(id)),
    );
    const clinicians = (await this.store.listUsers()).filter(
      (item) =>
        ['gp', 'specialist', 'health_manager'].includes(item.role) &&
        item.status !== 'disabled' &&
        item.organizationId &&
        context.ids.has(item.organizationId),
    );

    const diseaseCounts = new Map<string, number>();
    for (const patient of patients) {
      for (const disease of patient.diseases) {
        diseaseCounts.set(disease, (diseaseCounts.get(disease) ?? 0) + 1);
      }
    }
    const diseases = [...diseaseCounts.entries()]
      .map(([code, count]) => ({
        code,
        label: DISEASE_LABELS[code] ?? code,
        count,
        rate: this.pct(count, patients.length),
      }))
      .sort((a, b) => b.count - a.count);

    const ageBands = [
      { key: '0-17', label: '0-17岁', min: 0, max: 17, count: 0 },
      { key: '18-34', label: '18-34岁', min: 18, max: 34, count: 0 },
      { key: '35-44', label: '35-44岁', min: 35, max: 44, count: 0 },
      { key: '45-54', label: '45-54岁', min: 45, max: 54, count: 0 },
      { key: '55-64', label: '55-64岁', min: 55, max: 64, count: 0 },
      { key: '65-74', label: '65-74岁', min: 65, max: 74, count: 0 },
      { key: '75+', label: '75岁以上', min: 75, max: 200, count: 0 },
    ];
    let ageSum = 0;
    let ageKnown = 0;
    const sexCounts = { male: 0, female: 0, unknown: 0 };
    const multimorbidity = [
      { key: 'single', label: '单一病种', count: 0 },
      { key: 'two', label: '2种共病', count: 0 },
      { key: 'three', label: '3种及以上', count: 0 },
    ];
    for (const bundle of bundles) {
      const patient = bundle.patient;
      const age = this.ageOf(patient.birthDate);
      if (age !== null) {
        ageSum += age;
        ageKnown += 1;
        const band = ageBands.find(
          (item) => age >= item.min && age <= item.max,
        );
        if (band) band.count += 1;
      }
      const patientSex = String(patient.sex ?? 'unknown');
      const baselineSex = String(bundle.baseline?.sex ?? 'unknown');
      const sex = ['male', 'female'].includes(patientSex)
        ? patientSex
        : patientSex === 'other'
          ? 'unknown'
          : ['male', 'female'].includes(baselineSex)
            ? baselineSex
            : 'unknown';
      if (sex === 'male' || sex === 'female') {
        sexCounts[sex] += 1;
      } else {
        sexCounts.unknown += 1;
      }
      const diseaseCount = patient.diseases.length;
      if (diseaseCount <= 1) multimorbidity[0].count += 1;
      else if (diseaseCount === 2) multimorbidity[1].count += 1;
      else multimorbidity[2].count += 1;
    }
    const demographics = {
      ageBands: ageBands.map((item) => ({
        key: item.key,
        label: item.label,
        count: item.count,
        rate: this.pct(item.count, patients.length),
      })),
      sex: [
        {
          key: 'male',
          label: '男',
          count: sexCounts.male,
          rate: this.pct(sexCounts.male, patients.length),
        },
        {
          key: 'female',
          label: '女',
          count: sexCounts.female,
          rate: this.pct(sexCounts.female, patients.length),
        },
        {
          key: 'unknown',
          label: '未填写/未知',
          count: sexCounts.unknown,
          rate: this.pct(sexCounts.unknown, patients.length),
        },
      ],
      multimorbidity: multimorbidity.map((item) => ({
        key: item.key,
        label: item.label,
        count: item.count,
        rate: this.pct(item.count, patients.length),
      })),
      averageAge:
        ageKnown > 0 ? Math.round((ageSum / ageKnown) * 10) / 10 : null,
    };

    const patientBundles = new Map(
      bundles.map((bundle) => [bundle.patient.id, bundle]),
    );
    const ranking = clinicalOrgs
      .map((org) => {
        const orgBundles = bundles.filter(
          (bundle) => bundle.patient.organizationId === org.id,
        );
        const orgSummary = this.summarizeWindow(orgBundles, alerts, from, to);
        return {
          id: org.id,
          name: org.name,
          type: org.type,
          patients: orgBundles.length,
          bpRate: this.pct(
            orgSummary.bpNumerator,
            orgSummary.bpDenominator,
          ),
          followUpRate: this.pct(
            orgSummary.followUpNumerator,
            orgSummary.followUpDenominator,
          ),
        };
      })
      .filter((item) => item.patients > 0)
      .sort((a, b) => b.patients - a.patients)
      .slice(0, 8);

    const severity = ['S0', 'S1', 'S2', 'S3'].map((level) => ({
      level,
      count: alerts.filter(
        (alert) =>
          alert.severity === level &&
          new Date(alert.createdAt).getTime() >= from.getTime() &&
          new Date(alert.createdAt).getTime() <= to.getTime(),
      ).length,
    }));
    const recentAlerts = [...alerts]
      .filter(
        (alert) =>
          new Date(alert.createdAt).getTime() >= from.getTime() &&
          new Date(alert.createdAt).getTime() <= to.getTime(),
      )
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() -
          new Date(a.createdAt).getTime(),
      )
      .slice(0, 6)
      .map((alert) => ({
        severity: alert.severity,
        status: alert.status,
        ruleId: alert.ruleId,
        at: alert.createdAt,
      }));

    const currentBp = this.baseKpi(
      '血压达标率',
      current.bpNumerator,
      current.bpDenominator,
    );
    const previousBp = this.baseKpi(
      '血压达标率',
      previous.bpNumerator,
      previous.bpDenominator,
    );
    const currentGlucose = this.baseKpi(
      '血糖达标率',
      current.glucoseNumerator,
      current.glucoseDenominator,
    );
    const previousGlucose = this.baseKpi(
      '血糖达标率',
      previous.glucoseNumerator,
      previous.glucoseDenominator,
    );
    const currentFollowUp = this.baseKpi(
      '随访完成率',
      current.followUpNumerator,
      current.followUpDenominator,
    );
    const previousFollowUp = this.baseKpi(
      '随访完成率',
      previous.followUpNumerator,
      previous.followUpDenominator,
    );
    const currentAlert = this.baseKpi(
      '预警及时率',
      current.alertNumerator,
      current.alertDenominator,
    );
    const previousAlert = this.baseKpi(
      '预警及时率',
      previous.alertNumerator,
      previous.alertDenominator,
    );
    const currentBaseline = this.baseKpi(
      '档案完整率',
      current.baselineNumerator,
      patients.length,
    );

    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'display.overview',
      resourceType: 'analytics',
      purpose: 'quality',
      result: 'success',
    });

    return {
      generatedAt: new Date().toISOString(),
      scope: {
        tenantWide: context.tenantWide,
        label: context.label,
        organizationId: context.root?.id ?? null,
        organizationName: context.root?.name ?? null,
        organizationType: context.root?.type ?? null,
        organizationCount: clinicalOrgs.length,
        organizationWithPatients: orgWithPatients.size,
        clinicianCount: clinicians.length,
      },
      period: {
        from: this.ymd(from),
        to: this.ymd(to),
        days: Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1,
      },
      kpis: {
        managedPatients: patients.length,
        newPatients,
        activePatients: current.activePatients.size,
        monitoringRate: this.pct(
          current.monitoredPatients.size,
          patients.length,
        ),
        bpControl: {
          ...currentBp,
          previous: previousBp.value,
          delta: this.rateChange(currentBp.value, previousBp.value),
        },
        glucoseControl: {
          ...currentGlucose,
          previous: previousGlucose.value,
          delta: this.rateChange(currentGlucose.value, previousGlucose.value),
        },
        followUpCompletion: {
          ...currentFollowUp,
          previous: previousFollowUp.value,
          delta: this.rateChange(
            currentFollowUp.value,
            previousFollowUp.value,
          ),
        },
        alertSla: {
          ...currentAlert,
          previous: previousAlert.value,
          delta: this.rateChange(currentAlert.value, previousAlert.value),
        },
        baselineCompleteness: currentBaseline,
        measurements: current.measurementCount,
      },
      trends: this.monthlySeries(bundles, alerts, to),
      diseases,
      demographics,
      funnel: [
        { label: '在管患者', value: patients.length },
        { label: '有监测记录', value: current.monitoredPatients.size },
        { label: '有随访记录', value: current.followedPatients.size },
        { label: '完成随访', value: current.completedPatients.size },
      ],
      alerts: {
        total: current.alertDenominator,
        open: alerts.filter(
          (alert) =>
            alert.status !== 'closed' &&
            new Date(alert.createdAt).getTime() >= from.getTime() &&
            new Date(alert.createdAt).getTime() <= to.getTime(),
        ).length,
        severity,
        recent: recentAlerts,
      },
      ranking,
      coverage: {
        institutions: clinicalOrgs.length,
        institutionsWithPatients: orgWithPatients.size,
        clinicians: clinicians.length,
        monitoredPatients: current.monitoredPatients.size,
      },
      boundary:
        '大屏仅展示聚合指标；患者明细需单独检索，且姓名、手机号、证件号均已脱敏。',
    };
  }

  async searchPatients(
    user: AuthUser,
    q: string,
    orgId?: string,
  ) {
    const raw = String(q ?? '').trim();
    const normalized = raw.replace(/\s+/g, '');
    const isPhone = /^1\d{10}$/.test(normalized);
    const isId = /^\d{17}[\dXx]$/.test(normalized) || /^\d{15}$/.test(normalized);
    if (!isPhone && !isId) {
      throw new BadRequestException('请输入 11 位手机号或身份证号');
    }
    const context = await this.scopeContext(user, orgId);
    const matchedUser = isPhone
      ? await this.store.findUserByPhone(normalized)
      : await this.store.findUserByIdNumber(normalized.toUpperCase());
    if (!matchedUser || matchedUser.role !== 'patient') {
      await this.store.addAudit({
        tenantId: 'guangzhou-tianhe',
        actorId: user.userId,
        actorRole: user.role,
        action: 'display.patient_search',
        resourceType: 'patient',
        purpose: 'care',
        reason: 'not_found',
        result: 'success',
      });
      return { items: [] };
    }
    const patient = await this.store.getPatientByUserId(matchedUser.id);
    if (
      !patient ||
      !patient.organizationId ||
      !context.ids.has(patient.organizationId)
    ) {
      await this.store.addAudit({
        tenantId: 'guangzhou-tianhe',
        actorId: user.userId,
        actorRole: user.role,
        action: 'display.patient_search',
        resourceType: 'patient',
        purpose: 'care',
        reason: 'outside_scope',
        result: 'denied',
      });
      return { items: [] };
    }
    const [measurements, alerts] = await Promise.all([
      this.store.listMeasurements(patient.id),
      this.store.listAlerts(),
    ]);
    const latest = [...measurements].sort(
      (a, b) =>
        new Date(b.measuredAt).getTime() - new Date(a.measuredAt).getTime(),
    )[0];
    const openAlerts = alerts.filter(
      (alert) =>
        alert.patientId === patient.id &&
        alert.status !== 'closed' &&
        !alert.archivedAt,
    ).length;
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'display.patient_search',
      resourceType: 'patient',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return {
      items: [
        {
          id: patient.id,
          name: this.maskName(patient.name),
          sex: this.sexLabel(patient.sex),
          age: this.ageOf(patient.birthDate),
          phoneMasked: this.maskPhone(patient.phone ?? matchedUser.phone),
          idMasked: '已核验',
          diseases: patient.diseases.map(
            (code) => DISEASE_LABELS[code] ?? code,
          ),
          organizationName: this.orgName(
            context.organizations,
            patient.organizationId,
          ),
          lastMeasuredAt: latest?.measuredAt ?? null,
          openAlerts,
        },
      ],
    };
  }

  async patientDetail(
    user: AuthUser,
    patientId: string,
    orgId?: string,
    fromInput?: string,
    toInput?: string,
  ) {
    const context = await this.scopeContext(user, orgId);
    const patient = await this.store.getPatient(patientId);
    if (
      !patient ||
      !patient.organizationId ||
      !context.ids.has(patient.organizationId)
    ) {
      throw new NotFoundException('Patient not found');
    }
    const to = toInput
      ? new Date(`${toInput}T23:59:59.999+08:00`)
      : new Date();
    const from = fromInput
      ? new Date(`${fromInput}T00:00:00.000+08:00`)
      : new Date(to.getTime() - 89 * 86_400_000);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      throw new BadRequestException('Invalid date range');
    }
    if (from > to) throw new BadRequestException('from must be before to');
    const [measurements, followUps, allAlerts, medications, baseline, labs] =
      await Promise.all([
        this.store.listMeasurements(patient.id),
        this.store.listFollowUps(patient.id),
        this.store.listAlerts(),
        this.store.listMedications(patient.id),
        this.store.getBaseline(patient.id),
        this.store.listLabResults(patient.id),
      ]);
    const inRange = (value?: string) => {
      if (!value) return false;
      const time = new Date(value).getTime();
      return time >= from.getTime() && time <= to.getTime();
    };
    const periodMeasurements = measurements
      .filter((item) => inRange(item.measuredAt))
      .sort(
        (a, b) =>
          new Date(a.measuredAt).getTime() -
          new Date(b.measuredAt).getTime(),
      );
    const periodFollowUps = followUps
      .filter((item) => inRange(item.completedAt ?? item.createdAt))
      .sort(
        (a, b) =>
          new Date(b.completedAt ?? b.createdAt).getTime() -
          new Date(a.completedAt ?? a.createdAt).getTime(),
      );
    const periodAlerts = allAlerts
      .filter(
        (alert) =>
          alert.patientId === patient.id &&
          alert.createdAt &&
          inRange(alert.createdAt) &&
          !alert.archivedAt,
      )
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() -
          new Date(a.createdAt).getTime(),
      );
    const latestBp = this.bpValue(
      this.latestMeasurement(periodMeasurements, 'blood_pressure', from, to),
    );
    const latestGlucose = this.glucoseValue(
      this.latestMeasurement(periodMeasurements, 'glucose', from, to),
    );
    const latestWeightMeasurement = this.latestMeasurement(
      periodMeasurements,
      'weight',
      from,
      to,
    );
    const latestWeight = latestWeightMeasurement
      ? this.numeric(latestWeightMeasurement.values.weightKg)
      : null;
    const bpTrend = periodMeasurements
      .filter((item) => item.type === 'blood_pressure')
      .map((item) => this.bpValue(item))
      .filter(
        (
          item,
        ): item is { systolic: number; diastolic: number; at: string } =>
          Boolean(item),
      )
      .slice(-80);
    const glucoseTrend = periodMeasurements
      .filter((item) => item.type === 'glucose')
      .map((item) => this.glucoseValue(item))
      .filter(
        (item): item is { value: number; at: string; timing?: string } =>
          Boolean(item),
      )
      .slice(-80);
    const weightTrend = periodMeasurements
      .filter((item) => item.type === 'weight')
      .map((item) => ({
        at: item.measuredAt,
        value: this.numeric(item.values.weightKg),
      }))
      .filter(
        (item): item is { at: string; value: number } =>
          item.value !== null,
      )
      .slice(-80);
    const userRow = await this.store.findUserById(patient.userId);
    const medicationRows = medications
      .filter((item) => item.status === 'active')
      .map((item) => ({
        name: item.name,
        dose:
          item.dose !== undefined && item.dose !== null
            ? `${item.dose}${item.doseUnit ?? ''}`
            : null,
        frequency: item.frequency ?? null,
        status: item.status,
      }));
    const labRows = labs
      .filter((item) => inRange(item.collectedAt))
      .sort(
        (a, b) =>
          new Date(b.collectedAt).getTime() -
          new Date(a.collectedAt).getTime(),
      )
      .slice(0, 20)
      .map((item) => ({
        code: item.code,
        panel: item.panel ?? null,
        value: item.valueNum,
        unit: item.unit,
        reference: item.refRange ?? null,
        at: item.collectedAt,
      }));
    const timeline = [
      ...periodMeasurements.map((item) => ({
        kind: 'measurement',
        at: item.measuredAt,
        label: MEASUREMENT_LABELS[item.type] ?? item.type,
        detail:
          item.type === 'blood_pressure'
            ? `${this.numeric(item.values.systolic) ?? '—'}/${this.numeric(item.values.diastolic) ?? '—'} mmHg`
            : item.type === 'glucose'
              ? `${this.numeric(item.values.value ?? item.values.glucoseMmol ?? item.values.glucose) ?? '—'} mmol/L`
              : item.type === 'weight'
                ? `${this.numeric(item.values.weightKg) ?? '—'} kg`
                : '',
      })),
      ...periodFollowUps.map((item) => ({
        kind: 'follow_up',
        at: item.completedAt ?? item.createdAt,
        label: '随访',
        detail:
          item.outcome === 'completed'
            ? '已完成'
            : item.outcome === 'declined'
              ? '患者拒绝'
              : item.outcome === 'unable_to_contact'
                ? '未联系上'
                : '待随访',
      })),
      ...periodAlerts.map((alert) => ({
        kind: 'alert',
        at: alert.createdAt,
        label: `${alert.severity} 预警`,
        detail: `${alert.ruleId} · ${alert.status === 'closed' ? '已关闭' : alert.status === 'acknowledged' ? '已认领' : '待处理'}`,
      })),
    ]
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
      .slice(0, 16);

    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'display.patient_view',
      resourceType: 'patient',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });

    return {
      generatedAt: new Date().toISOString(),
      period: {
        from: this.ymd(from),
        to: this.ymd(to),
        days: Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1,
      },
      patient: {
        id: patient.id,
        name: this.maskName(patient.name),
        sex: this.sexLabel(patient.sex),
        age: this.ageOf(patient.birthDate),
        phoneMasked: this.maskPhone(patient.phone ?? userRow?.phone),
        idMasked: '已核验 · 不展示号码',
        diseases: patient.diseases.map(
          (code) => DISEASE_LABELS[code] ?? code,
        ),
        organizationName: this.orgName(
          context.organizations,
          patient.organizationId,
        ),
        residentOrganizationName: this.orgName(
          context.organizations,
          patient.residentOrgId,
        ),
        createdAt: patient.createdAt,
        status: '在管',
      },
      summary: {
        latestBp,
        latestGlucose,
        latestWeight,
        followUps: periodFollowUps.length,
        completedFollowUps: periodFollowUps.filter(
          (item) => item.outcome === 'completed',
        ).length,
        openAlerts: periodAlerts.filter(
          (alert) => alert.status !== 'closed',
        ).length,
        measurements: periodMeasurements.length,
        medications: medicationRows.length,
        baseline: baseline
          ? {
              heightCm: baseline.heightCm ?? null,
              weightKg: baseline.weightKg ?? null,
              waistCm: baseline.waistCm ?? null,
            }
          : null,
      },
      trends: {
        bloodPressure: bpTrend,
        glucose: glucoseTrend,
        weight: weightTrend,
      },
      followUps: periodFollowUps.slice(0, 20).map((item) => ({
        at: item.completedAt ?? item.createdAt,
        type: item.type,
        outcome: item.outcome ?? null,
        assessment: item.assessment ?? null,
      })),
      alerts: periodAlerts.slice(0, 20).map((alert) => ({
        at: alert.createdAt,
        severity: alert.severity,
        status: alert.status,
        ruleId: alert.ruleId,
      })),
      medications: medicationRows,
      labs: labRows,
      timeline,
      boundary:
        '姓名、手机号、身份证号已脱敏；仅展示当前账号机构范围内患者，查看行为已写入审计。',
    };
  }
}
