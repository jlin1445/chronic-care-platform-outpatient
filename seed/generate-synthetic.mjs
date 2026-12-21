#!/usr/bin/env node
/**
 * 合成演示数据生成器（无外部依赖）
 * 用法：node seed/generate-synthetic.mjs
 * 输出：seed/synthetic-data.json
 *
 * 重要：患者姓名/临床数据均为虚构；机构名称、地址、电话来自天河区政府/区卫健局公开公告，
 * 仅用于首个实施配置演示。不得把真实患者数据写入本文件或 synthetic-data.json。
 */

import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = join(__dirname, "synthetic-data.json");
const BASE = new Date("2026-10-20T08:00:00+08:00");

function uuidFrom(seed) {
  const h = createHash("sha256").update(String(seed)).digest("hex");
  const variant = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function iso(daysAgo = 0, hour = 8, minute = 0) {
  const d = new Date(BASE);
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

function round(n, digits = 1) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

const org = {
  cityHealth: uuidFrom("org-guangzhou-health"),
  districtHealth: uuidFrom("org-tianhe-health"),
  jinan: uuidFrom("org-jinan"),
  people: uuidFrom("org-tianhe-people"),
  tcm: uuidFrom("org-tianhe-tcm"),
  mch: uuidFrom("org-tianhe-mch"),
  chc01: uuidFrom("org-chc-01"),
  chc02: uuidFrom("org-chc-02"),
  chc03: uuidFrom("org-chc-03"),
  chc04: uuidFrom("org-chc-04"),
  chc05: uuidFrom("org-chc-05"),
  chc06: uuidFrom("org-chc-06"),
  chc07: uuidFrom("org-chc-07"),
  chc08: uuidFrom("org-chc-08"),
  chc09: uuidFrom("org-chc-09"),
  chc10: uuidFrom("org-chc-10"),
  chc11: uuidFrom("org-chc-11"),
  chc12: uuidFrom("org-chc-12"),
  chc13: uuidFrom("org-chc-13"),
  cardiology: uuidFrom("org-cardiology"),
  endocrinology: uuidFrom("org-endocrinology"),
  nephrology: uuidFrom("org-nephrology"),
  pharmacy: uuidFrom("org-pharmacy"),
  generalPractice: uuidFrom("org-gp"),
  chronicCenter: uuidFrom("org-chronic-center"),
};

// 行政五级：市卫健 → 区卫健 → 三级 → 二级 → 一级
// 业务三级：三级 → 二级 → 一级（卫健部门不参与业务层级）
const organizations = [
  {
    id: org.cityHealth, type: "health_authority", adminLevel: "city_health", businessLevel: null,
    adminParentId: null, businessParentId: null,
    name: "广州市卫生健康委员会（演示）", shortName: "市卫健", regionCode: "440100",
  },
  {
    id: org.districtHealth, type: "health_authority", adminLevel: "district_health", businessLevel: null,
    adminParentId: org.cityHealth, businessParentId: null,
    name: "广州市天河区卫生健康局（演示）", shortName: "区卫健", regionCode: "440106",
  },
  {
    id: org.jinan, type: "hospital", adminLevel: "tertiary", businessLevel: "tertiary",
    adminParentId: org.districtHealth, businessParentId: null,
    name: "暨南大学附属第一医院（广州天河区城市医疗集团总医院）", shortName: "暨大附一",
    regionCode: "440106", isPlaceholder: false,
  },
  {
    id: org.people, type: "hospital", adminLevel: "secondary", businessLevel: "secondary",
    adminParentId: org.districtHealth, businessParentId: org.jinan,
    parentStatus: "reasoned_default_supervision", businessParentStatus: "configured_reference",
    name: "广州市天河区人民医院", shortName: "天河区人民医院", regionCode: "440106", isPlaceholder: false,
  },
  {
    id: org.tcm, type: "hospital", adminLevel: "secondary", businessLevel: "secondary",
    adminParentId: org.districtHealth, businessParentId: org.jinan,
    parentStatus: "reasoned_default_supervision", businessParentStatus: "configured_reference",
    name: "广州市天河区中医院", shortName: "天河区中医院", regionCode: "440106", isPlaceholder: false,
  },
  {
    id: org.mch, type: "hospital", adminLevel: "secondary", businessLevel: "secondary",
    adminParentId: org.districtHealth, businessParentId: org.jinan,
    parentStatus: "reasoned_default_supervision", businessParentStatus: "configured_reference",
    name: "广州市天河区妇幼保健院", shortName: "天河区妇幼保健院", regionCode: "440106", isPlaceholder: false,
  },
  ...[
    {
      key: "chc01",
      name: "广州市天河区沙河街道社区卫生服务中心", shortName: "沙河社区",
      address: "天河区先烈东横路10号4楼", phone: "13360564838",
    },
    {
      key: "chc02",
      name: "广州市天河区五山街道社区卫生服务中心", shortName: "五山社区",
      address: "天河区五山街岳洲路22号", phone: "020-85282686",
    },
    {
      key: "chc03",
      name: "广州市天河区车陂街道社区卫生服务中心", shortName: "车陂社区",
      address: "天河区旭景西街194号", phone: "020-82315957转8038",
    },
    {
      key: "chc04",
      name: "广州市天河区石牌街道社区卫生服务中心", shortName: "石牌社区",
      address: "天河区天河北路571号", phone: "020-62866120",
    },
    {
      key: "chc05",
      name: "广州市天河区天河南街道社区卫生服务中心", shortName: "天河南社区",
      address: "天河区黄埔大道西179号", phone: "020-82409200",
    },
    {
      key: "chc06",
      name: "广州市天河区林和街道社区卫生服务中心", shortName: "林和社区",
      address: "天河区天河北路382号", phone: "18902308319",
    },
    {
      key: "chc07",
      name: "广州市天河区沙东街道社区卫生服务中心", shortName: "沙东社区",
      address: "天河区广州大道北619号", phone: "020-83072419",
    },
    {
      key: "chc08",
      name: "广州市天河区棠下街道社区卫生服务中心", shortName: "棠下社区",
      address: "天河区棠下街棠下涌东路3号", phone: "020-89915841",
    },
    {
      key: "chc09",
      name: "广州市天河区棠下街道第二社区卫生服务中心", shortName: "棠下第二社区",
      address: "天河区中山大道西枫叶路天乐径2-1", phone: "020-38471779转8034",
    },
    {
      key: "chc10",
      name: "广州市天河区天园街道社区卫生服务中心", shortName: "天园社区",
      address: "天河区中山大道190号骏景花园和风街3号", phone: "18028886631",
    },
    {
      key: "chc11",
      name: "广州市天河区冼村街道社区卫生服务中心", shortName: "冼村社区",
      address: "天河区兴盛路10号", phone: "020-37067528",
    },
    {
      key: "chc12",
      name: "广州市天河区猎德街道社区卫生服务中心", shortName: "猎德社区",
      address: "天河区猎德街海文路9号1-3层（临江大道与猎德大道交汇处）", phone: "020-31035000",
    },
    {
      key: "chc13",
      name: "广州市天河区前进街道社区卫生服务中心", shortName: "前进社区",
      address: "天河区前进街桃园中路278号", phone: "020-32051519",
    },
  ].map((c) => ({
    id: org[c.key],
    type: "primary_care", adminLevel: "primary", businessLevel: "primary",
    adminParentId: org.districtHealth, businessParentId: org.jinan,
    parentStatus: "reasoned_default_supervision",
    businessParentStatus: "reasoned_default_group_lead",
    name: c.name, shortName: c.shortName,
    address: c.address, phone: c.phone,
    phoneStatus: "from_2025_delay_clinic_notice",
    regionCode: "440106", isPlaceholder: false,
    source: "docs/14-tianhe-community-health-centers.md",
  })),
  {
    id: org.cardiology, type: "department", adminLevel: null, businessLevel: null,
    adminParentId: org.jinan, businessParentId: org.jinan,
    name: "心内科", regionCode: "440106",
  },
  {
    id: org.endocrinology, type: "department", adminLevel: null, businessLevel: null,
    adminParentId: org.jinan, businessParentId: org.jinan,
    name: "内分泌科", regionCode: "440106",
  },
  {
    id: org.nephrology, type: "department", adminLevel: null, businessLevel: null,
    adminParentId: org.jinan, businessParentId: org.jinan,
    name: "肾内科", regionCode: "440106",
  },
  {
    id: org.pharmacy, type: "department", adminLevel: null, businessLevel: null,
    adminParentId: org.jinan, businessParentId: org.jinan,
    name: "药学部", regionCode: "440106",
  },
  {
    id: org.generalPractice, type: "department", adminLevel: null, businessLevel: null,
    adminParentId: org.chc01, businessParentId: org.chc01,
    name: "全科诊室（沙河社区）", regionCode: "440106",
  },
  {
    id: org.chronicCenter, type: "department", adminLevel: null, businessLevel: null,
    adminParentId: org.chc01, businessParentId: org.chc01,
    name: "慢病健康管理中心（沙河社区）", regionCode: "440106",
  },
];

const providers = [
  { id: uuidFrom("user-gp-li"), name: "李医生", role: "gp", orgId: org.generalPractice, title: "主治医师", specialty: "全科" },
  { id: uuidFrom("user-spec-zhang"), name: "张医生", role: "specialist", orgId: org.cardiology, title: "副主任医师", specialty: "心内科" },
  { id: uuidFrom("user-spec-chen"), name: "陈医生", role: "specialist", orgId: org.endocrinology, title: "主任医师", specialty: "内分泌" },
  { id: uuidFrom("user-spec-wang"), name: "王医生", role: "specialist", orgId: org.nephrology, title: "副主任医师", specialty: "肾内科" },
  { id: uuidFrom("user-hm-zhao"), name: "赵老师", role: "health_manager", orgId: org.chronicCenter, title: "健康管理师", specialty: "慢病管理" },
  { id: uuidFrom("user-hm-zhou"), name: "周老师", role: "health_manager", orgId: org.chronicCenter, title: "慢病护士", specialty: "护理" },
  { id: uuidFrom("user-pharm-sun"), name: "孙药师", role: "pharmacist", orgId: org.pharmacy, title: "主管药师", specialty: "临床药学" },
  { id: uuidFrom("user-admin-qian"), name: "钱管理员", role: "org_admin", orgId: org.chc01, title: "机构信息管理员", specialty: "管理" },
  { id: uuidFrom("user-admin-tianhe"), name: "天河区卫健管理员（演示）", role: "region_admin", orgId: org.districtHealth, title: "区级管理员", specialty: "卫生管理" },
  { id: uuidFrom("user-admin-guangzhou"), name: "广州市卫健管理员（演示）", role: "region_admin", orgId: org.cityHealth, title: "市级管理员", specialty: "卫生管理" },
];

const providerByName = Object.fromEntries(providers.map((p) => [p.name, p]));

const patients = [
  {
    key: "p01", name: "张*", sex: "male", birthYear: 1968, orgId: org.chc01,
    diseases: ["hypertension", "type_2_diabetes", "chronic_kidney_disease"],
    riskLevel: "very_high", scenario: "多病共管：高血压+T2DM+CKD G3a，eGFR 28，二甲双胍复核",
    meds: [
      { name: "氨氯地平", dose: "5 mg", frequency: "qd", status: "active" },
      { name: "二甲双胍", dose: "0.5 g", frequency: "bid", status: "active" },
      { name: "缬沙坦", dose: "80 mg", frequency: "qd", status: "active" },
    ],
    egfr: 28, uacr: 320, hba1c: 8.2, bp: [158, 96], glucose: 9.6,
  },
  {
    key: "p02", name: "李*", sex: "female", birthYear: 1960, orgId: org.chc02,
    diseases: ["hypertension"], riskLevel: "high",
    scenario: "重度血压升高但无症状，S1 复测",
    meds: [{ name: "硝苯地平控释片", dose: "30 mg", frequency: "qd", status: "active" }],
    bp: [182, 108],
  },
  {
    key: "p03", name: "王*", sex: "male", birthYear: 1964, orgId: org.chc03,
    diseases: ["hypertension", "coronary_heart_disease"], riskLevel: "very_high",
    scenario: "高血压 + 胸痛 30 分钟，S0 急症",
    meds: [
      { name: "阿司匹林", dose: "100 mg", frequency: "qd", status: "active" },
      { name: "阿托伐他汀", dose: "20 mg", frequency: "qn", status: "active" },
      { name: "美托洛尔", dose: "47.5 mg", frequency: "qd", status: "active" },
    ],
    bp: [176, 104], chestPainMinutes: 30,
  },
  {
    key: "p04", name: "陈*", sex: "female", birthYear: 1981, orgId: org.chc04,
    diseases: ["type_2_diabetes"], riskLevel: "moderate",
    scenario: "低血糖 3.2 mmol/L，使用胰岛素",
    meds: [{ name: "门冬胰岛素", dose: "8 U", frequency: "tid", status: "active" }],
    glucose: 3.2, hypoglycemia: true,
  },
  {
    key: "p05", name: "刘*", sex: "male", birthYear: 1956, orgId: org.chc05,
    diseases: ["copd"], riskLevel: "high",
    scenario: "COPD 急性加重，SpO2 86%",
    meds: [{ name: "噻托溴铵", dose: "18 μg", frequency: "qd", status: "active" }],
    spo2: 86,
  },
  {
    key: "p06", name: "赵*", sex: "female", birthYear: 1951, orgId: org.chc06,
    diseases: ["heart_failure", "hypertension"], riskLevel: "very_high",
    scenario: "心衰 3 天体重 +2.5 kg，气促",
    meds: [
      { name: "沙库巴曲缬沙坦", dose: "50 mg", frequency: "bid", status: "active" },
      { name: "呋塞米", dose: "20 mg", frequency: "qd", status: "active" },
    ],
    bp: [138, 82], weightGain3d: 2.5, dyspnea: true,
  },
  {
    key: "p07", name: "周*", sex: "male", birthYear: 1958, orgId: org.chc07,
    diseases: ["stroke", "atrial_fibrillation"], riskLevel: "very_high",
    scenario: "卒中二级预防，漏服抗凝药",
    meds: [{ name: "利伐沙班", dose: "15 mg", frequency: "qd", status: "active" }],
    missedDays: 9,
  },
  {
    key: "p08", name: "吴*", sex: "female", birthYear: 1974, orgId: org.chc08,
    diseases: ["obesity", "hypertension", "dyslipidemia"], riskLevel: "high",
    scenario: "肥胖+脂肪肝+高血压，体重管理",
    meds: [{ name: "缬沙坦", dose: "80 mg", frequency: "qd", status: "active" }],
    bp: [142, 90], bmi: 31.2, ldl: 3.8,
  },
  {
    key: "p09", name: "郑*", sex: "male", birthYear: 1946, orgId: org.chc09,
    diseases: ["hypertension", "chronic_kidney_disease"], riskLevel: "very_high",
    scenario: "80 岁多重用药+跌倒史",
    meds: [
      { name: "氨氯地平", dose: "5 mg", frequency: "qd", status: "active" },
      { name: "阿托伐他汀", dose: "20 mg", frequency: "qn", status: "active" },
      { name: "艾司唑仑", dose: "1 mg", frequency: "qn", status: "active" },
    ],
    bp: [146, 78], egfr: 52, fall: true,
  },
  {
    key: "p10", name: "孙*", sex: "female", birthYear: 1990, orgId: org.chc10,
    diseases: ["pregnancy_hypertension"], riskLevel: "very_high",
    scenario: "妊娠期高血压，头痛，S0 产科急诊",
    meds: [], bp: [152, 98], pregnant: true, headache: true,
  },
  {
    key: "p11", name: "何*", sex: "male", birthYear: 1976, orgId: org.chc11,
    diseases: ["chronic_kidney_disease", "hypertension"], riskLevel: "very_high",
    scenario: "CKD G4，K+ 6.2，S0",
    meds: [
      { name: "缬沙坦", dose: "80 mg", frequency: "qd", status: "active" },
      { name: "螺内酯", dose: "20 mg", frequency: "qd", status: "active" },
    ],
    bp: [150, 92], egfr: 22, potassium: 6.2,
  },
  {
    key: "p12", name: "冯*", sex: "female", birthYear: 1969, orgId: org.chc12,
    diseases: ["hypertension", "type_2_diabetes"], riskLevel: "high",
    scenario: "撤回共享同意，权限/审计演示",
    meds: [{ name: "氨氯地平", dose: "5 mg", frequency: "qd", status: "active" }],
    bp: [136, 84], consentRevoked: true,
  },
];

const users = [
  ...providers.map((p) => ({
    id: p.id,
    name: p.name,
    role: p.role,
    orgId: p.orgId,
    title: p.title,
    specialty: p.specialty,
    phoneMasked: "138****0000",
    status: "active",
    mfaEnabled: true,
  })),
  ...patients.map((p) => ({
    id: uuidFrom(`user-${p.key}`),
    name: p.name,
    role: "patient",
    orgId: p.orgId,
    phoneMasked: "139****0000",
    status: p.consentRevoked ? "active" : "active",
    mfaEnabled: false,
  })),
];

const patientRows = patients.map((p, idx) => ({
  id: uuidFrom(`patient-${p.key}`),
  userId: uuidFrom(`user-${p.key}`),
  mrn: `BJ${String(idx + 1).padStart(5, "0")}`,
  displayName: p.name,
  sex: p.sex,
  birthYear: p.birthYear,
  age: 2026 - p.birthYear,
  regionCode: "440106",
  primaryOrgId: p.orgId,
  status: p.consentRevoked ? "paused" : "active",
  riskLevel: p.riskLevel,
  diseases: p.diseases,
  scenario: p.scenario,
  synthetic: true,
  consents: p.consentRevoked
    ? [{ purpose: "care", version: "v1", grantedAt: iso(120), revokedAt: iso(2) }]
    : [{ purpose: "care", version: "v1", grantedAt: iso(120) }],
}));

const conditions = [];
for (const p of patients) {
  for (const d of p.diseases) {
    conditions.push({
      id: uuidFrom(`condition-${p.key}-${d}`),
      patientId: uuidFrom(`patient-${p.key}`),
      code: d,
      codeSystem: "internal",
      display: diseaseName(d),
      status: "active",
      confirmedAt: iso(100),
    });
  }
}

const observations = [];
for (const p of patients) {
  const pid = uuidFrom(`patient-${p.key}`);
  const bp = p.bp;
  if (bp) {
    for (let i = 0; i < 8; i++) {
      const jitter = i % 3 === 0 ? 4 : -2;
      observations.push({
        id: uuidFrom(`obs-${p.key}-bp-${i}`),
        patientId: pid,
        type: "blood_pressure",
        measuredAt: iso(14 - i * 2, 8, 10 + i),
        source: i === 0 ? "patient" : "device",
        quality: "valid",
        values: { systolic: bp[0] + jitter, diastolic: bp[1] + Math.round(jitter / 2), pulse: 72 + i },
        unit: "mmHg",
      });
    }
  }
  if (p.glucose != null) {
    observations.push({
      id: uuidFrom(`obs-${p.key}-glucose`),
      patientId: pid,
      type: "glucose",
      measuredAt: iso(0, 7, 30),
      source: "patient",
      quality: "valid",
      values: { value: p.glucose, unit: "mmol/L", kind: p.hypoglycemia ? "fasting" : "postprandial_2h" },
    });
  }
  if (p.spo2 != null) {
    observations.push({
      id: uuidFrom(`obs-${p.key}-spo2`),
      patientId: pid,
      type: "spo2",
      measuredAt: iso(0, 9, 5),
      source: "device",
      quality: "valid",
      values: { spo2: p.spo2, pulse: 96 },
    });
  }
  if (p.weightGain3d != null) {
    for (let i = 0; i < 4; i++) {
      observations.push({
        id: uuidFrom(`obs-${p.key}-weight-${i}`),
        patientId: pid,
        type: "weight",
        measuredAt: iso(3 - i, 7, 0),
        source: "device",
        quality: "valid",
        values: { weightKg: 62 + (p.weightGain3d * (3 - i)) / 3, waistCm: 92 },
      });
    }
  }
}

const medications = [];
for (const p of patients) {
  for (const m of p.meds) {
    medications.push({
      id: uuidFrom(`med-${p.key}-${m.name}`),
      patientId: uuidFrom(`patient-${p.key}`),
      name: m.name,
      dose: m.dose,
      frequency: m.frequency,
      status: m.status,
      source: "clinician",
    });
  }
}

const labs = [];
for (const p of patients) {
  const pid = uuidFrom(`patient-${p.key}`);
  if (p.egfr != null) {
    labs.push({ id: uuidFrom(`lab-${p.key}-egfr`), patientId: pid, code: "eGFR", value: p.egfr, unit: "mL/min/1.73m2", collectedAt: iso(5) });
  }
  if (p.uacr != null) {
    labs.push({ id: uuidFrom(`lab-${p.key}-uacr`), patientId: pid, code: "UACR", value: p.uacr, unit: "mg/g", collectedAt: iso(5) });
  }
  if (p.hba1c != null) {
    labs.push({ id: uuidFrom(`lab-${p.key}-hba1c`), patientId: pid, code: "HbA1c", value: p.hba1c, unit: "%", collectedAt: iso(12) });
  }
  if (p.potassium != null) {
    labs.push({ id: uuidFrom(`lab-${p.key}-k`), patientId: pid, code: "K", value: p.potassium, unit: "mmol/L", collectedAt: iso(1), critical: true });
  }
  if (p.ldl != null) {
    labs.push({ id: uuidFrom(`lab-${p.key}-ldl`), patientId: pid, code: "LDL-C", value: p.ldl, unit: "mmol/L", collectedAt: iso(20) });
  }
}

const alerts = [];
function addAlert(p, severity, ruleId, title, trigger, status = "open") {
  alerts.push({
    id: uuidFrom(`alert-${p.key}-${ruleId}`),
    patientId: uuidFrom(`patient-${p.key}`),
    severity,
    ruleId,
    ruleVersion: "1.0.0",
    title,
    trigger,
    status,
    assignedTo: status === "open" ? null : providerByName["李医生"].id,
    slaDueAt: iso(0, 8 + (severity === "S0" ? 0 : 4), 5),
    synthetic: true,
  });
}

addAlert(patients[2], "S0", "HTN-BP-001", "高血压伴胸痛", { systolic: 176, diastolic: 104, symptoms: ["chest_pain"], durationMinutes: 30 });
addAlert(patients[1], "S1", "HTN-BP-002", "无症状重度血压升高", { systolic: 182, diastolic: 108, symptoms: [] });
addAlert(patients[3], "S1", "DM-GLU-001", "低血糖", { glucose: 3.2, unit: "mmol/L", medication: "insulin" });
addAlert(patients[4], "S0", "COPD-SPO2-001", "COPD 严重低氧", { spo2: 86, symptoms: ["severe_dyspnea"] });
addAlert(patients[5], "S1", "HF-WT-001", "心衰体重快速增加", { weightGainKg3d: 2.5, symptoms: ["dyspnea"] });
addAlert(patients[10], "S0", "CKD-K-001", "严重高钾血症", { potassium: 6.2 });
addAlert(patients[9], "S0", "PREG-BP-001", "妊娠期高血压伴头痛", { systolic: 152, diastolic: 98, symptoms: ["headache"] });
addAlert(patients[0], "S2", "CKD-MET-001", "二甲双胍与肾功能", { egfr: 28, medication: "metformin" });

const tasks = [
  { key: "p01", type: "follow_up", title: "多病共管随访（血压+血糖+CKD）", dueAt: iso(-3, 9), priority: 80, status: "pending", assignedRole: "gp", sourceDiseases: ["hypertension", "type_2_diabetes", "chronic_kidney_disease"] },
  { key: "p02", type: "follow_up", title: "血压复测与当日联系", dueAt: iso(0, 12), priority: 95, status: "pending", assignedRole: "health_manager", sourceDiseases: ["hypertension"] },
  { key: "p03", type: "follow_up", title: "胸痛急诊后随访", dueAt: iso(-1, 9), priority: 100, status: "in_progress", assignedRole: "gp", sourceDiseases: ["hypertension", "coronary_heart_disease"] },
  { key: "p04", type: "education", title: "低血糖识别与 15-15 处理", dueAt: iso(-2, 9), priority: 40, status: "pending", assignedRole: "health_manager", sourceDiseases: ["type_2_diabetes"] },
  { key: "p07", type: "medication_review", title: "抗凝药漏服评估", dueAt: iso(0, 15), priority: 70, status: "pending", assignedRole: "pharmacist", sourceDiseases: ["stroke", "atrial_fibrillation"] },
  { key: "p09", type: "follow_up", title: "老年综合评估/跌倒风险", dueAt: iso(-6, 9), priority: 60, status: "overdue", assignedRole: "gp", sourceDiseases: ["hypertension", "chronic_kidney_disease"] },
].map((t) => ({
  id: uuidFrom(`task-${t.key}-${t.title}`),
  patientId: uuidFrom(`patient-${t.key}`),
  type: t.type,
  title: t.title,
  dueAt: t.dueAt,
  priority: t.priority,
  status: t.status,
  assignedRole: t.assignedRole,
  sourceDiseases: t.sourceDiseases,
}));

const analytics = {
  period: { from: "2026-07-01", to: "2026-09-30" },
  dataFreshness: iso(0, 6),
  metrics: [
    { code: "bp_control_rate", label: "血压达标率", numerator: 1820, denominator: 2400, value: 0.7583, ci95: [0.741, 0.775], definitionVersion: "2026.1" },
    { code: "hba1c_control_rate", label: "HbA1c 达标率", numerator: 960, denominator: 1400, value: 0.6857, ci95: [0.661, 0.710], definitionVersion: "2026.1" },
    { code: "follow_up_completion", label: "规范随访完成率", numerator: 3100, denominator: 3600, value: 0.8611, ci95: [0.849, 0.873], definitionVersion: "2026.1" },
    { code: "alert_sla", label: "预警 SLA 内处理率", numerator: 410, denominator: 450, value: 0.9111, ci95: [0.882, 0.935], definitionVersion: "2026.1" },
  ],
  suppression: { minCellSize: 10, suppressedCells: 3 },
};

function diseaseName(code) {
  const map = {
    hypertension: "高血压",
    type_2_diabetes: "2型糖尿病",
    dyslipidemia: "血脂异常",
    chronic_kidney_disease: "慢性肾脏病",
    copd: "慢性阻塞性肺疾病",
    coronary_heart_disease: "冠心病",
    stroke: "脑卒中",
    heart_failure: "心力衰竭",
    atrial_fibrillation: "心房颤动",
    obesity: "肥胖症",
    pregnancy_hypertension: "妊娠期高血压",
  };
  return map[code] ?? code;
}

const output = {
  meta: {
    generatedAt: new Date().toISOString(),
    synthetic: true,
    warning: "合成数据，仅用于开发/演示，不是真实患者。禁止替换为真实个人信息。",
    region: "广州市天河区",
    timezone: "Asia/Shanghai",
    timezoneNote: "广州使用 Asia/Shanghai（UTC+8，无夏令时）。",
    adminHierarchy: "市卫健 → 区卫健 → 三级 → 二级 → 一级",
    businessHierarchy: "三级 → 二级 → 一级",
    businessParentMapping: "reasoned_default_group_lead；13 家社区由集团总医院直管，待集团确认",
    baseDate: BASE.toISOString(),
    version: "0.4.0",
  },
  organizations,
  users,
  patients: patientRows,
  conditions,
  observations,
  labResults: labs,
  medications,
  alerts,
  tasks,
  analytics,
};

writeFileSync(OUT, JSON.stringify(output, null, 2) + "\n", "utf8");
console.log(`wrote ${OUT}`);
console.log(`organizations=${organizations.length} users=${users.length} patients=${patientRows.length} observations=${observations.length} labs=${labs.length} meds=${medications.length} alerts=${alerts.length} tasks=${tasks.length}`);
