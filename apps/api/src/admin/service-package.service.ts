import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { StoreService } from '../store/store.service';
import { AuthUser } from '../common/auth.types';
import {
  CreateServicePackageDto,
  UpdateServicePackageDto,
} from './service-package.dto';
import type { ServicePackage } from '../store/store.types';

const DEFAULT_PACKAGES: Array<{
  code: string;
  name: string;
  durationMonths: number;
  durationOptions: number[];
  benefits: string[];
  benefitFrequencies: Record<string, number>;
  sortOrder: number;
}> = [
  {
    code: 'package_a',
    name: '服务套餐A',
    durationMonths: 3,
    durationOptions: [3, 6, 12],
    benefits: ['basic_followup', 'health_education', 'lifestyle', 'report_review'],
    benefitFrequencies: {
      basic_followup: 4, health_education: 4, lifestyle: 4, report_review: 12,
    },
    sortOrder: 10,
  },
  {
    code: 'package_b',
    name: '服务套餐B',
    durationMonths: 6,
    durationOptions: [3, 6, 12],
    benefits: [
      'basic_followup',
      'health_education',
      'lifestyle',
      'report_review',
      'priority_followup',
      'psych_care',
      'nutrition',
      'exercise',
    ],
    benefitFrequencies: {
      basic_followup: 2, health_education: 2, lifestyle: 2, report_review: 4,
      priority_followup: 1, psych_care: 4, nutrition: 4, exercise: 4,
    },
    sortOrder: 20,
  },
  {
    code: 'package_c',
    name: '服务套餐C',
    durationMonths: 12,
    durationOptions: [3, 6, 12],
    benefits: [
      'basic_followup',
      'health_education',
      'lifestyle',
      'report_review',
      'priority_followup',
      'psych_care',
      'nutrition',
      'exercise',
      'medication_reminder',
      'family_management',
      'partner_service',
      'annual_review',
    ],
    benefitFrequencies: {
      basic_followup: 1, health_education: 1, lifestyle: 1, report_review: 2,
      priority_followup: 1, psych_care: 2, nutrition: 2, exercise: 2,
      medication_reminder: 1, family_management: 4, partner_service: 2, annual_review: 12,
    },
    sortOrder: 30,
  },
];

@Injectable()
export class ServicePackageService {
  constructor(private readonly store: StoreService) {}

  private async ensureDefaults() {
    const existing = await this.store.listServicePackages();
    if (existing.length > 0) return;
    for (const item of DEFAULT_PACKAGES) {
      await this.store.createServicePackage({
        tenantId: 'guangzhou-tianhe',
        ...item,
      });
    }
  }

  async list(_user: AuthUser) {
    await this.ensureDefaults();
    const packages = await this.store.listServicePackages();
    return {
      packages,
      benefits: [
        { code: 'basic_followup', label: '基础随访' },
        { code: 'health_education', label: '健康教育' },
        { code: 'lifestyle', label: '生活方式指导' },
        { code: 'report_review', label: '报告解读' },
        { code: 'priority_followup', label: '优先随访' },
        { code: 'psych_care', label: '心理关怀' },
        { code: 'nutrition', label: '营养指导' },
        { code: 'exercise', label: '运动指导' },
        { code: 'medication_reminder', label: '用药提醒' },
        { code: 'family_management', label: '家庭健康管理' },
        { code: 'partner_service', label: '合作方健康服务' },
        { code: 'annual_review', label: '年度健康评估' },
      ],
    };
  }

  async create(user: AuthUser, dto: CreateServicePackageDto) {
    const created = await this.store.createServicePackage({
      tenantId: 'guangzhou-tianhe',
      code: `package_${randomUUID().slice(0, 8)}`,
      name: dto.name.trim(),
      durationMonths: dto.durationMonths,
      durationOptions: [3, 6, 12],
      benefits: [...new Set(dto.benefits)],
      customLabel: dto.customLabel?.trim() || undefined,
      benefitFrequencies: this.normalizeFrequencies(
        dto.benefits,
        dto.benefitFrequencies,
        dto.customLabel,
      ),
      status: 'active',
      sortOrder: dto.sortOrder ?? 100,
    });
    await this.audit(user, 'service_package.create', created.id);
    return created;
  }

  async update(user: AuthUser, id: string, dto: UpdateServicePackageDto) {
    const existing = await this.store.getServicePackage(id);
    if (!existing) throw new NotFoundException('服务套餐不存在');
    const updated = await this.store.updateServicePackage(id, {
      name: dto.name?.trim(),
      durationMonths: dto.durationMonths,
      benefits: dto.benefits ? [...new Set(dto.benefits)] : undefined,
      customLabel: dto.customLabel,
      benefitFrequencies: dto.benefitFrequencies
        ? this.normalizeFrequencies(
            dto.benefits ?? existing.benefits,
            dto.benefitFrequencies,
            dto.customLabel ?? existing.customLabel,
          )
        : undefined,
      sortOrder: dto.sortOrder,
    });
    await this.audit(user, 'service_package.update', id);
    return updated;
  }

  async remove(user: AuthUser, id: string) {
    const existing = await this.store.getServicePackage(id);
    if (!existing) throw new NotFoundException('服务套餐不存在');
    const archived = await this.store.updateServicePackage(id, {
      status: 'archived',
    });
    await this.audit(user, 'service_package.archive', id);
    return archived;
  }

  private normalizeFrequencies(
    benefits: string[],
    frequencies: Record<string, number> | undefined,
    customLabel: string | undefined,
  ) {
    const allowed = new Set([1, 2, 4, 8, 12]);
    const result: Record<string, number> = {};
    for (const code of benefits ?? []) {
      const weeks = Number(frequencies?.[code] ?? 4);
      if (!allowed.has(weeks)) {
        throw new BadRequestException(`服务频次不正确：${code}`);
      }
      result[code] = weeks;
    }
    if (customLabel?.trim()) {
      const weeks = Number(frequencies?.custom ?? 4);
      if (!allowed.has(weeks)) throw new BadRequestException('自定义服务频次不正确');
      result.custom = weeks;
    }
    return result;
  }

  private async audit(user: AuthUser, action: string, resourceId: string) {
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action,
      resourceType: 'service_package',
      resourceId,
      purpose: 'admin',
      result: 'success',
    });
  }
}
