import { glucoseToMmol, round } from './units';

export interface ValidationResult<T> {
  ok: boolean;
  errors: string[];
  values: T;
}

export function isPhone(value: string): boolean {
  return /^1[3-9][0-9]{9}$/.test(value);
}

export function isIdNumber(value: string): boolean {
  return /^\d{17}[\dXx]$/.test(value) || /^\d{15}$/.test(value);
}

export function isPhoneOrIdNumber(value: string): boolean {
  return isPhone(value) || isIdNumber(value);
}

export function isOtp(value: string): boolean {
  return /^[0-9]{4,8}$/.test(value);
}

export function validateBloodPressure(input: {
  systolic: string;
  diastolic: string;
  pulse?: string;
}): ValidationResult<{ systolic: number; diastolic: number; pulse?: number }> {
  const errors: string[] = [];
  const systolic = Number(input.systolic);
  const diastolic = Number(input.diastolic);
  const pulse = input.pulse ? Number(input.pulse) : NaN;

  if (!Number.isFinite(systolic) || systolic < 40 || systolic > 300) {
    errors.push('收缩压应在 40-300 mmHg 之间');
  }
  if (!Number.isFinite(diastolic) || diastolic < 20 || diastolic > 200) {
    errors.push('舒张压应在 20-200 mmHg 之间');
  }
  if (Number.isFinite(systolic) && Number.isFinite(diastolic) && systolic <= diastolic) {
    errors.push('收缩压应高于舒张压，请检查是否填反');
  }
  if (input.pulse && (!Number.isFinite(pulse) || pulse < 20 || pulse > 250)) {
    errors.push('脉搏应在 20-250 次/分之间');
  }

  return {
    ok: errors.length === 0,
    errors,
    values: {
      systolic,
      diastolic,
      pulse: Number.isFinite(pulse) ? pulse : undefined,
    },
  };
}

export function validateGlucose(input: {
  value: string;
  unit: 'mmol/L' | 'mg/dL';
}): ValidationResult<{
  value: number;
  unit: 'mmol/L';
  originalValue: number;
  originalUnit: 'mmol/L' | 'mg/dL';
}> {
  const errors: string[] = [];
  const raw = Number(input.value);
  const value = glucoseToMmol(raw, input.unit);
  if (!Number.isFinite(value) || value < 0.5 || value > 50) {
    errors.push('血糖应在 0.5-50 mmol/L（约 9-900 mg/dL）之间');
  }
  return {
    ok: errors.length === 0,
    errors,
    values: {
      value: round(value),
      unit: 'mmol/L',
      originalValue: raw,
      originalUnit: input.unit,
    },
  };
}
