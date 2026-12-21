import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import { StoreService } from '../store/store.service';

@Injectable()
export class IntegrationAuthService {
  constructor(private readonly store: StoreService) {}

  async authenticate(headers: {
    [key: string]: string | string[] | undefined;
  }): Promise<{ name: string; source: 'env' | 'database' }> {
    const raw = headers['x-integration-key'];
    const provided = Array.isArray(raw) ? raw[0] : raw;
    if (!provided) {
      throw new UnauthorizedException('Missing integration API key');
    }
    const expected = process.env.INTEGRATION_API_KEY;
    if (expected) {
      const expectedBuffer = Buffer.from(expected);
      const providedBuffer = Buffer.from(provided);
      if (
        expectedBuffer.length === providedBuffer.length &&
        timingSafeEqual(expectedBuffer, providedBuffer)
      ) {
        return { name: 'environment', source: 'env' };
      }
    }
    const keyHash = createHash('sha256').update(provided).digest('hex');
    const record = await this.store.findActiveIntegrationApiKey(keyHash);
    if (!record) {
      throw new UnauthorizedException('Invalid integration API key');
    }
    return { name: record.name, source: 'database' };
  }
}
