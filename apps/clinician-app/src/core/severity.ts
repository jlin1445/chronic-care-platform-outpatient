import type { Alert, Severity } from '../api/types';

const ORDER: Record<Severity, number> = { S0: 0, S1: 1, S2: 2, S3: 3 };

export function sortAlerts(alerts: Alert[]): Alert[] {
  return [...alerts].sort((a, b) => {
    const bySeverity = (ORDER[a.severity] ?? 9) - (ORDER[b.severity] ?? 9);
    if (bySeverity !== 0) return bySeverity;
    return String(a.createdAt).localeCompare(String(b.createdAt));
  });
}

export function severityLabel(severity: Severity): string {
  if (severity === 'S0') return 'S0 急症';
  if (severity === 'S1') return 'S1 当日';
  if (severity === 'S2') return 'S2 72小时';
  return 'S3 随访';
}

export function slaText(slaDueAt: string, now = Date.now()): string {
  const due = new Date(slaDueAt).getTime();
  if (Number.isNaN(due)) return '—';
  const diff = due - now;
  if (diff <= 0) return '已超时';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes} 分钟后到期`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时后到期`;
  return `${Math.floor(hours / 24)} 天后到期`;
}

export function isOpen(alert: Alert): boolean {
  return alert.status === 'open';
}
