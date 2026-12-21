import { describe, expect, it } from 'vitest';
import type { Alert } from '../api/types';
import { severityLabel, slaText, sortAlerts } from './severity';

function alert(id: string, severity: Alert['severity'], createdAt: string): Alert {
  return {
    id,
    patientId: 'pat-001',
    severity,
    ruleId: 'HTN-BP-001',
    ruleVersion: '1.0.0',
    status: 'open',
    message: 'test',
    trigger: {},
    slaDueAt: '2026-10-31T12:00:00.000Z',
    createdAt,
  };
}

describe('severity', () => {
  it('sorts S0 before S1 and older first within level', () => {
    const sorted = sortAlerts([
      alert('s1-new', 'S1', '2026-10-31T10:00:00.000Z'),
      alert('s0-new', 'S0', '2026-10-31T11:00:00.000Z'),
      alert('s0-old', 'S0', '2026-10-31T09:00:00.000Z'),
    ]);
    expect(sorted.map((item) => item.id)).toEqual(['s0-old', 's0-new', 's1-new']);
  });

  it('labels severity', () => {
    expect(severityLabel('S0')).toContain('急症');
    expect(severityLabel('S1')).toContain('当日');
  });

  it('shows overdue SLA', () => {
    expect(slaText('2026-10-31T11:00:00.000Z', Date.parse('2026-10-31T12:00:00.000Z'))).toBe(
      '已超时',
    );
  });

  it('shows minutes and hours remaining', () => {
    expect(slaText('2026-10-31T12:10:00.000Z', Date.parse('2026-10-31T12:00:00.000Z'))).toBe(
      '10 分钟后到期',
    );
    expect(slaText('2026-10-31T14:00:00.000Z', Date.parse('2026-10-31T12:00:00.000Z'))).toBe(
      '2 小时后到期',
    );
  });
});
