import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import { StoreService } from '../store/store.service';
import { AuthUser } from '../common/auth.types';
import { isCareAccessActive } from '../common/care-access';
import {
  isHandedOffFrom,
  isPrimaryClinicianFor,
} from '../common/handover-access';
import {
  organizationTree,
  scopedOrganizationIds,
} from '../common/org-scope';

@Injectable()
export class PatientScopeGuard implements CanActivate {
  constructor(
    private readonly store: StoreService,
    private readonly config: AppConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user = request.user as AuthUser;
    if (!user || !['gp', 'specialist'].includes(user.role)) return true;
    const path = String(request.url ?? '');
    let patientId = request.params?.id;
    const planMatch = path.match(/\/care-plans\/([^/?]+)/);
    if (planMatch && !path.includes('/patients/')) {
      const plan = await this.store.getCarePlan(planMatch[1]);
      if (!plan) throw new NotFoundException('Care plan not found');
      patientId = plan.patientId;
    }
    if (!/\/patients\/[^/]+/.test(path) && !planMatch) return true;
    if (!patientId) return true;
    if (!patientId) return true;
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const now = Date.now();
    const breakGlass = (await this.store.listBreakGlassAccess(patient.id)).some(
      (item) =>
        item.userId === user.userId &&
        !item.revokedAt &&
        new Date(item.expiresAt).getTime() > now,
    );
    if (breakGlass) return true;
    if (await isHandedOffFrom(this.store, user.userId, patient.id)) {
      throw new ForbiddenException(
        '该患者已移交，您不再具有访问权限',
      );
    }
    const organizations = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(organizations, user);
    if (await isPrimaryClinicianFor(this.store, user.userId, patient.id)) {
      return true;
    }
    if (!scope) {
      throw new ForbiddenException(
        '账号未绑定有效机构，无法访问患者数据',
      );
    }
    const access = (await this.store.listPatientCareAccess(patient.id)).filter(
      (item) =>
        isCareAccessActive(item) &&
        (item.userId
          ? item.userId === user.userId
          : scope.has(item.organizationId)),
    );
    if (!access.length) {
      throw new ForbiddenException(
        '该患者未分配给您，且没有有效共管授权',
      );
    }
    const scopes = new Set<string>();
    for (const item of access) {
      for (const dataScope of item.dataScopes ?? []) {
        scopes.add(dataScope);
      }
    }
    if (!scopes.has('all')) {
      const required = this.requiredScope(path);
      if (required && !scopes.has(required)) {
        throw new ForbiddenException(
          `Care access does not include ${required} data`,
        );
      }
    }
    return true;
  }

  private requiredScope(path: string): string | undefined {
    if (/\/lab-results(?:\/|$)/.test(path)) return 'labs';
    if (/\/documents(?:\/|$)/.test(path)) return 'documents';
    if (/\/care-plans(?:\/|$)/.test(path)) return 'followups';
    if (/\/follow-ups(?:\/|$)/.test(path)) return 'followups';
    if (/\/referrals(?:\/|$)/.test(path)) return 'referrals';
    if (/\/transfer-handover(?:\/|$)/.test(path)) return 'referrals';
    if (/\/partner-requests(?:\/|$)/.test(path)) return 'followups';
    return undefined;
  }
}
