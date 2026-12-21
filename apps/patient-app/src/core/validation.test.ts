import { describe, expect, it } from 'vitest';
import {
  isOtp,
  isPhone,
  validateBloodPressure,
  validateGlucose,
} from './validation';

describe('validation', () => {
  it('accepts mainland mobile numbers', () => {
    expect(isPhone('13800000001')).toBe(true);
    expect(isPhone('12800000001')).toBe(false);
    expect(isPhone('1380000000')).toBe(false);
  });

  it('accepts 4-8 digit OTP', () => {
    expect(isOtp('123456')).toBe(true);
    expect(isOtp('12ab')).toBe(false);
  });

  it('accepts normal blood pressure', () => {
    const result = validateBloodPressure({ systolic: '128', diastolic: '78', pulse: '72' });
    expect(result.ok).toBe(true);
    expect(result.values).toEqual({ systolic: 128, diastolic: 78, pulse: 72 });
  });

  it('rejects systolic <= diastolic', () => {
    const result = validateBloodPressure({ systolic: '80', diastolic: '120' });
    expect(result.ok).toBe(false);
    expect(result.errors.join(' ')).toMatch(/收缩压应高于舒张压/);
  });

  it('rejects out-of-range pressure', () => {
    expect(validateBloodPressure({ systolic: '301', diastolic: '120' }).ok).toBe(false);
    expect(validateBloodPressure({ systolic: '120', diastolic: '10' }).ok).toBe(false);
  });

  it('accepts glucose in mmol/L', () => {
    const result = validateGlucose({ value: '6.2', unit: 'mmol/L' });
    expect(result.ok).toBe(true);
    expect(result.values.value).toBe(6.2);
  });

  it('converts mg/dL to mmol/L', () => {
    const result = validateGlucose({ value: '108', unit: 'mg/dL' });
    expect(result.ok).toBe(true);
    expect(result.values.value).toBe(6);
  });

  it('rejects implausible glucose', () => {
    expect(validateGlucose({ value: '0.1', unit: 'mmol/L' }).ok).toBe(false);
  });
});
