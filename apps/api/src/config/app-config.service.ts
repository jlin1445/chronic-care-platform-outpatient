import { Injectable } from '@nestjs/common';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parse } from 'yaml';

export interface OrgConfig {
  id: string;
  name: string;
  type: string;
  adminLevel?: string | null;
  serviceLevel?: string | null;
  networkId?: string | null;
  path?: string | null;
  depth?: number | null;
  businessLevel?: string | null;
  adminParentId?: string | null;
  businessParentId?: string | null;
  regionCode?: string;
  directoryOnly?: boolean;
  address?: string | null;
  phone?: string | null;
  [key: string]: unknown;
}

@Injectable()
export class AppConfigService {
  readonly projectRoot: string;
  readonly platform: Record<string, any>;
  readonly tenant: Record<string, any>;
  readonly tenantId: string;
  readonly timezone: string;
  readonly organizations: OrgConfig[];

  constructor() {
    this.projectRoot = this.resolveProjectRoot();
    const platformPath =
      process.env.PLATFORM_CONFIG_PATH ??
      join(this.projectRoot, 'config', 'platform-defaults.yaml');
    const tenantPath =
      process.env.TENANT_CONFIG_PATH ??
      join(this.projectRoot, 'config', 'tenants', 'guangzhou-tianhe.yaml');

    this.platform = this.loadYaml(platformPath);
    this.tenant = this.loadYaml(tenantPath);
    this.tenantId = this.tenant?.metadata?.tenantId;
    this.timezone = this.tenant?.region?.timezone ?? 'Asia/Shanghai';
    this.organizations = this.tenant?.organizations ?? [];

    this.validate();
  }

  get centers(): OrgConfig[] {
    return this.organizations.filter(
      (o) => o.adminLevel === 'primary' && o.directoryOnly !== true,
    );
  }

  getOrg(id: string): OrgConfig | undefined {
    return this.organizations.find((o) => o.id === id);
  }

  private resolveProjectRoot(): string {
    const configured = process.env.PROJECT_ROOT;
    if (configured) return resolve(configured);

    let dir = process.cwd();
    for (let i = 0; i < 6; i += 1) {
      if (existsSync(join(dir, 'config', 'platform-defaults.yaml'))) {
        return dir;
      }
      dir = dirname(dir);
    }
    throw new Error(
      'Cannot find project root with config/platform-defaults.yaml. Set PROJECT_ROOT.',
    );
  }

  private loadYaml(path: string): Record<string, any> {
    if (!existsSync(path)) {
      throw new Error(`Config file not found: ${path}`);
    }
    const value = parse(readFileSync(path, 'utf8'));
    if (!value || typeof value !== 'object') {
      throw new Error(`Config file is not an object: ${path}`);
    }
    return value;
  }

  private validate(): void {
    if (this.platform.kind !== 'PlatformDefaults') {
      throw new Error('platform-defaults.yaml: kind must be PlatformDefaults');
    }
    if (this.tenant.kind !== 'TenantConfig') {
      throw new Error('tenant config: kind must be TenantConfig');
    }
    if (!this.tenantId) {
      throw new Error('tenant config: metadata.tenantId is required');
    }
    if (this.tenant.region?.regionCode !== '440106') {
      throw new Error('tenant config: regionCode must be 440106');
    }
    if (this.timezone !== 'Asia/Shanghai') {
      throw new Error('tenant config: timezone must be Asia/Shanghai');
    }
    if (this.organizations.length < 301) {
      throw new Error(
        `tenant config: expected at least 301 organizations, got ${this.organizations.length}`,
      );
    }
    if (this.centers.length !== 13) {
      throw new Error(
        `tenant config: expected 13 primary care centers, got ${this.centers.length}`,
      );
    }
    const ids = new Set(this.organizations.map((o) => o.id));
    for (const org of this.organizations) {
      for (const key of ['adminParentId', 'businessParentId']) {
        const parent = org[key];
        if (typeof parent === 'string' && !ids.has(parent)) {
          throw new Error(`${org.id}: missing ${key} target ${parent}`);
        }
      }
    }
  }
}





