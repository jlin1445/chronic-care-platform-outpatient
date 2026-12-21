export const MGDL_PER_MMOL = 18;

export function glucoseToMmol(value: number, unit: 'mmol/L' | 'mg/dL'): number {
  if (!Number.isFinite(value)) return NaN;
  return unit === 'mg/dL' ? value / MGDL_PER_MMOL : value;
}

export function mmolToMgdl(value: number): number {
  return Number.isFinite(value) ? value * MGDL_PER_MMOL : NaN;
}

export function round(value: number, digits = 1): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
