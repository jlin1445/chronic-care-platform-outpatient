export type LabStatus = 'normal' | 'high' | 'low' | 'unknown';

export interface LabReference {
  min: number;
  max: number;
  unit: string;
  precision?: number;
  note?: string;
}

/**
 * Adult general reference intervals. They are shown only as a convenience;
 * the laboratory report remains the source of truth because intervals differ
 * by assay, sex, age and clinical context.
 */
export const LAB_REFERENCES = {
  totalCholesterol: {
    min: 3.1,
    max: 5.2,
    unit: 'mmol/L',
    precision: 1,
    note: '成人一般参考；以报告单为准',
  },
  triglycerides: {
    min: 0.4,
    max: 1.7,
    unit: 'mmol/L',
    precision: 1,
    note: '空腹；以报告单为准',
  },
  ldl: {
    min: 1.0,
    max: 3.4,
    unit: 'mmol/L',
    precision: 1,
    note: '目标因心血管风险分层不同',
  },
  hdl: {
    min: 1.0,
    max: 2.5,
    unit: 'mmol/L',
    precision: 1,
    note: '高 HDL 通常不是风险；低于参考需关注',
  },
  uricAcid: {
    min: 180,
    max: 420,
    unit: 'μmol/L',
    precision: 0,
    note: '性别/实验室不同；痛风目标更低',
  },
  hba1c: {
    min: 4.0,
    max: 5.6,
    unit: '%',
    precision: 1,
    note: '5.7–6.4% 提示糖尿病前期；≥6.5% 需医生评估',
  },
  cPeptide: {
    min: 0.8,
    max: 3.0,
    unit: 'ng/mL',
    precision: 1,
    note: '空腹；不同实验室/方法参考值不同',
  },
} satisfies Record<string, LabReference>;

export type LabReferenceKey = keyof typeof LAB_REFERENCES;

export function labStatus(
  value: string | number | null | undefined,
  reference: LabReference,
): LabStatus {
  if (value === null || value === undefined || String(value).trim() === '') {
    return 'unknown';
  }
  const number = Number(value);
  if (!Number.isFinite(number)) return 'unknown';
  if (number < reference.min) return 'low';
  if (number > reference.max) return 'high';
  return 'normal';
}

export function labStatusLabel(status: LabStatus): string {
  if (status === 'high') return '↑ 高于参考';
  if (status === 'low') return '↓ 低于参考';
  if (status === 'normal') return '在参考范围内';
  return '';
}

export function referenceText(reference: LabReference): string {
  const format = (value: number) =>
    reference.precision === undefined
      ? String(value)
      : value.toFixed(reference.precision);
  return `${format(reference.min)}–${format(reference.max)} ${reference.unit}`;
}

const SEX_OVERRIDES: Partial<
  Record<LabReferenceKey, { male?: Partial<LabReference>; female?: Partial<LabReference> }>
> = {
  hdl: {
    male: { min: 1.0, max: 2.5 },
    female: { min: 1.3, max: 2.5 },
  },
  uricAcid: {
    male: { min: 208, max: 428 },
    female: { min: 155, max: 357 },
  },
};

/**
 * Returns the general reference interval, with sex-specific overrides where
 * the laboratory report commonly differs. Age-specific targets (for example
 * HbA1c goals in older adults) are clinical targets, not reference intervals,
 * so they are intentionally not encoded here.
 */
export function labReference(
  key: LabReferenceKey,
  sex?: string | null,
): LabReference & { sexAdjusted?: boolean } {
  const base = LAB_REFERENCES[key];
  const normalized = String(sex ?? '').toLowerCase();
  const override =
    normalized === 'male' || normalized === 'female'
      ? SEX_OVERRIDES[key]?.[normalized]
      : undefined;
  if (!override) return base;
  return {
    ...base,
    ...override,
    sexAdjusted: true,
    note: `${base.note ?? ''}${base.note ? '；' : ''}已按${normalized === 'male' ? '男性' : '女性'}参考范围调整`,
  };
}
