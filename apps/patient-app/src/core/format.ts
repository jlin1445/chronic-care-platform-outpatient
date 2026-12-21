export function formatDateTime(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatPercent(value: number | null): string {
  return value === null || value === undefined ? '—' : `${Math.round(value * 100)}%`;
}

export function formatNumber(value: number | null, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toFixed(digits);
}

export function diseaseLabel(code: string): string {
  const labels: Record<string, string> = {
    hypertension: '高血压',
    type_2_diabetes: '2 型糖尿病',
    chronic_kidney_disease: '慢性肾脏病',
    dyslipidemia: '血脂异常',
    copd: 'COPD',
    coronary_heart_disease: '冠心病',
    stroke: '脑卒中',
  };
  return labels[code] ?? code;
}

export function symptomLabel(code: string): string {
  const labels: Record<string, string> = {
    chest_pain: '胸痛/胸闷',
    dyspnea: '呼吸困难',
    neuro_deficit: '言语不清/一侧无力',
    visual_change: '视物模糊',
    confusion: '意识改变/意识模糊',
  };
  return labels[code] ?? code;
}
