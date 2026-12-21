import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomInt, randomUUID } from 'node:crypto';
import { readSheet } from 'read-excel-file/node';
import * as XLSX from 'xlsx';
import { imageMeta } from './image-meta';
import { AppConfigService } from '../config/app-config.service';
import { StoreService } from '../store/store.service';
import { OnCallTemplateShift } from '../store/store.types';
import { AuthUser } from '../common/auth.types';
import { hashPassword, hashResetCode } from '../common/password.util';
import {
  organizationName,
  organizationTree,
  scopedOrganizationIds,
} from '../common/org-scope';
import { AccessService } from './access.service';
import {
  CreateOrganizationDto,
  CreateStaffDto,
} from './staff.dto';

@Injectable()
export class StaffService {
  constructor(
    private readonly store: StoreService,
    private readonly config: AppConfigService,
    private readonly access: AccessService,
  ) {}

  private async tree() {
    return organizationTree(this.store, this.config);
  }

  private async scopedIds(user: AuthUser) {
    return scopedOrganizationIds(await this.tree(), user);
  }

  async organizations(user: AuthUser) {
    const organizations = await this.tree();
    const scope = await this.scopedIds(user);
    return organizations
      .filter(
        (org) =>
          [
            'health_authority',
            'network',
            'hospital',
            'primary_care',
            'site',
          ].includes(org.type) &&
          (!scope || scope.has(org.id)),
      )
      .map((org) => ({
        id: org.id,
        name: org.name,
        type: org.type,
        adminLevel: org.adminLevel ?? null,
        parentId: org.adminParentId ?? null,
      }));
  }

  async list(user: AuthUser) {
    const users = await this.store.listUsers();
    const organizations = await this.tree();
    const scope = await this.scopedIds(user);
    return users
      .filter(
        (user) =>
          [
            'gp',
            'specialist',
            'org_admin',
            'health_manager',
            'district_admin',
            'network_admin',
            'city_admin',
            'auditor',
            'dpo',
          ].includes(user.role) &&
          (!scope || (user.organizationId && scope.has(user.organizationId))),
      )
      .map((user) => ({
        id: user.id,
        name: user.name,
        phone: user.phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2'),
        role: user.role,
        status: user.status ?? 'active',
        organizationId: user.organizationId ?? null,
        organizationName:
          organizationName(organizations, user.organizationId) ?? null,
        email: user.email ?? null,
        mfaEnabled: user.mfaEnabled ?? false,
        accessStatus: user.accessStatus ?? (user.email ? 'pending' : null),
        accessSyncedAt: user.accessSyncedAt ?? null,
        accessNote: user.accessNote ?? null,
      }));
  }

  async createOrganization(user: AuthUser, dto: CreateOrganizationDto) {
    const organizations = await this.tree();
    const scope = await this.scopedIds(user);
    const parent = dto.parentId
      ? organizations.find((org) => org.id === dto.parentId)
      : null;
    if (dto.parentId && !parent) {
      throw new BadRequestException('Parent organization not found');
    }
    if (parent && scope && !scope.has(parent.id)) {
      throw new BadRequestException(
        'You can only add children under your organization subtree',
      );
    }
    if (!parent && user.role !== 'sys_admin' && user.role !== 'region_admin') {
      throw new BadRequestException(
        'Only platform administrators can create a top-level organization',
      );
    }
    const generated = `ORG-${randomUUID().slice(0, 8).toUpperCase()}`;
    const id = dto.id?.trim() || generated;
    if (organizations.some((org) => org.id === id)) {
      throw new ConflictException('Organization code already exists');
    }
    const normalizedName = dto.name.trim();
    const duplicateName = organizations.find(
      (org) =>
        org.name.trim().toLocaleLowerCase('zh-CN') ===
          normalizedName.toLocaleLowerCase('zh-CN') &&
        (org.adminParentId ?? null) === (parent?.id ?? null),
    );
    if (duplicateName) {
      throw new ConflictException(
        `同一上级机构下已存在同名机构「${duplicateName.name}」（${duplicateName.id}）。请使用其他名称，或先修改已有机构名称。`,
      );
    }
    const adminLevel =
      dto.adminLevel ??
      (dto.type === 'hospital'
        ? 'secondary'
        : dto.type === 'primary_care'
          ? 'street'
          : dto.type === 'site'
            ? 'community'
            : dto.type === 'network' || dto.type === 'health_authority'
              ? 'district_health'
              : undefined);
    const created = await this.store.createManagedOrganization({
      id,
      name: dto.name.trim(),
      type: dto.type,
      adminLevel,
      serviceLevel: dto.serviceLevel,
      networkId: dto.networkId,
      adminParentId: parent?.id,
      path: parent ? `${parent.path ?? parent.id}/${id}` : id,
      depth: parent ? (parent.depth ?? 0) + 1 : 0,
      regionCode: parent?.regionCode ?? '440106',
      createdBy: user.userId,
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'organization.create',
      resourceType: 'organization',
      purpose: 'admin',
      result: 'success',
    });
    return created;
  }

  async renameOrganization(
    user: AuthUser,
    organizationId: string,
    rawName: string,
  ) {
    const organizations = await this.tree();
    const organization = organizations.find(
      (org) => org.id === organizationId,
    );
    if (!organization) throw new NotFoundException('Organization not found');
    const scope = await this.scopedIds(user);
    if (scope && !scope.has(organization.id)) {
      throw new NotFoundException('Organization not found');
    }
    if (organization.source !== 'managed' && user.role !== 'sys_admin') {
      throw new ForbiddenException(
        '只有超级管理员可以修改配置机构名称。',
      );
    }
    const name = rawName.trim();
    const duplicate = organizations.find(
      (org) =>
        org.id !== organization.id &&
        org.name.trim().toLocaleLowerCase('zh-CN') ===
          name.toLocaleLowerCase('zh-CN') &&
        (org.adminParentId ?? null) === (organization.adminParentId ?? null),
    );
    if (duplicate) {
      throw new ConflictException(
        `同一上级机构下已存在同名机构「${duplicate.name}」（${duplicate.id}）。`,
      );
    }
    const profile = await this.store.getOrganizationProfile(organization.id);
    if (organization.source === 'managed') {
      const updated = await this.store.renameManagedOrganization(
        organization.id,
        name,
      );
      if (!updated) throw new NotFoundException('Organization not found');
    }
    await this.store.upsertOrganizationProfile({
      organizationId: organization.id,
      name,
      address: profile?.address ?? null,
      phone: profile?.phone ?? null,
      phoneStatus: profile?.phoneStatus ?? null,
      serviceArea: profile?.serviceArea ?? null,
      directoryNote: profile?.directoryNote ?? null,
      verifiedAt: profile?.verifiedAt ?? null,
      verifiedBy: profile?.verifiedBy ?? null,
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'organization.rename',
      resourceType: 'organization',
      purpose: 'admin',
      reason: JSON.stringify({ organizationId, from: organization.name, to: name }),
      result: 'success',
    });
    return { id: organization.id, name };
  }

  private async assertStaffInScope(user: AuthUser, id: string) {
    const target = await this.store.findUserById(id);
    if (
      !target ||
      ![
        'gp',
        'specialist',
        'org_admin',
        'health_manager',
        'district_admin',
        'network_admin',
        'city_admin',
        'auditor',
        'dpo',
      ].includes(target.role)
    ) {
      throw new NotFoundException('Staff not found');
    }
    const scope = await this.scopedIds(user);
    if (
      scope &&
      (!target.organizationId || !scope.has(target.organizationId))
    ) {
      throw new NotFoundException('Staff not found');
    }
    return target;
  }

  private async assertCanManageStaff(user: AuthUser, id: string) {
    const target = await this.assertStaffInScope(user, id);
    if (target.role === 'org_admin' && user.role !== 'sys_admin') {
      throw new ForbiddenException(
        'Only the platform super administrator can edit organization administrators',
      );
    }
    return target;
  }

  private onCallOverlaps(
    left: { weekdays: string; startMinute: number; endMinute: number },
    right: { weekdays: string; startMinute: number; endMinute: number },
  ): boolean {
    const intervals = (item: typeof left) =>
      item.weekdays
        .split(',')
        .map((day) => Number(day))
        .filter((day) => day >= 1 && day <= 7)
        .map((day) => {
          const start = day * 1440 + item.startMinute;
          let end = day * 1440 + item.endMinute;
          if (end <= start) end += 1440;
          return { start, end };
        });
    return intervals(left).some((a) =>
      intervals(right).some((b) => a.start < b.end && b.start < a.end),
    );
  }

  private assertTemplateShiftsNoOverlap(
    shifts: Array<{
      weekdays: string;
      startMinute: number;
      endMinute: number;
    }>,
  ) {
    for (let i = 0; i < shifts.length; i += 1) {
      for (let j = i + 1; j < shifts.length; j += 1) {
        if (this.onCallOverlaps(shifts[i], shifts[j])) {
          throw new BadRequestException(
            'Template shifts must not overlap each other',
          );
        }
      }
    }
  }

  private async assertNoOnCallConflict(
    organizationId: string,
    candidate: { weekdays: string; startMinute: number; endMinute: number },
    excludeId?: string,
  ) {
    const existing = await this.store.listOrganizationOnCall(organizationId);
    const conflict = existing.find(
      (item) =>
        item.id !== excludeId &&
        item.active &&
        this.onCallOverlaps(candidate, item),
    );
    if (conflict) {
      throw new ConflictException(
        'On-call shift overlaps an existing shift in the same organization',
      );
    }
  }

  async organizationOnCall(user: AuthUser, organizationId: string) {
    const organizations = await this.tree();
    const target = organizations.find((org) => org.id === organizationId);
    if (!target) throw new NotFoundException('Organization not found');
    const scope = await this.scopedIds(user);
    if (scope && !scope.has(organizationId)) {
      throw new NotFoundException('Organization not found');
    }
    const users = await this.store.listUsers();
    return (await this.store.listOrganizationOnCall(organizationId)).map(
      (item) => ({
        ...item,
        userName:
          users.find((member) => member.id === item.userId)?.name ?? '未知人员',
        role: users.find((member) => member.id === item.userId)?.role ?? 'gp',
      }),
    );
  }

  async auditOnCallExport(
    user: AuthUser,
    organizationId: string,
    format: string,
    weekStart?: string,
    entryCount?: number,
  ) {
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'on_call.export',
      resourceType: 'on_call_schedule',
      purpose: 'admin',
      reason: JSON.stringify({
        format,
        organizationId,
        weekStart: weekStart ?? null,
        entries: entryCount ?? null,
      }),
      result: 'success',
    });
  }

  async onCallExportData(
    user: AuthUser,
    organizationId: string,
    weekStart?: string,
  ) {
    const [entries, organizations] = await Promise.all([
      this.organizationOnCall(user, organizationId),
      this.tree(),
    ]);
    let start = weekStart;
    if (!start) {
      const now = new Date(Date.now() + 8 * 3_600_000);
      const weekday = now.getUTCDay() || 7;
      start = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) -
          (weekday - 1) * 86_400_000,
      )
        .toISOString()
        .slice(0, 10);
    } else {
      const parsed = new Date(`${start}T00:00:00Z`);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(start) ||
        Number.isNaN(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== start
      ) {
        throw new BadRequestException('weekStart must be a valid YYYY-MM-DD');
      }
      const weekday = parsed.getUTCDay() || 7;
      start = new Date(
        parsed.getTime() - (weekday - 1) * 86_400_000,
      )
        .toISOString()
        .slice(0, 10);
    }
    const end = new Date(`${start}T00:00:00Z`);
    end.setUTCDate(end.getUTCDate() + 6);
    const weekEnd = end.toISOString().slice(0, 10);
    const holidays = await this.store.listTenantHolidays(start, weekEnd);
    const branding = await this.store.getOrganizationBranding(organizationId);
    return {
      organizationName:
        organizations.find((org) => org.id === organizationId)?.name ??
        organizationId,
      shifts: entries,
      weekStart: start,
      weekEnd,
      holidays,
      logo: branding?.logo,
      logoMimeType: branding?.mimeType,
    };
  }

  async setOrganizationOnCall(
    user: AuthUser,
    organizationId: string,
    dto: {
      userId: string;
      weekdays?: string;
      startMinute?: string;
      endMinute?: string;
    },
  ) {
    const organizations = await this.tree();
    const target = organizations.find((org) => org.id === organizationId);
    if (!target) throw new NotFoundException('Organization not found');
    const scope = await this.scopedIds(user);
    if (scope && !scope.has(organizationId)) {
      throw new NotFoundException('Organization not found');
    }
    const staff = await this.store.findUserById(dto.userId);
    if (
      !staff ||
      staff.organizationId !== organizationId ||
      staff.status === 'disabled' ||
      !['gp', 'specialist', 'org_admin'].includes(staff.role)
    ) {
      throw new BadRequestException(
        'On-call user must belong to the organization and be active',
      );
    }
    const startMinute = dto.startMinute
      ? Number(dto.startMinute)
      : undefined;
    const endMinute = dto.endMinute ? Number(dto.endMinute) : undefined;
    if (
      (startMinute !== undefined &&
        (!Number.isInteger(startMinute) || startMinute < 0 || startMinute > 1440)) ||
      (endMinute !== undefined &&
        (!Number.isInteger(endMinute) || endMinute < 0 || endMinute > 1440))
    ) {
      throw new BadRequestException('On-call time must be within 0-1440');
    }
    const existing = (
      await this.store.listOrganizationOnCall(organizationId)
    ).find((item) => item.userId === dto.userId && item.active);
    await this.assertNoOnCallConflict(
      organizationId,
      {
        weekdays: dto.weekdays ?? existing?.weekdays ?? '1,2,3,4,5,6,7',
        startMinute: startMinute ?? existing?.startMinute ?? 0,
        endMinute: endMinute ?? existing?.endMinute ?? 1440,
      },
      existing?.id,
    );
    const created = await this.store.upsertOrganizationOnCall({
      organizationId,
      userId: dto.userId,
      weekdays: dto.weekdays,
      startMinute,
      endMinute,
      createdBy: user.userId,
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'organization.on_call',
      resourceType: 'organization',
      purpose: 'admin',
      result: 'success',
    });
    return created;
  }

  async addOrganizationOnCall(
    user: AuthUser,
    organizationId: string,
    dto: {
      userId: string;
      weekdays?: string;
      startMinute?: string;
      endMinute?: string;
    },
  ) {
    const organizations = await this.tree();
    const target = organizations.find((org) => org.id === organizationId);
    if (!target) throw new NotFoundException('Organization not found');
    const scope = await this.scopedIds(user);
    if (scope && !scope.has(organizationId)) {
      throw new NotFoundException('Organization not found');
    }
    const staff = await this.store.findUserById(dto.userId);
    if (
      !staff ||
      staff.organizationId !== organizationId ||
      staff.status === 'disabled' ||
      !['gp', 'specialist', 'org_admin'].includes(staff.role)
    ) {
      throw new BadRequestException(
        'On-call user must belong to the organization and be active',
      );
    }
    const startMinute = dto.startMinute
      ? Number(dto.startMinute)
      : undefined;
    const endMinute = dto.endMinute ? Number(dto.endMinute) : undefined;
    if (
      (startMinute !== undefined &&
        (!Number.isInteger(startMinute) || startMinute < 0 || startMinute > 1440)) ||
      (endMinute !== undefined &&
        (!Number.isInteger(endMinute) || endMinute < 0 || endMinute > 1440))
    ) {
      throw new BadRequestException('On-call time must be within 0-1440');
    }
    await this.assertNoOnCallConflict(organizationId, {
      weekdays: dto.weekdays ?? '1,2,3,4,5,6,7',
      startMinute: startMinute ?? 0,
      endMinute: endMinute ?? 1440,
    });
    const created = await this.store.addOrganizationOnCall({
      organizationId,
      userId: dto.userId,
      weekdays: dto.weekdays,
      startMinute,
      endMinute,
      createdBy: user.userId,
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'organization.on_call.add',
      resourceType: 'organization',
      purpose: 'admin',
      result: 'success',
    });
    return created;
  }

  async updateOrganizationOnCall(
    user: AuthUser,
    organizationId: string,
    id: string,
    dto: {
      userId?: string;
      weekdays?: string;
      startMinute?: string;
      endMinute?: string;
    },
  ) {
    const organizations = await this.tree();
    const scope = await this.scopedIds(user);
    if (!organizations.some((org) => org.id === organizationId)) {
      throw new NotFoundException('Organization not found');
    }
    if (scope && !scope.has(organizationId)) {
      throw new NotFoundException('Organization not found');
    }
    const current = (
      await this.store.listOrganizationOnCall(organizationId)
    ).find((item) => item.id === id);
    if (!current) throw new NotFoundException('On-call entry not found');
    const userId = dto.userId ?? current.userId;
    const staff = await this.store.findUserById(userId);
    if (
      !staff ||
      staff.organizationId !== organizationId ||
      staff.status === 'disabled' ||
      !['gp', 'specialist', 'org_admin'].includes(staff.role)
    ) {
      throw new BadRequestException(
        'On-call user must belong to the organization and be active',
      );
    }
    const startMinute = dto.startMinute
      ? Number(dto.startMinute)
      : undefined;
    const endMinute = dto.endMinute ? Number(dto.endMinute) : undefined;
    if (
      (startMinute !== undefined &&
        (!Number.isInteger(startMinute) || startMinute < 0 || startMinute > 1440)) ||
      (endMinute !== undefined &&
        (!Number.isInteger(endMinute) || endMinute < 0 || endMinute > 1440))
    ) {
      throw new BadRequestException('On-call time must be within 0-1440');
    }
    await this.assertNoOnCallConflict(
      organizationId,
      {
        weekdays: dto.weekdays ?? current.weekdays,
        startMinute: startMinute ?? current.startMinute,
        endMinute: endMinute ?? current.endMinute,
      },
      id,
    );
    const updated = await this.store.updateOrganizationOnCall(id, {
      userId,
      weekdays: dto.weekdays,
      startMinute,
      endMinute,
    });
    if (!updated) throw new NotFoundException('On-call entry not found');
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'organization.on_call.update',
      resourceType: 'organization',
      purpose: 'admin',
      result: 'success',
    });
    return updated;
  }

  async getOrganizationLogo(user: AuthUser, organizationId: string) {
    const organizations = await this.tree();
    if (!organizations.some((org) => org.id === organizationId)) {
      throw new NotFoundException('Organization not found');
    }
    const scope = await this.scopedIds(user);
    if (scope && !scope.has(organizationId)) {
      throw new NotFoundException('Organization not found');
    }
    return this.store.getOrganizationBranding(organizationId);
  }

  async setOrganizationLogo(
    user: AuthUser,
    organizationId: string,
    buffer: Buffer,
    mimeType: string,
  ) {
    const organizations = await this.tree();
    if (!organizations.some((org) => org.id === organizationId)) {
      throw new NotFoundException('Organization not found');
    }
    const scope = await this.scopedIds(user);
    if (scope && !scope.has(organizationId)) {
      throw new NotFoundException('Organization not found');
    }
    if (!['image/png', 'image/jpeg', 'image/svg+xml'].includes(mimeType)) {
      throw new BadRequestException('Logo must be PNG, JPEG or SVG');
    }
    if (!buffer.length || buffer.length > 1024 * 1024) {
      throw new BadRequestException('Logo must be between 1 byte and 1MB');
    }
    const isPng =
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47;
    const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8;
    const svgText = mimeType === 'image/svg+xml'
      ? buffer.toString('utf8')
      : '';
    const isSvg = mimeType === 'image/svg+xml' && /<svg[\s>]/i.test(svgText);
    if (/<script[\s>]/i.test(svgText)) {
      throw new BadRequestException('SVG scripts are not allowed');
    }
    if (!isPng && !isJpeg && !isSvg) {
      throw new BadRequestException('Invalid image content');
    }
    const branding = await this.store.setOrganizationBranding({
      organizationId,
      logo: buffer,
      mimeType,
      updatedBy: user.userId,
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'organization.logo.update',
      resourceType: 'organization',
      purpose: 'admin',
      result: 'success',
    });
    const meta = imageMeta(buffer, mimeType);
    const warnings: string[] = [];
    if (!meta) {
      warnings.push('无法读取图片尺寸，请确认文件完整');
    } else {
      const ratio = meta.width / meta.height;
      if (meta.width < 64 || meta.height < 64) {
        warnings.push('图片小于 64px，PDF 中可能不清晰');
      }
      if (meta.width > 4096 || meta.height > 4096) {
        warnings.push('图片大于 4096px，建议压缩后上传');
      }
      if (Math.abs(ratio - 1) > 0.1) {
        warnings.push('建议使用正方形 Logo，避免 PDF 排版留白');
      }
    }
    return {
      organizationId: branding.organizationId,
      mimeType: branding.mimeType,
      updatedAt: branding.updatedAt,
      bytes: branding.logo.length,
      width: meta?.width ?? null,
      height: meta?.height ?? null,
      aspectRatio: meta ? Number((meta.width / meta.height).toFixed(3)) : null,
      warnings,
    };
  }

  async deleteOrganizationLogo(user: AuthUser, organizationId: string) {
    const organizations = await this.tree();
    if (!organizations.some((org) => org.id === organizationId)) {
      throw new NotFoundException('Organization not found');
    }
    const scope = await this.scopedIds(user);
    if (scope && !scope.has(organizationId)) {
      throw new NotFoundException('Organization not found');
    }
    const deleted = await this.store.deleteOrganizationBranding(organizationId);
    if (deleted) {
      await this.store.addAudit({
        tenantId: 'guangzhou-tianhe',
        actorId: user.userId,
        actorRole: user.role,
        action: 'organization.logo.delete',
        resourceType: 'organization',
        purpose: 'admin',
        result: 'success',
      });
    }
    return { deleted };
  }

  async listTenantHolidays(
    user: AuthUser,
    from?: string,
    to?: string,
  ) {
    await this.tree();
    return this.store.listTenantHolidays(from, to);
  }

  async addTenantHoliday(
    user: AuthUser,
    dto: { date: string; name: string; kind?: 'holiday' | 'workday' },
  ) {
    const parsed = new Date(`${dto.date}T00:00:00Z`);
    if (
      Number.isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== dto.date
    ) {
      throw new BadRequestException('date must be a valid YYYY-MM-DD');
    }
    const holiday = await this.store.addTenantHoliday({
      date: dto.date,
      name: dto.name,
      kind: dto.kind ?? 'holiday',
      createdBy: user.userId,
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'tenant.holiday.save',
      resourceType: 'organization',
      purpose: 'admin',
      result: 'success',
    });
    return holiday;
  }

  async importTenantHolidays(
    user: AuthUser,
    items: Array<{
      date: string;
      name: string;
      kind?: 'holiday' | 'workday';
    }>,
  ) {
    if (!items.length || items.length > 366) {
      throw new BadRequestException('Import must contain 1-366 holidays');
    }
    for (const item of items) {
      const parsed = new Date(`${item.date}T00:00:00Z`);
      if (
        !item.name?.trim() ||
        Number.isNaN(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== item.date
      ) {
        throw new BadRequestException(`Invalid holiday: ${item.date}`);
      }
    }
    for (const item of items) {
      await this.store.addTenantHoliday({
        date: item.date,
        name: item.name.trim(),
        kind: item.kind ?? 'holiday',
        createdBy: user.userId,
      });
    }
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'tenant.holiday.import',
      resourceType: 'organization',
      purpose: 'admin',
      result: 'success',
    });
    return { imported: items.length };
  }

  private async parseHolidayFile(buffer: Buffer, filename?: string) {
    let rows: unknown[][];
    const lowerName = filename?.toLowerCase() ?? '';
    try {
      if (lowerName.endsWith('.xls')) {
        const workbook = XLSX.read(buffer, {
          type: 'buffer',
          cellDates: true,
        });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        rows = XLSX.utils.sheet_to_json(sheet, {
          header: 1,
          raw: true,
          defval: '',
        }) as unknown[][];
      } else if (lowerName.endsWith('.xlsx')) {
        rows = (await readSheet(buffer)) as unknown[][];
      } else {
        rows = this.parseHolidayCsv(buffer.toString('utf8'));
      }
    } catch {
      throw new BadRequestException('无法解析节假日 CSV/Excel 文件');
    }
    if (!rows.length) throw new BadRequestException('文件为空');
    const first = (rows[0] ?? []).map((value) =>
      String(value ?? '')
        .replace(/^\uFEFF/, '')
        .trim(),
    );
    const hasHeader = first.some((value) =>
      ['日期', 'date', '名称', 'name'].includes(value.toLowerCase()),
    );
    const source = (hasHeader ? rows.slice(1) : rows).filter((row) =>
      row.some((cell) => String(cell ?? '').trim() !== ''),
    );
    if (source.length > 366) {
      throw new BadRequestException('单次导入最多 366 条');
    }
    const items: Array<{
      date: string;
      name: string;
      kind: 'holiday' | 'workday';
    }> = [];
    const errors: Array<{
      row: number;
      date: string;
      name: string;
      message: string;
    }> = [];
    source.forEach((row, index) => {
      const rawDate = row[0];
      const date =
        rawDate instanceof Date
          ? rawDate.toISOString().slice(0, 10)
          : String(rawDate ?? '')
              .trim()
              .replace(/\//g, '-');
      const name = String(row[1] ?? '').trim();
      const parsedDate = new Date(`${date}T00:00:00Z`);
      const rawKind = String(row[2] ?? '').trim().toLowerCase();
      const kind =
        rawKind === 'workday' ||
        rawKind === '调休' ||
        rawKind === '调休上班'
          ? 'workday'
          : 'holiday';
      if (
        !name ||
        Number.isNaN(parsedDate.getTime()) ||
        parsedDate.toISOString().slice(0, 10) !== date
      ) {
        errors.push({
          row: index + (hasHeader ? 2 : 1),
          date,
          name,
          message: !name ? '名称为空' : '日期格式无效',
        });
        return;
      }
      items.push({ date, name, kind: kind as 'holiday' | 'workday' });
    });
    return { items, errors };
  }

  async previewHolidayFile(
    user: AuthUser,
    buffer: Buffer,
    filename?: string,
  ) {
    await this.tree();
    return this.parseHolidayFile(buffer, filename);
  }

  async importHolidayFile(user: AuthUser, buffer: Buffer, filename?: string) {
    const { items, errors } = await this.parseHolidayFile(buffer, filename);
    if (errors.length) {
      throw new BadRequestException(
        `第 ${errors[0].row} 行格式错误：${errors[0].message}`,
      );
    }
    if (!items.length) throw new BadRequestException('没有可导入的节假日');
    return this.importTenantHolidays(user, items);
  }

  private parseHolidayCsv(text: string): string[][] {
    return text
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .filter((line) => line.trim())
      .map((line) => line.split(/[,\t]/).map((cell) => cell.trim()));
  }

  async deleteTenantHoliday(user: AuthUser, id: string) {
    const removed = await this.store.deleteTenantHoliday(id);
    if (!removed) throw new NotFoundException('Holiday not found');
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'tenant.holiday.delete',
      resourceType: 'organization',
      purpose: 'admin',
      result: 'success',
    });
    return { deleted: true };
  }

  async listOnCallTemplates(user: AuthUser) {
    await this.tree();
    return this.store.listOnCallTemplates();
  }

  async createOnCallTemplate(
    user: AuthUser,
    sourceOrganizationId: string,
    name: string,
  ) {
    const organizations = await this.tree();
    const source = organizations.find(
      (org) => org.id === sourceOrganizationId,
    );
    if (!source) throw new NotFoundException('Organization not found');
    const scope = await this.scopedIds(user);
    if (scope && !scope.has(sourceOrganizationId)) {
      throw new NotFoundException('Organization not found');
    }
    const shifts = await this.store.listOrganizationOnCall(
      sourceOrganizationId,
    );
    if (!shifts.length) {
      throw new BadRequestException('Source organization has no on-call shifts');
    }
    const users = await this.store.listUsers();
    const templateShifts = shifts.map((shift) => {
      const sourceUser = users.find((member) => member.id === shift.userId);
      if (!sourceUser) {
        throw new BadRequestException('On-call user no longer exists');
      }
      return {
        role: sourceUser.role,
        weekdays: shift.weekdays,
        startMinute: shift.startMinute,
        endMinute: shift.endMinute,
      };
    });
    this.assertTemplateShiftsNoOverlap(templateShifts);
    const template = await this.store.createOnCallTemplate({
      name,
      shifts: templateShifts,
      createdBy: user.userId,
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'organization.on_call_template.create',
      resourceType: 'organization',
      purpose: 'admin',
      result: 'success',
    });
    return template;
  }

  async updateOnCallTemplate(
    user: AuthUser,
    id: string,
    dto: { name?: string; shifts?: unknown[] },
  ) {
    const exists = (await this.store.listOnCallTemplates()).some(
      (item) => item.id === id,
    );
    if (!exists) throw new NotFoundException('Template not found');
    let shifts: OnCallTemplateShift[] | undefined;
    if (dto.shifts !== undefined) {
      if (!dto.shifts.length) {
        throw new BadRequestException('Template must contain at least one shift');
      }
      shifts = dto.shifts.map((raw) => {
        const item = raw as Partial<OnCallTemplateShift>;
        if (
          !['gp', 'specialist', 'org_admin'].includes(String(item.role)) ||
          typeof item.weekdays !== 'string' ||
          !item.weekdays.split(',').every((day) => {
            const value = Number(day);
            return Number.isInteger(value) && value >= 1 && value <= 7;
          }) ||
          !Number.isInteger(item.startMinute) ||
          !Number.isInteger(item.endMinute) ||
          Number(item.startMinute) < 0 ||
          Number(item.startMinute) > 1440 ||
          Number(item.endMinute) < 0 ||
          Number(item.endMinute) > 1440
        ) {
          throw new BadRequestException('Invalid template shift');
        }
        return {
          role: String(item.role),
          weekdays: item.weekdays,
          startMinute: Number(item.startMinute),
          endMinute: Number(item.endMinute),
        };
      });
    }
    if (shifts) this.assertTemplateShiftsNoOverlap(shifts);
    const updated = await this.store.updateOnCallTemplate(id, {
      name: dto.name,
      shifts,
    });
    if (!updated) throw new NotFoundException('Template not found');
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'organization.on_call_template.update',
      resourceType: 'organization',
      purpose: 'admin',
      result: 'success',
    });
    return updated;
  }

  async deleteOnCallTemplate(user: AuthUser, id: string) {
    const exists = (await this.store.listOnCallTemplates()).some(
      (item) => item.id === id,
    );
    if (!exists) throw new NotFoundException('Template not found');
    await this.store.deleteOnCallTemplate(id);
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'organization.on_call_template.delete',
      resourceType: 'organization',
      purpose: 'admin',
      result: 'success',
    });
    return { deleted: true };
  }

  async applyOnCallTemplate(
    user: AuthUser,
    targetOrganizationId: string,
    templateId: string,
    mappings?: Record<string, string>,
  ) {
    const organizations = await this.tree();
    const target = organizations.find(
      (org) => org.id === targetOrganizationId,
    );
    if (!target) throw new NotFoundException('Organization not found');
    const scope = await this.scopedIds(user);
    if (scope && !scope.has(targetOrganizationId)) {
      throw new NotFoundException('Organization not found');
    }
    if (!['hospital', 'primary_care', 'site'].includes(target.type)) {
      throw new BadRequestException(
        'Target must be a hospital, community center or site',
      );
    }
    const template = (await this.store.listOnCallTemplates()).find(
      (item) => item.id === templateId,
    );
    if (!template) throw new NotFoundException('Template not found');
    const users = await this.store.listUsers();
    const targetUsers = users.filter(
      (member) =>
        member.organizationId === targetOrganizationId &&
        member.status !== 'disabled',
    );
    const existing = await this.store.listOrganizationOnCall(
      targetOrganizationId,
    );
    const planned: Array<{
      userId: string;
      weekdays: string;
      startMinute: number;
      endMinute: number;
    }> = [];
    for (const shift of template.shifts) {
      const candidates = targetUsers.filter(
        (member) => member.role === shift.role,
      );
      const mappedId = mappings?.[shift.role];
      let targetUser:
        | { id: string; name: string; role: string }
        | undefined;
      if (mappedId) {
        targetUser = targetUsers.find((member) => member.id === mappedId);
        if (!targetUser || targetUser.role !== shift.role) {
          throw new BadRequestException(
            `Mapped user ${mappedId} must be an active ${shift.role} in the target organization`,
          );
        }
      } else {
        if (candidates.length !== 1) {
          throw new BadRequestException(
            `Target organization needs exactly one ${shift.role} user to apply the template, or provide a manual mapping`,
          );
        }
        targetUser = candidates[0];
      }
      const candidate = {
        userId: targetUser.id,
        weekdays: shift.weekdays,
        startMinute: shift.startMinute,
        endMinute: shift.endMinute,
      };
      if (
        existing.some((item) => this.onCallOverlaps(candidate, item)) ||
        planned.some((item) => this.onCallOverlaps(candidate, item))
      ) {
        throw new ConflictException(
          'Template shift overlaps an existing shift in the target organization',
        );
      }
      planned.push(candidate);
    }
    for (const shift of planned) {
      await this.store.addOrganizationOnCall({
        organizationId: targetOrganizationId,
        ...shift,
        createdBy: user.userId,
      });
    }
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'organization.on_call_template.apply',
      resourceType: 'organization',
      purpose: 'admin',
      result: 'success',
    });
    return {
      applied: planned.length,
      templateId,
      targetOrganizationId,
    };
  }

  async copyOrganizationOnCall(
    user: AuthUser,
    sourceOrganizationId: string,
    targetOrganizationId: string,
    mappings?: Record<string, string>,
  ) {
    if (sourceOrganizationId === targetOrganizationId) {
      throw new BadRequestException('Source and target must be different');
    }
    const organizations = await this.tree();
    const source = organizations.find(
      (org) => org.id === sourceOrganizationId,
    );
    const target = organizations.find(
      (org) => org.id === targetOrganizationId,
    );
    if (!source || !target) {
      throw new NotFoundException('Organization not found');
    }
    const scope = await this.scopedIds(user);
    if (
      scope &&
      (!scope.has(sourceOrganizationId) || !scope.has(targetOrganizationId))
    ) {
      throw new BadRequestException(
        'You can only copy schedules inside your organization subtree',
      );
    }
    if (!['hospital', 'primary_care', 'site'].includes(target.type)) {
      throw new BadRequestException(
        'Target must be a hospital, community center or site',
      );
    }
    const sourceShifts = await this.store.listOrganizationOnCall(
      sourceOrganizationId,
    );
    if (!sourceShifts.length) {
      throw new BadRequestException('Source organization has no on-call shifts');
    }
    const users = await this.store.listUsers();
    const targetUsers = users.filter(
      (member) =>
        member.organizationId === targetOrganizationId &&
        member.status !== 'disabled',
    );
    const existing = await this.store.listOrganizationOnCall(
      targetOrganizationId,
    );
    const planned: Array<{
      userId: string;
      weekdays: string;
      startMinute: number;
      endMinute: number;
    }> = [];
    for (const shift of sourceShifts) {
      const sourceUser = users.find((member) => member.id === shift.userId);
      if (!sourceUser) {
        throw new BadRequestException(
          'Source on-call user no longer exists',
        );
      }
      const mappedId = mappings?.[shift.userId];
      const candidates = targetUsers.filter(
        (member) => member.role === sourceUser.role,
      );
      let targetUser:
        | { id: string; name: string; role: string }
        | undefined;
      if (mappedId) {
        targetUser = targetUsers.find((member) => member.id === mappedId);
        if (!targetUser || targetUser.role !== sourceUser.role) {
          throw new BadRequestException(
            `Mapped user ${mappedId} must be an active ${sourceUser.role} in the target organization`,
          );
        }
      } else {
        if (candidates.length !== 1) {
          throw new BadRequestException(
            `Target organization needs exactly one ${sourceUser.role} user to map ${sourceUser.name}, or provide a manual mapping`,
          );
        }
        targetUser = candidates[0];
      }
      const candidate = {
        userId: targetUser.id,
        weekdays: shift.weekdays,
        startMinute: shift.startMinute,
        endMinute: shift.endMinute,
      };
      if (
        existing.some((item) => this.onCallOverlaps(candidate, item)) ||
        planned.some((item) => this.onCallOverlaps(candidate, item))
      ) {
        throw new ConflictException(
          'Copied shift overlaps an existing shift in the target organization',
        );
      }
      planned.push(candidate);
    }
    for (const shift of planned) {
      await this.store.addOrganizationOnCall({
        organizationId: targetOrganizationId,
        ...shift,
        createdBy: user.userId,
      });
    }
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'organization.on_call.copy',
      resourceType: 'organization',
      purpose: 'admin',
      result: 'success',
    });
    return {
      copied: planned.length,
      sourceOrganizationId,
      targetOrganizationId,
      userIds: [...new Set(planned.map((item) => item.userId))],
    };
  }

  async deleteOrganizationOnCall(
    user: AuthUser,
    organizationId: string,
    id: string,
  ) {
    const organizations = await this.tree();
    const scope = await this.scopedIds(user);
    if (!organizations.some((org) => org.id === organizationId)) {
      throw new NotFoundException('Organization not found');
    }
    if (scope && !scope.has(organizationId)) {
      throw new NotFoundException('Organization not found');
    }
    const removed = await this.store.deleteOrganizationOnCall(id);
    if (!removed) throw new NotFoundException('On-call entry not found');
    return { deleted: true };
  }

  async profile(user: AuthUser, id: string) {
    const target = await this.assertStaffInScope(user, id);
    const organizations = await this.tree();
    const policy = await this.store.getAdminMfaPolicy(target.id);
    return {
      id: target.id,
      name: target.name,
      phone: target.phone,
      email: target.email ?? null,
      role: target.role,
      organizationId: target.organizationId ?? null,
      organizationName: target.organizationId
        ? organizationName(organizations, target.organizationId) ?? null
        : null,
      mfaEnabled: target.mfaEnabled ?? false,
      mfaRequired: target.role === 'sys_admin' || policy.required,
      mfaFirstLoginAt: policy.firstLoginAt ?? null,
    };
  }

  async updateProfile(
    user: AuthUser,
    id: string,
    dto: {
      name?: string;
      phone?: string;
      email?: string;
      organizationId?: string;
      mfaRequired?: boolean;
    },
  ) {
    const target = await this.assertCanManageStaff(user, id);
    if (dto.name !== undefined) {
      const updated = await this.store.updateStaffName(id, dto.name.trim());
      if (!updated) throw new NotFoundException('Staff not found');
    }
    if (dto.phone !== undefined && dto.phone !== target.phone) {
      const existing = await this.store.findUserByPhone(dto.phone);
      if (existing && existing.id !== id) {
        throw new ConflictException('Phone is already registered');
      }
      const updated = await this.store.updateStaffPhone(id, dto.phone);
      if (!updated) throw new NotFoundException('Staff not found');
    }
    if (dto.email !== undefined) {
      const updated = await this.store.updateStaffEmail(id, dto.email.trim());
      if (!updated) throw new NotFoundException('Staff not found');
    }
    if (dto.organizationId !== undefined) {
      await this.updateOrganization(user, id, dto.organizationId || undefined);
    }
    if (dto.mfaRequired !== undefined) {
      if (user.role !== 'sys_admin') {
        throw new ForbiddenException(
          'Only the platform super administrator can change MFA policy',
        );
      }
      if (target.role === 'sys_admin' && !dto.mfaRequired) {
        throw new BadRequestException(
          '超级管理员账号必须启用 MFA，不能关闭',
        );
      }
      if (dto.mfaRequired) {
        await this.store.setAdminMfaPolicy(id, { required: true });
      } else {
        await this.store.setAdminMfaPolicy(id, { required: false });
        await this.store.setUserMfa(id, {
          enabled: false,
          secretEnc: null,
          recoveryHashes: null,
        });
        await this.store.bumpTokenVersion(id);
      }
      await this.store.addAudit({
        tenantId: 'guangzhou-tianhe',
        actorId: user.userId,
        actorRole: user.role,
        action: dto.mfaRequired ? 'mfa.requirement_on' : 'mfa.requirement_off',
        resourceType: 'user',
        resourceId: id,
        purpose: 'admin',
        result: 'success',
      });
    }
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'staff.profile.update',
      resourceType: 'user',
      resourceId: id,
      purpose: 'admin',
      result: 'success',
    });
    return this.profile(user, id);
  }

  async updateName(user: AuthUser, id: string, name: string) {
    await this.assertCanManageStaff(user, id);
    const updated = await this.store.updateStaffName(id, name.trim());
    if (!updated) throw new NotFoundException('Staff not found');
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'staff.name',
      resourceType: 'user',
      resourceId: id,
      purpose: 'admin',
      result: 'success',
    });
    return { id: updated.id, name: updated.name };
  }

  async updateOrganization(
    user: AuthUser,
    id: string,
    organizationId?: string,
  ) {
    await this.assertCanManageStaff(user, id);
    const organizations = await this.tree();
    const target = organizationId
      ? organizations.find((org) => org.id === organizationId)
      : null;
    if (organizationId && !target) {
      throw new BadRequestException('Organization not found');
    }
    if (
      target &&
      ['health_authority', 'department'].includes(target.type)
    ) {
      throw new BadRequestException(
        'Staff can only be bound to a hospital, community center or site',
      );
    }
    const scope = await this.scopedIds(user);
    if (target && scope && !scope.has(target.id)) {
      throw new BadRequestException(
        'You can only bind staff inside your organization subtree',
      );
    }
    const updated = await this.store.updateStaffOrganization(
      id,
      target?.id,
    );
    if (!updated) throw new NotFoundException('Staff not found');
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'staff.organization',
      resourceType: 'user',
      resourceId: id,
      purpose: 'admin',
      result: 'success',
    });
    return {
      id: updated.id,
      organizationId: updated.organizationId ?? null,
      organizationName: target?.name ?? null,
    };
  }

  async create(user: AuthUser, dto: CreateStaffDto) {
    const organizations = await this.tree();
    const scope = await this.scopedIds(user);
    const organization = organizations.find(
      (org) => org.id === dto.organizationId,
    );
    if (!organization) throw new BadRequestException('Organization not found');
    if (scope && !scope.has(organization.id)) {
      throw new BadRequestException(
        'You can only create accounts inside your organization subtree',
      );
    }
    if (
      ['org_admin', 'auditor', 'dpo'].includes(dto.role) &&
      user.role !== 'sys_admin'
    ) {
      throw new ForbiddenException(
        'Only the platform super administrator can create organization, quality or privacy administrators',
      );
    }
    if (
      (dto.role === 'city_admin' &&
        organization.adminLevel !== 'city_health') ||
      (dto.role === 'district_admin' &&
        organization.adminLevel !== 'district_health') ||
      (dto.role === 'network_admin' && organization.type !== 'network')
    ) {
      const roleHint =
        dto.role === 'network_admin'
          ? `医疗集团管理员只能绑定医疗集团（network）节点；当前机构「${organization.name}」类型为 ${organization.type}。请改选机构管理员，或先为该集团创建下级站点。`
          : `管理员角色必须与机构层级匹配；当前机构「${organization.name}」类型为 ${organization.type}。`;
      throw new BadRequestException(roleHint);
    }
    const existing = await this.store.findUserByPhone(dto.phone);
    if (existing) throw new ConflictException('Phone is already registered');
    const created = await this.store.createStaff({
      name: dto.name.trim(),
      phone: dto.phone,
      role: dto.role,
      organizationId: organization.id,
      email: dto.email,
    });
    await this.store.setUserPassword(
      created.id,
      hashPassword(dto.password),
    );
    // Ensure clinical staff have a provider profile before they open the
    // clinician workbench; otherwise follow-up/care-team actions fail with
    // "当前账号未配置医护档案".
    await this.store.getProviderProfileId(created.id);
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'staff.create',
      resourceType: 'user',
      purpose: 'admin',
      result: 'success',
    });
    return {
      id: created.id,
      name: created.name,
      phone: created.phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2'),
      role: created.role,
      status: created.status ?? 'active',
      organizationId: created.organizationId,
      organizationName: organization.name,
      email: created.email ?? null,
      accessStatus: created.accessStatus ?? (created.email ? 'pending' : null),
    };
  }

  async generatePasswordResetCode(user: AuthUser, id: string) {
    await this.assertCanManageStaff(user, id);
    const code = String(randomInt(10000000, 100000000));
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    await this.store.setPasswordReset(
      id,
      hashResetCode(code),
      expiresAt,
    );
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'staff.password_reset_code',
      resourceType: 'user',
      resourceId: id,
      purpose: 'admin',
      result: 'success',
    });
    return { code, expiresAt };
  }

  async setPassword(user: AuthUser, id: string, password: string) {
    await this.assertCanManageStaff(user, id);
    await this.store.setUserPassword(id, hashPassword(password));
    await this.store.bumpTokenVersion(id);
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'staff.password',
      resourceType: 'user',
      purpose: 'admin',
      result: 'success',
    });
    return { id, passwordSet: true };
  }

  async updateEmail(user: AuthUser, id: string, email: string) {
    await this.assertCanManageStaff(user, id);
    const updated = await this.store.updateStaffEmail(id, email.trim());
    if (!updated) throw new NotFoundException('Staff not found');
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'staff.email',
      resourceType: 'user',
      purpose: 'admin',
      result: 'success',
    });
    return {
      id: updated.id,
      email: updated.email,
      accessStatus: updated.accessStatus ?? 'pending',
    };
  }

  async syncAccess(
    user: AuthUser,
    id: string,
    action: 'add' | 'remove',
  ) {
    await this.assertCanManageStaff(user, id);
    return this.access.sync(user, id, action);
  }

  async setAccessStatus(
    user: AuthUser,
    id: string,
    status: 'pending' | 'added' | 'removed',
    note?: string,
  ) {
    await this.assertCanManageStaff(user, id);
    const updated = await this.store.updateStaffAccess(id, {
      accessStatus: status,
      accessNote: note,
    });
    if (!updated) throw new NotFoundException('Staff not found');
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'staff.access_status',
      resourceType: 'user',
      purpose: 'admin',
      result: 'success',
    });
    return {
      id: updated.id,
      accessStatus: updated.accessStatus,
      accessSyncedAt: updated.accessSyncedAt,
      accessNote: updated.accessNote,
    };
  }

  async accessOnboarding(user: AuthUser) {
    return (await this.list(user))
      .filter((user) => user.status === 'active' && user.email)
      .map((user) => ({
        name: user.name,
        email: user.email,
        role: user.role,
        organizationName: user.organizationName,
        accessStatus: user.accessStatus,
        target: 'Chronic Care UAT - Clinician',
      }));
  }

  async resetMfa(user: AuthUser, id: string) {
    await this.assertCanManageStaff(user, id);
    const target = await this.store.findUserById(id);
    if (!target) throw new NotFoundException('Staff not found');
    await this.store.setUserMfa(id, {
      enabled: false,
      secretEnc: null,
      recoveryHashes: null,
    });
    await this.store.bumpTokenVersion(id);
    await this.store.addAudit({
      tenantId: target.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'mfa.admin_reset',
      resourceType: 'user',
      resourceId: id,
      purpose: 'admin',
      result: 'success',
      reason: '超级管理员重置 MFA',
    });
    return { reset: true };
  }

  async setStatus(
    user: AuthUser,
    id: string,
    status: 'active' | 'disabled',
  ) {
    await this.assertCanManageStaff(user, id);
    const updated = await this.store.updateStaffStatus(id, status);
    if (!updated) throw new NotFoundException('Staff not found');
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'staff.status',
      resourceType: 'user',
      purpose: 'admin',
      result: 'success',
    });
    return {
      id: updated.id,
      status: updated.status ?? 'active',
    };
  }
}
