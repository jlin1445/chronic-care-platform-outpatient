import {
  base32Decode,
  base32Encode,
  decryptMfaPayload,
  encryptMfaPayload,
  generateMfaSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  normalizeRecoveryCode,
  totpCode,
  verifyTotp,
} from './mfa.util';

const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('TOTP utilities', () => {
  it('matches RFC 6238 SHA1 vectors at 6 digits', () => {
    const cases: Array<[number, string]> = [
      [59, '287082'],
      [1111111109, '081804'],
      [1111111111, '050471'],
      [1234567890, '005924'],
      [2000000000, '279037'],
      [20000000000, '353130'],
    ];
    for (const [seconds, expected] of cases) {
      expect(totpCode(RFC_SECRET, Math.floor(seconds / 30))).toBe(expected);
    }
  });

  it('accepts one step of clock drift and rejects a distant step', () => {
    const now = 1111111109 * 1000;
    expect(verifyTotp(RFC_SECRET, '081804', now)).toBe(
      Math.floor(1111111109 / 30),
    );
    expect(verifyTotp(RFC_SECRET, '050471', now)).toBe(
      Math.floor(1111111111 / 30),
    );
    expect(verifyTotp(RFC_SECRET, '287082', now)).toBeNull();
  });

  it('generates compatible Base32 secrets', () => {
    const secret = generateMfaSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Encode(base32Decode(secret))).toBe(secret);
  });

  it('encrypts and authenticates MFA payloads', () => {
    const payload = {
      secret: RFC_SECRET,
      pending: true,
      failedAttempts: 0,
      lastUsedStep: null,
    };
    const encrypted = encryptMfaPayload(payload);
    expect(encrypted).toMatch(/^v1\./);
    expect(decryptMfaPayload(encrypted)).toEqual(payload);
    const parts = encrypted.split('.');
    parts[2] = Buffer.from('tampered-tag').toString('base64');
    expect(() => decryptMfaPayload(parts.join('.'))).toThrow();
  });

  it('normalizes and hashes recovery codes', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(codes[0]).toMatch(/^[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{2}$/);
    expect(hashRecoveryCode(codes[0])).toBe(
      hashRecoveryCode(normalizeRecoveryCode(codes[0])),
    );
  });
});
