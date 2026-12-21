import { describe, expect, it } from 'vitest';
import { evaluateLocal, localToEvaluation } from './safety';

describe('local safety net', () => {
  it('marks severe BP with chest pain as S0', () => {
    const result = evaluateLocal(
      'blood_pressure',
      { systolic: 185, diastolic: 115 },
      { symptoms: ['chest_pain'] },
    );
    expect(result.severity).toBe('S0');
    expect(result.action).toBe('emergency_120');
    expect(result.message).toMatch(/120/);
  });

  it('marks severe BP without symptoms as S1', () => {
    const result = evaluateLocal(
      'blood_pressure',
      { systolic: 182, diastolic: 108 },
      { symptoms: [] },
    );
    expect(result.severity).toBe('S1');
    expect(result.action).toBe('recheck');
  });

  it('leaves normal BP without alert', () => {
    const result = evaluateLocal(
      'blood_pressure',
      { systolic: 120, diastolic: 80 },
      { symptoms: [] },
    );
    expect(result.severity).toBeNull();
  });

  it('marks low glucose as S1', () => {
    const result = evaluateLocal('glucose', { value: 3.2 }, { conscious: true });
    expect(result.severity).toBe('S1');
    expect(result.message).toMatch(/15 克/);
  });

  it('marks severe or unconscious low glucose as S0', () => {
    expect(evaluateLocal('glucose', { value: 2.6 }, { conscious: true }).severity).toBe('S0');
    expect(evaluateLocal('glucose', { value: 3.2 }, { conscious: false }).severity).toBe('S0');
  });

  it('maps local result to API evaluation shape', () => {
    const evalResult = localToEvaluation(evaluateLocal('glucose', { value: 2.6 }, {}));
    expect(evalResult.severity).toBe('S0');
    expect(evalResult.nextAction).toBe('emergency_120');
  });
});
