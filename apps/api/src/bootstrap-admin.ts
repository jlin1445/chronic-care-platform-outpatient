import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { StoreService } from './store/store.service';
import { AppConfigService } from './config/app-config.service';
import { hashPassword } from './common/password.util';

async function main(): Promise<void> {
  if (process.env.PERSISTENCE !== 'prisma') {
    throw new Error('Set PERSISTENCE=prisma to bootstrap an administrator');
  }
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required');
  }

  const phone = String(process.env.ADMIN_PHONE ?? '').trim();
  const password = String(process.env.ADMIN_INITIAL_PASSWORD ?? '');
  const name = String(process.env.ADMIN_NAME ?? '机构管理员').trim() || '机构管理员';
  if (!/^1\d{10}$/.test(phone)) {
    throw new Error('ADMIN_PHONE must be a valid 11-digit mobile number');
  }
  if (password.length < 8) {
    throw new Error('ADMIN_INITIAL_PASSWORD must contain at least 8 characters');
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const store = app.get(StoreService);
    const config = app.get(AppConfigService);
    const existing = await store.findUserByPhone(phone);
    if (existing) {
      if (!['org_admin', 'region_admin', 'district_admin', 'network_admin', 'city_admin', 'sys_admin'].includes(existing.role)) {
        throw new Error('ADMIN_PHONE already belongs to a non-administrator account');
      }
      await store.setUserPassword(existing.id, hashPassword(password));
      await store.bumpTokenVersion(existing.id);
      await store.addAudit({
        tenantId: existing.tenantId,
        actorId: existing.id,
        actorRole: existing.role,
        action: 'admin.bootstrap.reset',
        resourceType: 'user',
        resourceId: existing.id,
        purpose: 'admin',
        result: 'success',
      });
      console.log(`Administrator password reset: ${phone}`);
      return;
    }

    const organization =
      config.organizations.find(
        (item) => item.id === process.env.ADMIN_ORG && item.directoryOnly !== true,
      ) ??
      config.organizations.find(
        (item) => item.type === 'hospital' && item.directoryOnly !== true,
      ) ??
      config.organizations.find((item) => item.directoryOnly !== true);
    if (!organization) {
      throw new Error('No organization is available for the initial administrator');
    }

    const created = await store.createStaff({
      name,
      phone,
      role: 'org_admin',
      organizationId: organization.id,
    });
    await store.setUserPassword(created.id, hashPassword(password));
    await store.addAudit({
      tenantId: created.tenantId,
      actorId: created.id,
      actorRole: 'org_admin',
      action: 'admin.bootstrap.create',
      resourceType: 'user',
      resourceId: created.id,
      purpose: 'admin',
      result: 'success',
    });
    console.log(`Administrator created: ${phone} (${organization.name})`);
  } finally {
    await app.close();
  }
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
