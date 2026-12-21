import { Injectable } from '@nestjs/common';
import {
  Evaluation,
  Measurement,
  Patient,
  PatientTarget,
} from '../store/store.types';

const CRITICAL_SYMPTOMS = new Set([
  'chest_pain',
  'dyspnea',
  'neuro_deficit',
  'visual_change',
  'confusion',
]);

@Injectable()
export class RuleEngineService {
  evaluate(
    patient: Patient,
    measurement: Measurement,
    targets?: PatientTarget,
  ): Evaluation {
    if (measurement.type === 'blood_pressure') {
      return this.evaluateBloodPressure(measurement);
    }
    if (measurement.type === 'glucose') {
      return this.evaluateGlucose(measurement);
    }
    if (measurement.type === 'spo2') {
      return this.evaluateSpo2(measurement);
    }
    if (measurement.type === 'weight') {
      return {
        status: 'unknown',
        message: '体重已记录。医护会结合趋势判断，不需要立即处理。',
        nextAction: 'none',
      };
    }
    if (measurement.type === 'other') {
      return this.evaluateOther(patient, measurement, targets);
    }
    return {
      status: 'unknown',
      message: '记录已收到。',
      nextAction: 'none',
    };
  }

  private evaluateOther(
    patient: Patient,
    measurement: Measurement,
    targets?: PatientTarget,
  ): Evaluation {
    const values = measurement.values;
    const diseases = patient.diseases.map((item) => item.toUpperCase());
    const hasAscvd = [
      'CHD',
      'STROKE',
      'PAD',
      'ASCVD',
      'CVD',
      'CORONARY_HEART_DISEASE',
      'PERIPHERAL_ARTERY_DISEASE',
    ].some((code) => diseases.includes(code));
    const hasHighRisk =
      hasAscvd ||
      ['T2DM', 'TYPE_2_DIABETES', 'CKD', 'CHRONIC_KIDNEY_DISEASE'].some(
        (code) => diseases.includes(code),
      );
    const hasGout = ['GOUT', 'HYPERURICEMIA', 'GOUT_HISTORY'].some((code) =>
      diseases.includes(code),
    );
    const number = (key: string): number | undefined => {
      const value = Number(values[key]);
      return Number.isFinite(value) ? value : undefined;
    };
    const symptoms = Array.isArray(values.symptoms)
      ? values.symptoms.map(String)
      : [];
    const criticalSymptoms = [
      '胸痛',
      '呼吸困难',
      '意识改变',
      '言语不清',
    ].filter((item) => symptoms.includes(item));
    if (criticalSymptoms.length) {
      return {
        status: 'above_target',
        message:
          '记录到需要尽快评估的症状。如正在胸痛、呼吸困难、意识改变或言语不清，请立即拨打 120；不要等待 App 回复或自行加药。',
        nextAction: 'contact_clinician',
        ruleId: 'OTHER-SYMPTOM-001',
        ruleVersion: '1.0.0',
        severity: 'S1',
      };
    }
    const hba1c = number('hba1c');
    if (hba1c !== undefined && hba1c >= 9) {
      return {
        status: 'above_target',
        message:
          `糖化血红蛋白 ${hba1c}% 明显升高，建议尽快联系医护复核血糖控制及用药方案；不要自行调整药物。`,
        nextAction: 'contact_clinician',
        ruleId: 'OTHER-A1C-002',
        ruleVersion: '1.0.0',
        severity: 'S1',
      };
    }
    if (hba1c !== undefined && hba1c >= 6.5) {
      return {
        status: 'above_target',
        message:
          `糖化血红蛋白 ${hba1c}% 高于一般参考范围，建议联系医护评估是否存在糖尿病或血糖控制不佳；不要自行调整药物。`,
        nextAction: 'contact_clinician',
        ruleId: 'OTHER-A1C-001',
        ruleVersion: '1.0.0',
        severity: 'S2',
      };
    }
    if (hba1c !== undefined && hba1c >= 5.7) {
      return {
        status: 'above_target',
        message:
          `糖化血红蛋白 ${hba1c}% 处于需要医生评估的区间（5.7%–6.4% 提示糖尿病前期），建议结合空腹血糖/OGTT 由医护复核。`,
        nextAction: 'contact_clinician',
        ruleId: 'OTHER-A1C-PRE-001',
        ruleVersion: '1.0.0',
        severity: 'S2',
      };
    }
    if (hba1c !== undefined && hba1c < 4) {
      return {
        status: 'above_target',
        message:
          `糖化血红蛋白 ${hba1c}% 低于一般参考范围，可能与贫血、失血或其他因素有关，建议联系医护复核。`,
        nextAction: 'contact_clinician',
        ruleId: 'OTHER-A1C-LOW-001',
        ruleVersion: '1.0.0',
        severity: 'S2',
      };
    }
    const cPeptide = number('cPeptide');
    if (cPeptide !== undefined && cPeptide > 3) {
      return {
        status: 'above_target',
        message:
          `C 肽 ${cPeptide} ng/mL 高于空腹一般参考范围，可能与胰岛素抵抗、肾功能或其他因素有关，建议医护结合血糖、胰岛素和肾功能复核。`,
        nextAction: 'contact_clinician',
        ruleId: 'OTHER-CP-001',
        ruleVersion: '1.0.0',
        severity: 'S2',
      };
    }
    if (cPeptide !== undefined && cPeptide < 0.8) {
      return {
        status: 'above_target',
        message:
          `C 肽 ${cPeptide} ng/mL 低于空腹一般参考范围，需结合糖尿病类型、血糖和肾功能由医护评估，不要自行调整药物。`,
        nextAction: 'contact_clinician',
        ruleId: 'OTHER-CP-002',
        ruleVersion: '1.0.0',
        severity: 'S2',
      };
    }
    const triglycerides = number('triglycerides');
    if (triglycerides !== undefined && triglycerides >= 5.6) {
      return {
        status: 'above_target',
        message:
          '甘油三酯明显升高（≥5.6 mmol/L），存在胰腺炎等风险，请尽快联系医护复核并安排复测。',
        nextAction: 'contact_clinician',
        ruleId: 'OTHER-TG-001',
        ruleVersion: '1.0.0',
        severity: 'S1',
      };
    }
    const ldl = number('ldl');
    const ldlThreshold = targets?.ldlTarget ?? (hasAscvd ? 2.6 : hasHighRisk ? 3.6 : 4.9);
    if (ldl !== undefined && ldl >= ldlThreshold) {
      return {
        status: 'above_target',
        message:
          `低密度脂蛋白胆固醇 ${ldl} mmol/L，已超过您的管理目标（<${ldlThreshold} mmol/L）。` +
          (hasAscvd
            ? '您有动脉粥样硬化性心血管病史，属于极高危，请尽快联系医护评估。'
            : hasHighRisk
              ? '糖尿病或慢性肾病属于高风险，请尽快联系医护评估。'
              : '建议尽快联系医护评估心血管风险。'),
        nextAction: 'contact_clinician',
        ruleId: 'OTHER-LDL-001',
        ruleVersion: '1.1.0',
        severity: 'S2',
      };
    }
    const uricAcid = number('uricAcid');
    const uricThreshold = targets?.uricAcidTarget ?? (hasGout ? 420 : 540);
    if (uricAcid !== undefined && uricAcid >= uricThreshold) {
      return {
        status: 'above_target',
        message:
          `血尿酸 ${uricAcid} μmol/L，已超过您的管理目标（<${uricThreshold} μmol/L）。` +
          (hasGout
            ? '您有痛风/高尿酸血症史，请尽快联系医护评估。'
            : '建议联系医护评估痛风及肾脏风险。'),
        nextAction: 'contact_clinician',
        ruleId: 'OTHER-UA-001',
        ruleVersion: '1.1.0',
        severity: 'S2',
      };
    }
    const totalCholesterol = number('totalCholesterol');
    if (totalCholesterol !== undefined && totalCholesterol >= 7.2) {
      return {
        status: 'above_target',
        message:
          '总胆固醇明显升高（≥7.2 mmol/L），建议尽快联系医护复核血脂。',
        nextAction: 'contact_clinician',
        ruleId: 'OTHER-TC-001',
        ruleVersion: '1.0.0',
        severity: 'S2',
      };
    }
    return {
      status: 'unknown',
      message: '其他健康记录已收到，医护会结合病史和趋势判断。',
      nextAction: 'none',
    };
  }

  private evaluateBloodPressure(measurement: Measurement): Evaluation {
    const systolic = Number(measurement.values.systolic);
    const diastolic = Number(measurement.values.diastolic);
    const symptoms = this.symptoms(measurement);
    const severe = systolic >= 180 || diastolic >= 110;

    if (severe && symptoms.some((s) => CRITICAL_SYMPTOMS.has(s))) {
      return {
        status: 'emergency',
        message:
          '您的血压很高，并伴有需要紧急处理的症状。请立即拨打 120，不要等待 App 回复，不要自行加药或含服降压药。',
        nextAction: 'emergency_120',
        ruleId: 'HTN-BP-001',
        ruleVersion: '1.0.0',
        severity: 'S0',
        target: { systolic: 130, diastolic: 80 },
      };
    }

    if (severe) {
      return {
        status: 'above_target',
        message:
          '本次血压较高（≥180/110）。请先静坐 5 分钟复测；如果仍高，请今天联系医护；如出现胸痛、呼吸困难、言语不清，请立即拨打 120。',
        nextAction: 'recheck',
        ruleId: 'HTN-BP-002',
        ruleVersion: '1.0.0',
        severity: 'S1',
        target: { systolic: 130, diastolic: 80 },
      };
    }

    if (systolic >= 140 || diastolic >= 90) {
      const medicationState = String(
        measurement.context?.bpMedicationState ?? 'unknown',
      );
      const medicationNote =
        medicationState === 'before'
          ? '这是服药前血压，请按医嘱服药后复测；不要自行加药。'
          : medicationState === 'after'
            ? '这是服药后血压，请记录距服药时间；若持续偏高，请联系医护评估。'
            : '本次未记录服药状态，建议补录后再判断。';
      return {
        status: 'above_target',
        message: `本次血压高于目标值。请休息 5 分钟后复测。${medicationNote}`,
        nextAction: 'contact_clinician',
        target: { systolic: 130, diastolic: 80 },
      };
    }

    return {
      status: 'within_target',
      message: '本次血压在目标范围内。请继续按计划监测和服药。',
      nextAction: 'none',
      target: { systolic: 130, diastolic: 80 },
    };
  }

  private evaluateGlucose(measurement: Measurement): Evaluation {
    const raw = Number(measurement.values.value);
    const unit = String(measurement.values.unit ?? 'mmol/L');
    const value = unit === 'mg/dL' ? raw / 18 : raw;
    const symptoms = this.symptoms(measurement);
    const conscious = measurement.context?.conscious !== false;

    if (value < 3.0 || !conscious) {
      return {
        status: 'emergency',
        message:
          '这可能是一次严重低血糖。请立即拨打 120。若患者意识不清、抽搐或无法吞咽，请不要强行喂食或灌水；让患者侧卧，等待急救人员。',
        nextAction: 'emergency_120',
        ruleId: 'DM-GLU-002',
        ruleVersion: '1.0.0',
        severity: 'S0',
      };
    }

    if (value < 3.9) {
      return {
        status: 'above_target',
        message:
          '您的血糖低于 3.9 mmol/L。请立即吃 15 克快速吸收的糖，15 分钟后复测；若仍低，再吃 15 克；若意识模糊或无法吞咽，请立即拨打 120。',
        nextAction: 'contact_clinician',
        ruleId: 'DM-GLU-001',
        ruleVersion: '1.0.0',
        severity: 'S1',
      };
    }

    if (value > 16.7 && symptoms.some((s) => ['nausea', 'vomiting', 'abdominal_pain', 'confusion'].includes(s))) {
      return {
        status: 'emergency',
        message:
          '您的血糖很高并伴有需要警惕的症状。请立即就医/拨打 120，不要等待 App 回复，不要自行追加胰岛素或降糖药。',
        nextAction: 'emergency_120',
        ruleId: 'DM-GLU-003',
        ruleVersion: '1.0.0',
        severity: 'S0',
      };
    }

    const timing = String(measurement.context?.glucoseTiming ?? 'unknown');
    const threshold =
      timing === 'fasting'
        ? 7.0
        : ['post_meal_2h', 'random', 'ogtt_2h'].includes(timing)
          ? 11.1
          : 10;
    const timingNote =
      timing === 'unknown'
        ? '本次未记录测量时点，结果仅作参考，建议补录空腹/餐后信息。'
        : '';
    return {
      status: value > threshold ? 'above_target' : 'within_target',
      message:
        value > threshold
          ? `本次血糖偏高（按${this.glucoseTimingLabel(timing)}标准）。请按计划复测并记录饮食/用药；如果持续偏高，请联系医护。${timingNote}`
          : `本次血糖已记录（${this.glucoseTimingLabel(timing)}）。请继续按计划监测。${timingNote}`,
      nextAction: value > threshold ? 'contact_clinician' : 'none',
    };
  }

  private evaluateSpo2(measurement: Measurement): Evaluation {
    const spo2 = Number(measurement.values.spo2);
    if (spo2 < 88) {
      return {
        status: 'emergency',
        message:
          '您的血氧很低，需要紧急处理。请立即拨打 120，不要等待 App 回复；不要自行调高氧流量。',
        nextAction: 'emergency_120',
        ruleId: 'COPD-SPO2-001',
        ruleVersion: '1.0.0',
        severity: 'S0',
      };
    }
    return {
      status: spo2 >= 95 ? 'within_target' : 'above_target',
      message:
        spo2 >= 95
          ? '本次血氧在常见范围内。'
          : '本次血氧偏低，请休息后复测；如持续低于 90% 或气促加重，请联系医护。',
      nextAction: spo2 >= 95 ? 'none' : 'contact_clinician',
    };
  }

  private glucoseTimingLabel(timing: string): string {
    return {
      fasting: '空腹',
      pre_meal: '餐前',
      post_meal_2h: '餐后 2 小时',
      random: '随机',
      bedtime: '睡前',
      nocturnal: '夜间',
      ogtt_2h: 'OGTT 2 小时',
      unknown: '未记录时点',
    }[timing] ?? '未记录时点';
  }

  private symptoms(measurement: Measurement): string[] {
    const value = measurement.context?.symptoms;
    return Array.isArray(value) ? value.map(String) : [];
  }
}
