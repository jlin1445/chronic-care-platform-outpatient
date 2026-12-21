import { AppConfigService } from '../config/app-config.service';
import { StoreService } from '../store/store.service';
import { AuthUser } from './auth.types';

export interface OrganizationNode {
  id: string;
  name: string;
  type: string;
  adminLevel?: string;
  serviceLevel?: string;
  networkId?: string;
  adminParentId?: string;
  path?: string;
  depth?: number;
  regionCode: string;
  address?: string | null;
  phone?: string | null;
  phoneStatus?: string | null;
  serviceArea?: string | null;
  directoryOnly?: boolean;
  directoryNote?: string | null;
  verifiedAt?: string | null;
  verifiedBy?: string | null;
  source: 'config' | 'managed';
}

const SERVICE_LEVELS: Record<string, string> = {
  tertiary: 'tertiary',
  secondary: 'secondary',
  primary: 'primary',
};

export async function organizationTree(
  store: StoreService,
  config: AppConfigService,
): Promise<OrganizationNode[]> {
  const managed = await store.listManagedOrganizations();
  const profiles = new Map(
    (await store.listOrganizationProfiles()).map((profile) => [
      profile.organizationId,
      profile,
    ]),
  );
  const merged: OrganizationNode[] = [
    ...config.organizations.map((org) => ({
      id: org.id,
      name: org.name,
      type: org.type,
      adminLevel: org.adminLevel ?? undefined,
      serviceLevel:
        org.serviceLevel ??
        (org.adminLevel ? SERVICE_LEVELS[org.adminLevel] : undefined),
      networkId: org.networkId ?? undefined,
      adminParentId: org.adminParentId ?? undefined,
      path: org.path ?? undefined,
      depth: org.depth ?? undefined,
      regionCode: org.regionCode ?? '440106',
      address: org.address ?? null,
      phone: org.phone ?? null,
      phoneStatus:
        typeof org.phoneStatus === 'string' ? org.phoneStatus : null,
      serviceArea:
        typeof org.serviceArea === 'string' ? org.serviceArea : null,
      directoryOnly: org.directoryOnly === true,
      directoryNote:
        typeof org.directoryNote === 'string' ? org.directoryNote : null,
      verifiedAt: null,
      verifiedBy: null,
      source: 'config' as const,
    })),
    ...managed.map((org) => ({
      id: org.id,
      name: org.name,
      type: org.type,
      adminLevel: org.adminLevel,
      serviceLevel:
        org.serviceLevel ??
        (org.adminLevel ? SERVICE_LEVELS[org.adminLevel] : undefined),
      networkId: org.networkId,
      adminParentId: org.adminParentId,
      path: org.path,
      depth: org.depth,
      regionCode: org.regionCode,
      address: null,
      phone: null,
      phoneStatus: null,
      serviceArea: null,
      directoryOnly: false,
      directoryNote: null,
      verifiedAt: null,
      verifiedBy: null,
      source: 'managed' as const,
    })),
  ];
  const mergedWithProfiles = merged.map((org) => {
    const profile = profiles.get(org.id);
    if (!profile) return org;
    return {
      ...org,
      name: profile.name?.trim() ? profile.name : org.name,
      address: profile.address,
      phone: profile.phone,
      phoneStatus: profile.phoneStatus,
      serviceArea: profile.serviceArea,
      directoryNote: profile.directoryNote,
      verifiedAt: profile.verifiedAt,
      verifiedBy: profile.verifiedBy,
    };
  });
  const byId = new Map(mergedWithProfiles.map((org) => [org.id, org]));
  const resolved = new Map<string, OrganizationNode>();
  const visiting = new Set<string>();
  const resolve = (id: string): OrganizationNode | undefined => {
    const cached = resolved.get(id);
    if (cached) return cached;
    const node = byId.get(id);
    if (!node || visiting.has(id)) return node;
    visiting.add(id);
    const parent = node.adminParentId
      ? resolve(node.adminParentId)
      : undefined;
    const networkId =
      node.networkId ??
      (node.type === 'network' ? node.id : parent?.networkId);
    const result: OrganizationNode = {
      ...node,
      networkId,
      path: node.path ?? (parent?.path ? `${parent.path}/${node.id}` : node.id),
      depth: node.depth ?? (parent?.depth != null ? parent.depth + 1 : 0),
    };
    visiting.delete(id);
    resolved.set(id, result);
    return result;
  };
  return mergedWithProfiles.map((org) => resolve(org.id) ?? org);
}

/**
 * Tenant-wide: sys_admin and city_admin.
 * Hierarchy-scoped: district_admin, network_admin, region_admin (when bound),
 * org_admin and clinical roles. Legacy region_admin without an organization
 * remains tenant-wide for backward compatibility.
 */
export function scopedOrganizationIds(
  organizations: OrganizationNode[],
  user: AuthUser,
): Set<string> | null {
  if (user.role === 'sys_admin' || user.role === 'city_admin') return null;
  if (user.role === 'region_admin' && !user.organizationId) return null;
  if (!user.organizationId) return new Set();
  const children = new Map<string, string[]>();
  for (const org of organizations) {
    if (!org.adminParentId) continue;
    const list = children.get(org.adminParentId) ?? [];
    list.push(org.id);
    children.set(org.adminParentId, list);
  }
  const allowed = new Set<string>();
  const queue = [user.organizationId];
  while (queue.length) {
    const id = queue.shift();
    if (!id || allowed.has(id)) continue;
    allowed.add(id);
    queue.push(...(children.get(id) ?? []));
  }
  return allowed;
}

export function organizationName(
  organizations: OrganizationNode[],
  id?: string,
): string | null {
  return organizations.find((org) => org.id === id)?.name ?? null;
}
