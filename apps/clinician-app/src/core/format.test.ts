import { describe, expect, it } from 'vitest';
import {
  diseaseLabel,
  measurementValue,
  triggerSummary,
} from './format';

describe('clinical formatting', () => {
  it('formats blood pressure trigger', () => {
    expect(
      triggerSummary({
        values: { systolic: 185, diastolic: 115 },
        context: { symptoms: ['chest_pain'] },
      }),
    ).toBe('185/115 mmHg · 胸痛');
  });

  it('formats glucose trigger', () => {
    expect(triggerSummary({ values: { value: 3.2 } })).toBe('3.2 mmol/L');
  });

  it('formats measurement values', () => {
    expect(measurementValue('blood_pressure', { systolic: 128, diastolic: 78 })).toBe(
      '128/78 mmHg',
    );
    expect(measurementValue('glucose', { value: 6.2 })).toBe('6.2 mmol/L');
    expect(measurementValue('spo2', { spo2: 96 })).toBe('96 %');
  });

  it('labels diseases', () => {
    expect(diseaseLabel('hypertension')).toBe('高血压');
    expect(diseaseLabel('type_2_diabetes')).toBe('2 型糖尿病');
    expect(diseaseLabel('unknown')).toBe('unknown');
  });
});
