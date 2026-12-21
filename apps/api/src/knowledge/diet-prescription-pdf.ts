import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import PDFDocument from 'pdfkit';

export interface DietPrescriptionPdfInput {
  patientName: string;
  plan: Record<string, any>;
  prescription: Record<string, any>;
  generatedAt?: string;
  sexLabel?: string;
  hba1c?: number;
  ldl?: number;
}

const DISEASE_LABELS: Record<string, string> = {
  diabetes: '2 型糖尿病',
  hypertension: '高血压',
  dyslipidemia: '血脂异常',
  ckd: '慢性肾脏病',
  heart_failure: '心力衰竭',
  copd: '慢性阻塞性肺疾病',
  obesity: '肥胖症',
  hyperuricemia: '高尿酸血症/痛风',
};

function fontPath(): string {
  const candidates = [
    process.env.DIET_PDF_FONT,
    process.env.TRANSFER_PDF_FONT,
    resolve(process.cwd(), 'assets/NotoSansSC-Regular.otf'),
    resolve(__dirname, '../../assets/NotoSansSC-Regular.otf'),
  ].filter(Boolean) as string[];
  const found = candidates.find((item) => existsSync(item));
  if (!found) throw new Error('CJK PDF font not found');
  return found;
}

function num(value: unknown): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function formatNum(value: unknown, digits = 1): string {
  const parsed = num(value);
  return parsed === undefined ? '—' : parsed.toFixed(digits).replace(/\.0$/, '');
}

function list(value: unknown): any[] {
  return Array.isArray(value) ? value : [];
}

function uniqueFoods(orders: any[], types: string[], limit = 6): string[] {
  const foods: string[] = [];
  for (const order of orders) {
    if (!types.includes(String(order?.type))) continue;
    for (const item of list(order?.value)) {
      const name = String(item || '').trim();
      if (name && !foods.includes(name)) foods.push(name);
      if (foods.length >= limit) return foods;
    }
  }
  return foods;
}

export async function renderDietPrescriptionPdf(
  input: DietPrescriptionPdfInput,
): Promise<Buffer> {
  const { plan, prescription } = input;
  const patient = (plan.patient ?? {}) as Record<string, any>;
  const energy = (plan.energy ?? {}) as Record<string, any>;
  const macro = (plan.macro ?? {}) as Record<string, any>;
  const targets = (plan.targets ?? {}) as Record<string, any>;
  const exchanges = (prescription.exchanges ?? {}) as Record<string, any>;
  const rows = list(exchanges.rows) as Array<Record<string, any>>;
  const exchange = (key: string) =>
    rows.find((row) => String(row.key) === key) as
      | Record<string, any>
      | undefined;
  const diseases = list(patient.diseases).map((item) => String(item));
  const knownDiseases = diseases
    .map((item) => DISEASE_LABELS[item])
    .filter(Boolean);
  const bmi = num(patient.bmi);
  const waist = num(patient.waist_cm);
  const egfrRaw = num(patient.egfr);
  const egfr = egfrRaw !== undefined && egfrRaw > 0 ? egfrRaw : undefined;
  const ckdStage = String(patient.ckd_stage_cn ?? '').trim();
  const advancedCkd =
    diseases.includes('ckd') &&
    (String(patient.ckd_stage ?? '').match(/^g[45]/) ||
      (egfr !== undefined && egfr < 30));
  const has = (key: string) => diseases.includes(key);
  const ckdProteinUncertain = has('ckd') && egfr === undefined;
  const protein = list(macro.protein_range_g).map(Number);
  const proteinText =
    protein.length >= 2 && Number.isFinite(protein[0])
      ? `${Math.round(protein[0])}${protein[0] !== protein[1] ? `–${Math.round(protein[1])}` : ''} g/日`
      : `${formatNum(macro.protein_g, 0)} g/日`;
  const energyKcal = num(energy.target_kcal);
  const sodiumHigh = num(targets.sodium_mg?.high);
  const saltText = sodiumHigh ? `${Math.max(1, Math.round(sodiumHigh / 400))} g/日` : '<5 g/日';
  const water = (plan.fluids ?? {}) as Record<string, any>;
  const proteinPriority = proteinText;

  const priorities: string[] = [];
  if (advancedCkd || has('ckd')) {
    priorities.push(
      `护肾优先：${ckdProteinUncertain ? '蛋白质目标需补查 eGFR 后由医护确认' : `蛋白质按处方 ${proteinPriority} 执行`}；蔬菜先浸泡、焯水后再烹调，少喝菜汤和肉汤，不使用含钾低钠盐。${
        advancedCkd
          ? `当前 eGFR ${egfr !== undefined ? formatNum(egfr) : '未记录'}${ckdStage ? `、CKD ${ckdStage}` : ''}，需按肾内科计划复查钾、磷和肾功能。`
          : ''
      }`,
    );
  }
  if (has('diabetes')) {
    priorities.push(
      `稳血糖：主食按处方量分到三餐，粗细搭配；每餐先吃蔬菜、再吃蛋白、最后吃主食；不喝含糖饮料、不用甜点替代正餐。${
        input.hba1c !== undefined ? `最近 HbA1c ${formatNum(input.hba1c)}%，请和医护确认是否需调整。` : ''
      }`,
    );
  }
  if (has('hypertension')) {
    priorities.push(
      `控血压：全天盐 ${saltText}；少吃腌制品、加工肉、酱料和浓汤；用醋、柠檬、葱姜蒜代替一部分盐。`,
    );
  }
  if (has('dyslipidemia')) {
    priorities.push(
      `调血脂：少吃肥肉、油炸食品、动物油和奶油点心；烹调油按处方量；增加蔬菜、豆类、燕麦和深海鱼。${
        input.ldl !== undefined ? `最近 LDL-C ${formatNum(input.ldl)} mmol/L，请按医嘱复查。` : ''
      }`,
    );
  }
  if (has('hyperuricemia')) {
    priorities.push('控尿酸：少动物内脏、浓汤、啤酒和高果糖饮料；每天足量饮水，肉类按处方量。');
  }
  if (has('heart_failure')) {
    priorities.push(
      `控容量：按医护要求限盐、限液${water.text ? `（处方液体 ${water.text}）` : ''}；每天固定时间称重，体重突然增加或水肿加重及时联系医护。`,
    );
  }
  if (has('copd')) {
    priorities.push('保能量和蛋白：少量多餐，优先鱼、蛋、奶、豆制品；进食时避免过饱影响呼吸。');
  }
  if (bmi !== undefined && bmi >= 24) {
    priorities.push(
      `体重管理：当前 BMI ${formatNum(bmi)}，${bmi >= 28 ? '属于肥胖' : '属于超重'}${waist ? `，腰围 ${formatNum(waist)} cm` : ''}；先以每月减 0.5–1 kg 为目标，主食和烹调油优先减量。`,
    );
  }
  if (!priorities.length) {
    priorities.push('均衡饮食：按处方量三餐分配，优先蔬菜、全谷杂豆、鱼禽蛋奶和豆制品，少吃油炸和含糖食品。');
  }
  const topPriorities = priorities.slice(0, 3);

  const daily: string[] = [];
  const cereal = exchange('cereal');
  const vegetable = exchange('vegetable');
  const fruit = exchange('fruit');
  const meat = exchange('meat');
  const fish = exchange('fish');
  const egg = exchange('egg');
  const dairy = exchange('dairy');
  const oil = rows.find((row) => /油/.test(String(row.group)) || String(row.key) === 'oil');
  if (cereal) {
    daily.push(
      `主食：约 ${Math.round(Number(cereal.grams) || 0)} g/日（生重），分到三餐；粗细搭配，不额外加甜面包、糕点。${
        has('ckd') ? '可按医护建议用麦淀粉、藕粉、粉丝替换部分米面。' : ''
      }`,
    );
  }
  if (vegetable) {
    daily.push(
      `蔬菜：约 ${Math.round(Number(vegetable.grams) || 0)} g/日，深色蔬菜占一半；${
        has('ckd') ? '先浸泡、焯水，少喝菜汤。' : '每餐先吃蔬菜。'
      }`,
    );
  }
  if (fruit) {
    daily.push(
      `水果：约 ${Math.round(Number(fruit.grams) || 0)} g/日，放在两餐之间；血糖不稳或高钾时按医护意见减量。`,
    );
  }
  const proteinParts: string[] = [];
  if (meat || fish) {
    const grams =
      Number(meat?.grams ?? 0) + Number(fish?.grams ?? 0);
    if (grams > 0) proteinParts.push(`鱼/瘦肉共约 ${Math.round(grams)} g`);
  }
  if (egg) proteinParts.push(`鸡蛋约 ${Math.max(1, Math.round(Number(egg.grams) / 50))} 个`);
  if (dairy) proteinParts.push(`奶约 ${Math.round(Number(dairy.grams) || 0)} g`);
  daily.push(
    `蛋白质：${
      ckdProteinUncertain
        ? '按医护确认的蛋白质目标执行'
        : proteinParts.join('，') || '按处方蛋白质目标执行'
    }；优先鱼、蛋、奶、豆制品，${
      has('ckd') ? '优质蛋白占一半以上。' : '少选加工肉。'
    }`,
  );
  if (oil) {
    daily.push(`油盐：烹调油约 ${Math.round(Number(oil.grams) || 0)} g/日；盐 ${saltText}；多用蒸、煮、炖、凉拌。`);
  } else if (sodiumHigh) {
    daily.push(`油盐：烹调油按医护指导；盐 ${saltText}；多用蒸、煮、炖、凉拌。`);
  }
  if (water?.text) {
    daily.push(`饮水：处方液体约 ${water.text}；以白开水或淡茶为主，避免含糖饮料和酒精。`);
  }

  const orders = list(prescription.orders);
  const forbid = uniqueFoods(orders, ['forbid_food'], 6);
  const limit = uniqueFoods(orders, ['limit_food'], 6);
  const restricted = list(prescription.food_choices?.restricted)
    .map((item: any) => String(item?.food ?? '').trim())
    .filter(Boolean)
    .slice(0, 6);

  const tips: string[] = [];
  if (has('diabetes') || (bmi !== undefined && bmi >= 24)) {
    tips.push('每餐先吃蔬菜，再吃蛋白质，最后吃主食；细嚼慢咽，避免边看电视边加餐。');
  }
  if (has('hypertension') || has('ckd')) {
    tips.push('用葱姜蒜、醋、柠檬、花椒提味；少用酱油、蚝油、鸡精和咸菜。');
  }
  if (has('ckd')) {
    tips.push('蔬菜切薄片浸泡 30 分钟后沸水焯 3–5 分钟再烹调；不喝菜汤、肉汤和火锅汤。');
  }
  if (has('hyperuricemia')) {
    tips.push('不喝啤酒、黄酒和含糖饮料；不要用浓汤泡饭。');
  }
  tips.push('每周固定 1–2 次称重并记录；不要自行加药、停药或改用偏方。');

  const monitoring: string[] = [];
  if (has('diabetes')) monitoring.push('血糖按医护计划记录；HbA1c 按医嘱复查；出现心慌、出汗、手抖等低血糖表现立即记录并处理。');
  if (has('hypertension')) monitoring.push('家庭血压按计划测量并记录；头晕、胸闷或血压明显升高时联系医护。');
  if (has('ckd')) monitoring.push('按计划复查 eGFR、血钾、血磷、尿白蛋白；尿量明显减少、水肿、乏力或恶心时及时联系医护。');
  if (has('dyslipidemia')) monitoring.push('血脂按医嘱复查；服用降脂药期间如出现明显肌肉疼痛、乏力，请告知医护。');
  if (has('heart_failure')) monitoring.push('每天观察体重、水肿、夜间呼吸和活动耐量；体重快速增加或呼吸困难加重时及时就医。');
  if (!monitoring.length) monitoring.push('按医护计划复查血压、体重和相关检验；出现持续不适时及时联系医护。');

  const doc = new PDFDocument({
    size: 'A4',
    margin: 46,
    info: {
      Title: `临床营养膳食处方（${input.patientName}）`,
      Author: '顺心健康慢病协同管理平台',
      Subject: '个体化膳食营养处方',
    },
  });
  doc.registerFont('NotoSC', fontPath());
  doc.font('NotoSC');
  const chunks: Buffer[] = [];
  const finished = new Promise<Buffer>((resolvePromise, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolvePromise(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const ink = '#0f172a';
  const teal = '#0f766e';
  const muted = '#64748b';
  const line = '#cbd5e1';
  const left = 46;
  const width = 503;

  const heading = (title: string) => {
    if (doc.y > 690) {
      doc.addPage();
      doc.y = 46;
    }
    doc.moveDown(0.7);
    doc.fontSize(12).fillColor(teal).text(title, left, doc.y, { width });
    doc.moveTo(left, doc.y + 3).lineTo(left + width, doc.y + 3).strokeColor('#99f6e4').lineWidth(0.7).stroke();
    doc.moveDown(0.45);
  };
  const bullet = (text: string) => {
    doc.fontSize(9.4).fillColor(ink).text(`• ${text}`, left + 4, doc.y, {
      width: width - 4,
      lineGap: 2,
    });
    doc.moveDown(0.25);
  };

  doc.fontSize(9).fillColor(teal).text('顺心健康 · 慢病协同管理平台', left, doc.y, { width });
  doc.moveDown(0.35);
  doc.fontSize(21).fillColor(ink).text(`临床营养膳食处方（${input.patientName}）`, left, doc.y, { width });
  doc.moveDown(0.25);
  const generatedAt = input.generatedAt
    ? new Date(input.generatedAt).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })
    : new Date().toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' });
  doc
    .fontSize(8.5)
    .fillColor(muted)
    .text(`按当前基础档案与最新健康记录生成 · ${generatedAt} · 执行前需主管医师/临床营养师复核`, left, doc.y, {
      width,
    });
  doc.moveDown(0.7);

  const sex = input.sexLabel ?? String(patient.sex ?? '未填写/未知');
  const patientBits = [
    `${sex}`,
    patient.age !== undefined ? `${patient.age} 岁` : '',
    patient.height_cm ? `${formatNum(patient.height_cm)} cm` : '',
    patient.weight_kg ? `${formatNum(patient.weight_kg)} kg` : '',
    bmi !== undefined ? `BMI ${formatNum(bmi)}` : '',
    waist ? `腰围 ${formatNum(waist)} cm` : '',
  ].filter(Boolean);
  doc.fontSize(9.2).fillColor(ink).text(`患者：${input.patientName} · ${patientBits.join(' · ')}`, left, doc.y, { width });
  doc
    .fontSize(9)
    .fillColor(ink)
    .text(`主要问题：${knownDiseases.join('、') || '按管理计划'}${egfr !== undefined ? ` · eGFR ${formatNum(egfr)} mL/min/1.73m²` : ' · eGFR 未记录'}${ckdStage && ckdStage !== '未评估（缺 eGFR/血肌酐）' ? ` · CKD ${ckdStage}` : ''}`, left, doc.y, { width });
  if (input.hba1c !== undefined || input.ldl !== undefined) {
    doc
      .fontSize(9)
      .fillColor(ink)
      .text(
        `近期指标：${input.hba1c !== undefined ? `HbA1c ${formatNum(input.hba1c)}%` : ''}${input.hba1c !== undefined && input.ldl !== undefined ? ' · ' : ''}${input.ldl !== undefined ? `LDL-C ${formatNum(input.ldl)} mmol/L` : ''}`,
        left,
        doc.y,
        { width },
      );
  }
  doc
    .fontSize(9)
    .fillColor(ink)
    .text(
      `每日总量参考：${energyKcal ? `能量约 ${Math.round(energyKcal)} kcal` : '能量按医护计划'} · 蛋白质 ${
        ckdProteinUncertain ? '待医护确认' : proteinPriority
      } · 盐 ${saltText}。`,
      left,
      doc.y,
      { width },
    );
  doc.moveDown(0.4);
  doc.moveTo(left, doc.y).lineTo(left + width, doc.y).strokeColor(line).lineWidth(0.6).stroke();

  heading('先做这 3 件事');
  topPriorities.forEach((item, index) => {
    doc.fontSize(9.4).fillColor(ink).text(`${index + 1}. ${item}`, left, doc.y, {
      width,
      lineGap: 2,
    });
    doc.moveDown(0.35);
  });

  heading('每天怎么吃');
  daily.slice(0, 6).forEach(bullet);
  if (!daily.length) bullet('按医护确认的处方份量执行，三餐定时，优先蔬菜、全谷杂豆和优质蛋白。');

  heading('少吃或限量');
  if (forbid.length) {
    doc.fontSize(9.2).fillColor('#b45309').text(`严格避免：${forbid.join('、')}`, left, doc.y, { width });
    doc.moveDown(0.25);
  }
  if (limit.length || restricted.length) {
    const foods = [...new Set([...limit, ...restricted])].slice(0, 8);
    doc.fontSize(9.2).fillColor('#b45309').text(`限量或替换：${foods.join('、')}`, left, doc.y, { width });
    doc.moveDown(0.25);
  }
  if (!forbid.length && !limit.length && !restricted.length) {
    bullet('无需额外禁忌；不要自行服用保健品或偏方。');
  }

  heading('执行小技巧');
  tips.slice(0, 3).forEach(bullet);

  heading('监测与联系医护');
  monitoring.slice(0, 4).forEach(bullet);
  bullet('出现胸痛、呼吸困难、意识改变、严重低血糖等急症，立即拨打 120 或就近急诊。');

  doc.moveDown(0.7);
  doc
    .fontSize(8.2)
    .fillColor(muted)
    .text('本处方基于当前基础档案、最新体征/检验和生活方式记录综合生成；不替代面诊、诊断或处方。详细食物交换份和三日食谱可在平台“我的膳食处方”查看。', left, doc.y, { width });
  doc.text('如与已签名管理计划不一致，请以主管医师或临床营养师复核后的意见为准。', left, doc.y, { width });
  doc.moveDown(0.4);
  doc.fontSize(7.6).fillColor('#94a3b8').text('顺心健康 · 慢病协同管理平台 · 中国膳食知识库辅助生成', left, doc.y, { width });
  doc.end();
  return finished;
}
