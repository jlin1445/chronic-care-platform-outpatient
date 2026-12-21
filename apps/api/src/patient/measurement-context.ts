import { BadRequestException } from '@nestjs/common';

export const GLUCOSE_TIMINGS = [
  'fasting',
  'pre_meal',
  'post_meal_2h',
  'random',
  'bedtime',
  'nocturnal',
  'ogtt_2h',
  'unknown',
] as const;

export const BP_MEDICATION_STATES = [
  'not_taken',
  'before',
  'after',
  'unknown',
] as const;

export const BP_POSITIONS = ['sitting', 'lying', 'unknown'] as const;
export const BP_ARMS = ['left', 'right', 'both', 'unknown'] as const;
export const BP_SETTINGS = ['home', 'clinic', 'community', 'ambulatory', 'unknown'] as const;
export const MEDICATION_TAKEN = ['yes', 'no', 'unknown'] as const;
export const DOSE_INTERVALS = ['lt_2h', '2_6h', 'gt_6h', 'unknown'] as const;

type Context = Record<string, unknown>;

function oneOf(
  value: unknown,
  allowed: readonly string[],
  fallback: string,
  label: string,
): string {
  if (value === undefined || value === null || value === '') return fallback;
  const text = String(value);
  if (!allowed.includes(text)) {
    throw new BadRequestException(`${label}取值不合法`);
  }
  return text;
}

function bpReadings(value: unknown): Array<{
  systolic: number;
  diastolic: number;
  pulse?: number;
}> | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.length < 2 || value.length > 3) {
    throw new BadRequestException('血压读数需为 2-3 次');
  }
  return value.map((item, index) => {
    if (!item || typeof item !== 'object') {
      throw new BadRequestException(`第 ${index + 1} 次血压读数格式不合法`);
    }
    const row = item as Record<string, unknown>;
    const systolic = Number(row.systolic);
    const diastolic = Number(row.diastolic);
    const pulse = row.pulse === undefined ? undefined : Number(row.pulse);
    if (
      !Number.isFinite(systolic) ||
      !Number.isFinite(diastolic) ||
      systolic < 40 ||
      systolic > 300 ||
      diastolic < 20 ||
      diastolic > 200 ||
      systolic <= diastolic
    ) {
      throw new BadRequestException(`第 ${index + 1} 次血压读数不合法`);
    }
    if (pulse !== undefined && (!Number.isFinite(pulse) || pulse < 20 || pulse > 250)) {
      throw new BadRequestException(`第 ${index + 1} 次脉搏不合法`);
    }
    return {
      systolic: Math.round(systolic),
      diastolic: Math.round(diastolic),
      ...(pulse !== undefined ? { pulse: Math.round(pulse) } : {}),
    };
  });
}

function isoOrUndefined(value: unknown, label: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const text = String(value);
  if (Number.isNaN(new Date(text).getTime())) {
    throw new BadRequestException(`${label}格式不合法`);
  }
  return new Date(text).toISOString();
}

/**
 * Normalizes the clinical measurement context.
 *
 * The patient app requires the timing/medication fields, but legacy clients and
 * historical records may omit them. Missing values become `unknown` and set
 * `contextIncomplete`, never a fabricated fasting/before-medication value.
 */
export function normalizeMeasurementContext(
  type: string,
  context: Context | undefined,
  measuredAt: string,
): Context {
  const input: Context = { ...(context ?? {}) };

  if (type === 'glucose') {
    const timing = oneOf(
      input.glucoseTiming,
      GLUCOSE_TIMINGS,
      'unknown',
      '血糖测量时点',
    );
    const medicationTaken = oneOf(
      input.medicationTaken,
      MEDICATION_TAKEN,
      'unknown',
      '降糖药使用情况',
    );
    // The patient app derives the meal start from the measurement time for
    // post-meal readings. Keep explicit values for integrations that know the
    // real meal time, and derive the same way when an older client omits it.
    const explicitMealStartedAt = isoOrUndefined(
      input.mealStartedAt,
      '进餐开始时间',
    );
    const mealStartedAt =
      explicitMealStartedAt ??
      (timing === 'post_meal_2h'
        ? new Date(new Date(measuredAt).getTime() - 2 * 60 * 60_000).toISOString()
        : undefined);
    if (mealStartedAt) {
      const meal = new Date(mealStartedAt).getTime();
      const measured = new Date(measuredAt).getTime();
      if (meal > measured + 5 * 60_000) {
        throw new BadRequestException('进餐开始时间不能晚于测量时间');
      }
      if (measured - meal > 8 * 60 * 60_000) {
        throw new BadRequestException('进餐开始时间距测量时间过长，请核对');
      }
    }
    return {
      ...input,
      glucoseTiming: timing,
      medicationTaken,
      ...(mealStartedAt ? { mealStartedAt } : {}),
      contextIncomplete: timing === 'unknown' || medicationTaken === 'unknown',
    };
  }

  if (type === 'blood_pressure') {
    const bpMedicationState = oneOf(
      input.bpMedicationState,
      BP_MEDICATION_STATES,
      'unknown',
      '血压服药状态',
    );
    const bpSetting = oneOf(input.bpSetting, BP_SETTINGS, 'unknown', '血压测量场景');
    const bpPosition = oneOf(input.bpPosition, BP_POSITIONS, 'unknown', '血压测量体位');
    const bpArm = oneOf(input.bpArm, BP_ARMS, 'unknown', '血压测量手臂');
    const doseInterval = oneOf(
      input.doseInterval,
      DOSE_INTERVALS,
      'unknown',
      '距服药时间',
    );
    const lastDoseAt = isoOrUndefined(input.lastDoseAt, '上次服药时间');
    const readings = bpReadings(input.readings);
    if (readings && readings.length > 1 && input.intervalConfirmed !== true) {
      throw new BadRequestException('多次血压测量需确认已间隔 2 分钟');
    }
    return {
      ...input,
      bpMedicationState,
      bpSetting,
      bpPosition,
      bpArm,
      doseInterval,
      ...(lastDoseAt ? { lastDoseAt } : {}),
      ...(readings
        ? { readings, readingCount: readings.length }
        : {}),
      contextIncomplete:
        bpMedicationState === 'unknown' || bpSetting === 'unknown',
    };
  }

  if (
    type === 'weight' &&
    input.waistCm !== undefined &&
    input.waistCm !== null &&
    input.waistCm !== ''
  ) {
    const waistCm = Number(input.waistCm);
    if (!Number.isFinite(waistCm) || waistCm < 30 || waistCm > 250) {
      throw new BadRequestException('waistCm must be 30-250');
    }
    const raw =
      input.waistContext && typeof input.waistContext === 'object'
        ? (input.waistContext as Record<string, unknown>)
        : undefined;
    const waistContext = raw
      ? {
          fasting: raw.fasting === true,
          endExpiration: raw.endExpiration === true,
          tapeSnug: raw.tapeSnug === true,
          ...(typeof raw.note === 'string' && raw.note.trim()
            ? { note: raw.note.trim().slice(0, 100) }
            : {}),
        }
      : undefined;
    return {
      ...input,
      waistCm: Math.round(waistCm * 10) / 10,
      ...(waistContext ? { waistContext } : {}),
    };
  }

  return input;
}
