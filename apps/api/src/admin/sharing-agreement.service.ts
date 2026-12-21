import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthUser } from '../common/auth.types';
import { organizationTree } from '../common/org-scope';
import { AppConfigService } from '../config/app-config.service';
import { StoreService } from '../store/store.service';
import { CreateSharingAgreementDto } from './sharing-agreement.dto';

@Injectable()
export class SharingAgreementService {
  constructor(
    private readonly store: StoreService,
    private readonly config: AppConfigService,
  ) {}

  async list() {
    const [agreements, tree] = await Promise.all([
      this.store.listSharingAgreements(),
      organizationTree(this.store, this.config),
    ]);
    return agreements.map((item) => ({
      ...item,
      fromOrgName:
        tree.find((org) => org.id === item.fromOrgId)?.name ?? item.fromOrgId,
      toOrgName:
        tree.find((org) => org.id === item.toOrgId)?.name ?? item.toOrgId,
      active:
        item.status === 'active' &&
        (!item.validTo || new Date(item.validTo).getTime() > Date.now()),
    }));
  }

  async create(user: AuthUser, dto: CreateSharingAgreementDto) {
    if (dto.fromOrgId === dto.toOrgId) {
      throw new BadRequestException('共享协议双方不能是同一机构');
    }
    const tree = await organizationTree(this.store, this.config);
    const from = tree.find((org) => org.id === dto.fromOrgId);
    const to = tree.find((org) => org.id === dto.toOrgId);
    if (!from || !to) {
      throw new BadRequestException('共享协议机构不存在');
    }
    if (dto.validFrom && dto.validTo) {
      if (new Date(dto.validTo).getTime() <= new Date(dto.validFrom).getTime()) {
        throw new BadRequestException('协议结束时间必须晚于开始时间');
      }
    }
    const created = await this.store.createSharingAgreement({
      fromOrgId: dto.fromOrgId,
      toOrgId: dto.toOrgId,
      agreementType: dto.agreementType,
      validFrom: dto.validFrom,
      validTo: dto.validTo,
      note: dto.note?.trim() || undefined,
      createdBy: user.userId,
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'sharing_agreement.create',
      resourceType: 'organization_sharing_agreement',
      resourceId: created.id,
      purpose: 'admin',
      result: 'success',
    });
    await this.store
      .addIntegrationEvent({
        eventType: 'sharing_agreement.created',
        resourceType: 'organization_sharing_agreement',
        resourceId: created.id,
        payload: {
          fromOrgId: created.fromOrgId,
          toOrgId: created.toOrgId,
          agreementType: created.agreementType,
          validTo: created.validTo ?? null,
        },
      })
      .catch(() => undefined);
    return created;
  }

  async revoke(user: AuthUser, id: string) {
    const revoked = await this.store.revokeSharingAgreement(id);
    if (!revoked) throw new NotFoundException('共享协议不存在');
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'sharing_agreement.revoke',
      resourceType: 'organization_sharing_agreement',
      resourceId: id,
      purpose: 'admin',
      result: 'success',
    });
    await this.store
      .addIntegrationEvent({
        eventType: 'sharing_agreement.revoked',
        resourceType: 'organization_sharing_agreement',
        resourceId: id,
        payload: {},
      })
      .catch(() => undefined);
    return revoked;
  }
}
