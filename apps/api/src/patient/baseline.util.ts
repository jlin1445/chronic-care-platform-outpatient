import { PatientBaseline } from '../store/store.types';

export function bmiFor(
  heightCm?: number,
  weightKg?: number,
): number | undefined {
  if (!heightCm || !weightKg) return undefined;
  const heightM = heightCm / 100;
  const value = weightKg / (heightM * heightM);
  if (!Number.isFinite(value) || value < 5 || value > 100) return undefined;
  return Math.round(value * 10) / 10;
}

export function bmiCategory(bmi?: number): string {
  if (bmi === undefined) return '未计算';
  if (bmi < 18.5) return '偏低';
  if (bmi < 24) return '正常';
  if (bmi < 28) return '超重';
  return '肥胖';
}

export function weightAdvice(bmi?: number): string {
  if (bmi === undefined) {
    return '请先填写身高和体重，BMI 会自动计算。';
  }
  if (bmi < 18.5) {
    return 'BMI 偏低：注意均衡饮食和蛋白质摄入；如近期体重明显下降，建议咨询医护。';
  }
  if (bmi < 24) {
    return 'BMI 在正常范围：保持规律饮食和每周至少 150 分钟中等强度活动。';
  }
  if (bmi < 28) {
    return 'BMI 超重：建议控制总能量、减少含糖饮料，逐步增加活动；可在 3-6 个月减重 5%-10%，具体以医护计划为准。';
  }
  return 'BMI 肥胖：建议医护评估共病和减重方案；以每周 0.5-1 kg 的节奏逐步减重，不要自行使用减肥药。';
}

export function waistAssessment(
  sex?: string,
  waistCm?: number,
): {
  threshold?: number;
  status: 'normal' | 'central_obesity' | 'unknown';
  label: string;
} {
  const threshold = sex === 'male' ? 90 : sex === 'female' ? 85 : undefined;
  if (!waistCm || !threshold) {
    return {
      threshold,
      status: 'unknown',
      label: '需填写性别和腰围后评估',
    };
  }
  return waistCm >= threshold
    ? {
        threshold,
        status: 'central_obesity',
        label: '中心性肥胖',
      }
    : { threshold, status: 'normal', label: '腰围正常' };
}

export function waistHeightAssessment(
  heightCm?: number,
  waistCm?: number,
): {
  ratio?: number;
  status: 'normal' | 'increased' | 'high' | 'unknown';
  label: string;
  advice: string;
} {
  if (!heightCm || !waistCm) {
    return {
      status: 'unknown',
      label: '需填写身高和腰围后评估',
      advice: '腰高比 = 腰围 ÷ 身高，需同时有身高和腰围。',
    };
  }
  const ratio = Math.round((waistCm / heightCm) * 1000) / 1000;
  if (ratio < 0.5) {
    return {
      ratio,
      status: 'normal',
      label: '腰高比正常',
      advice: '腰高比 <0.5，继续保持健康饮食和规律活动。',
    };
  }
  if (ratio < 0.6) {
    return {
      ratio,
      status: 'increased',
      label: '腰高比风险升高',
      advice: '腰高比 0.5–0.6：建议控制腹型肥胖，增加活动并复测。',
    };
  }
  return {
    ratio,
    status: 'high',
    label: '腰高比高风险',
    advice: '腰高比 ≥0.6：建议医护评估腹型肥胖和代谢风险。',
  };
}

export function withBmi(
  baseline: PatientBaseline,
): PatientBaseline & { bmi?: number; bmiCategory: string; weightAdvice: string } {
  const bmi = bmiFor(baseline.heightCm, baseline.weightKg);
  return {
    ...baseline,
    bmi,
    bmiCategory: bmiCategory(bmi),
    weightAdvice: weightAdvice(bmi),
  };
}
