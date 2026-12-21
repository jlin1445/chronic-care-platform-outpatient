import { describe, expect, it } from 'vitest';
import {
  LAB_REFERENCES,
  labReference,
  labStatus,
  labStatusLabel,
  referenceText,
} from './labReferences';

describe('lab references', () => {
  it('classifies values below, inside and above the reference interval', () => {
    expect(labStatus('3.0', LAB_REFERENCES.totalCholesterol)).toBe('low');
    expect(labStatus('4.2', LAB_REFERENCES.totalCholesterol)).toBe('normal');
    expect(labStatus('6.0', LAB_REFERENCES.totalCholesterol)).toBe('high');
  });

  it('treats blank and invalid values as unknown', () => {
    expect(labStatus('', LAB_REFERENCES.hba1c)).toBe('unknown');
    expect(labStatus('not-a-number', LAB_REFERENCES.hba1c)).toBe('unknown');
  });

  it('has accessible text labels for every status', () => {
    expect(labStatusLabel('high')).toContain('高于');
    expect(labStatusLabel('low')).toContain('低于');
    expect(labStatusLabel('normal')).toContain('参考范围');
    expect(labStatusLabel('unknown')).toBe('');
  });

  it('renders the reference interval with units', () => {
    expect(referenceText(LAB_REFERENCES.cPeptide)).toBe('0.8–3.0 ng/mL');
    expect(referenceText(LAB_REFERENCES.hba1c)).toBe('4.0–5.6 %');
  });

  it('adjusts sex-specific intervals and labels them', () => {
    expect(labReference('hdl', 'female').min).toBe(1.3);
    expect(labReference('hdl', 'male').min).toBe(1.0);
    expect(labReference('uricAcid', 'female').max).toBe(357);
    expect(labReference('uricAcid', 'male').max).toBe(428);
    expect(labReference('hdl', 'female').note).toContain('女性');
    expect(labReference('hdl', 'unknown').min).toBe(1.0);
  });
});
