export type BreakGlassRisk = 'high' | 'medium' | 'low';

export interface BreakGlassRiskInput {
  createdAt: string;
  userId: string;
  patientId: string;
  reason: string;
  organizationId?: string;
}

export interface BreakGlassRiskResult {
  risk: BreakGlassRisk;
  flags: string[];
  repeat24h: number;
  samePatient7d: number;
  offHours: boolean;
  crossOrg: boolean;
  shortReason: boolean;
}

export function assessBreakGlass(
  grant: BreakGlassRiskInput,
  allGrants: BreakGlassRiskInput[],
  patient?: { organizationId?: string; residentOrgId?: string },
): BreakGlassRiskResult {
  const createdAt = new Date(grant.createdAt).getTime();
  const repeat24h = allGrants.filter(
    (item) =>
      item.userId === grant.userId &&
      Math.abs(new Date(item.createdAt).getTime() - createdAt) <= 86_400_000,
  ).length;
  const samePatient7d = allGrants.filter(
    (item) =>
      item.userId === grant.userId &&
      item.patientId === grant.patientId &&
      Math.abs(new Date(item.createdAt).getTime() - createdAt) <=
        7 * 86_400_000,
  ).length;
  const hour = Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Shanghai',
      hour: '2-digit',
      hour12: false,
    })
      .formatToParts(new Date(grant.createdAt))
      .find((part) => part.type === 'hour')?.value ?? 0,
  );
  const offHours = hour >= 22 || hour < 7;
  const crossOrg =
    Boolean(grant.organizationId) &&
    grant.organizationId !== patient?.organizationId &&
    grant.organizationId !== patient?.residentOrgId;
  const shortReason = grant.reason.trim().length < 20;
  const flags: string[] = [];
  if (repeat24h >= 3) flags.push('24小时内多次调阅');
  if (repeat24h >= 5) flags.push('高频调阅');
  if (offHours) flags.push('非工作时间');
  if (crossOrg) flags.push('跨机构调阅');
  if (shortReason) flags.push('原因过短');
  if (samePatient7d >= 2) flags.push('同一患者反复调阅');
  const risk: BreakGlassRisk =
    repeat24h >= 5 || (offHours && repeat24h >= 3) || flags.length >= 3
      ? 'high'
      : flags.length
        ? 'medium'
        : 'low';
  return {
    risk,
    flags,
    repeat24h,
    samePatient7d,
    offHours,
    crossOrg,
    shortReason,
  };
}
