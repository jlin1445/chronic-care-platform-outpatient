import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import { AuthUser } from '../common/auth.types';
import { organizationTree, scopedOrganizationIds } from '../common/org-scope';
import { StoreService } from '../store/store.service';

@Injectable()
export class PatientExportApprovalService {
  constructor(
    private readonly store: StoreService,
    private readonly config: AppConfigService,
  ) {}

  async list(user: AuthUser, status?: string) {
    const requests = await this.store.listPatientExportRequests(user.tenantId, {
      status: status || undefined,
    });
    const tree = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(tree, user);
    if (!scope) return requests;
    return requests.filter(
      (request) =>
        !request.organizationId || scope.has(request.organizationId),
    );
  }

  async review(
    user: AuthUser,
    id: string,
    status: 'approved' | 'rejected',
    note?: string,
  ) {
    const request = await this.store.getPatientExportRequest(id);
    if (!request || request.tenantId !== user.tenantId) {
      throw new NotFoundException('导出申请不存在');
    }
    const tree = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(tree, user);
    if (scope && request.organizationId && !scope.has(request.organizationId)) {
      throw new ForbiddenException('无权审批其他机构的导出申请');
    }
    const reviewed = await this.store.reviewPatientExportRequest(
      id,
      status,
      user.userId,
      note,
    );
    if (!reviewed) throw new NotFoundException('申请已处理');
    await this.store.addNotification({
      userId: request.requestedBy,
      title:
        status === 'approved' ? '批量导出已批准' : '批量导出被拒绝',
      body:
        status === 'approved'
          ? `管理员已批准 ${request.patientIds.length} 位患者的导出申请，请在“我的导出申请”下载。`
          : `管理员拒绝了 ${request.patientIds.length} 位患者的导出申请${note ? `：${note}` : ''}。`,
      link: '/clinician/patients',
    });
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action:
        status === 'approved'
          ? 'admin.patient_export.approve'
          : 'admin.patient_export.reject',
      resourceType: 'patient_export_request',
      resourceId: id,
      purpose: 'admin',
      reason: note || `${status === 'approved' ? '批准' : '拒绝'}导出申请`,
      result: 'success',
    });
    return reviewed;
  }
}
