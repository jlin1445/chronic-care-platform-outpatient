import { UnauthorizedException, ServiceUnavailableException } from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import { DeveloperService } from './developer.service';

const config = {
  tenantId: 'tenant-test',
  timezone: 'Asia/Shanghai',
  organizations: [{}, {}],
  centers: [{}],
} as unknown as AppConfigService;

describe('DeveloperService', () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  function service(): DeveloperService {
    process.env.DEVELOPER_ACCESS_KEY = 'test-developer-key-0123456789';
    process.env.DEVELOPER_TOKEN_SECRET = 'test-developer-token-secret';
    return new DeveloperService(config);
  }

  it('verifies the access key and issues a working diagnostics token', () => {
    const developer = service();
    const result = developer.verify(
      'test-developer-key-0123456789',
      '127.0.0.1',
    );
    expect(result.verified).toBe(true);
    expect(result.scope).toBe('developer:diagnostics');
    expect(result.token).toContain('.');

    const diagnostics = developer.diagnostics(
      `Bearer ${result.token}`,
    );
    expect(diagnostics.verified).toBe(true);
    expect(diagnostics.server.tenantId).toBe('tenant-test');
    expect(diagnostics.server.organizations).toBe(2);
    expect(diagnostics.server.centers).toBe(1);
  });

  it('rejects an incorrect key', () => {
    const developer = service();
    expect(() =>
      developer.verify('wrong-developer-key-0123456789', '127.0.0.1'),
    ).toThrow(UnauthorizedException);
  });

  it('rejects a tampered token', () => {
    const developer = service();
    const result = developer.verify(
      'test-developer-key-0123456789',
      '127.0.0.1',
    );
    const [body] = result.token.split('.');
    expect(() => developer.diagnostics(`Bearer ${body}.bad-signature`)).toThrow(
      UnauthorizedException,
    );
  });

  it('is disabled when no developer secret is configured', () => {
    delete process.env.DEVELOPER_ACCESS_KEY;
    delete process.env.DEVELOPER_TOKEN_SECRET;
    const developer = new DeveloperService(config);
    expect(() =>
      developer.verify('test-developer-key-0123456789', '127.0.0.1'),
    ).toThrow(ServiceUnavailableException);
  });
});
