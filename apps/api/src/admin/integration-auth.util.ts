import {
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';

export function assertIntegrationKey(headers: {
  [key: string]: string | string[] | undefined;
}): void {
  const expected = process.env.INTEGRATION_API_KEY;
  if (!expected) {
    throw new ServiceUnavailableException(
      'Integration API is not configured',
    );
  }
  const raw = headers['x-integration-key'];
  const provided = Array.isArray(raw) ? raw[0] : raw;
  if (!provided) {
    throw new UnauthorizedException('Missing integration API key');
  }
  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(provided);
  if (
    expectedBuffer.length !== providedBuffer.length ||
    !timingSafeEqual(expectedBuffer, providedBuffer)
  ) {
    throw new UnauthorizedException('Invalid integration API key');
  }
}
