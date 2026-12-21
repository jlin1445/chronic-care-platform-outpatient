export type HealthAbnormal = 'high' | 'low' | null;

export interface HealthReading {
  type: string;
  values?: Record<string, unknown>;
  context?: Record<string, unknown>;
  evaluation?: { status?: string } | null;
}

function num(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Reference-range marker for patient-facing display only.
 * It never replaces clinician targets or the rule engine's alert decision.
 */
export function abnormalReading(reading: HealthReading): HealthAbnormal {
  const status = reading.evaluation?.status;
  if (status === 'emergency' || status === 'above_target') return 'high';

  const values = reading.values ?? {};
  if (reading.type === 'blood_pressure') {
    const systolic = num(values.systolic);
    const diastolic = num(values.diastolic);
    if (systolic === null || diastolic === null) return null;
    if (systolic >= 140 || diastolic >= 90) return 'high';
    if (systolic < 90 || diastolic < 60) return 'low';
    return null;
  }

  if (reading.type === 'glucose') {
    const value = num(values.value);
    if (value === null) return null;
    if (value < 3.9) return 'low';
    const timing = String(reading.context?.glucoseTiming ?? '');
    const high =
      timing === 'fasting' || timing === 'pre_meal'
        ? 6.1
        : timing === 'post_meal_2h'
          ? 7.8
          : timing === 'random'
            ? 11.1
            : timing === 'bedtime'
              ? 10
              : 7.8;
    return value >= high ? 'high' : null;
  }

  if (reading.type === 'weight') {
    const bmi = num(values.bmi);
    if (bmi === null) return null;
    if (bmi >= 24) return 'high';
    if (bmi < 18.5) return 'low';
    return null;
  }

  if (reading.type === 'spo2') {
    const value = num(values.value);
    return value !== null && value < 95 ? 'low' : null;
  }

  return null;
}

export function abnormalSuffix(direction: HealthAbnormal): string {
  if (direction === 'high') return '偏高';
  if (direction === 'low') return '偏低';
  return '';
}
