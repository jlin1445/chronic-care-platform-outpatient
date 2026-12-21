import { Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { AuthUser } from '../common/auth.types';
import { StoreService } from '../store/store.service';

@Injectable()
export class IntegrationService {
  constructor(private readonly store: StoreService) {}

  list() {
    return this.store.listIntegrationEvents();
  }

  async ackExternal(id: string) {
    const event = await this.store.ackIntegrationEvent(id);
    if (!event) throw new NotFoundException('Integration event not found');
    return event;
  }

  listKeys() {
    return this.store.listIntegrationApiKeys();
  }

  async createKey(user: AuthUser, name: string) {
    const normalized = name.trim();
    if (!normalized) throw new NotFoundException('API Key 名称不能为空');
    const apiKey = `sx_int_${randomBytes(24).toString('hex')}`;
    const keyHash = createHash('sha256').update(apiKey).digest('hex');
    const record = await this.store.createIntegrationApiKey({
      name: normalized,
      keyHash,
      prefix: apiKey.slice(0, 14),
      createdBy: user.userId,
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'integration.api_key_create',
      resourceType: 'integration_api_key',
      resourceId: record.id,
      purpose: 'admin',
      result: 'success',
    });
    return { ...record, apiKey };
  }

  async revokeKey(user: AuthUser, id: string) {
    const revoked = await this.store.revokeIntegrationApiKey(id);
    if (!revoked) throw new NotFoundException('API Key not found');
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'integration.api_key_revoke',
      resourceType: 'integration_api_key',
      resourceId: id,
      purpose: 'admin',
      result: 'success',
    });
    return revoked;
  }

  async ack(user: AuthUser, id: string) {
    const event = await this.store.ackIntegrationEvent(id);
    if (!event) throw new NotFoundException('Integration event not found');
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'integration.outbox_ack',
      resourceType: 'integration_event',
      resourceId: id,
      purpose: 'admin',
      result: 'success',
    });
    return event;
  }
}
