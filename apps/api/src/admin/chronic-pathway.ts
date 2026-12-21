/**
 * Guideline-informed chronic-care pathway builder.
 *
 * This is a planning aid, not a diagnosis or prescription. It deliberately
 * emits no drug names or doses. A clinician must confirm and individualise
 * every pathway before it becomes a care plan.
 */
export interface ChronicPathwayInput {
  diseases: string[];
  characteristics?: string[];
  managementCategories?: string[];
  age?: number;
  sex?: string;
}

export const PATHWAY_VERSION = '2026.11.1';

export interface ChronicPathway {
  version: string;
  generatedAt: string;
  riskLevel: 'high' | 'medium' | 'low';
  riskLabel: string;
  summary: string;
  goals: string[];
  monitoring: string[];
  followUp: string;
  team: string[];
  lifestyle: string[];
  education: string[];
  referrals: string[];
  redFlags: string[];
  guidelineRefs: string[];
  diseases: string[];
  disclaimer: string;
}

const DISEASE_LABELS: Record<string, string> = {
  HTN: '高血压',
  T2DM: '2 型糖尿病',
  dyslipidemia: '血脂异常',
  CKD: '慢性肾脏病',
  coronary_heart_disease: '冠心病',
  stroke: '脑卒中',
  copd: '慢性阻塞性肺疾病',
  heart_failure: '心力衰竭',
  atrial_fibrillation: '心房颤动',
  hyperuricemia: '高尿酸血症/痛风',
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

interface DiseaseModule {
  risk: 'high' | 'medium' | 'low';
  goals: string[];
  monitoring: string[];
  lifestyle?: string[];
  education?: string[];
  referrals?: string[];
  redFlags?: string[];
  team?: string[];
  refs: string[];
}

const MODULES: Record<string, DiseaseModule> = {
  HTN: {
    risk: 'medium',
    goals: [
      '血压一般控制在 <140/90 mmHg；可耐受或高危患者可个体化至 <130/80 mmHg，由医师确定。',
    ],
    monitoring: [
      '家庭血压：每周至少 3–7 天，早晚各 1 次，记录并复诊评估。',
      '诊室血压/心率：每次随访。',
    ],
    lifestyle: ['限盐（每日食盐 <5 g）', '规律有氧运动，控制体重', '限制饮酒，戒烟'],
    education: ['正确家庭血压测量', '识别头晕、胸痛、呼吸困难等需就医症状'],
    referrals: ['血压持续 ≥180/110 mmHg 或伴胸痛、呼吸困难、神经症状时立即急诊'],
    redFlags: ['剧烈胸痛', '呼吸困难', '言语不清或一侧肢体无力', '意识改变'],
    refs: ['《中国高血压防治指南（2024 年修订版）》'],
  },
  T2DM: {
    risk: 'medium',
    goals: [
      '糖化血红蛋白一般 <7.0%；老年、低血糖高风险或合并症患者由医师个体化放宽。',
      '空腹血糖一般 4.4–7.0 mmol/L，餐后 2 小时血糖一般 <10.0 mmol/L（个体化）。',
    ],
    monitoring: [
      '糖化血红蛋白：每 3 个月一次，稳定后可每 6 个月。',
      '空腹/餐后血糖或持续葡萄糖监测：按医嘱，建议每周至少 2–3 天。',
      '尿白蛋白/肌酐比、eGFR：至少每年一次。',
      '足部检查：每年至少一次；高危者每次随访。',
    ],
    lifestyle: ['医学营养治疗，控制精制糖和总热量', '每周至少 150 分钟中等强度运动', '减重 5%–10%（超重/肥胖者）'],
    education: ['低血糖识别与处理', '足部护理', '胰岛素/口服药规范使用（由医护指导）'],
    referrals: ['反复低血糖、血糖持续 >16.7 mmol/L、酮症症状或足部溃疡时尽快就医'],
    redFlags: ['意识模糊', '深大呼吸', '持续呕吐', '足部破溃/发黑'],
    team: ['内分泌/糖尿病专科', '营养师', '临床药师'],
    refs: ['《中国 2 型糖尿病防治指南（2020 年版）》', '《中国糖尿病医学营养治疗指南》'],
  },
  dyslipidemia: {
    risk: 'medium',
    goals: [
      'LDL-C 目标按动脉粥样硬化性心血管病危险分层：一般 <2.6 mmol/L，高危 <1.8 mmol/L，极高危 <1.4 mmol/L 且较基线下降 ≥50%，由医师评估。',
    ],
    monitoring: ['血脂四项：启动/调整治疗后 4–12 周复查，稳定后每 3–6 个月。', '肝功能与肌酸激酶：按用药和症状由医师决定。'],
    lifestyle: ['减少饱和脂肪和反式脂肪', '增加膳食纤维和蔬菜', '规律运动，控制体重'],
    education: ['识别他汀相关肌肉症状', '坚持长期随访，不自行停药'],
    refs: ['《中国血脂管理指南（2023 年）》'],
  },
  CKD: {
    risk: 'high',
    goals: [
      '延缓肾功能下降，控制血压、血糖和蛋白尿；具体目标由肾内科医师按分期制定。',
    ],
    monitoring: [
      'eGFR、尿白蛋白/肌酐比：按 CKD 危险分层每 3–12 个月复查。',
      '血压、体重、水肿：每次随访。',
      '电解质、血红蛋白、钙磷：按分期和用药复查。',
    ],
    lifestyle: ['低盐饮食', '避免自行使用非甾体抗炎药和肾毒性药物', '按医嘱控制蛋白质摄入'],
    education: ['避免脱水、感染和肾毒性药物', '记录尿量、体重和水肿变化'],
    referrals: ['eGFR <30、快速下降、难治性高血压、明显蛋白尿或高钾时转诊肾内科'],
    redFlags: ['尿量明显减少', '严重水肿', '胸闷气促', '意识改变'],
    team: ['肾内科', '临床药师', '营养师'],
    refs: ['《中国慢性肾脏病早期评价与管理指南》', 'KDIGO 2024 CKD 指南'],
  },
  coronary_heart_disease: {
    risk: 'high',
    goals: ['控制心绞痛症状，二级预防达标；血压、LDL-C 和血糖目标由心内科个体化确定。'],
    monitoring: ['症状和运动耐量：每次随访。', '血压、心率、血脂、血糖：每 1–3 个月。', '心电图/心脏超声：按心内科安排。'],
    lifestyle: ['戒烟', '心脏康复运动处方', '低盐低脂饮食，控制体重'],
    education: ['硝酸甘油使用和保存（由医师指导）', '识别急性冠脉综合征症状'],
    referrals: ['新发或加重胸痛、静息胸痛、晕厥时立即急诊'],
    redFlags: ['持续胸痛 >15 分钟', '大汗伴恶心', '晕厥', '明显呼吸困难'],
    team: ['心内科', '心脏康复', '临床药师'],
    refs: ['《稳定性冠心病诊断与治疗指南》', '《中国血脂管理指南（2023 年）》'],
  },
  stroke: {
    risk: 'high',
    goals: ['二级预防达标，控制血压、血脂、血糖，促进神经功能康复，降低复发风险。'],
    monitoring: ['血压、血脂、血糖：每 1–3 个月。', '神经功能与康复评估：按康复科计划。', '抗栓治疗依从性和出血风险：每次随访。'],
    lifestyle: ['戒烟限酒', '低盐低脂饮食', '规律康复训练', '防跌倒'],
    education: ['BE-FAST 卒中识别', '吞咽和跌倒防护', '抗栓药不自行停用'],
    referrals: ['新发神经症状、跌倒外伤、吞咽困难或出血倾向时尽快就医'],
    redFlags: ['突发面歪、肢体无力、言语不清', '剧烈头痛', '意识改变'],
    team: ['神经内科', '康复科', '临床药师', '社工'],
    refs: ['《中国脑卒中防治指导规范（2021 年版）》', '《中国缺血性卒中二级预防指南》'],
  },
  copd: {
    risk: 'high',
    goals: ['减少急性加重，改善症状和运动耐量；肺功能目标由呼吸科医师制定。'],
    monitoring: ['肺功能：至少每年一次，调整治疗后复查。', '症状/急性加重次数：每 1–3 个月。', '吸入装置使用和依从性：每次随访。', '血氧饱和度：按需。'],
    lifestyle: ['戒烟', '疫苗接种（流感、肺炎球菌，按当地政策）', '肺康复训练', '避免烟雾和粉尘'],
    education: ['正确吸入技术', '急性加重行动计划', '家庭氧疗注意事项（如适用）'],
    referrals: ['急性加重频繁、静息呼吸困难、血氧下降或需要氧疗评估时转呼吸科'],
    redFlags: ['静息呼吸困难', '口唇发绀', '意识改变', '咯血'],
    team: ['呼吸科', '康复科', '临床药师'],
    refs: ['《中国慢性阻塞性肺疾病诊治指南（2021 年修订版）》'],
  },
  heart_failure: {
    risk: 'high',
    goals: ['改善症状和活动耐量，减少住院；容量、血压、心率目标由心内科个体化制定。'],
    monitoring: ['每日体重、水肿、呼吸困难：患者自测并记录。', '血压、心率、肾功能、电解质：按用药每 1–3 个月。', '心脏超声/NT-proBNP：按心内科安排。'],
    lifestyle: ['限盐，按医嘱管理液体入量', '每日称重', '避免擅自停用心衰药物'],
    education: ['体重快速增加的预警', '利尿剂使用和电解质复查', '识别急性心衰'],
    referrals: ['体重 3 天增加 ≥2 kg、静息呼吸困难、端坐呼吸或水肿加重时尽快就医'],
    redFlags: ['静息呼吸困难', '端坐呼吸', '咳粉红色泡沫痰', '晕厥'],
    team: ['心内科', '心衰专科护士', '临床药师'],
    refs: ['《中国心力衰竭诊断和治疗指南 2024》'],
  },
  atrial_fibrillation: {
    risk: 'high',
    goals: ['评估卒中风险（CHA₂DS₂-VASc）和出血风险，由心内科决定抗凝与节律/心率管理。'],
    monitoring: ['心率/心律症状：每次随访。', '抗凝依从性和出血风险：每 1–3 个月。', '肾功能、血常规：按抗凝药和医嘱。'],
    lifestyle: ['限制饮酒', '控制体重和睡眠呼吸暂停', '避免自行停用抗凝药'],
    education: ['脉搏自测', '出血警示', '抗凝药与手术/拔牙前沟通'],
    referrals: ['心悸伴晕厥、胸痛、呼吸困难或出血时尽快就医'],
    redFlags: ['晕厥', '持续心悸伴胸闷', '黑便/血尿/呕血', '突发偏瘫或言语不清'],
    team: ['心内科', '临床药师'],
    refs: ['《中国心房颤动诊断和治疗指南（2023）》'],
  },
  hyperuricemia: {
    risk: 'medium',
    goals: ['痛风患者血尿酸一般 <360 μmol/L；严重痛风石患者 <300 μmol/L，由医师决定。无症状高尿酸血症是否用药需个体化评估。'],
    monitoring: ['血尿酸：每 3–6 个月。', '肾功能、尿常规：至少每年。', '痛风发作频率和关节症状：每次随访。'],
    lifestyle: ['限制高嘌呤食物和含糖饮料', '限制酒精（尤其啤酒/烈酒）', '多饮水（心肾功能允许）', '控制体重'],
    education: ['急性发作处理需遵医嘱', '不自行加量或停药', '识别痛风石和肾结石症状'],
    referrals: ['反复发作、痛风石、肾结石或肾功能下降时转风湿/肾内科'],
    redFlags: ['发热伴关节红肿', '腰痛血尿', '尿量减少'],
    team: ['风湿免疫科', '临床药师'],
    refs: ['《中国高尿酸血症与痛风诊疗指南（2019）》'],
  },
  osteoporosis: {
    risk: 'medium',
    goals: ['预防脆性骨折，改善骨密度；药物和钙/维生素 D 方案由医师评估。'],
    monitoring: ['DXA 骨密度：每 1–2 年或按治疗调整。', '跌倒风险：每年。', '钙/维生素 D 摄入和依从性：每次随访。'],
    lifestyle: ['负重和平衡运动', '充足钙和维生素 D', '防跌倒改造', '戒烟限酒'],
    education: ['跌倒防护', '正确补充钙/维生素 D', '识别椎体骨折'],
    referrals: ['新发脆性骨折、反复跌倒或骨密度快速下降时转骨质疏松专科'],
    redFlags: ['突发腰背痛', '身高明显变矮', '跌倒后疼痛'],
    team: ['内分泌/骨质疏松专科', '康复科'],
    refs: ['《原发性骨质疏松症诊疗指南（2022）》'],
  },
  fatty_liver: {
    risk: 'medium',
    goals: ['减重 5%–10%，改善肝酶和代谢指标；纤维化风险由消化科评估。'],
    monitoring: ['肝功能、血脂、血糖：每 3–6 个月。', '肝脏超声/纤维化评估：按消化科安排。', '体重和腰围：每次随访。'],
    lifestyle: ['限制酒精', '减少含糖饮料和精制碳水', '规律运动，减重'],
    education: ['避免自行使用保肝药', '识别肝硬化并发症'],
    referrals: ['肝酶持续升高、纤维化高风险或肝硬化征象时转消化/肝病科'],
    redFlags: ['黄疸', '腹胀', '呕血黑便', '意识改变'],
    team: ['消化/肝病科', '营养师'],
    refs: ['《代谢相关脂肪性肝病防治指南》'],
  },
  asthma: {
    risk: 'medium',
    goals: ['达到并维持哮喘控制，减少急性发作；具体控制水平由呼吸科评估。'],
    monitoring: ['ACT 评分：每次随访。', '吸入技术和依从性：每次随访。', '肺功能：按呼吸科安排。'],
    lifestyle: ['避免过敏原和烟雾', '疫苗接种', '规律运动（按控制情况）'],
    education: ['哮喘行动计划', '正确使用吸入装置', '识别急性发作'],
    referrals: ['控制不佳、频繁急诊或口服激素使用增加时转呼吸科'],
    redFlags: ['说话困难', '静息喘息', '口唇发绀', '峰流速明显下降'],
    team: ['呼吸科', '临床药师'],
    refs: ['《支气管哮喘防治指南（2020 年版）》'],
  },
  thyroid_disease: {
    risk: 'medium',
    goals: ['维持甲状腺功能在目标范围，具体目标由内分泌科制定。'],
    monitoring: ['TSH、FT4：每 6–12 个月或按调整治疗复查。', '心率、体重、症状：每次随访。'],
    lifestyle: ['规律作息', '避免自行补碘或停用甲状腺药物'],
    education: ['识别甲亢/甲减症状', '妊娠计划需提前咨询'],
    referrals: ['心悸、明显消瘦、严重乏力或甲状腺结节快速增大时转内分泌科'],
    redFlags: ['高热伴心悸', '意识改变', '严重水肿'],
    team: ['内分泌科'],
    refs: ['《中国甲状腺功能亢进症诊治指南》', '《成人甲状腺功能减退症诊治指南》'],
  },
  cognitive_impairment: {
    risk: 'high',
    goals: ['早期识别认知下降，评估可逆因素，维护安全和功能；具体评估由神经/精神科完成。'],
    monitoring: ['认知筛查（如 MMSE/MoCA）：每 6–12 个月。', '日常生活能力、跌倒、走失风险：每次随访。', '照料者负担：每年。'],
    lifestyle: ['认知和社交活动', '规律运动', '控制血压、血糖、血脂', '防跌倒'],
    education: ['走失防护', '用药管理', '照料者支持'],
    referrals: ['认知快速下降、行为精神症状或安全风险时转神经/精神科'],
    redFlags: ['突然意识改变', '走失', '跌倒外伤', '自伤/伤人风险'],
    team: ['神经内科', '精神科', '社工', '康复科'],
    refs: ['《中国阿尔茨海默病痴呆诊疗指南》', '《认知障碍基层诊疗指南》'],
  },
  depression: {
    risk: 'high',
    goals: ['缓解抑郁症状，恢复功能，预防自伤；具体治疗由精神科/心理科制定。'],
    monitoring: ['PHQ-9：每 2–4 周至稳定，之后每 3 个月。', '自杀风险：每次随访。', '睡眠、食欲、药物依从性：每次随访。'],
    lifestyle: ['规律作息', '适度运动', '社会支持', '限制酒精'],
    education: ['识别复发早期信号', '药物起效时间和不良反应', '紧急求助方式'],
    referrals: ['中重度抑郁、自杀意念或精神病性症状时尽快转精神科'],
    redFlags: ['自杀意念/计划', '自伤', '拒食/不语/不动', '幻觉妄想'],
    team: ['精神科', '心理治疗师', '社工'],
    refs: ['《中国抑郁障碍防治指南（第二版）》'],
  },
  rheumatoid_arthritis: {
    risk: 'high',
    goals: ['控制炎症、保护关节功能，达到临床缓解或低疾病活动度；方案由风湿免疫科制定。'],
    monitoring: ['关节肿痛数、DAS28：每 1–3 个月。', '血常规、肝肾功能、炎症指标：按用药复查。', '功能和生活质量：每 3–6 个月。'],
    lifestyle: ['关节保护', '适度运动', '戒烟', '口腔和感染防护'],
    education: ['不自行停用抗风湿药', '感染和出血警示', '妊娠计划提前咨询'],
    referrals: ['新发多关节肿痛、晨僵或原有症状加重时转风湿免疫科'],
    redFlags: ['发热伴关节红肿', '严重感染', '神经症状'],
    team: ['风湿免疫科', '康复科', '临床药师'],
    refs: ['《中国类风湿关节炎诊疗指南（2024）》'],
  },
  obesity: {
    risk: 'medium',
    goals: ['体重下降 5%–10%，腰围和代谢指标改善；具体目标由医师和营养师制定。'],
    monitoring: ['体重、腰围、BMI：每 1–3 个月。', '血压、血糖、血脂、尿酸：每 3–6 个月。', '饮食和运动依从性：每次随访。'],
    lifestyle: ['能量负平衡饮食', '每周 ≥150 分钟中等强度运动', '减少久坐', '睡眠管理'],
    education: ['科学减重，避免极端节食', '体重反弹管理', '代谢手术评估（符合指征时）'],
    referrals: ['BMI ≥35 或合并严重代谢病、减重失败时转减重专科'],
    redFlags: ['夜间呼吸困难', '严重水肿', '胸痛'],
    team: ['营养师', '运动康复', '内分泌科'],
    refs: ['《中国成人肥胖症防治专家共识》', '《中国超重/肥胖医学营养治疗指南》'],
  },
  sleep_apnea: {
    risk: 'medium',
    goals: ['改善睡眠呼吸暂停和日间嗜睡，降低心血管风险；诊断和 CPAP 由睡眠专科评估。'],
    monitoring: ['Epworth 嗜睡评分：每次随访。', '睡眠监测/CPAP 依从性：按睡眠专科安排。', '体重、血压：每 1–3 个月。'],
    lifestyle: ['减重', '避免睡前饮酒和镇静药', '侧卧位睡眠'],
    education: ['CPAP 清洁和维护', '驾驶安全', '识别嗜睡加重'],
    referrals: ['日间嗜睡严重、驾驶时打瞌睡或 CPAP 不耐受时转睡眠专科'],
    redFlags: ['睡眠中憋醒', '严重日间嗜睡', '夜间胸痛'],
    team: ['睡眠专科', '呼吸科', '营养师'],
    refs: ['《成人阻塞性睡眠呼吸暂停多学科诊疗指南》'],
  },
  peripheral_artery_disease: {
    risk: 'high',
    goals: ['改善行走能力，控制危险因素，预防肢端缺血和心血管事件。'],
    monitoring: ['ABI：每 1–2 年或按症状。', '间歇性跛行和足部皮肤：每次随访。', '血压、血脂、血糖：每 3 个月。'],
    lifestyle: ['戒烟', '监督下步行训练', '足部护理', '控制体重'],
    education: ['足部检查和保暖', '避免赤足行走', '识别急性肢体缺血'],
    referrals: ['静息痛、溃疡、坏疽或 ABI 明显下降时转血管外科'],
    redFlags: ['突发肢体苍白冰冷', '剧烈肢痛', '足部溃疡/发黑'],
    team: ['血管外科', '心内科', '康复科'],
    refs: ['《下肢动脉硬化闭塞症诊治指南》'],
  },
};

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function diseaseLabel(code: string): string {
  return DISEASE_LABELS[code] ?? code;
}

export function buildChronicPathway(input: ChronicPathwayInput): ChronicPathway {
  const diseases = unique(input.diseases ?? []);
  const characteristics = input.characteristics ?? [];
  const modules = diseases
    .map((code) => MODULES[code])
    .filter((module): module is DiseaseModule => Boolean(module));
  const riskRank = { low: 0, medium: 1, high: 2 } as const;
  let risk: 'low' | 'medium' | 'high' = 'low';
  for (const module of modules) {
    if (riskRank[module.risk] > riskRank[risk]) risk = module.risk;
  }
  if (
    characteristics.some((item) =>
      ['脑卒中', '冠心病', '心衰', '肾脏疾患', '尿蛋白'].includes(item),
    )
  ) {
    risk = 'high';
  }
  if (diseases.length >= 3) risk = 'high';
  if (!diseases.length) risk = 'low';

  const goals = unique([
    '完成基线评估：身高、体重、腰围、血压、心率及必要的血糖、血脂、肾功能检查。',
    ...modules.flatMap((module) => module.goals),
  ]);
  const monitoring = unique([
    '身高、体重、腰围：首次评估，之后按随访计划复测。',
    ...modules.flatMap((module) => module.monitoring),
  ]);
  const lifestyle = unique([
    '均衡饮食、规律运动、戒烟限酒、保证睡眠。',
    ...modules.flatMap((module) => module.lifestyle ?? []),
  ]);
  const education = unique([
    '了解自身病种、目标值和需要复诊的警示症状。',
    ...modules.flatMap((module) => module.education ?? []),
  ]);
  const referrals = unique(modules.flatMap((module) => module.referrals ?? []));
  const redFlags = unique(modules.flatMap((module) => module.redFlags ?? []));
  const guidelineRefs = unique(modules.flatMap((module) => module.refs));
  const team = unique([
    '全科医生/家庭医生',
    '健康管理师',
    ...modules.flatMap((module) => module.team ?? []),
  ]);
  if (diseases.length >= 3) team.push('临床药师');
  if (
    diseases.some((code) =>
      ['T2DM', 'dyslipidemia', 'obesity', 'fatty_liver'].includes(code),
    )
  ) {
    team.push('营养师');
  }
  if (
    diseases.some((code) =>
      ['stroke', 'copd', 'coronary_heart_disease'].includes(code),
    )
  ) {
    team.push('康复科');
  }
  if (
    diseases.some((code) =>
      ['depression', 'cognitive_impairment'].includes(code),
    )
  ) {
    team.push('精神/心理科', '社工');
  }

  const followUp =
    risk === 'high'
      ? '首次评估建议 2 周内完成；稳定前每月随访一次，稳定后由医护调整为每 1–3 个月。'
      : risk === 'medium'
        ? '每 1–3 个月随访一次；指标稳定后由医护调整为每 3 个月。'
        : '每 3–6 个月随访一次；出现新症状或指标异常时提前。';

  const riskLabel =
    risk === 'high' ? '强化管理' : risk === 'medium' ? '常规管理' : '自我管理';
  const diseaseText = diseases.map(diseaseLabel).join('、') || '未选择病种';
  const summary = `${diseaseText}；建议${riskLabel}，以${goals.length}项目标、${monitoring.length}项监测和${followUp.includes('每月') ? '月度' : '定期'}随访为框架。`;
  return {
    version: PATHWAY_VERSION,
    generatedAt: new Date().toISOString(),
    riskLevel: risk,
    riskLabel,
    summary,
    goals,
    monitoring,
    followUp,
    team: unique(team),
    lifestyle,
    education,
    referrals:
      referrals.length > 0
        ? referrals
        : ['出现新的或加重的症状时，及时联系家庭医生或就近就医。'],
    redFlags:
      redFlags.length > 0
        ? redFlags
        : ['胸痛、呼吸困难、意识改变、肢体无力等急症表现时立即就医。'],
    guidelineRefs,
    diseases,
    disclaimer:
      '本路径依据公开指南和专家共识生成，属于管理建议，不替代医生诊断、处方或个体化决策；需由医护确认后执行。',
  };
}
