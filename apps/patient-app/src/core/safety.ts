import type { Evaluation, MeasurementType, Severity } from '../api/types';

const CRITICAL_SYMPTOMS = new Set([
  'chest_pain',
  'dyspnea',
  'neuro_deficit',
  'visual_change',
  'confusion',
]);

export interface LocalSafety {
  severity: Severity | null;
  action: 'none' | 'recheck' | 'contact' | 'emergency_120';
  title: string;
  message: string;
  ruleId: string | null;
}

export function hasCriticalSymptom(symptoms: string[]): boolean {
  return symptoms.some((item) => CRITICAL_SYMPTOMS.has(item));
}

export function evaluateLocal(
  type: MeasurementType,
  values: Record<string, unknown>,
  context: {
    symptoms?: string[];
    conscious?: boolean;
    [key: string]: unknown;
  },
): LocalSafety {
  if (type === 'blood_pressure') {
    const systolic = Number(values.systolic);
    const diastolic = Number(values.diastolic);
    const severe = systolic >= 180 || diastolic >= 110;
    const critical = hasCriticalSymptom(context.symptoms ?? []);

    if (severe && critical) {
      return {
        severity: 'S0',
        action: 'emergency_120',
        title: '请立即拨打 120',
        message:
          '您的血压很高，并伴有需要紧急处理的症状。请立即拨打 120，不要等待 App 回复，不要自行加药。',
        ruleId: 'HTN-BP-001',
      };
    }
    if (severe) {
      return {
        severity: 'S1',
        action: 'recheck',
        title: '血压较高，请先复测',
        message:
          '本次血压≥180/110。请静坐 5 分钟复测；如果仍高，请今天联系医护；如出现胸痛、呼吸困难、言语不清，请立即拨打 120。',
        ruleId: 'HTN-BP-002',
      };
    }
  }

  if (type === 'glucose') {
    const value = Number(values.value);
    if (value < 3.0 || context.conscious === false) {
      return {
        severity: 'S0',
        action: 'emergency_120',
        title: '请立即拨打 120',
        message:
          '这可能是一次严重低血糖。请立即拨打 120；若患者意识不清或无法吞咽，不要强行喂食或灌水。',
        ruleId: 'DM-GLU-002',
      };
    }
    if (value < 3.9) {
      return {
        severity: 'S1',
        action: 'contact',
        title: '血糖偏低，请立即处理',
        message:
          '请立即吃 15 克快速吸收的糖，15 分钟后复测；若仍低，再吃 15 克；若意识模糊或无法吞咽，请立即拨打 120。',
        ruleId: 'DM-GLU-001',
      };
    }
  }

  return {
    severity: null,
    action: 'none',
    title: '已记录',
    message: '记录已保存。医护会在工作时间内查看；如出现急症，请直接拨打 120。',
    ruleId: null,
  };
}

export function localToEvaluation(local: LocalSafety): Evaluation {
  return {
    status:
      local.severity === 'S0'
        ? 'emergency'
        : local.severity === 'S1'
          ? 'above_target'
          : 'within_target',
    message: local.message,
    nextAction:
      local.action === 'emergency_120'
        ? 'emergency_120'
        : local.action === 'recheck'
          ? 'recheck'
          : local.action === 'contact'
            ? 'contact_clinician'
            : 'none',
    severity: local.severity ?? undefined,
    ruleId: local.ruleId ?? undefined,
  };
}
