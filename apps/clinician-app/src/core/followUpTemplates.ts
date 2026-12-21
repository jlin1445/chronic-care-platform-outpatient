export interface FollowUpTemplate {
  value: string;
  label: string;
  assessment: string;
  planChanges: string;
  nextDays: number;
}

const TEMPLATES: FollowUpTemplate[] = [
  {
    value: 'general',
    label: '通用随访',
    assessment:
      '随访：了解患者近期一般情况、症状变化、用药依从性和生活方式执行情况；核对最近记录与患者主诉。',
    planChanges:
      '维持现有管理计划；根据本次评估更新监测频率、健康教育重点和下次随访时间。',
    nextDays: 30,
  },
  {
    value: 'hypertension',
    label: '高血压随访',
    assessment:
      '随访：家庭血压测量频率与记录；有无头晕、头痛、胸闷、视物模糊；降压药服用依从性及不良反应；盐摄入、体重和运动情况。',
    planChanges:
      '继续家庭血压监测，记录早晚血压；低盐饮食、规律运动、按医嘱服药；如家庭血压持续≥140/90 mmHg 或出现不适，及时复诊。',
    nextDays: 14,
  },
  {
    value: 't2dm',
    label: '糖尿病随访',
    assessment:
      '随访：空腹/餐后血糖监测；有无低血糖及处理情况；饮食、运动、体重；降糖药/胰岛素使用与注射技术；足部护理。',
    planChanges:
      '继续按计划监测血糖，记录低血糖事件；保持规律饮食和运动；按医嘱用药，不自行停药或调整剂量；按计划复查 HbA1c 和并发症筛查。',
    nextDays: 30,
  },
  {
    value: 'ckd',
    label: 'CKD 随访',
    assessment:
      '随访：血压、体重、水肿、尿量；有无乏力、恶心、皮肤瘙痒；eGFR、尿蛋白/钾复查情况；是否存在 NSAIDs、中草药等肾毒性暴露。',
    planChanges:
      '继续低盐、按医嘱蛋白摄入；避免自行使用止痛药、中草药和补钾制剂；按计划复查肾功能、尿蛋白和血钾；用药调整由医师评估。',
    nextDays: 30,
  },
  {
    value: 'copd',
    label: 'COPD 随访',
    assessment:
      '随访：呼吸困难、咳嗽咳痰、急性加重次数；吸入装置使用是否正确；吸烟情况；疫苗、肺康复和家庭氧疗执行情况。',
    planChanges:
      '继续按医嘱使用吸入药物，复核吸入技术；戒烟、避免烟雾暴露；按计划进行肺康复；出现呼吸困难明显加重、SpO₂下降或痰量增多时及时就医。',
    nextDays: 30,
  },
];

export function followUpTemplatesFor(diseases: string[] = []): FollowUpTemplate[] {
  const selected: FollowUpTemplate[] = [];
  if (diseases.includes('hypertension')) selected.push(TEMPLATES[1]);
  if (diseases.includes('t2dm')) selected.push(TEMPLATES[2]);
  if (diseases.includes('chronic-kidney-disease')) selected.push(TEMPLATES[3]);
  if (diseases.includes('copd')) selected.push(TEMPLATES[4]);
  return [TEMPLATES[0], ...selected];
}

export function nextAtFromDays(days: number): string {
  const date = new Date(Date.now() + days * 86_400_000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
