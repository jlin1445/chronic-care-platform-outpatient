import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { StoreService } from '../store/store.service';
import { AppConfigService } from '../config/app-config.service';
import { AuthUser } from '../common/auth.types';
import {
  organizationTree,
  scopedOrganizationIds,
} from '../common/org-scope';

const MIN_CELL_SIZE = 10;

type Metric = {
  code: string;
  label: string;
  numerator: number | null;
  denominator: number | null;
  value: number | null;
  suppressed: boolean;
  definition: string;
};

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly store: StoreService,
    private readonly config: AppConfigService,
  ) {}

  private async scopeContext(user: AuthUser, orgId?: string) {
    const tree = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(tree, user);
    if (orgId && scope && !scope.has(orgId)) {
      throw new ForbiddenException('Organization is outside your scope');
    }
    const selectedOrganization = orgId
      ? tree.find((item) => item.id === orgId) ?? null
      : null;
    if (orgId && !selectedOrganization) {
      throw new BadRequestException('Organization not found');
    }
    const organization =
      selectedOrganization ??
      (user.organizationId
        ? tree.find((item) => item.id === user.organizationId) ?? null
        : null);
    const inScope = (organizationId?: string | null) =>
      !scope || Boolean(organizationId && scope.has(organizationId));
    const inSelectedOrganization = (organizationId?: string | null) =>
      !orgId || organizationId === orgId;
    const allUsers = await this.store.listUsers();
    const users = allUsers.filter(
      (item) =>
        inScope(item.organizationId) &&
        inSelectedOrganization(item.organizationId),
    );
    const phoneMasks = new Set(
      users.map((item) =>
        item.phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2'),
      ),
    );
    const patients = (await this.store.listPatients()).filter(
      (patient) =>
        (inScope(patient.organizationId) || inScope(patient.residentOrgId)) &&
        (!orgId ||
          patient.organizationId === orgId ||
          patient.residentOrgId === orgId),
    );
    const institutions = tree.filter(
      (item) =>
        inScope(item.id) &&
        inSelectedOrganization(item.id) &&
        ['hospital', 'primary_care', 'site', 'clinic'].includes(item.type),
    );
    const tenantWide = !scope && !orgId;
    const scopeLabel = tenantWide
      ? '全部机构'
      : selectedOrganization?.name ?? organization?.name ?? '当前机构';
    return {
      tree,
      scope,
      organization,
      selectedOrganization,
      users,
      phoneMasks,
      patients,
      institutions,
      scopeLabel,
      tenantWide,
    };
  }

  async referralSummary(user: AuthUser, orgId?: string) {
    const tree = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(tree, user);
    if (orgId && scope && !scope.has(orgId)) {
      throw new ForbiddenException('Organization is outside your scope');
    }
    const referrals = (await this.store.listAllReferrals()).filter(
      (item) =>
        (!scope || scope.has(item.fromOrgId) || scope.has(item.toOrgId)) &&
        (!orgId || item.fromOrgId === orgId || item.toOrgId === orgId),
    );
    const total = referrals.length;
    const completed = referrals.filter(
      (item) => item.status === 'completed',
    ).length;
    const noShow = referrals.filter(
      (item) => item.visitStatus === 'no_show',
    ).length;
    const checkedIn = referrals.filter(
      (item) => item.visitStatus === 'checked_in',
    ).length;
    const directionCounts = {
      up: referrals.filter((item) => item.direction === 'up').length,
      down: referrals.filter((item) => item.direction === 'down').length,
      peer: referrals.filter((item) => item.direction === 'peer').length,
    };
    const closedLoop = referrals.filter(
      (item) =>
        item.status === 'completed' &&
        Boolean(item.returnPlan || item.parentReferralId),
    ).length;
    return {
      generatedAt: new Date().toISOString(),
      summary: {
        total,
        completed,
        noShow,
        checkedIn,
        up: directionCounts.up,
        down: directionCounts.down,
        peer: directionCounts.peer,
        completionRate:
          total > 0 ? Math.round((completed / total) * 1000) / 10 : null,
        noShowRate:
          total > 0 ? Math.round((noShow / total) * 1000) / 10 : null,
        closedLoopRate:
          total > 0
            ? Math.round((closedLoop / total) * 1000) / 10
            : null,
      },
      boundary: '仅统计转诊数量与状态，不含患者姓名和临床明细。',
    };
  }

  async waistRetestSummary(user: AuthUser, orgId?: string) {
    const context = await this.scopeContext(user, orgId);
    const patients = context.patients.filter(
      (patient) =>
        !orgId ||
        patient.organizationId === orgId ||
        patient.residentOrgId === orgId,
    );
    const patientIds = new Set(patients.map((patient) => patient.id));
    const byOrganization = new Map<
      string,
      { total: number; completed: number; open: number }
    >();
    const now = Date.now();
    let total = 0;
    let completed = 0;
    let open = 0;
    let overdue = 0;
    let reminded = 0;
    const trend = new Map<
      string,
      { total: number; completed: number }
    >();
    for (let index = 7; index >= 0; index -= 1) {
      const start = new Date(now - index * 7 * 86_400_000);
      const day = start.getUTCDay();
      start.setUTCDate(start.getUTCDate() - ((day + 6) % 7));
      start.setUTCHours(0, 0, 0, 0);
      trend.set(start.toISOString().slice(0, 10), {
        total: 0,
        completed: 0,
      });
    }
    for (const patient of patients) {
      const tasks = (await this.store.listFollowUps(patient.id)).filter(
        (item) =>
          item.meta?.taskType === 'waist_retest' ||
          String(item.assessment ?? '').startsWith('腰围复测'),
      );
      const key = patient.organizationId ?? 'unknown';
      const bucket = byOrganization.get(key) ?? {
        total: 0,
        completed: 0,
        open: 0,
      };
      for (const task of tasks) {
        total += 1;
        bucket.total += 1;
        if (task.completedAt) {
          completed += 1;
          bucket.completed += 1;
        } else {
          open += 1;
          bucket.open += 1;
          if (
            task.scheduledAt &&
            new Date(task.scheduledAt).getTime() < now
          ) {
            overdue += 1;
          }
          if ((task.reminderCount ?? 0) > 0) reminded += 1;
        }
        const created = new Date(task.createdAt);
        const monday = new Date(created);
        monday.setUTCDate(
          monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7),
        );
        const weekKey = monday.toISOString().slice(0, 10);
        const week = trend.get(weekKey);
        if (week) {
          week.total += 1;
          if (task.completedAt) week.completed += 1;
        }
      }
      byOrganization.set(key, bucket);
    }
    return {
      generatedAt: new Date().toISOString(),
      summary: {
        total,
        completed,
        open,
        overdue,
        reminded,
        completionRate:
          total > 0 ? Math.round((completed / total) * 1000) / 10 : null,
        patientCount: patientIds.size,
      },
      trend: [...trend.entries()].map(([week, value]) => ({
        week,
        ...value,
        completionRate:
          value.total > 0
            ? Math.round((value.completed / value.total) * 1000) / 10
            : null,
      })),
      byOrganization: [...byOrganization.entries()].map(
        ([organizationId, value]) => ({
          organizationId,
          organizationName:
            this.config.organizations.find((org) => org.id === organizationId)
              ?.name ?? organizationId,
          ...value,
          completionRate:
            value.total > 0
              ? Math.round((value.completed / value.total) * 1000) / 10
              : null,
        }),
      ),
      boundary:
        '仅统计腰围复测任务的数量与完成率，不含患者姓名和临床数据。',
    };
  }

  async overview(
    user: AuthUser,
    fromInput?: string,
    toInput?: string,
    disease?: string,
    orgId?: string,
  ) {
    const to = toInput ? new Date(`${toInput}T23:59:59.999+08:00`) : new Date();
    const from = fromInput
      ? new Date(`${fromInput}T00:00:00.000+08:00`)
      : new Date(to.getTime() - 29 * 86_400_000);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      throw new BadRequestException('Invalid date range');
    }
    if (from > to) throw new BadRequestException('from must be before to');

    const context = await this.scopeContext(user, orgId);
    if (orgId && context.scope && !context.scope.has(orgId)) {
      throw new ForbiddenException('Organization is outside your scope');
    }
    const allPatients = context.patients.filter(
      (patient) =>
        (!orgId || patient.organizationId === orgId) &&
        (!disease ||
          patient.diseases.some(
            (item) => item.toLowerCase() === disease.toLowerCase(),
          )),
    );
    const patientIds = new Set(allPatients.map((patient) => patient.id));

    let bpNumerator = 0;
    let bpDenominator = 0;
    let followUpNumerator = 0;
    let followUpDenominator = 0;
    let baselineNumerator = 0;
    for (const patient of allPatients) {
      const [measurements, followUps, baseline] = await Promise.all([
        this.store.listMeasurements(patient.id),
        this.store.listFollowUps(patient.id),
        this.store.getBaseline(patient.id),
      ]);

      if (baseline?.heightCm && baseline?.weightKg) baselineNumerator += 1;

      const bp = measurements
        .filter(
          (item) =>
            item.type === 'blood_pressure' &&
            new Date(item.measuredAt) >= from &&
            new Date(item.measuredAt) <= to,
        )
        .sort(
          (a, b) =>
            new Date(b.measuredAt).getTime() -
            new Date(a.measuredAt).getTime(),
        )[0];
      if (bp) {
        bpDenominator += 1;
        const systolic = Number(bp.values.systolic);
        const diastolic = Number(bp.values.diastolic);
        if (systolic < 140 && diastolic < 90) bpNumerator += 1;
      }

      for (const item of followUps) {
        const at = item.completedAt ?? item.createdAt;
        if (new Date(at) < from || new Date(at) > to) continue;
        followUpDenominator += 1;
        if (item.outcome === 'completed') followUpNumerator += 1;
      }
    }

    const alerts = (await this.store.listAlerts()).filter((alert) => {
      const at = new Date(alert.createdAt);
      return (
        patientIds.has(alert.patientId) &&
        at >= from &&
        at <= to &&
        !alert.archivedAt
      );
    });
    let slaNumerator = 0;
    for (const alert of alerts) {
      const respondedAt = alert.closedAt ?? alert.acknowledgedAt;
      if (
        respondedAt &&
        new Date(respondedAt).getTime() <=
          new Date(alert.slaDueAt).getTime()
      ) {
        slaNumerator += 1;
      }
    }

    const metrics: Metric[] = [
      this.metric(
        'bp_control',
        '血压达标率',
        bpNumerator,
        bpDenominator,
        '周期内最后一次血压 <140/90 mmHg 的在管高血压患者 / 有血压记录的患者',
      ),
      this.metric(
        'follow_up_completion',
        '随访完成率',
        followUpNumerator,
        followUpDenominator,
        '周期内完成的随访 / 周期内全部随访记录',
      ),
      this.metric(
        'alert_sla',
        '预警及时响应率',
        slaNumerator,
        alerts.length,
        'SLA 到期前认领或关闭的预警 / 周期内全部预警',
      ),
      this.metric(
        'baseline_completeness',
        '基础档案完整率',
        baselineNumerator,
        allPatients.length,
        '身高和体重均完整的患者 / 在管患者',
      ),
    ];

    const riskDistribution = ['S0', 'S1', 'S2'].map((severity) => {
      const count = alerts.filter(
        (alert) => alert.severity === severity,
      ).length;
      return {
        severity,
        count: count < MIN_CELL_SIZE ? null : count,
        suppressed: count < MIN_CELL_SIZE,
      };
    });

    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'analytics.view',
      resourceType: 'analytics',
      purpose: 'quality',
      result: 'success',
    });

    const periodFrom = fromInput ?? this.ymd(from);
    const periodTo = toInput ?? this.ymd(to);
    return {
      period: {
        from: periodFrom,
        to: periodTo,
      },
      dataFreshness: new Date().toISOString(),
      managedPatients:
        allPatients.length < MIN_CELL_SIZE ? null : allPatients.length,
      metrics,
      suppression: {
        minCellSize: MIN_CELL_SIZE,
        suppressedCells:
          metrics.filter((item) => item.suppressed).length +
          riskDistribution.filter((item) => item.suppressed).length,
      },
      riskDistribution,
      filters: { disease: disease ?? null, orgId: orgId ?? null },
      scope: {
        tenantWide: context.tenantWide,
        label: context.scopeLabel,
        organizationId: context.organization?.id ?? null,
        organizationName: context.organization?.name ?? null,
      },
      boundary:
        '仅展示聚合指标，不返回患者姓名、手机号、身份证或住址；n<10 时抑制单元格。',
    };
  }

  async dashboard(
    user: AuthUser,
    fromInput?: string,
    toInput?: string,
    disease?: string,
    orgId?: string,
  ) {
    const context = await this.scopeContext(user, orgId);
    const now = new Date();
    let from: Date | undefined;
    let to: Date | undefined;
    if (fromInput || toInput) {
      to = toInput
        ? new Date(`${toInput}T23:59:59.999+08:00`)
        : new Date();
      from = fromInput
        ? new Date(`${fromInput}T00:00:00.000+08:00`)
        : new Date(to.getTime() - 29 * 86_400_000);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
        throw new BadRequestException('Invalid date range');
      }
      if (from > to) throw new BadRequestException('from must be before to');
    }
    if (orgId && context.scope && !context.scope.has(orgId)) {
      throw new ForbiddenException('Organization is outside your scope');
    }
    const patients = context.patients.filter(
      (patient) =>
        (!orgId || patient.organizationId === orgId) &&
        (!disease ||
          patient.diseases.some(
            (item) => item.toLowerCase() === disease.toLowerCase(),
          )),
    );
    const inRange = (value?: string) => {
      if (!from || !to || !value) return true;
      const time = new Date(value).getTime();
      return (
        Number.isFinite(time) &&
        time >= from.getTime() &&
        time <= to.getTime()
      );
    };
    const patientIds = new Set(patients.map((patient) => patient.id));
    const allAlerts = (await this.store.listAlerts()).filter((alert) =>
      patientIds.has(alert.patientId),
    );
    const alertsInRange = allAlerts.filter((alert) =>
      inRange(alert.createdAt),
    );
    const measurements: Array<{ at: string; type: string; patientId: string }> =
      [];
    const followUps: Array<{
      createdAt: string;
      outcome?: string;
      patientId: string;
    }> = [];
    let reports = 0;
    for (const patient of patients) {
      const [patientMeasurements, patientFollowUps, documents] =
        await Promise.all([
          this.store.listMeasurements(patient.id),
          this.store.listFollowUps(patient.id),
          this.store.listDocuments(patient.id),
        ]);
      measurements.push(
        ...patientMeasurements
          .filter((item) => inRange(item.measuredAt))
          .map((item) => ({
            at: item.measuredAt,
            type: item.type,
            patientId: patient.id,
          })),
      );
      followUps.push(
        ...patientFollowUps
          .filter((item) => inRange(item.createdAt))
          .map((item) => ({
            createdAt: item.createdAt,
            outcome: item.outcome,
            patientId: patient.id,
          })),
      );
      reports += documents.filter((item) =>
        inRange(item.createdAt),
      ).length;
    }

    const days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(
        (to?.getTime() ?? now.getTime()) - (6 - index) * 86_400_000,
      );
      return this.ymd(date);
    });
    const series = days.map((date) => ({
      date,
      label: date.slice(5),
      measurements: measurements.filter((item) => this.ymd(new Date(item.at)) === date)
        .length,
      alerts: alertsInRange.filter((item) => this.ymd(new Date(item.createdAt)) === date)
        .length,
    }));
    const today = this.ymd(now);
    const bySeverity = ['S0', 'S1', 'S2', 'S3'].map((severity) => ({
      severity,
      count: allAlerts.filter((item) => item.severity === severity).length,
    }));
    const diseaseCounts = new Map<string, number>();
    for (const patient of patients) {
      for (const disease of patient.diseases) {
        diseaseCounts.set(disease, (diseaseCounts.get(disease) ?? 0) + 1);
      }
    }
    const diseases = [...diseaseCounts.entries()]
      .map(([code, count]) => ({ code, count }))
      .sort((a, b) => b.count - a.count);
    const measuredPatients = new Set(
      measurements.map((item) => item.patientId),
    );
    const followedPatients = new Set(followUps.map((item) => item.patientId));
    const completedPatients = new Set(
      followUps
        .filter((item) => item.outcome === 'completed')
        .map((item) => item.patientId),
    );
    const funnel = [
      { label: '在管患者', value: patients.length },
      { label: '有监测记录', value: measuredPatients.size },
      { label: '有随访记录', value: followedPatients.size },
      { label: '完成随访', value: completedPatients.size },
    ];

    const recentAlerts = [...allAlerts]
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )
      .slice(0, 6)
      .map((alert) => ({
        id: alert.id,
        severity: alert.severity,
        status: alert.status,
        ruleId: alert.ruleId,
        createdAt: alert.createdAt,
      }));

    const adminRoles = [
      'org_admin',
      'region_admin',
      'district_admin',
      'network_admin',
      'city_admin',
      'sys_admin',
      'auditor',
      'dpo',
      'health_manager',
    ];
    const securityAdmins = context.users.filter(
      (item) => adminRoles.includes(item.role) && item.status !== 'disabled',
    );
    const mfaEnabled = securityAdmins.filter((item) => item.mfaEnabled).length;
    const loginEvents = (
      await this.store.listLoginEvents({
        days: 7,
        limit: 500,
      })
    ).filter(
      (item) => context.tenantWide || context.phoneMasks.has(item.phoneMask),
    );
    const loginDays = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(now.getTime() - (6 - index) * 86_400_000);
      return this.ymd(date);
    });
    const loginTrend = loginDays.map((date) => ({
      date,
      label: date.slice(5),
      failed: loginEvents.filter(
        (item) =>
          item.result === 'failed' && this.ymd(new Date(item.createdAt)) === date,
      ).length,
      success: loginEvents.filter(
        (item) =>
          item.result === 'success' &&
          this.ymd(new Date(item.createdAt)) === date,
      ).length,
    }));

    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'analytics.dashboard',
      resourceType: 'analytics',
      purpose: 'quality',
      result: 'success',
    });

    return {
      generatedAt: now.toISOString(),
      period: {
        from: from ? this.ymd(from) : null,
        to: to ? this.ymd(to) : null,
      },
      filters: {
        disease: disease ?? null,
        orgId: orgId ?? null,
      },
      organizations: context.institutions.length,
      networkOrganizations: context.institutions.length,
      scope: {
        tenantWide: context.tenantWide,
        label: context.scopeLabel,
        organizationId: context.organization?.id ?? null,
        organizationName: context.organization?.name ?? null,
        title: context.tenantWide
          ? '慢病管理系统平台'
          : `${context.scopeLabel}慢病管理系统平台`,
        kicker: context.tenantWide
          ? 'CHRONIC CARE · ALL INSTITUTIONS DATA VISUALIZATION'
          : 'INSTITUTION · CHRONIC CARE DATA VISUALIZATION',
        subtitle: context.tenantWide
          ? '三师共管 · 分级预警 · 连续随访 · 全域协同'
          : '机构慢病管理数据 · 分级预警 · 连续随访 · 上下协同',
      },
      patients: patients.length,
      measurements: {
        total: measurements.length,
        today: measurements.filter((item) => this.ymd(new Date(item.at)) === today)
          .length,
        series,
      },
      alerts: {
        total: allAlerts.length,
        open: allAlerts.filter(
          (item) => item.status !== 'closed' && !item.archivedAt,
        ).length,
        bySeverity,
        recent: recentAlerts,
      },
      followUps: {
        total: followUps.length,
        completed: followUps.filter((item) => item.outcome === 'completed')
          .length,
      },
      diseases,
      funnel,
      reports,
      security: {
        admins: securityAdmins.length,
        mfaEnabled,
        mfaMissing: securityAdmins.length - mfaEnabled,
        mfaCoverageRate:
          securityAdmins.length === 0
            ? null
            : Math.round((mfaEnabled / securityAdmins.length) * 1000) / 10,
        logins: {
          failed7d: loginEvents.filter((item) => item.result === 'failed')
            .length,
          blocked7d: loginEvents.filter((item) => item.result === 'blocked')
            .length,
          success7d: loginEvents.filter((item) => item.result === 'success')
            .length,
          trend: loginTrend,
        },
      },
      boundary:
        '大屏仅展示聚合计数、预警级别和规则编号；不展示患者姓名、手机号、证件号或病历原文。',
    };
  }

  async exportCsv(
    user: AuthUser,
    fromInput?: string,
    toInput?: string,
    disease?: string,
    orgId?: string,
    reason?: string,
  ) {
    const cleanReason = reason?.trim() ?? '';
    if (cleanReason.length < 5) {
      throw new BadRequestException('Export reason must be at least 5 chars');
    }
    const data = await this.overview(
      user,
      fromInput,
      toInput,
      disease,
      orgId,
    );
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'analytics.export',
      resourceType: 'analytics',
      purpose: 'quality',
      reason: cleanReason,
      result: 'success',
    });

    const rows: string[][] = [
      ['顺心健康 · 区域总览导出'],
      ['导出时间', new Date().toISOString()],
      ['操作者', user.userId],
      ['目的', cleanReason],
      ['时间范围', `${data.period.from} 至 ${data.period.to}`],
      ['机构', orgId ?? '全部机构'],
      ['病种', disease ?? '全部病种'],
      ['隐私说明', '仅聚合数据；n<10 已抑制；不含姓名、手机号、身份证、住址或病历'],
      [],
      ['指标', '结果', '分子', '分母', '口径'],
      ...data.metrics.map((metric) => [
        metric.label,
        metric.suppressed
          ? '样本不足（<10）'
          : `${Math.round((metric.value ?? 0) * 1000) / 10}%`,
        metric.suppressed ? '已抑制' : String(metric.numerator ?? ''),
        metric.suppressed ? '已抑制' : String(metric.denominator ?? ''),
        metric.definition,
      ]),
      [],
      ['风险级别', '预警数'],
      ...data.riskDistribution.map((item) => [
        item.severity,
        item.suppressed ? '已抑制（<10）' : String(item.count ?? ''),
      ]),
      [],
      ['数据截止', data.dataFreshness],
      [],
      ['专利架构说明', '慢病管理系统基于浙江大学CN112397173 A专利架构进行研发'],
    ];
    return rows
      .map((row) => row.map((value) => this.csvCell(value)).join(','))
      .join('\r\n');
  }

  private csvCell(value: string): string {
    return `"${String(value).replace(/"/g, '""')}"`;
  }

  private ymd(date: Date): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  }

  private metric(
    code: string,
    label: string,
    numerator: number,
    denominator: number,
    definition: string,
  ): Metric {
    const suppressed = denominator < MIN_CELL_SIZE;
    return {
      code,
      label,
      numerator: suppressed ? null : numerator,
      denominator: suppressed ? null : denominator,
      value: suppressed ? null : numerator / denominator,
      suppressed,
      definition,
    };
  }
}
