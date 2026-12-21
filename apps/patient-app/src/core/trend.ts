export interface TrendRow {
  id?: string;
  at: string;
  value: number;
  secondaryValue?: number;
  values?: Record<string, unknown>;
  context?: Record<string, unknown>;
  flag?: string;
  alert?: {
    id: string;
    severity: string;
    status: string;
    ruleId: string;
    message: string;
  };
}

export interface Bar {
  id?: string;
  at: string;
  label: string;
  value: number | null;
  secondaryValue?: number | null;
  values?: Record<string, unknown>;
  context?: Record<string, unknown>;
  alert?: TrendRow['alert'];
  height: number;
  secondaryHeight?: number | null;
  flag: string;
}

export function average(values: number[]): number | null {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function targetRate(metric: string, values: number[]): number | null {
  if (!values.length) return null;
  if (metric === 'blood_pressure') {
    return values.filter((value) => value < 130).length / values.length;
  }
  if (metric === 'glucose') {
    return values.filter((value) => value >= 3.9 && value <= 10).length / values.length;
  }
  return null;
}

function numericTrendValue(row: TrendRow): number {
  const direct = Number(row.value);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const raw = Number(row.values?.value ?? row.values?.glucoseMmol ?? row.values?.glucose);
  return Number.isFinite(raw) ? raw : direct;
}

export function buildBars(rows: TrendRow[], metric?: string): Bar[] {
  // The mobile chart shows the latest seven readings without horizontal
  // scrolling; the detail list remains available for older records.
  const list = rows.slice(-7);
  const values = list
    .map((row) => numericTrendValue(row))
    .filter((value) => Number.isFinite(value));
  const secondaryValues = list
    .map((row) => Number(row.secondaryValue))
    .filter((value) => Number.isFinite(value));
  if (!values.length) return [];
  const scaleValues = [...values, ...secondaryValues];
  const glucose = metric === 'glucose';
  const min = glucose ? 0 : Math.min(...scaleValues);
  const max = glucose
    ? Math.max(15, ...scaleValues)
    : Math.max(...scaleValues);
  const span = max - min || 1;
  const heightFor = (value: number) =>
    glucose
      ? Math.max(1, Math.round(((value - min) / span) * 100))
      : Math.round(12 + ((value - min) / span) * 88);

  return list.map((row) => {
    const value = numericTrendValue(row);
    const secondaryValue =
      row.secondaryValue !== undefined &&
      Number.isFinite(Number(row.secondaryValue))
        ? Number(row.secondaryValue)
        : null;
    const date = new Date(row.at);
    return {
      id: row.id,
      at: row.at,
      label: Number.isNaN(date.getTime())
        ? ''
        : `${date.getMonth() + 1}/${date.getDate()}`,
      value: Number.isFinite(value) ? value : null,
      secondaryValue,
      values: row.values,
      context: row.context,
      alert: row.alert,
      height: Number.isFinite(value) ? heightFor(value) : 12,
      secondaryHeight:
        secondaryValue !== null ? heightFor(secondaryValue) : null,
      flag: row.flag ?? 'unknown',
    };
  });
}

export function summary(metric: string, rows: TrendRow[]) {
  const values = rows
    .map((row) => numericTrendValue(row))
    .filter((value) => Number.isFinite(value));
  return {
    count: values.length,
    average: average(values),
    targetRate: targetRate(metric, values),
  };
}

/** Stable CSS class for glucose timing, used by the bar chart legend. */
export function glucoseTimingClass(context?: Record<string, unknown>): string {
  const timing = String(context?.glucoseTiming ?? '');
  if (timing === 'fasting') return 'glucose-fasting';
  if (timing === 'post_meal_2h') return 'glucose-postmeal';
  if (timing === 'pre_meal') return 'glucose-premeal';
  if (timing === 'random') return 'glucose-random';
  return '';
}
