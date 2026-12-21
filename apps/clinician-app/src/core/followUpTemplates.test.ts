import { describe, expect, it } from 'vitest';
import { followUpTemplatesFor, nextAtFromDays } from './followUpTemplates';

describe('follow-up templates', () => {
  it('offers disease-specific templates and always keeps the general one', () => {
    const values = followUpTemplatesFor(['hypertension', 't2dm']).map(
      (item) => item.value,
    );
    expect(values[0]).toBe('general');
    expect(values).toContain('hypertension');
    expect(values).toContain('t2dm');
    expect(values).not.toContain('copd');
  });

  it('fills clinically safe assessment and plan text', () => {
    const template = followUpTemplatesFor(['hypertension']).find(
      (item) => item.value === 'hypertension',
    );
    expect(template?.assessment).toContain('家庭血压');
    expect(template?.planChanges).toContain('按医嘱');
    expect(template?.nextDays).toBeGreaterThan(0);
  });

  it('creates a local datetime for the next follow-up', () => {
    const value = nextAtFromDays(14);
    expect(value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(new Date(value).getTime()).toBeGreaterThan(Date.now());
  });
});
