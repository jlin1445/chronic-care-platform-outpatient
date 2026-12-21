import { Injectable } from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import { AuthUser } from '../common/auth.types';
import {
  organizationTree,
  scopedOrganizationIds,
} from '../common/org-scope';
import { StoreService } from '../store/store.service';
import {
  AuditEntry,
  AuditFilter,
  AuditPage,
  Patient,
  PatientInvite,
  User,
} from '../store/store.types';

/**
 * Audit records do not carry an organization column, so resolve the
 * organization from the resource (patient, staff user, invite, organization)
 * and fall back to the actor's organization. Hierarchy admins only see entries
 * that resolve into their organization subtree.
 */
@Injectable()
export class AuditScopeService {
  constructor(
    private readonly store: StoreService,
    private readonly config: AppConfigService,
  ) {}

  private async visibleFor(user: AuthUser): Promise<{
    scoped: Set<string> | null;
    users: Map<string, User>;
    patients: Map<string, Patient>;
    invites: Map<string, PatientInvite>;
  }> {
    const tree = await organizationTree(this.store, this.config);
    const scoped = scopedOrganizationIds(tree, user);
    const [users, patients, invites] = await Promise.all([
      this.store.listUsers(),
      this.store.listPatients(),
      this.store.listPatientInvites(),
    ]);
    return {
      scoped,
      users: new Map(users.map((item) => [item.id, item])),
      patients: new Map(patients.map((item) => [item.id, item])),
      invites: new Map(invites.map((item) => [item.id, item])),
    };
  }

  private organizationFor(
    entry: AuditEntry,
    context: {
      users: Map<string, User>;
      patients: Map<string, Patient>;
      invites: Map<string, PatientInvite>;
    },
  ): string | undefined {
    const actor = context.users.get(entry.actorId);
    if (entry.resourceType === 'organization' && entry.resourceId) {
      return entry.resourceId;
    }
    const patient =
      context.patients.get(entry.patientId ?? '') ??
      (entry.resourceType === 'patient' && entry.resourceId
        ? context.patients.get(entry.resourceId)
        : undefined);
    if (patient) {
      return patient.organizationId ?? patient.residentOrgId;
    }
    const invite = context.invites.get(entry.resourceId ?? '');
    if (entry.resourceType === 'patient_invite' && invite) {
      return invite.organizationId;
    }
    const resourceUser =
      entry.resourceType === 'user' && entry.resourceId
        ? context.users.get(entry.resourceId)
        : undefined;
    if (resourceUser) {
      return resourceUser.organizationId;
    }
    return actor?.organizationId;
  }

  async list(user: AuthUser, filter: AuditFilter): Promise<AuditPage> {
    const context = await this.visibleFor(user);
    if (!context.scoped) {
      return this.store.queryAudit(filter);
    }
    const visible: AuditEntry[] = [];
    let offset = 0;
    let total = Number.POSITIVE_INFINITY;
    while (offset < total && visible.length < 5000) {
      const page = await this.store.queryAudit({
        ...filter,
        limit: 200,
        offset,
      });
      total = page.total;
      visible.push(
        ...page.items.filter((entry) => {
          const organizationId = this.organizationFor(entry, context);
          return Boolean(organizationId && context.scoped?.has(organizationId));
        }),
      );
      offset += page.items.length;
      if (page.items.length === 0) break;
    }
    const start = Math.max(filter.offset ?? 0, 0);
    const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
    return {
      items: visible.slice(start, start + limit),
      total: visible.length,
    };
  }
}
