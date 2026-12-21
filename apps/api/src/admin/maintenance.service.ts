import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AppConfigService } from '../config/app-config.service';
import { StoreService } from '../store/store.service';
import { Alert } from '../store/store.types';
import { AuthUser } from '../common/auth.types';
import {
  organizationName,
  organizationTree,
  scopedOrganizationIds,
} from '../common/org-scope';
import {
  ArchiveAlertsDto,
  RestoreAlertsDto,
  UpdateOrganizationProfileDto,
} from './maintenance.dto';

const TEST_MARKER = /(^|[^a-z0-9])(test|uat|e2e|nas|demo|synthetic)([^a-z0-9]|$)/i;

@Injectable()
export class MaintenanceService {
  constructor(
    private readonly store: StoreService,
    private readonly config: AppConfigService,
  ) {}

  configurationOverview() {
    const tenant = this.config.tenant;
    const s0 = tenant.escalation?.s0 ?? {};
    return {
      tenant: {
        id: tenant.metadata?.tenantId,
        name: tenant.metadata?.name,
        timezone: tenant.region?.timezone,
        regionCode: tenant.region?.regionCode,
      },
      followUp: tenant.followUp ?? null,
      escalation: {
        s0: {
          ackSlaMinutes: s0.ackSlaMinutes ?? null,
          steps: s0.steps ?? [],
          onCall: s0.onCall ?? {},
          adapterStatus: s0.adapterStatus ?? 'policy_only',
        },
      },
      diseases: tenant.diseases ?? null,
      channels: tenant.channels ?? null,
    };
  }

  async preview(mode: 'aged' | 'test', days = 90) {
    const candidates = await this.candidates(mode, days);
    return {
      mode,
      days,
      dryRun: true,
      total: candidates.length,
      candidates: candidates.slice(0, 50),
    };
  }

  async backupStatus() {
    const directory = process.env.BACKUP_STATUS_DIR ?? '/app/backups';
    const read = async (name: string) => {
      try {
        const raw = await readFile(join(directory, name), 'utf8');
        return JSON.parse(raw) as Record<string, unknown>;
      } catch {
        return null;
      }
    };
    const [local, localRestore, offsite, offsiteRestore] =
      await Promise.all([
        read('last-status.json'),
        read('last-restore.json'),
        read('last-offsite.json'),
        read('last-offsite-restore.json'),
      ]);
    const latestTime =
      (offsite?.time as string | undefined) ??
      (local?.time as string | undefined);
    const ageHours = latestTime
      ? (Date.now() - new Date(latestTime).getTime()) / 3_600_000
      : null;
    return {
      directory,
      checkedAt: new Date().toISOString(),
      local,
      localRestore,
      offsite,
      offsiteRestore,
      latestTime: latestTime ?? null,
      ageHours: ageHours === null ? null : Math.round(ageHours * 10) / 10,
      stale: ageHours === null ? true : ageHours > 36,
    };
  }

  async directory(user: AuthUser) {
    const allOrganizations = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(allOrganizations, user);
    const organizations = allOrganizations
      .filter((org) => !scope || scope.has(org.id))
      .map((org) => ({
        id: org.id,
        name: org.name,
        type: org.type,
        adminLevel: org.adminLevel ?? null,
        adminParentId: org.adminParentId ?? null,
        regionCode: org.regionCode,
        address: org.address ?? null,
        phone: org.phone ?? null,
        phoneStatus: org.phoneStatus ?? null,
        serviceArea: org.serviceArea ?? null,
        directoryOnly: org.directoryOnly === true,
        directoryNote: org.directoryNote ?? null,
        verifiedAt: org.verifiedAt ?? null,
        verifiedBy: org.verifiedBy ?? null,
        source: org.source,
      }));
    const scopedOrgIds = new Set(organizations.map((org) => org.id));
    const includePatients = ['sys_admin', 'org_admin', 'region_admin'].includes(
      user.role,
    );
    const scopedUsers = (await this.store.listUsers()).filter(
      (item) =>
        (includePatients || item.role !== 'patient') &&
        (!scope ||
          (item.organizationId && scopedOrgIds.has(item.organizationId))),
    );
    const users = await Promise.all(
      scopedUsers.map(async (user) => {
        const patient =
          user.role === 'patient'
            ? await this.store.getPatientByUserId(user.id)
            : undefined;
        return {
          id: user.id,
          name: user.name,
          role: user.role,
          phoneMasked: user.phone.replace(
            /^(\d{3})\d{4}(\d{4})$/,
            '$1****$2',
          ),
          organizationId: user.organizationId ?? null,
          residentOrgId: patient?.residentOrgId ?? null,
          organizationName: organizationName(
            allOrganizations,
            user.organizationId,
          ),
        };
      }),
    );
    return {
      organizations,
      users,
      counts: {
        organizations: organizations.length,
        primaryCare: organizations.filter(
          (org) => org.type === 'primary_care',
        ).length,
        hospitals: organizations.filter((org) => org.type === 'hospital')
          .length,
        users: scopedUsers.length,
      },
    };
  }

  async updateOrganizationProfile(
    user: AuthUser,
    organizationId: string,
    dto: UpdateOrganizationProfileDto,
  ) {
    const allOrganizations = await organizationTree(this.store, this.config);
    const target = allOrganizations.find((org) => org.id === organizationId);
    if (!target) {
      throw new NotFoundException({
        code: 'ORGANIZATION_NOT_FOUND',
        message: '机构不存在',
      });
    }
    const scope = scopedOrganizationIds(allOrganizations, user);
    if (scope && !scope.has(organizationId)) {
      throw new ForbiddenException({
        code: 'ORGANIZATION_OUT_OF_SCOPE',
        message: '不能编辑当前管理员范围外的机构',
      });
    }

    const address =
      dto.address !== undefined
        ? dto.address.trim() || null
        : (target.address ?? null);
    const phone =
      dto.phone !== undefined ? dto.phone.trim() || null : (target.phone ?? null);
    const verified = dto.verified ?? Boolean(target.verifiedAt);
    const phoneStatus =
      dto.phoneStatus ??
      (verified
        ? 'verified'
        : phone !== (target.phone ?? null)
          ? 'needs_verification'
          : (target.phoneStatus ?? (phone ? 'needs_verification' : null)));
    const verifiedAt = verified
      ? (target.verifiedAt ?? new Date().toISOString())
      : null;
    const verifiedBy = verified ? (target.verifiedBy ?? user.userId) : null;
    const directoryNote =
      dto.directoryNote !== undefined
        ? dto.directoryNote.trim() || null
        : (target.directoryNote ?? null);

    const profile = await this.store.upsertOrganizationProfile({
      organizationId,
      address,
      phone,
      phoneStatus,
      serviceArea: target.serviceArea ?? null,
      directoryNote,
      verifiedAt,
      verifiedBy,
    });

    await this.store.addAudit({
      tenantId: this.config.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'organization.profile.update',
      resourceType: 'organization',
      resourceId: organizationId,
      purpose: 'admin',
      reason: JSON.stringify({
        before: {
          address: target.address ?? null,
          phone: target.phone ?? null,
          phoneStatus: target.phoneStatus ?? null,
          verifiedAt: target.verifiedAt ?? null,
        },
        after: {
          address,
          phone,
          phoneStatus,
          verifiedAt,
        },
      }),
      result: 'success',
    });

    return profile;
  }

  private buildProfilePayload(
    target: Awaited<ReturnType<MaintenanceService['findOrganization']>>,
    dto: UpdateOrganizationProfileDto,
  ) {
    if (!target) throw new NotFoundException();
    const address =
      dto.address !== undefined
        ? dto.address.trim() || null
        : (target.address ?? null);
    const phone =
      dto.phone !== undefined ? dto.phone.trim() || null : (target.phone ?? null);
    const verified = dto.verified ?? Boolean(target.verifiedAt);
    const phoneStatus =
      dto.phoneStatus ??
      (verified
        ? 'verified'
        : phone !== (target.phone ?? null)
          ? 'needs_verification'
          : (target.phoneStatus ?? (phone ? 'needs_verification' : null)));
    return {
      address,
      phone,
      phoneStatus,
      directoryNote:
        dto.directoryNote !== undefined
          ? dto.directoryNote.trim() || null
          : (target.directoryNote ?? null),
      verified,
    };
  }

  private async findOrganization(id: string) {
    const all = await organizationTree(this.store, this.config);
    return all.find((org) => org.id === id);
  }

  async submitOrganizationProfileChange(
    user: AuthUser,
    organizationId: string,
    dto: UpdateOrganizationProfileDto,
  ) {
    const allOrganizations = await organizationTree(this.store, this.config);
    const target = allOrganizations.find((org) => org.id === organizationId);
    if (!target) {
      throw new NotFoundException({
        code: 'ORGANIZATION_NOT_FOUND',
        message: '机构不存在',
      });
    }
    const scope = scopedOrganizationIds(allOrganizations, user);
    if (scope && !scope.has(organizationId)) {
      throw new ForbiddenException({
        code: 'ORGANIZATION_OUT_OF_SCOPE',
        message: '不能提交当前管理员范围外的机构',
      });
    }
    const payload = this.buildProfilePayload(target, dto);
    const change = await this.store.createOrganizationProfileChange({
      organizationId,
      requestedBy: user.userId,
      payload,
    });
    await this.notifyProfileReviewers(allOrganizations, target, change);
    await this.store.addAudit({
      tenantId: this.config.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'organization.profile.submit',
      resourceType: 'organization',
      resourceId: organizationId,
      purpose: 'admin',
      reason: JSON.stringify({ changeId: change.id, payload }),
      result: 'success',
    });
    return change;
  }

  private async notifyProfileReviewers(
    allOrganizations: Awaited<ReturnType<typeof organizationTree>>,
    target: NonNullable<Awaited<ReturnType<MaintenanceService['findOrganization']>>>,
    change: { requestedBy: string; organizationId: string },
  ) {
    const reviewers = (await this.store.listUsers()).filter(
      (candidate) =>
        ['sys_admin', 'city_admin', 'district_admin'].includes(
          candidate.role,
        ) &&
        candidate.status !== 'disabled' &&
        candidate.id !== change.requestedBy,
    );
    for (const reviewer of reviewers) {
      const scope = scopedOrganizationIds(allOrganizations, {
        sub: reviewer.id,
        userId: reviewer.id,
        tenantId: this.config.tenantId,
        role: reviewer.role,
        name: reviewer.name,
        organizationId: reviewer.organizationId,
      });
      if (scope && !scope.has(change.organizationId)) continue;
      await this.store.addNotification({
        userId: reviewer.id,
        title: '新的机构资料变更待审核',
        body: `${target.name} 的机构资料变更待复核，请进入机构与人员处理。`,
        link: 'directory',
      });
    }
  }

  async listOrganizationProfileChanges(user: AuthUser, status = 'pending') {
    const allOrganizations = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(allOrganizations, user);
    const statusFilter = status && status !== 'all' ? status : undefined;
    const now = Date.now();
    const changes = (
      await this.store.listOrganizationProfileChanges(statusFilter)
    )
      .filter((change) => !scope || scope.has(change.organizationId))
      .map((change) => {
        const ageHours = Math.max(
          0,
          Math.round((now - new Date(change.requestedAt).getTime()) / 3_600_000),
        );
        return {
          ...change,
          ageHours,
          sla:
            change.status !== 'pending'
              ? 'normal'
              : ageHours >= 72
                ? 'overdue'
                : ageHours >= 24
                  ? 'warning'
                  : 'normal',
          organizationName:
            allOrganizations.find((org) => org.id === change.organizationId)
              ?.name ?? change.organizationId,
        };
      });
    return { requests: changes };
  }

  async reviewOrganizationProfileChange(
    user: AuthUser,
    changeId: string,
    decision: 'approved' | 'rejected',
    note?: string,
  ) {
    if (!['sys_admin', 'city_admin', 'district_admin'].includes(user.role)) {
      throw new ForbiddenException({
        code: 'REVIEW_NOT_ALLOWED',
        message: '当前角色没有机构资料复核权限',
      });
    }
    const change = await this.store.getOrganizationProfileChange(changeId);
    if (!change || change.status !== 'pending') {
      throw new NotFoundException({
        code: 'PROFILE_CHANGE_NOT_FOUND',
        message: '待审核变更不存在或已处理',
      });
    }
    if (change.requestedBy === user.userId) {
      throw new ForbiddenException({
        code: 'SELF_REVIEW_NOT_ALLOWED',
        message: '不能审核自己提交的机构变更',
      });
    }
    const allOrganizations = await organizationTree(this.store, this.config);
    const target = allOrganizations.find(
      (org) => org.id === change.organizationId,
    );
    if (!target) {
      throw new NotFoundException({
        code: 'ORGANIZATION_NOT_FOUND',
        message: '机构不存在',
      });
    }
    const scope = scopedOrganizationIds(allOrganizations, user);
    if (scope && !scope.has(change.organizationId)) {
      throw new ForbiddenException({
        code: 'ORGANIZATION_OUT_OF_SCOPE',
        message: '不能审核当前管理员范围外的机构',
      });
    }

    if (decision === 'approved') {
      await this.store.upsertOrganizationProfile({
        organizationId: change.organizationId,
        address: change.payload.address,
        phone: change.payload.phone,
        phoneStatus: change.payload.phoneStatus,
        serviceArea: target.serviceArea ?? null,
        directoryNote: change.payload.directoryNote,
        verifiedAt: change.payload.verified ? new Date().toISOString() : null,
        verifiedBy: change.payload.verified ? user.userId : null,
      });
    }

    const reviewed = await this.store.reviewOrganizationProfileChange({
      id: changeId,
      status: decision,
      reviewedBy: user.userId,
      reviewNote: note,
    });
    await this.store.addNotification({
      userId: change.requestedBy,
      title:
        decision === 'approved'
          ? '机构资料变更已通过'
          : '机构资料变更已驳回',
      body: `${target.name} 的机构资料变更${
        decision === 'approved' ? '已通过并生效' : '已被驳回'
      }。${note ? `审核意见：${note}` : ''}`,
      link: 'directory',
    });
    await this.store.addAudit({
      tenantId: this.config.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action:
        decision === 'approved'
          ? 'organization.profile.approve'
          : 'organization.profile.reject',
      resourceType: 'organization',
      resourceId: change.organizationId,
      purpose: 'admin',
      reason: JSON.stringify({
        changeId,
        requestedBy: change.requestedBy,
        note: note ?? null,
      }),
      result: 'success',
    });
    return reviewed;
  }

  async remindOrganizationProfileChange(
    user: AuthUser,
    changeId: string,
  ) {
    const change = await this.store.getOrganizationProfileChange(changeId);
    if (!change || change.status !== 'pending') {
      throw new NotFoundException({
        code: 'PROFILE_CHANGE_NOT_FOUND',
        message: '待审核变更不存在或已处理',
      });
    }
    const allOrganizations = await organizationTree(this.store, this.config);
    const target = allOrganizations.find(
      (org) => org.id === change.organizationId,
    );
    if (!target) {
      throw new NotFoundException({
        code: 'ORGANIZATION_NOT_FOUND',
        message: '机构不存在',
      });
    }
    const scope = scopedOrganizationIds(allOrganizations, user);
    if (scope && !scope.has(change.organizationId)) {
      throw new ForbiddenException({
        code: 'ORGANIZATION_OUT_OF_SCOPE',
        message: '不能催办当前管理员范围外的机构',
      });
    }
    await this.notifyProfileReviewers(allOrganizations, target, change);
    const now = new Date().toISOString();
    const updated = await this.store.touchOrganizationProfileChange({
      id: changeId,
      lastRemindedAt: now,
      remindedCount: (change.remindedCount ?? 0) + 1,
    });
    await this.store.addAudit({
      tenantId: this.config.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'organization.profile.remind',
      resourceType: 'organization',
      resourceId: change.organizationId,
      purpose: 'admin',
      reason: JSON.stringify({ changeId }),
      result: 'success',
    });
    return updated;
  }

  private async notifyProfileEscalation(
    allOrganizations: Awaited<ReturnType<typeof organizationTree>>,
    target: NonNullable<Awaited<ReturnType<MaintenanceService['findOrganization']>>>,
    change: { organizationId: string; requestedBy: string },
  ) {
    const admins = (await this.store.listUsers()).filter(
      (candidate) =>
        candidate.role === 'sys_admin' &&
        candidate.status !== 'disabled' &&
        candidate.id !== change.requestedBy,
    );
    for (const admin of admins) {
      const scope = scopedOrganizationIds(allOrganizations, {
        sub: admin.id,
        userId: admin.id,
        tenantId: this.config.tenantId,
        role: admin.role,
        name: admin.name,
        organizationId: admin.organizationId,
      });
      if (scope && !scope.has(change.organizationId)) continue;
      await this.store.addNotification({
        userId: admin.id,
        title: '机构变更审核超时升级',
        body: `${target.name} 的机构资料变更已超过 72 小时未审核，请协调处理。`,
        link: 'directory',
      });
    }
  }

  async runProfileReviewReminders() {
    const allOrganizations = await organizationTree(this.store, this.config);
    const pending = await this.store.listOrganizationProfileChanges('pending');
    const now = Date.now();
    let reminded = 0;
    let escalated = 0;
    for (const change of pending) {
      const target = allOrganizations.find(
        (org) => org.id === change.organizationId,
      );
      if (!target) continue;
      const ageHours = (now - new Date(change.requestedAt).getTime()) / 3_600_000;
      if (ageHours >= 72 && !change.escalatedAt) {
        await this.notifyProfileEscalation(allOrganizations, target, change);
        await this.store.touchOrganizationProfileChange({
          id: change.id,
          escalatedAt: new Date().toISOString(),
          lastRemindedAt: new Date().toISOString(),
          remindedCount: (change.remindedCount ?? 0) + 1,
        });
        escalated += 1;
        continue;
      }
      const lastReminded = change.lastRemindedAt
        ? new Date(change.lastRemindedAt).getTime()
        : 0;
      if (ageHours >= 24 && now - lastReminded >= 24 * 3_600_000) {
        await this.notifyProfileReviewers(allOrganizations, target, change);
        await this.store.touchOrganizationProfileChange({
          id: change.id,
          lastRemindedAt: new Date().toISOString(),
          remindedCount: (change.remindedCount ?? 0) + 1,
        });
        reminded += 1;
      }
    }
    return { scanned: pending.length, reminded, escalated };
  }

  async listOrganizationFavorites(user: AuthUser) {
    const allOrganizations = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(allOrganizations, user);
    const favorites = (await this.store.listOrganizationFavorites(user.userId))
      .filter((item) => !scope || scope.has(item.organizationId))
      .map((item) => item.organizationId);
    return { organizationIds: favorites };
  }

  async setOrganizationFavorite(
    user: AuthUser,
    organizationId: string,
    favorite: boolean,
  ) {
    const allOrganizations = await organizationTree(this.store, this.config);
    const target = allOrganizations.find((org) => org.id === organizationId);
    if (!target) {
      throw new NotFoundException({
        code: 'ORGANIZATION_NOT_FOUND',
        message: '机构不存在',
      });
    }
    const scope = scopedOrganizationIds(allOrganizations, user);
    if (scope && !scope.has(organizationId)) {
      throw new ForbiddenException({
        code: 'ORGANIZATION_OUT_OF_SCOPE',
        message: '不能收藏当前管理员范围外的机构',
      });
    }
    if (favorite) {
      await this.store.addOrganizationFavorite(user.userId, organizationId);
    } else {
      await this.store.removeOrganizationFavorite(
        user.userId,
        organizationId,
      );
    }
    await this.store.addAudit({
      tenantId: this.config.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: favorite
        ? 'organization.favorite.add'
        : 'organization.favorite.remove',
      resourceType: 'organization',
      resourceId: organizationId,
      purpose: 'admin',
      result: 'success',
    });
    return { favorite };
  }

  async listOrganizationRecentVisits(user: AuthUser) {
    const allOrganizations = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(allOrganizations, user);
    const visits = (await this.store.listOrganizationRecentVisits(user.userId))
      .filter((item) => !scope || scope.has(item.organizationId))
      .map((item) => ({
        organizationId: item.organizationId,
        visitedAt: item.visitedAt,
      }));
    return {
      organizationIds: visits.map((item) => item.organizationId),
      visits,
    };
  }

  async recordOrganizationVisit(user: AuthUser, organizationId: string) {
    const allOrganizations = await organizationTree(this.store, this.config);
    const target = allOrganizations.find((org) => org.id === organizationId);
    if (!target) {
      throw new NotFoundException({
        code: 'ORGANIZATION_NOT_FOUND',
        message: '机构不存在',
      });
    }
    const scope = scopedOrganizationIds(allOrganizations, user);
    if (scope && !scope.has(organizationId)) {
      throw new ForbiddenException({
        code: 'ORGANIZATION_OUT_OF_SCOPE',
        message: '不能记录当前管理员范围外的机构访问',
      });
    }
    await this.store.touchOrganizationRecentVisit(user.userId, organizationId);
    return { recorded: true };
  }

  async clearOrganizationRecentVisits(user: AuthUser) {
    await this.store.clearOrganizationRecentVisits(user.userId);
    return { cleared: true };
  }

  async removeOrganizationRecentVisit(
    user: AuthUser,
    organizationId: string,
  ) {
    await this.store.removeOrganizationRecentVisit(user.userId, organizationId);
    return { removed: true };
  }

  async archived() {
    const alerts = await this.store.listAlerts({ archivedOnly: true });
    const rows = await Promise.all(
      alerts.slice(0, 200).map(async (alert) => {
        const patient = await this.store.getPatient(alert.patientId);
        return {
          id: alert.id,
          patientId: alert.patientId,
          patientName: patient?.name,
          severity: alert.severity,
          status: alert.status,
          message: alert.message,
          closedAt: alert.closedAt,
          closeNote: alert.closeNote,
          archivedAt: alert.archivedAt,
          testData: alert.testData,
        };
      }),
    );
    return { total: alerts.length, alerts: rows };
  }

  async restore(user: AuthUser, dto: RestoreAlertsDto) {
    const restored = await this.store.unarchiveAlerts(dto.ids);
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'data.restore',
      resourceType: 'alert_archive',
      purpose: 'admin',
      result: 'success',
    });
    return { restored };
  }

  async closeTestAlerts(
    user: AuthUser,
    dto: { ids: string[]; reason: string },
  ) {
    const results: Array<{
      id: string;
      status: 'closed_archived' | 'already_closed' | 'not_found';
    }> = [];
    for (const id of dto.ids) {
      const alert = await this.store.getAlert(id);
      if (!alert) {
        results.push({ id, status: 'not_found' });
        continue;
      }
      if (alert.status === 'closed') {
        await this.store.archiveAlerts([id], true);
        results.push({ id, status: 'already_closed' });
        continue;
      }
      const closed = await this.store.closeAlert(
        id,
        user.userId,
        'false_positive',
        `历史测试数据清理（授权）：${dto.reason.trim()}`,
      );
      if (!closed) {
        results.push({ id, status: 'not_found' });
        continue;
      }
      await this.store.archiveAlerts([id], true);
      results.push({ id, status: 'closed_archived' });
    }
    const closedCount = results.filter(
      (item) => item.status === 'closed_archived',
    ).length;
    for (const id of dto.ids) {
      await this.store.addAudit({
        tenantId: 'guangzhou-tianhe',
        actorId: user.userId,
        actorRole: user.role,
        action: 'data.test_alert_cleanup',
        resourceType: 'alert',
        resourceId: id,
        purpose: 'admin',
        reason: dto.reason.trim(),
        result: 'success',
      });
    }
    return {
      requested: dto.ids.length,
      closed: closedCount,
      archived: closedCount,
      results,
    };
  }

  async archive(user: AuthUser, dto: ArchiveAlertsDto) {
    const days = dto.days ?? 90;
    const candidates = await this.candidates(dto.mode, days);
    const dryRun = dto.dryRun ?? true;
    if (dryRun || candidates.length === 0) {
      return {
        mode: dto.mode,
        days,
        dryRun,
        total: candidates.length,
        archived: 0,
        candidates: candidates.slice(0, 50),
      };
    }

    const archived = await this.store.archiveAlerts(
      candidates.map((alert) => alert.id),
      dto.mode === 'test',
    );
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'data.archive',
      resourceType: 'alert_archive',
      purpose: 'admin',
      result: 'success',
    });

    return {
      mode: dto.mode,
      days,
      dryRun: false,
      total: candidates.length,
      archived,
      candidates: candidates.slice(0, 50),
    };
  }

  private async candidates(
    mode: 'aged' | 'test',
    days: number,
  ): Promise<
    Array<{
      id: string;
      patientId: string;
      patientName?: string;
      severity: string;
      closedAt?: string;
      closeNote?: string;
      message: string;
      testData?: boolean;
    }>
  > {
    const closed = await this.store.listAlerts({ status: 'closed' });
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    const selected = closed.filter((alert) => {
      if (!alert.closedAt) return false;
      if (mode === 'aged') {
        return new Date(alert.closedAt).getTime() < cutoff;
      }
      return TEST_MARKER.test(
        [alert.closeNote, alert.message, alert.ruleId]
          .filter(Boolean)
          .join(' '),
      );
    });

    return Promise.all(
      selected.map(async (alert: Alert) => {
        const patient = await this.store.getPatient(alert.patientId);
        return {
          id: alert.id,
          patientId: alert.patientId,
          patientName: patient?.name,
          severity: alert.severity,
          closedAt: alert.closedAt,
          closeNote: alert.closeNote,
          message: alert.message,
          testData: alert.testData,
        };
      }),
    );
  }
}
