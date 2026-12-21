export function formatDateTime(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function diseaseLabel(code: string): string {
  const labels: Record<string, string> = {
    HTN: '高血压',
    T2DM: '2 型糖尿病',
    CKD: '慢性肾脏病',
    hypertension: '高血压',
    type_2_diabetes: '2 型糖尿病',
    chronic_kidney_disease: '慢性肾脏病',
    dyslipidemia: '血脂异常',
    copd: '慢性阻塞性肺疾病',
    coronary_heart_disease: '冠心病',
    stroke: '脑卒中',
    heart_failure: '心力衰竭',
    atrial_fibrillation: '心房颤动',
    hyperuricemia: '高尿酸血症 / 痛风',
    osteoporosis: '骨质疏松症',
    fatty_liver: '脂肪性肝病',
    asthma: '支气管哮喘',
    thyroid_disease: '甲状腺疾病',
    cognitive_impairment: '认知障碍',
    depression: '抑郁障碍',
    rheumatoid_arthritis: '类风湿关节炎',
    obesity: '肥胖症',
    sleep_apnea: '睡眠呼吸暂停',
    peripheral_artery_disease: '外周动脉疾病',
  };
  return labels[code] ?? code;
}

export function measurementLabel(type: string): string {
  const labels: Record<string, string> = {
    blood_pressure: '血压',
    glucose: '血糖',
    weight: '体重',
    spo2: '血氧',
    symptom: '症状',
    other: '其他',
  };
  return labels[type] ?? type;
}

export function measurementValue(type: string, values: Record<string, unknown>): string {
  if (type === 'blood_pressure') {
    return `${values.systolic ?? '—'}/${values.diastolic ?? '—'} mmHg`;
  }
  if (type === 'glucose') return `${values.value ?? '—'} mmol/L`;
  if (type === 'weight') return `${values.weightKg ?? '—'} kg`;
  if (type === 'spo2') return `${values.spo2 ?? '—'} %`;
  if (type === 'other') return otherMeasurementSummary(values);
  return '—';
}

export function otherMeasurementSummary(
  values: Record<string, unknown>,
): string {
  const parts: string[] = [];
  const lipid = [
    ['TC', values.totalCholesterol],
    ['TG', values.triglycerides],
    ['LDL-C', values.ldl],
    ['HDL-C', values.hdl],
  ].filter(([, value]) => value !== undefined && value !== null);
  if (lipid.length) {
    parts.push(
      `${lipid.map(([label, value]) => `${label} ${value}`).join(' / ')} mmol/L`,
    );
  }
  if (values.uricAcid !== undefined && values.uricAcid !== null) {
    parts.push(`UA ${values.uricAcid} μmol/L`);
  }
  const symptoms = Array.isArray(values.symptoms)
    ? values.symptoms.map(String)
    : [];
  if (symptoms.length) parts.push(`症状：${symptoms.join('、')}`);
  if (
    typeof values.otherSymptom === 'string' &&
    values.otherSymptom.trim()
  ) {
    parts.push(`其他：${values.otherSymptom.trim()}`);
  }
  return parts.join('；') || '已记录';
}

const GLUCOSE_TIMING_LABELS: Record<string, string> = {
  fasting: '空腹',
  pre_meal: '餐前',
  post_meal_2h: '餐后 2 小时',
  random: '随机',
  bedtime: '睡前',
  nocturnal: '夜间',
  ogtt_2h: 'OGTT 2 小时',
  unknown: '时点未记录',
};

const BP_MEDICATION_LABELS: Record<string, string> = {
  before: '服药前',
  after: '服药后',
  not_taken: '未服药',
  unknown: '服药状态未记录',
};

const BP_SETTING_LABELS: Record<string, string> = {
  home: '家庭',
  clinic: '诊室',
  community: '社区',
  ambulatory: '动态',
  unknown: '场景未记录',
};

const BP_POSITION_LABELS: Record<string, string> = {
  sitting: '坐位',
  standing: '站立位',
  lying: '卧位',
  unknown: '体位未记录',
};

const BP_ARM_LABELS: Record<string, string> = {
  left: '左臂',
  right: '右臂',
  both: '双上肢',
  unknown: '手臂未记录',
};

const DOSE_INTERVAL_LABELS: Record<string, string> = {
  lt_2h: '服药后 <2 小时',
  '2_6h': '服药后 2–6 小时',
  gt_6h: '服药后 >6 小时',
  unknown: '服药时间未记录',
};

export function measurementContext(
  type: string,
  context: Record<string, unknown> | undefined,
): string {
  if (!context) return '信息不完整';
  const parts: string[] = [];
  if (type === 'glucose') {
    parts.push(GLUCOSE_TIMING_LABELS[String(context.glucoseTiming)] ?? '时点未记录');
    if (context.mealStartedAt) parts.push(`进餐 ${formatDateTime(String(context.mealStartedAt))}`);
    const medication = String(context.medicationTaken ?? 'unknown');
    parts.push(
      medication === 'yes'
        ? '已用降糖药/胰岛素'
        : medication === 'no'
          ? '未用降糖药'
          : '用药未记录',
    );
  } else if (type === 'blood_pressure') {
    if (Number(context.readingCount) > 1) {
      parts.push(`${Number(context.readingCount)} 次平均`);
    }
    parts.push(BP_MEDICATION_LABELS[String(context.bpMedicationState)] ?? '服药状态未记录');
    if (context.doseInterval) {
      parts.push(DOSE_INTERVAL_LABELS[String(context.doseInterval)] ?? '');
    }
    parts.push(BP_SETTING_LABELS[String(context.bpSetting)] ?? '场景未记录');
    parts.push(BP_POSITION_LABELS[String(context.bpPosition)] ?? '体位未记录');
    parts.push(BP_ARM_LABELS[String(context.bpArm)] ?? '手臂未记录');
  }
  const text = parts.filter(Boolean).join(' · ');
  return context.contextIncomplete ? `${text} · 信息不完整` : text;
}

export function followUpTypeLabel(type: string): string {
  const labels: Record<string, string> = {
    phone: '电话',
    video: '视频',
    clinic: '门诊',
    home: '家庭',
    message: '消息',
  };
  return labels[type] ?? type;
}

export function followUpOutcomeLabel(outcome?: string): string {
  const labels: Record<string, string> = {
    completed: '已完成',
    declined: '患者拒绝',
    unable_to_contact: '无法联系',
  };
  return outcome ? labels[outcome] ?? outcome : '—';
}

const DISPOSITION_LABELS: Record<string, string> = {
  resolved: '已解决',
  referred: '已转诊',
  patient_declined: '患者拒绝',
  unable_to_contact: '无法联系',
  false_positive: '误报',
};

const FOLLOW_UP_TYPE_LABELS: Record<string, string> = {
  phone: '电话',
  video: '视频',
  clinic: '门诊',
  home: '家庭',
  message: '消息',
};

const FOLLOW_UP_OUTCOME_LABELS: Record<string, string> = {
  completed: '已完成',
  declined: '患者拒绝',
  unable_to_contact: '无法联系',
};

export function dispositionLabel(value?: string): string {
  if (!value) return '—';
  return DISPOSITION_LABELS[value] ?? value;
}

export function alertEventText(event: {
  action: string;
  note?: string;
}): { title: string; detail: string } {
  if (event.action === 'escalated') {
    return { title: '已升级', detail: event.note ?? 'S0 升级策略启动' };
  }
  if (
    event.action === 'follow_up_escalated' ||
    event.action === 'follow_up_overdue'
  ) {
    try {
      const note = JSON.parse(event.note ?? '{}') as {
        assignedToName?: string;
        onCallName?: string;
        dueAt?: string;
      };
      return {
        title:
          event.action === 'follow_up_escalated'
            ? 'S2 逾期自动升级'
            : 'S2 随访逾期',
        detail: `${note.assignedToName ?? note.onCallName ?? '值班医生'} · SLA ${
          note.dueAt ? formatDateTime(note.dueAt) : '已到期'
        }`,
      };
    } catch {
      return { title: 'S2 随访逾期', detail: '已记录升级事件' };
    }
  }
  if (event.action === 'follow_up_completed') {
    try {
      const note = JSON.parse(event.note ?? '{}') as {
        type?: string;
        outcome?: string;
      };
      return {
        title: '随访已完成',
        detail: `${
          FOLLOW_UP_TYPE_LABELS[note.type ?? ''] ?? note.type ?? '随访'
        } · ${
          FOLLOW_UP_OUTCOME_LABELS[note.outcome ?? ''] ??
          note.outcome ??
          '已完成'
        }`,
      };
    } catch {
      return { title: '随访已完成', detail: '已记录随访结果' };
    }
  }
  if (event.action.startsWith('notify_')) {
    try {
      const note = JSON.parse(event.note ?? '{}') as {
        channel?: string;
        targetName?: string;
        target?: string;
        status?: string;
        attempts?: number;
        simulated?: boolean;
        providerRequestId?: string;
        error?: string;
      };
      const status =
        event.action === 'notify_sent'
          ? '通知已发送'
          : event.action === 'notify_simulated'
            ? '模拟发送（未送达）'
            : event.action === 'notify_failed'
              ? '通知失败'
              : '通知排队';
      // Old console-adapter events predate the flag; treat them as demo until
      // a webhook event explicitly records simulated=false.
      const simulated = note.simulated !== false;
      return {
        title:
          event.action === 'notify_simulated'
            ? '模拟发送（未送达）'
            : simulated && status === '通知已发送'
              ? '通知已记录'
              : status,
        detail: `${note.channel ?? '—'} → ${note.targetName ?? note.target ?? '—'}${
          note.attempts ? ` · 第 ${note.attempts} 次` : ''
        }${simulated ? ' · 模拟通道，未实际送达' : ''}${
          note.providerRequestId
            ? ` · 供应商 ${note.providerRequestId}`
            : ''
        }${note.error ? ` · ${note.error}` : ''}`,
      };
    } catch {
      return { title: '通知事件', detail: event.note ?? '—' };
    }
  }
  return { title: event.action, detail: event.note ?? '—' };
}

export function triggerSummary(trigger: Record<string, unknown>): string {
  const values = (trigger.values ?? {}) as Record<string, unknown>;
  const context = (trigger.context ?? {}) as Record<string, unknown>;
  const symptoms = Array.isArray(context.symptoms)
    ? context.symptoms.map(String)
    : [];
  const symptomLabels: Record<string, string> = {
    chest_pain: '胸痛',
    dyspnea: '呼吸困难',
    neuro_deficit: '神经功能缺损',
    visual_change: '视物模糊',
    confusion: '意识改变',
  };

  const parts: string[] = [];
  if (values.systolic) parts.push(`${values.systolic}/${values.diastolic} mmHg`);
  if (values.weightKg) parts.push(`体重 ${values.weightKg} kg`);
  if (values.value) parts.push(`${values.value} mmol/L`);
  if (values.spo2) parts.push(`SpO2 ${values.spo2}%`);
  if (symptoms.length) {
    parts.push(symptoms.map((item) => symptomLabels[item] ?? item).join('、'));
  }
  return parts.length ? parts.join(' · ') : '—';
}
