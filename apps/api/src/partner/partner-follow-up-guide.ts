/**
 * Partner-facing follow-up guidance distilled from the local
 * lifestyle-medicine KB (24 topics) and exercise-rehab KB (26 topics).
 *
 * This is deliberately a short, actionable card for non-clinical service
 * staff. It never diagnoses, prescribes or changes medication. Clinical
 * assessment and exercise clearance remain with the responsible clinician.
 */

export interface FollowUpGuideInput {
  patientName: string;
  diseases: string[];
  age?: number | null;
  sex?: string | null;
  bmi?: number | null;
  smokingStatus?: string | null;
  alcoholUse?: string | null;
  latestLifestyle?: Record<string, unknown> | null;
}

interface DiseaseProfile {
  label: string;
  focus: string[];
  assess: string[];
  lifestyle: Array<{ domain: string; action: string; target: string }>;
  aerobic: string;
  resistance: string;
  caution: string[];
  education: string[];
  redFlags: string[];
  followUpDays: number;
  sources: string[];
}

const GENERAL: DiseaseProfile = {
  label: '一般健康管理',
  focus: ['规律活动，减少久坐', '均衡饮食与体重管理', '睡眠与压力管理'],
  assess: [
    '最近一周有几天达到 30 分钟中等强度活动？',
    '每天久坐时间大约几小时？是否每 60 分钟起身活动？',
    '睡眠时长和入睡困难情况如何？',
    '目前最想先改善的一个生活习惯是什么？',
  ],
  lifestyle: [
    { domain: '身体活动', action: '从快走开始，逐步增加到每周 150 分钟', target: '每周 5 天、每次 30 分钟' },
    { domain: '久坐', action: '每坐 60 分钟起身活动 3–5 分钟', target: '每日打断久坐 ≥6 次' },
    { domain: '饮食', action: '每餐先吃蔬菜，主食粗细搭配，少含糖饮料', target: '蔬菜每天 ≥300 g' },
    { domain: '睡眠', action: '固定起床时间，睡前 1 小时减少屏幕', target: '成人 7–9 小时' },
  ],
  aerobic: '快走、骑车、游泳等中等强度有氧，每周 150 分钟，可分次累计。',
  resistance: '每周 2 次主要肌群抗阻训练，从自重或弹力带开始，每组 8–12 次。',
  caution: ['从不常活动者从 10 分钟开始，逐步增加。', '运动前热身、运动后放松；不适时停止。'],
  education: [
    '不追求一次做到完美，先选一个最容易坚持的小目标。',
    '把活动安排在固定时间，例如饭后散步 10 分钟。',
  ],
  redFlags: ['胸痛、胸闷或明显呼吸困难', '晕厥、意识改变、言语不清', '运动中持续心悸或异常大汗'],
  followUpDays: 14,
  sources: ['生活方式医学知识库：身体活动促进、久坐行为、睡眠卫生', '运动康复知识库：运动处方 FITT-VP、运动前筛查'],
};

const PROFILES: Record<string, DiseaseProfile> = {
  hypertension: {
    label: '高血压',
    focus: ['限盐与 DASH 饮食', '规律有氧运动', '家庭血压自测与记录'],
    assess: [
      '最近 7 天家庭血压记录是否完整？平均大约多少？',
      '每天盐摄入是否控制？是否常吃咸菜、腌制品、外卖？',
      '是否有规律有氧活动？每周几天、每次多久？',
      '是否出现头晕、胸闷、心悸等不适？',
    ],
    lifestyle: [
      { domain: '限盐', action: '使用限盐勺，少放酱油、蚝油、咸菜和加工肉', target: '食盐 <5 g/天' },
      { domain: 'DASH 饮食', action: '增加蔬菜、水果、低脂奶和全谷物，减少红肉与甜食', target: '每天蔬菜 300–500 g、水果 200–350 g' },
      { domain: '体重', action: '超重者以每月减 0.5–1 kg 为节奏', target: 'BMI 尽量 <24' },
      { domain: '家庭血压', action: '晨起排尿后、服药前静坐 5 分钟测量', target: '每周至少 5–7 天，记录早晚血压' },
    ],
    aerobic: '快走、骑车等中等强度有氧，每周 5–7 天、每次 30 分钟；可从 10 分钟分段开始。',
    resistance: '每周 2–3 次低至中等强度抗阻训练，避免屏气用力；从弹力带或自重开始。',
    caution: ['安静时血压 ≥180/110 mmHg 时不建议自行运动，先联系医护。', '避免突然憋气、猛起和寒冷清晨高强度运动。'],
    education: [
      '盐少一点，血压往往就会稳一点；先从不喝菜汤、少吃咸菜开始。',
      '家庭血压比诊室一次测量更能反映日常控制，请把记录带给医护看。',
      '运动不要憋气，能说话但不能唱歌的强度通常合适。',
    ],
    redFlags: ['血压 ≥180/110 mmHg 或伴剧烈头痛、胸痛、呼吸困难', '讲话不清、肢体无力、意识改变', '运动中出现胸痛、晕厥'],
    followUpDays: 7,
    sources: ['生活方式医学知识库：钠盐减量、DASH 饮食、体重管理', '运动康复知识库：高血压运动康复、运动前筛查'],
  },
  diabetes: {
    label: '2 型糖尿病',
    focus: ['餐盘法与膳食纤维', '餐后活动与抗阻训练', '低血糖与足部安全'],
    assess: [
      '最近血糖记录情况如何？空腹和餐后大概多少？',
      '三餐是否有规律？主食量和含糖饮料情况如何？',
      '餐后是否活动？每周有几天抗阻训练？',
      '是否有心慌、出汗、手抖等低血糖表现？',
    ],
    lifestyle: [
      { domain: '餐盘法', action: '每餐 1/2 蔬菜、1/4 优质蛋白、1/4 主食，先菜后饭', target: '主食每餐约一拳头，优先全谷杂豆' },
      { domain: '膳食纤维', action: '每天蔬菜、豆类和全谷物搭配', target: '膳食纤维 25–30 g/天' },
      { domain: '餐后活动', action: '餐后 30 分钟散步 10–15 分钟', target: '每周 ≥5 天' },
      { domain: '足部护理', action: '每天检查足底、趾缝，选择合脚鞋袜', target: '无破损、水疱、红肿' },
    ],
    aerobic: '每周 ≥150 分钟中等强度有氧，分布在 3–5 天，避免连续两天不运动。',
    resistance: '每周 2–3 次抗阻训练，覆盖下肢、背部和核心；从弹力带或自重开始。',
    caution: ['血糖 <3.9 mmol/L 或 >16.7 mmol/L 时暂缓运动，按医护方案处理。', '使用胰岛素或磺脲类药物者，运动前后注意低血糖。', '有视网膜病变、周围神经病变或足部溃疡时，先由医护评估运动方式。'],
    education: [
      '先吃菜、再吃肉、最后吃主食，餐后走一走，对餐后血糖更友好。',
      '不要因为一次血糖高就过度节食；记录趋势比单次数字更重要。',
      '每天洗脚后看一眼脚底和趾缝，有破溃及时联系医护。',
    ],
    redFlags: ['心慌、出汗、手抖、意识模糊等低血糖表现', '明显口渴、多尿、恶心呕吐、呼吸有烂苹果味', '足部破溃、红肿、发黑'],
    followUpDays: 7,
    sources: ['生活方式医学知识库：植物性饮食与膳食纤维、体重管理', '运动康复知识库：2 型糖尿病运动康复、运动前筛查'],
  },
  dyslipidemia: {
    label: '血脂异常',
    focus: ['减少饱和脂肪与反式脂肪', '增加可溶性纤维', '有氧运动与体重管理'],
    assess: [
      '平时油炸食品、肥肉、奶油点心吃得多吗？',
      '每天蔬菜、豆类、燕麦等富含纤维食物够吗？',
      '每周有几天中等强度运动？',
      '是否规律复查血脂？',
    ],
    lifestyle: [
      { domain: '脂肪质量', action: '用鱼、豆制品、坚果替代部分红肉和加工肉', target: '每周鱼 2 次，少吃油炸和奶油点心' },
      { domain: '可溶性纤维', action: '燕麦、豆类、苹果、魔芋等搭配', target: '每天 5–10 g 可溶性纤维' },
      { domain: '运动', action: '快走、骑车等有氧运动', target: '每周 ≥150 分钟' },
    ],
    aerobic: '每周 150–300 分钟中等强度有氧，超重者逐步增加。',
    resistance: '每周 2 次全身抗阻训练，配合有氧更有利于体脂管理。',
    caution: ['正在服用降脂药者不要自行停药；肌肉疼痛及时告知医护。'],
    education: ['把“少油”落实到少油炸、少肥肉、少奶油点心三件事。', '燕麦、豆类和苹果里的纤维有助于血脂管理。'],
    redFlags: ['胸痛、胸闷、活动后气促', '不明原因肌肉疼痛伴乏力'],
    followUpDays: 14,
    sources: ['生活方式医学知识库：植物性饮食与膳食纤维、体重管理', '运动康复知识库：运动处方 FITT-VP'],
  },
  obesity: {
    label: '超重/肥胖',
    focus: ['温和能量缺口', '提高日常活动量', '睡眠与情绪性进食'],
    assess: [
      '目前体重、腰围是多少？近一个月变化如何？',
      '含糖饮料、夜宵、外卖频率如何？',
      '每天步数大约多少？是否有规律运动？',
      '是否存在情绪性进食或睡眠不足？',
    ],
    lifestyle: [
      { domain: '能量缺口', action: '减少含糖饮料、油炸和夜宵，不极端节食', target: '每月减 0.5–1 kg' },
      { domain: '餐盘法', action: '先菜后饭，主食一拳头，蛋白质一掌心', target: '每餐七八分饱' },
      { domain: '日常活动', action: '能走不坐，逐步增加步数', target: '在现有基础上每天多 2000 步' },
      { domain: '睡眠', action: '固定作息，避免熬夜后高能量进食', target: '7–9 小时' },
    ],
    aerobic: '每周 150–300 分钟中等强度有氧，体重较大或膝痛者优先游泳、骑车、快走。',
    resistance: '每周 2–3 次抗阻训练，保留肌肉；从自重或弹力带开始。',
    caution: ['合并膝骨关节炎、心肺疾病者先由医护评估运动方式。', '不推荐极低热量饮食或自行使用减肥药。'],
    education: ['先定一个可以做到的小目标，例如每天少一瓶含糖饮料。', '体重波动很正常，关注一周趋势，不要因一天反弹放弃。'],
    redFlags: ['活动后胸痛、严重气促', '短期内体重快速下降或明显水肿'],
    followUpDays: 14,
    sources: ['生活方式医学知识库：体重管理、添加糖与含糖饮料', '运动康复知识库：肥胖运动康复、膝骨关节炎运动康复'],
  },
  ckd: {
    label: '慢性肾脏病',
    focus: ['限盐与血压管理', '蛋白质按医护目标', '避免肾毒性药物与脱水'],
    assess: [
      '最近一次肾功能和尿蛋白结果医护如何交代？',
      '每天盐和蛋白质大致摄入多少？',
      '是否有水肿、泡沫尿、乏力？',
      '近期是否自行服用止痛药或保健品？',
    ],
    lifestyle: [
      { domain: '限盐', action: '少腌制、少加工食品，不额外加盐', target: '食盐 <5 g/天，具体听医护' },
      { domain: '蛋白质', action: '按医护/营养师给定目标分配三餐', target: '不自行高蛋白进补' },
      { domain: '饮水', action: '根据水肿、尿量和医护建议调整', target: '不盲目大量喝水' },
    ],
    aerobic: '以散步、骑车等低至中等强度有氧为主，每周 3–5 次，从 10–15 分钟开始。',
    resistance: '每周 2 次轻至中等抗阻训练，避免憋气和过度疲劳；透析患者需医护评估。',
    caution: ['血钾高者需按医护要求限制高钾食物。', '避免自行使用非甾体止痛药、草药和保健品。', '水肿、尿量明显减少或气促时先联系医护。'],
    education: ['肾脏病饮食讲究“盐、蛋白、钾、水”四项，具体目标以医护交代为准。', '不要自行进补高蛋白粉或保健品。'],
    redFlags: ['明显水肿、气促、尿量显著减少', '恶心呕吐、意识改变、严重乏力'],
    followUpDays: 7,
    sources: ['生活方式医学知识库：钠盐减量、蛋白质与能量评估', '运动康复知识库：慢性肾脏病运动康复、运动前筛查'],
  },
  copd: {
    label: '慢性阻塞性肺疾病',
    focus: ['肺康复与呼吸训练', '戒烟与避免刺激', '活动耐力逐步提升'],
    assess: [
      '平地走路多久会气促？近期咳嗽、咳痰变化如何？',
      '是否吸烟或接触二手烟、油烟、粉尘？',
      '是否做过缩唇呼吸、腹式呼吸训练？',
      '近期有无急性加重或急诊？',
    ],
    lifestyle: [
      { domain: '戒烟', action: '设定戒烟日，清除烟具，寻求戒烟门诊帮助', target: '完全戒烟' },
      { domain: '呼吸训练', action: '缩唇呼吸、腹式呼吸，每天 2–3 次', target: '每次 5–10 分钟' },
      { domain: '环境', action: '避免油烟、粉尘、冷空气直吹', target: '室内通风、雾霾天减少外出' },
    ],
    aerobic: '步行、固定自行车等，从 10 分钟开始，以 Borg 3–4 分（轻至中等）为宜；可分段累计。',
    resistance: '每周 2–3 次轻阻力训练，重点下肢和呼吸肌；运动中避免憋气。',
    caution: ['静息血氧低或近期急性加重者需医护评估。', '出现明显气促、发绀、意识改变立即就医。'],
    education: ['气促时先停下，缩唇呼吸，恢复后再继续。', '肺康复不是“多忍一忍”，而是循序渐进的耐力训练。'],
    redFlags: ['静息或轻微活动即明显气促', '口唇发绀、意识改变、咳血', '痰量突然增多或脓性痰伴发热'],
    followUpDays: 7,
    sources: ['生活方式医学知识库：戒烟、身体活动', '运动康复知识库：COPD 肺康复、运动前筛查'],
  },
  sleep_apnea: {
    label: '睡眠呼吸暂停高风险',
    focus: ['体重管理', '睡眠体位与酒精', '家属观察与就医评估'],
    assess: [
      '是否打鼾、憋醒、晨起头痛或白天嗜睡？',
      '家属是否观察到呼吸暂停？',
      '睡前是否饮酒、服用镇静类药物？',
      '体重近期是否增加？',
    ],
    lifestyle: [
      { domain: '体重', action: '超重者以每月 0.5–1 kg 减重', target: '体重下降 5%–10% 可改善症状' },
      { domain: '酒精', action: '睡前 4 小时避免饮酒', target: '尽量不饮酒' },
      { domain: '睡眠体位', action: '侧卧睡眠，避免仰卧', target: '可使用侧卧枕' },
      { domain: '就医', action: '建议完成睡眠专科评估，不自行购买呼吸机', target: '按医护安排' },
    ],
    aerobic: '快走、骑车等中等强度有氧，每周 150 分钟；白天避免过度疲劳。',
    resistance: '每周 2 次全身抗阻训练，配合减重。',
    caution: ['白天严重嗜睡者避免长途驾驶和高危作业。', '不要自行调整呼吸机参数。'],
    education: ['打鼾不是睡得香，合并憋醒、晨起头痛要重视。', '减重和睡前不饮酒，对夜间呼吸有帮助。'],
    redFlags: ['睡眠中反复憋醒、明显发绀', '白天不可控制地入睡', '胸痛、心悸或意识改变'],
    followUpDays: 14,
    sources: ['生活方式医学知识库：OSA 生活方式、睡眠卫生', '运动康复知识库：运动处方、体重管理'],
  },
  depression: {
    label: '抑郁/情绪低落',
    focus: ['行为激活', '睡眠与社交连接', '安全风险识别'],
    assess: [
      '最近两周情绪低落、兴趣下降持续多久？',
      '睡眠、食欲和精力变化如何？',
      '是否有自责、无望感或伤害自己的想法？',
      '目前是否有可信任的家人朋友支持？',
    ],
    lifestyle: [
      { domain: '行为激活', action: '每天安排一件小而可完成的活动', target: '从 5–10 分钟开始' },
      { domain: '身体活动', action: '户外快走或轻度有氧', target: '每周 3–5 次，每次 20–30 分钟' },
      { domain: '社交', action: '每周主动联系一位可信任的人', target: '至少 1 次' },
      { domain: '睡眠', action: '固定起床时间，白天少卧床', target: '规律作息' },
    ],
    aerobic: '从散步、太极等低强度活动开始，每周 3–5 次，每次 20–30 分钟。',
    resistance: '每周 2 次轻阻力训练，以完成动作、改善精力为目标。',
    caution: ['有自伤/自杀想法时立即联系医护或心理危机热线，不单独留在家中。', '运动不能替代抗抑郁治疗，不自行停药。'],
    education: ['先做一点，不等心情好了再行动；小目标也算进步。', '情绪低落持续两周以上，建议让医护评估。'],
    redFlags: ['明确的自伤、自杀想法或计划', '拒绝进食、不语不动、意识改变', '伴幻觉、极度兴奋或冲动行为'],
    followUpDays: 7,
    sources: ['生活方式医学知识库：抑郁焦虑生活方式、压力管理、社会连接', '运动康复知识库：运动处方与安全边界'],
  },
};

function normalizeDisease(code: string): string {
  const key = String(code).toLowerCase();
  if (key.includes('hypertension') || key === 'htn') return 'hypertension';
  if (key.includes('diabet')) return 'diabetes';
  if (key.includes('dyslipid') || key.includes('lipid')) return 'dyslipidemia';
  if (key.includes('obes') || key.includes('overweight')) return 'obesity';
  if (key.includes('ckd') || key.includes('kidney') || key.includes('renal')) return 'ckd';
  if (key.includes('copd')) return 'copd';
  if (key.includes('sleep') || key.includes('apnea')) return 'sleep_apnea';
  if (key.includes('depress') || key.includes('anxiety')) return 'depression';
  return '';
}

export function buildPartnerFollowUpGuide(input: FollowUpGuideInput) {
  const matched = input.diseases
    .map(normalizeDisease)
    .filter((key): key is string => Boolean(key));
  const unique = [...new Set(matched)];
  const profiles = unique.length
    ? unique.map((key) => PROFILES[key]).filter(Boolean)
    : [GENERAL];
  const primary = profiles[0] ?? GENERAL;
  const age = input.age ?? null;
  const bmi = input.bmi ?? null;
  const focus = [...new Set(profiles.flatMap((item) => item.focus))].slice(0, 5);
  const assess = [...new Set(profiles.flatMap((item) => item.assess))].slice(0, 6);
  const lifestyle = profiles.flatMap((item) => item.lifestyle).slice(0, 8);
  const education = [...new Set(profiles.flatMap((item) => item.education))].slice(0, 4);
  const redFlags = [...new Set(profiles.flatMap((item) => item.redFlags))].slice(0, 5);
  const sources = [...new Set(profiles.flatMap((item) => item.sources))].slice(0, 5);
  const caution = [...new Set(profiles.flatMap((item) => item.caution))].slice(0, 4);
  const exercise =
    age && age >= 70
      ? {
          aerobic: '优先快走、太极、固定自行车等低冲击有氧，从每次 10 分钟开始，每周累计 150 分钟；必要时扶稳或有人陪同。',
          resistance: '每周 2 次轻阻力或坐站训练，每组 8–12 次，重点下肢与平衡；避免憋气。',
          balance: '每周 2–3 次单脚站立、脚跟脚尖走等平衡练习，旁边有支撑物。',
        }
      : {
          aerobic: primary.aerobic,
          resistance: primary.resistance,
          balance: '如年龄较大或跌倒风险高，每周 2–3 次平衡训练。',
        };
  return {
    headline: `${profiles.map((item) => item.label).join(' + ')}随访建议`,
    focus,
    assess,
    lifestyle,
    exercise: { ...exercise, caution },
    education,
    redFlags,
    followUpDays: primary.followUpDays,
    bmiNote:
      bmi && bmi >= 24
        ? `BMI ${bmi}，建议把减重 5%–10% 作为阶段性目标，具体由医护确认。`
        : bmi && bmi < 18.5
          ? `BMI ${bmi}，注意能量与蛋白质摄入，先排除疾病因素。`
          : null,
    smokingNote:
      input.smokingStatus && input.smokingStatus !== 'never'
        ? '有吸烟史：建议设定戒烟日，必要时转戒烟门诊。'
        : null,
    sources,
    boundary:
      '本卡片仅用于合作方生活方式与随访沟通，不构成诊断、处方或用药调整；出现红旗信号或临床问题请立即联系责任医护。',
  };
}
