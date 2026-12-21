import { describe, expect, it } from 'vitest';
import { glucoseToMmol, mmolToMgdl, round } from './units';

describe('glucose units', () => {
  it('converts mg/dL to mmol/L', () => {
    expect(glucoseToMmol(108, 'mg/dL')).toBe(6);
    expect(glucoseToMmol(180, 'mg/dL')).toBe(10);
  });

  it('keeps mmol/L unchanged', () => {
    expect(glucoseToMmol(6.2, 'mmol/L')).toBe(6.2);
  });

  it('converts mmol/L to mg/dL', () => {
    expect(mmolToMgdl(6)).toBe(108);
  });

  it('rounds safely', () => {
    expect(round(1.26, 1)).toBe(1.3);
    expect(Number.isNaN(glucoseToMmol(Number.NaN, 'mmol/L'))).toBe(true);
  });
});
