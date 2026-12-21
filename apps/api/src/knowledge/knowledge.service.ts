import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { StoreService } from '../store/store.service';
import type { Patient } from '../store/store.types';
import { renderDietPrescriptionPdf } from './diet-prescription-pdf';
import { isPrimaryClinicianFor } from '../common/handover-access';
import { isCareAccessActive } from '../common/care-access';
import { AuthUser } from '../common/auth.types';

const DISEASE_MAP: Record<string, string> = {
  hypertension: 'hypertension',
  HTN: 'hypertension',
  type_2_diabetes: 't2dm',
  t2dm: 't2dm',
  T2DM: 't2dm',
  dyslipidemia: 'dyslipidemia',
  ckd: 'chronic-kidney-disease',
  CKD: 'chronic-kidney-disease',
  chronic_kidney_disease: 'chronic-kidney-disease',
  coronary_heart_disease: 'cad',
  stroke: 'ischemic-stroke',
  copd: 'copd',
  heart_failure: 'heart-failure',
  atrial_fibrillation: 'atrial-fibrillation',
  hyperuricemia: 'gout',
  osteoporosis: 'osteoporosis',
  asthma: 'asthma',
  thyroid_disease: 'hypothyroidism',
  depression: 'depression',
  rheumatoid_arthritis: 'rheumatoid-arthritis',
  obesity: 'obesity',
  sleep_apnea: 'osa',
};

const DISEASE_LABELS: Record<string, string> = {
  hypertension: '高血压',
  t2dm: '2 型糖尿病',
  dyslipidemia: '血脂异常',
  'chronic-kidney-disease': '慢性肾脏病',
  cad: '冠心病',
  'ischemic-stroke': '缺血性卒中',
  copd: '慢性阻塞性肺疾病',
  'heart-failure': '心力衰竭',
  'atrial-fibrillation': '心房颤动',
  gout: '高尿酸血症/痛风',
  osteoporosis: '骨质疏松症',
  asthma: '支气管哮喘',
  hypothyroidism: '甲状腺功能减退',
  depression: '抑郁障碍',
  'rheumatoid-arthritis': '类风湿关节炎',
  obesity: '肥胖症',
  osa: '睡眠呼吸暂停',
};

export interface CareGap {
  id: string;
  diseaseId: string;
  diseaseName: string;
  title: string;
  detail: string;
  priority: 'high' | 'medium' | 'low';
  category: 'monitoring' | 'screening' | 'follow_up' | 'control';
  knowledgeRef?: {
    diseaseId: string;
    sectionKey: string;
    title: string;
    version: string;
    reviewDue: string;
    citations: Array<{ ref: string; title: string; year?: number; url?: string }>;
  };
}

export interface KnowledgeCard {
  diseaseId: string;
  diseaseName: string;
  sectionKey: string;
  sectionTitle: string;
  summary: string;
  content: unknown;
  patientVisible: boolean;
  version: string;
  lastReviewed: string;
  reviewDue: string;
  citations: Array<{ ref: string; title: string; year?: number; url?: string }>;
}

export interface PatientEducationCard {
  id: string;
  diseaseId: string;
  diseaseName: string;
  sectionKey: string;
  title: string;
  summary: string;
  safety: boolean;
  version: string;
  reviewDue: string;
  citations: Array<{ ref: string; title: string; year?: number; url?: string }>;
}

export interface CarePlanDraft {
  title: string;
  goals: string[];
  monitoring: string[];
  lifestyle: string[];
  education: string[];
  followUp?: string;
  escalation?: string;
  notes?: string;
  requiresReview: boolean;
  generatedAt: string;
  sourceVersion: string;
  knowledgeRefs: Array<{
    diseaseId: string;
    sectionKey: string;
    version: string;
    reviewDue: string;
  }>;
}

export interface NutritionTarget {
  key: string;
  label: string;
  value: string;
  rationale: string;
}

export interface NutritionDraft {
  patient: {
    id: string;
    name: string;
    sex?: string;
    age?: number;
    heightCm?: number;
    weightKg?: number;
    bmi?: number;
    waistCm?: number;
    diseases: string[];
  };
  energyKcal: number;
  proteinG: { min: number; max: number };
  carbohydrateG: { min: number; max: number };
  fatG: { min: number; max: number };
  targets: NutritionTarget[];
  mealPattern: Array<{
    meal: string;
    energyKcal: number;
    staple: string;
    protein: string;
    vegetables: string;
  }>;
  avoid: string[];
  recommended: string[];
  monitoring: string[];
  redFlags: string[];
  dataGaps: string[];
  confidence: 'high' | 'medium' | 'low';
  knowledgeRefs: Array<{
    diseaseId: string;
    diseaseName: string;
    sectionKey: string;
    version: string;
    reviewDue: string;
    citations: Array<{ ref: string; title: string; year?: number; url?: string }>;
  }>;
  source: 'china-diet-kb' | 'local-rules';
  engine?: Record<string, unknown>;
  contentVersion: string;
  status: 'draft';
  requiresReview: true;
  generatedAt: string;
  disclaimer: string;
}

@Injectable()
export class KnowledgeService {
  private readonly baseUrl =
    process.env.KB_SERVICE_URL?.replace(/\/+$/, '') ??
    (process.env.NODE_ENV === 'production'
      ? 'http://kb-service:10300'
      : 'http://127.0.0.1:10300');
  private readonly token = process.env.KB_INTERNAL_TOKEN ?? '';

  constructor(private readonly store: StoreService) {}

  async search(q: string, disease?: string, section?: string, limit = 10) {
    const query = new URLSearchParams({
      q,
      limit: String(Math.max(1, Math.min(limit, 50))),
    });
    if (disease) query.set('disease', disease);
    if (section) query.set('section', section);
    return this.request(`/v1/knowledge/search?${query.toString()}`);
  }

  async entry(id: string) {
    if (!/^[a-z0-9-]+$/.test(id)) {
      throw new BadRequestException('知识条目 ID 不合法');
    }
    return this.request(`/v1/knowledge/entries/${encodeURIComponent(id)}`);
  }

  async contextForPatient(
    user: AuthUser,
    patientId: string,
    scene = 'patient360',
    limit = 8,
  ) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const diseases = (patient.diseases ?? [])
      .map((code) => DISEASE_MAP[code])
      .filter((code): code is string => Boolean(code));
    if (!diseases.length) {
      return {
        data: [],
        meta: {
          scene,
          count: 0,
          diseases: [],
          message: '当前患者病种尚未映射到知识库',
        },
      };
    }
    const response = await this.request('/v1/knowledge/context', {
      method: 'POST',
      body: JSON.stringify({
        diseases,
        scene,
        sections:
          scene === 'alert'
            ? ['red_flags', 'management', 'referral']
            : scene === 'care_plan'
              ? ['management', 'treatment', 'education', 'referral']
              : scene === 'patient_education'
                ? ['education', 'management', 'red_flags']
                : undefined,
        limit: Math.max(1, Math.min(limit, 30)),
      }),
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'knowledge.context.view',
      resourceType: 'knowledge',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: JSON.stringify({ scene, diseases }),
    });
    return {
      ...response,
      meta: {
        ...response.meta,
        patientId: patient.id,
        diseases,
        scene,
      },
    };
  }

  async patientEducation(user: AuthUser) {
    const patient = await this.store.getPatientByUserId(user.userId);
    if (!patient) throw new NotFoundException('Patient profile not found');
    const diseases = (patient.diseases ?? [])
      .map((code) => DISEASE_MAP[code])
      .filter((code): code is string => Boolean(code));
    if (!diseases.length) {
      return {
        data: [] as PatientEducationCard[],
        meta: {
          scene: 'patient_education',
          count: 0,
          diseases: [],
          message: '当前病种尚未映射到健康教育内容',
        },
        disclaimer:
          '内容用于健康教育，不替代医生诊疗。如出现胸痛、呼吸困难、意识改变等急症，请立即拨打 120。',
      };
    }
    const response = await this.request('/v1/knowledge/context', {
      method: 'POST',
      body: JSON.stringify({
        diseases,
        scene: 'patient_education',
        sections: ['education', 'red_flags'],
        limit: 6,
      }),
    });
    const cards = (response.data as KnowledgeCard[])
      .filter(
        (card) =>
          card.patientVisible &&
          ['education', 'red_flags'].includes(card.sectionKey),
      )
      .map((card) => ({
        id: `${card.diseaseId}:${card.sectionKey}`,
        diseaseId: card.diseaseId,
        diseaseName: card.diseaseName,
        sectionKey: card.sectionKey,
        title: card.sectionTitle || card.diseaseName,
        summary: card.summary,
        safety: card.sectionKey === 'red_flags',
        version: card.version,
        reviewDue: card.reviewDue,
        citations: (card.citations ?? []).slice(0, 2),
      }))
      .slice(0, 6);
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'knowledge.patient_education.view',
      resourceType: 'knowledge',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: JSON.stringify({ scene: 'patient_education', diseases }),
    });
    return {
      data: cards,
      meta: {
        ...response.meta,
        patientId: patient.id,
        diseases,
        scene: 'patient_education',
        count: cards.length,
      },
      disclaimer:
        '内容用于健康教育，不替代医生诊疗。如出现胸痛、呼吸困难、意识改变等急症，请立即拨打 120。',
    };
  }

  async patientLifestyleAdvice(user: AuthUser) {
    const patient = await this.store.getPatientByUserId(user.userId);
    if (!patient) throw new NotFoundException('Patient profile not found');
    const diseases = [
      ...new Set(
        (patient.diseases ?? [])
          .map((code) => DISEASE_MAP[code])
          .filter((code): code is string => Boolean(code)),
      ),
    ];
    const definitions = [
      {
        key: 'exercise',
        title: '运动',
        patterns: [/运动|锻炼|快走|慢跑|游泳|骑车|抗阻|久坐|身体活动/],
        include: /每周|每次|分钟|天|次|避免|坚持|进行|快走|慢跑|游泳|骑车|抗阻|久坐|活动/,
        exclude: /诊断|定义|研究|药物|剂量|HbA1c|mmol\/L|控制目标/,
        general:
          '在医护评估后逐步增加活动，可从快走等中等强度运动开始；具体强度和总量由医护根据心肺、关节和血糖情况确定。',
      },
      {
        key: 'diet',
        title: '饮食',
        patterns: [/饮食|膳食|主食|蔬菜|水果|食盐|限盐|盐|含糖饮料|饮料|脂肪|蛋白|热量|营养|全谷物|杂豆|食用油/],
        include: /控制|限制|增加|少吃|多吃|选择|每日|每周|保持|总量|搭配|摄入|食用|优先/,
        exclude: /诊断|定义|研究|药物|剂量|HbA1c|mmol\/L|控制目标/,
        general:
          '保持规律进餐，少盐少糖、增加蔬菜和全谷物、适量优质蛋白；具体能量和蛋白目标请医护结合病情评估。',
      },
      {
        key: 'rest',
        title: '作息与休息',
        patterns: [/睡眠|作息|休息|失眠|打鼾|嗜睡/],
        include: /保持|保证|规律|避免|筛查|评估|治疗|小时|失眠|打鼾|作息/,
        exclude: /诊断|定义|研究|药物|剂量|HbA1c|mmol\/L|控制目标/,
        general:
          '保持规律作息，成年人一般每晚 7–8 小时睡眠；如长期失眠、打鼾或白天嗜睡，请主动告知医护进一步评估。',
      },
      {
        key: 'psych',
        title: '心理与情绪',
        patterns: [/心理|情绪|压力|焦虑|抑郁|精神/],
        include: /减轻|缓解|保持|支持|评估|关注|影响|告诉|转介|平衡/,
        exclude: /诊断|定义|研究|药物|剂量|HbA1c|mmol\/L|控制目标/,
        general:
          '长期压力、焦虑或情绪低落会影响慢病管理。若持续两周以上或影响睡眠、食欲和日常活动，请主动告诉医护，必要时转介心理支持。',
      },
    ] as const;
    const categories = definitions.map((definition) => ({
      key: definition.key,
      title: definition.title,
      items: [] as Array<{
        text: string;
        diseaseId: string;
        diseaseName: string;
        sectionKey: string;
        version: string;
        reviewDue: string;
        citations: Array<{ ref: string; title: string; year?: number; url?: string }>;
        general: boolean;
      }>,
    }));
    const seen = new Set<string>();
    try {
      for (const diseaseId of diseases) {
        const response = (await this.entry(diseaseId)) as {
          data?: {
            id?: string;
            name?: string;
            version?: string;
            reviewDue?: string;
            sections?: Array<{ key: string; text?: string }>;
            sources?: Array<{ ref: string; title: string; year?: number; url?: string }>;
          };
        };
        const entry = response.data;
        if (!entry?.sections) continue;
        const sections = [...entry.sections].sort((a, b) => {
          const order = ['education', 'management', 'treatment', 'prevention'];
          return order.indexOf(a.key) - order.indexOf(b.key);
        });
        for (const section of sections) {
          if (!['education', 'management', 'treatment', 'prevention'].includes(section.key)) {
            continue;
          }
          const sentences = String(section.text ?? '')
            .split(/[。；\n]+/)
            .map((item) => item.replace(/\s+/g, ' ').trim())
            .filter((item) => item.length >= 8 && item.length <= 220);
          for (const sentence of sentences) {
            const definition = definitions.find(
              (item) =>
                item.patterns.some((pattern) => pattern.test(sentence)) &&
                item.include.test(sentence) &&
                !item.exclude.test(sentence),
            );
            if (!definition) continue;
            const category = categories.find((item) => item.key === definition.key);
            if (!category || category.items.length >= 2) continue;
            const dedupe = `${definition.key}:${sentence}`;
            if (seen.has(dedupe)) continue;
            seen.add(dedupe);
            category.items.push({
              text: sentence,
              diseaseId,
              diseaseName: entry.name ?? DISEASE_LABELS[diseaseId] ?? diseaseId,
              sectionKey: section.key,
              version: entry.version ?? '',
              reviewDue: entry.reviewDue ?? '',
              citations: (entry.sources ?? []).slice(0, 2),
              general: false,
            });
          }
        }
      }
    } catch {
      // Keep safe generic prompts when the knowledge service is unavailable.
    }
    for (const category of categories) {
      if (category.items.length) continue;
      const definition = definitions.find((item) => item.key === category.key);
      category.items.push({
        text: definition?.general ?? '',
        diseaseId: '',
        diseaseName: '通用健康管理提示',
        sectionKey: '',
        version: '',
        reviewDue: '',
        citations: [],
        general: true,
      });
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'knowledge.lifestyle_advice.view',
      resourceType: 'knowledge',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: JSON.stringify({ diseases }),
    });
    return {
      categories,
      meta: {
        diseases,
        contentVersion: categories
          .flatMap((item) => item.items)
          .find((item) => !item.general)?.version ?? '',
        source: diseases.length ? 'slow-disease-kb' : 'generic',
      },
      disclaimer:
        '内容用于健康教育，具体运动强度、饮食量和心理支持方案请由医护结合病情评估；不替代诊疗。',
    };
  }

  private async currentDietPatient(patient: Patient) {
    const [baseline, measurements, labResults, lifestyles] = await Promise.all([
      this.store.getBaseline(patient.id),
      this.store.listMeasurements(patient.id),
      this.store.listLabResults(patient.id),
      this.store.listLifestyleRecords(patient.id, 1),
    ]);
    const number = (value: unknown) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
    };
    const latestMeasurement = (type: string) =>
      measurements
        .filter((item) => item.type === type)
        .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt))[0];
    const latestWeight = number(latestMeasurement('weight')?.values.weightKg);
    const weightKg = latestWeight ?? baseline?.weightKg;
    const heightCm = baseline?.heightCm;
    const waistCm =
      baseline?.waistCm ??
      number(latestMeasurement('weight')?.context?.waistCm);
    const age =
      baseline?.age ??
      (patient.birthDate
        ? Math.max(
            0,
            Math.floor(
              (Date.now() - new Date(patient.birthDate).getTime()) /
                (365.25 * 24 * 3600 * 1000),
            ),
          )
        : undefined);
    const knownSex = [patient.sex, baseline?.sex].find(
      (value) => value === 'male' || value === 'female',
    );
    const sex =
      knownSex === 'male' || knownSex === 'female' ? knownSex : 'unknown';
    const latestLab = (patterns: RegExp[]) =>
      labResults
        .filter((item) =>
          patterns.some((pattern) => pattern.test(String(item.code))),
        )
        .sort((a, b) => b.collectedAt.localeCompare(a.collectedAt))[0];
    const egfr = number(latestLab([/egfr/i, /gfr/i])?.valueNum);
    const hba1c = number(latestLab([/hba1c/i, /a1c/i])?.valueNum);
    const ldl = number(latestLab([/ldl/i])?.valueNum);
    const potassium = number(
      latestLab([/potassium/i, /^k\+?$/i])?.valueNum,
    );
    const uricAcid = number(latestLab([/uric/i])?.valueNum);
    const albumin = number(latestLab([/albumin/i])?.valueNum);
    const diseases = [
      ...new Set(
        (patient.diseases ?? [])
          .map((code) => DISEASE_MAP[code])
          .filter((code): code is string => Boolean(code)),
      ),
    ];
    const diet = (lifestyles[0]?.data?.diet ?? {}) as Record<string, unknown>;
    const activity = (lifestyles[0]?.data?.activity ?? {}) as Record<
      string,
      unknown
    >;
    const activityDays = number(activity.daysPerWeek);
    const activityMinutes = number(activity.minutesPerDay);
    const weightPoints = measurements
      .filter(
        (item) =>
          item.type === 'weight' &&
          Number.isFinite(Number(item.values?.weightKg)),
      )
      .map((item) => ({
        at: item.measuredAt,
        value: Number(item.values.weightKg),
      }))
      .sort((a, b) => a.at.localeCompare(b.at));
    const recentWeight = weightPoints.filter(
      (item) => Date.now() - new Date(item.at).getTime() <= 180 * 86_400_000,
    );
    const weightChange6m =
      recentWeight.length >= 2 && recentWeight[0].value > 0
        ? Math.round(
            ((recentWeight[recentWeight.length - 1].value -
              recentWeight[0].value) /
              recentWeight[0].value) *
              1000,
          ) / 10
        : undefined;
    const bp = latestMeasurement('blood_pressure')?.values;
    const dietTaboos = String(diet.taboos ?? '').trim();
    const dietPreferences = String(diet.preferences ?? '').trim();
    const chewing = String(diet.chewing ?? 'unknown');
    const dietPatient = {
      name: patient.name,
      sex,
      age: age ?? 50,
      height_cm: heightCm ?? null,
      weight_kg: weightKg ?? null,
      waist_cm: waistCm ?? null,
      weight_change_6m_pct: weightChange6m ?? null,
      activity:
        (activityDays ?? 0) >= 5 && (activityMinutes ?? 0) >= 30
          ? 'moderate'
          : 'light',
      diseases: diseases
        .map((disease) =>
          disease === 't2dm'
            ? 'diabetes'
            : disease === 'gout'
              ? 'hyperuricemia'
              : disease === 'chronic-kidney-disease'
                ? 'ckd'
                : disease === 'heart-failure'
                  ? 'heart_failure'
                  : disease,
        )
        .filter((disease) =>
          [
            'diabetes',
            'hypertension',
            'dyslipidemia',
            'hyperuricemia',
            'obesity',
            'ckd',
            'heart_failure',
            'copd',
          ].includes(disease),
        ),
      egfr: egfr ?? null,
      hba1c_pct: hba1c ?? null,
      ldl_mmol_l: ldl ?? null,
      potassium_mmol_l: potassium ?? null,
      uric_acid_umol_l: uricAcid ?? null,
      albumin_g_l: albumin ?? null,
      bp_systolic: number(bp?.systolic) ?? null,
      bp_diastolic: number(bp?.diastolic) ?? null,
      food_allergy: [
        ...(baseline?.allergies ?? []),
        dietTaboos,
      ]
        .filter(Boolean)
        .join('、'),
      food_preference: dietPreferences,
      diet_habit: dietTaboos,
      dysphagia: chewing === 'difficult',
      visit_date: new Date().toISOString().slice(0, 10),
      notes: '由慢病协同管理平台按当前档案与最新健康记录生成',
    };
    return {
      dietPatient,
      sexLabel:
        sex === 'male' ? '男' : sex === 'female' ? '女' : '未填写/未知',
    };
  }

  async patientDietPlanPdf(user: AuthUser) {
    const patient = await this.store.getPatientByUserId(user.userId);
    if (!patient) throw new NotFoundException('Patient profile not found');
    const plan = await this.store.getActiveCarePlan(patient.id);
    const dietPlan = plan?.dietPlan as Record<string, any> | undefined;
    if (!plan || !dietPlan) {
      throw new NotFoundException('当前没有可下载的膳食处方，请先由医护签名发布');
    }
    const current = await this.currentDietPatient(patient);
    let fresh: {
      plan?: Record<string, any>;
      prescription?: Record<string, any>;
    };
    try {
      fresh = (await this.dietPlan(current.dietPatient)) as {
        plan?: Record<string, any>;
        prescription?: Record<string, any>;
      };
    } catch {
      throw new BadGatewayException(
        '最新个性化膳食处方生成失败，请稍后重试；如持续失败请医护重新生成',
      );
    }
    const rawPlan = fresh.plan;
    const prescription = fresh.prescription;
    if (!rawPlan || !prescription) {
      throw new BadGatewayException('最新个性化膳食处方数据不完整');
    }
    if (prescription.ok === false) {
      throw new BadRequestException('膳食处方食谱尚未生成完整，暂不能下载 PDF');
    }
    const pdf = await renderDietPrescriptionPdf({
      patientName: patient.name,
      plan: rawPlan,
      prescription,
      generatedAt: new Date().toISOString(),
      sexLabel: current.sexLabel,
      hba1c: current.dietPatient.hba1c_pct ?? undefined,
      ldl: current.dietPatient.ldl_mmol_l ?? undefined,
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'knowledge.diet_plan.pdf',
      resourceType: 'knowledge',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: JSON.stringify({
        signedPlanId: plan.id,
        signedPlanVersion: plan.version,
        dataSource: 'current-patient-data',
        format: 'concise-action-plan',
      }),
    });
    return pdf;
  }

  async nutritionDraft(user: AuthUser, patientId: string) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const internalId = patient.id;
    const access = await this.store.listPatientCareAccess();
    const visible =
      (await isPrimaryClinicianFor(this.store, user.userId, internalId)) ||
      access.some(
        (item) =>
          item.patientId === internalId &&
          isCareAccessActive(item) &&
          item.userId === user.userId,
      );
    if (!visible) throw new NotFoundException('Patient not found');

    const [baseline, measurements, labResults, lifestyles] = await Promise.all([
      this.store.getBaseline(internalId),
      this.store.listMeasurements(internalId),
      this.store.listLabResults(internalId),
      this.store.listLifestyleRecords(internalId, 1),
    ]);
    const number = (value: unknown) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
    };
    const latestMeasurement = (type: string) =>
      measurements
        .filter((item) => item.type === type)
        .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt))[0];
    const latestWeight = number(latestMeasurement('weight')?.values.weightKg);
    const weightKg = latestWeight ?? baseline?.weightKg;
    const weightPoints = measurements
      .filter(
        (item) =>
          item.type === 'weight' &&
          Number.isFinite(Number(item.values?.weightKg)),
      )
      .map((item) => ({
        at: item.measuredAt,
        value: Number(item.values.weightKg),
      }))
      .sort((a, b) => a.at.localeCompare(b.at));
    const recentWeight = weightPoints.filter(
      (item) => Date.now() - new Date(item.at).getTime() <= 180 * 86_400_000,
    );
    const weightChange6m =
      recentWeight.length >= 2 && recentWeight[0].value > 0
        ? Math.round(
            ((recentWeight[recentWeight.length - 1].value -
              recentWeight[0].value) /
              recentWeight[0].value) *
              1000,
          ) / 10
        : undefined;
    const heightCm = baseline?.heightCm;
    const waistCm = baseline?.waistCm ?? number(latestMeasurement('weight')?.context?.waistCm);
    const age =
      baseline?.age ??
      (patient.birthDate
        ? Math.max(
            0,
            Math.floor(
              (Date.now() - new Date(patient.birthDate).getTime()) /
                (365.25 * 24 * 3600 * 1000),
            ),
          )
        : undefined);
    const sex =
      patient.sex === 'male' || patient.sex === 'female'
        ? patient.sex
        : (baseline?.sex ?? patient.sex);
    const bmi =
      heightCm && weightKg
        ? Math.round((weightKg / (heightCm / 100) ** 2) * 10) / 10
        : baseline?.bmi;
    const latestLab = (patterns: RegExp[]) =>
      labResults
        .filter((item) => patterns.some((pattern) => pattern.test(String(item.code))))
        .sort((a, b) => b.collectedAt.localeCompare(a.collectedAt))[0];
    const egfr = number(latestLab([/egfr/i, /gfr/i])?.valueNum);
    const hba1c = number(latestLab([/hba1c/i, /a1c/i])?.valueNum);
    const ldl = number(latestLab([/ldl/i])?.valueNum);
    const potassium = number(latestLab([/potassium/i, /^k\+?$/i])?.valueNum);
    const uricAcid = number(latestLab([/uric/i])?.valueNum);
    const albumin = number(latestLab([/albumin/i])?.valueNum);
    const diseases = [
      ...new Set(
        (patient.diseases ?? [])
          .map((code) => DISEASE_MAP[code])
          .filter((code): code is string => Boolean(code)),
      ),
    ];
    const diseaseNames = diseases.map((code) => DISEASE_LABELS[code] ?? code);
    const has = (code: string) => diseases.includes(code);
    const diet = (lifestyles[0]?.data?.diet ?? {}) as Record<string, unknown>;
    const activity = (lifestyles[0]?.data?.activity ?? {}) as Record<string, unknown>;
    const dietRecorded = Object.values(diet).some((value) => value !== undefined && value !== '');
    const dietPreferences = String(diet.preferences ?? '').trim();
    const dietTaboos = String(diet.taboos ?? '').trim();
    const chewing = String(diet.chewing ?? 'unknown');
    const dataGaps: string[] = [];
    if (!heightCm) dataGaps.push('缺少身高，能量目标只能按体重粗算');
    if (!weightKg) dataGaps.push('缺少体重，无法计算 BMI 和能量目标');
    if (!dietRecorded) dataGaps.push('缺少近期膳食打卡，盐、油、蔬菜和含糖饮料建议为通用范围');
    if (has('chronic-kidney-disease') && !egfr) dataGaps.push('缺少 eGFR，暂不能确定蛋白质和钾的限制程度');
    if (has('t2dm') && !hba1c) dataGaps.push('缺少 HbA1c，碳水目标按一般糖尿病原则估算');
    if (has('dyslipidemia') && !ldl) dataGaps.push('缺少 LDL-C，脂肪目标按一般血脂管理原则估算');
    if (!baseline?.allergies?.length) dataGaps.push('未记录食物过敏史，需医护复核');
    if (sex !== 'male' && sex !== 'female') {
      dataGaps.push('性别未填写，能量估算暂按女性参数，需医护复核');
    }

    const activityDays = number(activity.daysPerWeek);
    const activityMinutes = number(activity.minutesPerDay);
    const sedentaryHours = number(activity.sedentaryHours);
    let activityFactor = 1.2;
    if ((activityDays ?? 0) >= 5 && (activityMinutes ?? 0) >= 30) activityFactor = 1.55;
    else if ((activityDays ?? 0) >= 3) activityFactor = 1.375;
    else if ((sedentaryHours ?? 0) >= 8) activityFactor = 1.2;
    const sexFactor = sex === 'male' ? 5 : -161;
    const bmr =
      weightKg && heightCm && age
        ? 10 * weightKg + 6.25 * heightCm - 5 * age + sexFactor
        : undefined;
    let energyKcal = bmr ? bmr * activityFactor : weightKg ? weightKg * 25 : 1600;
    if (bmi && bmi >= 28) energyKcal -= 500;
    else if (bmi && bmi >= 24) energyKcal -= 400;
    else if (bmi && bmi < 18.5) energyKcal += 300;
    energyKcal = Math.max(sex === 'male' ? 1500 : 1200, Math.round(energyKcal / 50) * 50);
    const referenceWeight =
      heightCm && bmi && bmi > 28 ? 24 * (heightCm / 100) ** 2 : weightKg;
    const proteinBase = referenceWeight ?? 60;
    let proteinMin = 1.0;
    let proteinMax = 1.2;
    let proteinNote = '一般慢病成人按 1.0–1.2 g/kg 参考，具体结合肾功能和年龄调整';
    if (egfr !== undefined && egfr < 30) {
      proteinMin = 0.6;
      proteinMax = 0.6;
      proteinNote = 'eGFR<30：低蛋白膳食需肾内科/营养科制定，本草案不直接作为治疗处方';
    } else if (egfr !== undefined && egfr < 60) {
      proteinMin = 0.6;
      proteinMax = 0.8;
      proteinNote = 'eGFR 30–59：适度低蛋白，需结合白蛋白、体重和是否透析个体化';
    }
    const proteinG = {
      min: Math.max(30, Math.round(proteinBase * proteinMin)),
      max: Math.max(35, Math.round(proteinBase * proteinMax)),
    };
    const carbRatio = has('t2dm') ? [0.45, 0.5] : [0.5, 0.55];
    const fatRatio = ldl !== undefined && ldl >= 2.6 ? [0.2, 0.25] : [0.25, 0.3];
    const carbohydrateG = {
      min: Math.round((energyKcal * carbRatio[0]) / 4),
      max: Math.round((energyKcal * carbRatio[1]) / 4),
    };
    const fatG = {
      min: Math.round((energyKcal * fatRatio[0]) / 9),
      max: Math.round((energyKcal * fatRatio[1]) / 9),
    };
    const saltLimit = has('hypertension') || has('chronic-kidney-disease') || has('heart-failure');
    const potassiumRestricted =
      (egfr !== undefined && egfr < 45) || (potassium !== undefined && potassium > 5);
    const targets: NutritionTarget[] = [
      {
        key: 'energy',
        label: '每日能量',
        value: `${energyKcal} kcal`,
        rationale: bmi
          ? `按 BMI ${bmi} 和活动水平估算${bmi >= 24 ? '，包含减重能量缺口' : ''}`
          : '缺少身高，按体重粗算，需复核',
      },
      {
        key: 'protein',
        label: '蛋白质',
        value: `${proteinG.min}–${proteinG.max} g/日`,
        rationale: proteinNote,
      },
      {
        key: 'carbohydrate',
        label: '碳水化合物',
        value: `${carbohydrateG.min}–${carbohydrateG.max} g/日`,
        rationale: has('t2dm') ? '糖尿病原则：控制总量、优先全谷物和杂豆' : '均衡膳食原则',
      },
      {
        key: 'fat',
        label: '脂肪',
        value: `${fatG.min}–${fatG.max} g/日`,
        rationale: ldl !== undefined && ldl >= 2.6 ? 'LDL-C 偏高：减少饱和脂肪，优先不饱和脂肪' : '控制总量，少油炸',
      },
      { key: 'fiber', label: '膳食纤维', value: '25–30 g/日', rationale: '全谷物、杂豆、蔬菜和适量水果' },
      {
        key: 'salt',
        label: '食盐',
        value: saltLimit ? '＜5 g/日' : '＜5 g/日（建议）',
        rationale: saltLimit ? '高血压/CKD/心衰患者优先限盐' : '一般人群限盐上限',
      },
      {
        key: 'potassium',
        label: '钾',
        value: potassiumRestricted ? '限制高钾食物，具体量由专科确定' : '不常规限制',
        rationale: potassiumRestricted
          ? `eGFR ${egfr ?? '未填'}、血钾 ${potassium ?? '未填'}，需防高钾`
          : '优先新鲜蔬菜水果，除非医护另有要求',
      },
      {
        key: 'phosphorus',
        label: '磷',
        value: egfr !== undefined && egfr < 45 ? '限制加工食品和含磷添加剂' : '无特殊限制',
        rationale: egfr !== undefined && egfr < 45 ? 'CKD 中晚期注意磷负荷' : '以天然食物为主',
      },
    ];
    const mealPattern = [
      {
        meal: '早餐',
        energyKcal: Math.round(energyKcal * 0.3),
        staple: '全谷物/杂豆 50–75 g（生重）',
        protein: '鸡蛋 1 个 + 牛奶 200 ml（过敏者替换）',
        vegetables: '蔬菜 100 g',
      },
      {
        meal: '午餐',
        energyKcal: Math.round(energyKcal * 0.4),
        staple: '杂粮饭 75–100 g（生重）',
        protein: '鱼/禽/瘦肉 50–75 g',
        vegetables: '蔬菜 200 g',
      },
      {
        meal: '晚餐',
        energyKcal: Math.round(energyKcal * 0.3),
        staple: '杂粮饭 50–75 g（生重）',
        protein: '豆制品或鱼/禽 50–75 g',
        vegetables: '蔬菜 200 g',
      },
    ];
    const avoid = new Set<string>();
    for (const allergy of baseline?.allergies ?? []) {
      if (allergy.trim()) avoid.add(`过敏/不耐受：${allergy.trim()}`);
    }
    if (has('hypertension') || has('heart-failure')) {
      avoid.add('咸菜、腊肉、香肠、方便面、浓汤和大量酱油');
    }
    if (has('t2dm')) {
      avoid.add('含糖饮料、精制糖、甜点和油炸食品');
    }
    if (has('dyslipidemia')) {
      avoid.add('动物油、肥肉、油炸食品和起酥点心');
    }
    if (has('chronic-kidney-disease')) {
      avoid.add('低钠盐（常含钾）和加工食品中的含磷添加剂');
      if (potassiumRestricted) {
        avoid.add('高钾食物需限量：香蕉、橙子、土豆、番茄、坚果、菌菇和浓菜汤');
      }
    }
    if (has('gout') || (uricAcid !== undefined && uricAcid > 420)) {
      avoid.add('动物内脏、浓肉汤、部分海鲜和啤酒');
    }
    const recommended = [
      '每餐先吃蔬菜，再吃蛋白质，最后吃主食，细嚼慢咽',
      '主食优先全谷物、杂豆，避免单一精白米面',
      '每天蔬菜 300–500 g，水果 200 g 左右，分次吃',
      '烹调油 20–25 g/日，优先蒸、煮、炖、快炒',
      '规律三餐，不跳餐；使用胰岛素或磺脲类药物者随身备糖',
    ];
    const monitoring = [
      '每周固定时间称重并记录，减重速度以每周 0.5–1 kg 为宜',
      '按医护计划测血压、血糖；出现低血糖或明显波动及时反馈',
      '2–4 周复评饮食执行情况，根据体重、腰围和检验结果调整',
    ];
    const redFlags: string[] = [];
    if (egfr !== undefined && egfr < 30) redFlags.push('eGFR<30：需肾内科/营养科制定治疗膳食，本草案仅作参考');
    if (potassium !== undefined && potassium > 5.5) redFlags.push('血钾>5.5 mmol/L：先处理高钾，暂不自行增加高钾食物');
    if (albumin !== undefined && albumin < 30) redFlags.push('白蛋白<30 g/L：需评估营养风险，不建议自行限制蛋白');
    if (has('heart-failure')) redFlags.push('心衰患者液体和盐的限制按心内科方案执行');
    if (has('gout') && uricAcid !== undefined && uricAcid > 540) redFlags.push('尿酸明显升高：需降尿酸治疗和专科饮食指导');
    if (!redFlags.length) redFlags.push('无当前绝对禁忌；具体方案仍需医护结合病情确认');
    const confidence: NutritionDraft['confidence'] =
      dataGaps.length <= 1 ? 'high' : dataGaps.length <= 3 ? 'medium' : 'low';
    const knowledgeRefs: NutritionDraft['knowledgeRefs'] = [];
    let contentVersion = '';
    for (const diseaseId of diseases) {
      try {
        const response = (await this.entry(diseaseId)) as {
          data?: {
            name?: string;
            version?: string;
            reviewDue?: string;
            sections?: Array<{ key: string; text?: string }>;
            sources?: Array<{ ref: string; title: string; year?: number; url?: string }>;
          };
        };
        const entry = response.data;
        if (!entry) continue;
        const section = entry.sections?.find((item) =>
          ['education', 'treatment', 'management'].includes(item.key),
        );
        if (!section) continue;
        contentVersion = contentVersion || entry.version || '';
        knowledgeRefs.push({
          diseaseId,
          diseaseName: entry.name ?? DISEASE_LABELS[diseaseId] ?? diseaseId,
          sectionKey: section.key,
          version: entry.version ?? '',
          reviewDue: entry.reviewDue ?? '',
          citations: (entry.sources ?? []).slice(0, 2),
        });
      } catch {
        // The draft remains usable without KB citations; the UI shows the coverage.
      }
    }
    let source: NutritionDraft['source'] = 'local-rules';
    let engine: Record<string, unknown> | undefined;
    try {
      const dietPatient = {
        name: patient.name,
        sex: sex === 'male' ? 'male' : sex === 'female' ? 'female' : 'unknown',
        age: age ?? 50,
        height_cm: heightCm ?? null,
        weight_kg: weightKg ?? null,
        waist_cm: waistCm ?? null,
        weight_change_6m_pct: weightChange6m ?? null,
        activity:
          (activityDays ?? 0) >= 5 && (activityMinutes ?? 0) >= 30
            ? 'moderate'
            : 'light',
        diseases: diseases
          .map((disease) =>
            disease === 't2dm'
              ? 'diabetes'
              : disease === 'gout'
                ? 'hyperuricemia'
                : disease === 'chronic-kidney-disease'
                  ? 'ckd'
                  : disease === 'heart-failure'
                    ? 'heart_failure'
                    : disease,
          )
          .filter((disease) =>
            [
              'diabetes',
              'hypertension',
              'dyslipidemia',
              'hyperuricemia',
              'obesity',
              'ckd',
              'heart_failure',
              'copd',
            ].includes(disease),
          ),
        egfr: egfr ?? null,
        hba1c_pct: hba1c ?? null,
        ldl_mmol_l: ldl ?? null,
        potassium_mmol_l: potassium ?? null,
        uric_acid_umol_l: uricAcid ?? null,
        albumin_g_l: albumin ?? null,
        bp_systolic: number(latestMeasurement('blood_pressure')?.values.systolic) ?? null,
        bp_diastolic: number(latestMeasurement('blood_pressure')?.values.diastolic) ?? null,
        food_allergy: [
          ...(baseline?.allergies ?? []),
          dietTaboos,
        ].filter(Boolean).join('、'),
        food_preference: dietPreferences,
        diet_habit: dietTaboos,
        dysphagia: chewing === 'difficult',
        notes: '由慢病协同管理平台生成',
      };
      const result = (await this.dietPlan(dietPatient)) as {
        plan?: Record<string, any>;
        prescription?: Record<string, any>;
      };
      if (result?.plan) {
        const plan = result.plan;
        const rx = result.prescription ?? {};
        const macro = (plan.macro ?? {}) as Record<string, any>;
        const energy = Number(plan.energy?.target_kcal);
        if (Number.isFinite(energy) && energy > 0) {
          energyKcal = Math.round(energy);
        }
        const protein = Number(macro.protein_g);
        if (Number.isFinite(protein) && protein > 0) {
          const range = Array.isArray(macro.protein_range_g)
            ? macro.protein_range_g.map(Number)
            : [protein, protein];
          proteinG.min = Math.round(Math.min(...range));
          proteinG.max = Math.round(Math.max(...range));
        }
        const cho = Number(macro.cho_g);
        if (Number.isFinite(cho) && cho > 0) {
          carbohydrateG.min = Math.round(cho * 0.9);
          carbohydrateG.max = Math.round(cho * 1.1);
        }
        const fat = Number(macro.fat_g);
        if (Number.isFinite(fat) && fat > 0) {
          fatG.min = Math.round(fat * 0.9);
          fatG.max = Math.round(fat * 1.1);
        }
        targets.splice(
          0,
          targets.length,
          {
            key: 'energy',
            label: '每日能量',
            value: `${energyKcal} kcal`,
            rationale: String(plan.energy?.method ?? '中国膳食知识库计算'),
          },
          {
            key: 'protein',
            label: '蛋白质',
            value: `${proteinG.min}–${proteinG.max} g/日`,
            rationale: `蛋白质供能 ${macro.protein_pct_e ?? '—'}%，${macro.protein_g_per_kg ?? '—'} g/kg`,
          },
          {
            key: 'carbohydrate',
            label: '碳水化合物',
            value: `${carbohydrateG.min}–${carbohydrateG.max} g/日`,
            rationale: `供能 ${macro.cho_pct_e ?? '—'}%`,
          },
          {
            key: 'fat',
            label: '脂肪',
            value: `${fatG.min}–${fatG.max} g/日`,
            rationale: `供能 ${macro.fat_pct_e ?? '—'}%，饱和脂肪 ≤${macro.sfa_max_g ?? '—'} g`,
          },
          {
            key: 'fiber',
            label: '膳食纤维',
            value: `${macro.fiber_g ?? 25} g/日`,
            rationale: '中国居民膳食指南与疾病规则',
          },
          {
            key: 'salt',
            label: '食盐',
            value: '＜5 g/日',
            rationale: '高血压/CKD/心衰优先限盐',
          },
          {
            key: 'potassium',
            label: '钾',
            value: potassiumRestricted ? '按知识库限量' : '不常规限制',
            rationale: potassiumRestricted ? '知识库识别高钾风险' : '优先新鲜蔬果',
          },
          {
            key: 'phosphorus',
            label: '磷',
            value: egfr !== undefined && egfr < 45 ? '限制含磷添加剂' : '无特殊限制',
            rationale: 'CKD 中晚期注意磷负荷',
          },
        );
        const menus = Array.isArray(rx.menus) ? rx.menus : [];
        const firstDay = menus[0] as
          | { meals?: Array<Record<string, any>> }
          | undefined;
        if (firstDay?.meals?.length) {
          mealPattern.splice(0, mealPattern.length);
          for (const meal of firstDay.meals) {
            const items = Array.isArray(meal.items) ? meal.items : [];
            const groupText = (groups: string[]) =>
              items
                .filter((item) => groups.includes(String(item.group)))
                .map((item) => String(item.display ?? item.food ?? ''))
                .filter(Boolean)
                .join('、') || '—';
            mealPattern.push({
              meal: String(meal.name ?? '餐次'),
              energyKcal: Number(meal.energy_kcal) || 0,
              staple: groupText(['谷薯类']),
              protein: groupText(['蛋类', '乳类', '畜禽肉类', '鱼虾类', '大豆及坚果']),
              vegetables: groupText(['蔬菜类', '水果类']),
            });
          }
        }
        const choices = (rx.food_choices ?? {}) as Record<string, any>;
        const forbidden = Array.isArray(choices.forbidden)
          ? choices.forbidden.map((item: any) => `${item.food}：${item.reason ?? '禁用'}`)
          : [];
        const restricted = Array.isArray(choices.restricted)
          ? choices.restricted.map((item: any) => `${item.food}：${item.reason ?? '限量'}`)
          : [];
        const preferred = Array.isArray(choices.preferred)
          ? choices.preferred.map(String)
          : [];
        if (forbidden.length || restricted.length) {
          avoid.clear();
          for (const item of [...forbidden, ...restricted]) avoid.add(item);
        }
        if (preferred.length) {
          recommended.splice(0, recommended.length, ...preferred.slice(0, 12));
        }
        const rxError = String((rx as Record<string, any>).error ?? '');
        if (rxError || (rx as Record<string, any>).ok === false) {
          redFlags.push(`膳食知识库食谱生成未完成：${rxError || '数据不足，请补充身高、体重或诊断'}`);
        }
        const conflicts = Array.isArray(plan.conflicts) ? plan.conflicts : [];
        for (const conflict of conflicts) {
          const severity = String(conflict.severity ?? 'info');
          const detail = `${conflict.label ?? conflict.key}：${conflict.detail ?? ''} ${conflict.resolution ?? ''}`.trim();
          if (severity === 'critical' || severity === 'warning') {
            redFlags.push(detail);
          }
        }
        const monitoring = Array.isArray(plan.monitoring)
          ? plan.monitoring.map((item: any) => String(item.text ?? item)).filter(Boolean)
          : [];
        if (monitoring.length) {
          monitoring.splice(0, monitoring.length, ...monitoring.slice(0, 8));
        }
        source = 'china-diet-kb';
        engine = result as Record<string, unknown>;
      }
    } catch {
      source = 'local-rules';
      engine = undefined;
    }

    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'knowledge.nutrition_draft.generate',
      resourceType: 'knowledge',
      patientId: internalId,
      purpose: 'care',
      result: 'success',
      reason: JSON.stringify({ diseases, confidence, dataGaps: dataGaps.length }),
    });
    return {
      patient: {
        id: patient.id,
        name: patient.name,
        sex,
        age,
        heightCm,
        weightKg,
        bmi,
        waistCm,
        diseases: diseaseNames,
      },
      energyKcal,
      proteinG,
      carbohydrateG,
      fatG,
      targets,
      mealPattern,
      avoid: [...avoid],
      recommended,
      monitoring,
      redFlags,
      dataGaps,
      confidence,
      knowledgeRefs,
      source,
      engine,
      contentVersion,
      status: 'draft' as const,
      requiresReview: true as const,
      generatedAt: new Date().toISOString(),
      disclaimer:
        '本草案由慢病知识库和患者数据生成，需医护审核后写入管理计划；不替代营养科会诊，不开具治疗膳食。',
    };
  }

  async recordPatientEducationFeedback(
    user: AuthUser,
    cardId: string,
    helpful: boolean,
    note?: string,
  ) {
    const patient = await this.store.getPatientByUserId(user.userId);
    if (!patient) throw new NotFoundException('Patient profile not found');
    const id = String(cardId ?? '').trim();
    if (!/^[a-z0-9-]+:[a-z_]+$/.test(id)) {
      throw new BadRequestException('教育卡标识不合法');
    }
    const feedbackNote = String(note ?? '').trim().slice(0, 300);
    const existing = await this.store.queryAudit({
      action: 'update',
      resourceType: 'knowledge.patient_education.feedback',
      patientId: patient.id,
      limit: 50,
    });
    const latest = existing.items
      .map((entry) => {
        try {
          const payload = JSON.parse(entry.reason ?? '{}') as {
            cardId?: string;
            helpful?: boolean;
            note?: string;
          };
          return {
            cardId: payload.cardId,
            helpful: Boolean(payload.helpful),
            note: payload.note ?? '',
          };
        } catch {
          return null;
        }
      })
      .find((entry) => entry?.cardId === id);
    if (
      latest &&
      latest.helpful === Boolean(helpful) &&
      latest.note === feedbackNote
    ) {
      return {
        recorded: true,
        deduplicated: true,
        cardId: id,
        helpful: Boolean(helpful),
      };
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'knowledge.patient_education.feedback',
      resourceType: 'knowledge',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: JSON.stringify({
        cardId: id,
        helpful: Boolean(helpful),
        note: feedbackNote || undefined,
      }),
    });
    return { recorded: true, cardId: id, helpful: Boolean(helpful) };
  }

  async educationFeedback(user: AuthUser, patientId: string) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const page = await this.store.queryAudit({
      action: 'update',
      resourceType: 'knowledge.patient_education.feedback',
      patientId: patient.id,
      limit: 50,
    });
    const items = page.items
      .map((entry) => {
        try {
          const payload = JSON.parse(entry.reason ?? '{}') as {
            cardId?: string;
            helpful?: boolean;
            note?: string;
          };
          return {
            id: entry.id,
            cardId: payload.cardId ?? '',
            helpful: Boolean(payload.helpful),
            note: payload.note ?? '',
            at: entry.occurredAt,
          };
        } catch {
          return null;
        }
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .filter((item) => item.cardId);
    const latestByCard = new Map<string, (typeof items)[number]>();
    for (const item of items) {
      if (!latestByCard.has(item.cardId)) latestByCard.set(item.cardId, item);
    }
    const uniqueItems = [...latestByCard.values()];
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'knowledge.education_feedback.view',
      resourceType: 'knowledge',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return {
      items: uniqueItems,
      summary: {
        helpful: uniqueItems.filter((item) => item.helpful).length,
        notHelpful: uniqueItems.filter((item) => !item.helpful).length,
      },
    };
  }

  async pendingLabReviews(
    user: AuthUser,
    options: { q?: string; gapId?: string; page?: number; pageSize?: number } = {},
  ) {
    const [patients, access] = await Promise.all([
      this.store.listPatients(),
      this.store.listPatientCareAccess(),
    ]);
    const labGapIds = new Set([
      't2dm-hba1c',
      'kidney-screening',
      'ckd-egfr',
      'lipid-ldl',
    ]);
    const items: Array<{
      patientId: string;
      patientName: string;
      documentCount: number;
      latestAt: string;
      gapIds: string[];
      documents: Array<{
        id: string;
        examDate?: string;
        institution?: string;
        createdAt: string;
      }>;
    }> = [];
    for (const patient of patients) {
      const visible =
        (await isPrimaryClinicianFor(this.store, user.userId, patient.id)) ||
        access.some(
          (item) =>
            item.patientId === patient.id &&
            isCareAccessActive(item) &&
            item.userId === user.userId,
        );
      if (!visible) continue;
      const [followUps, documents] = await Promise.all([
        this.store.listFollowUps(patient.id),
        this.store.listDocuments(patient.id),
      ]);
      const gapIds = [
        ...new Set(
          followUps
            .filter(
              (task) =>
                !task.completedAt &&
                task.meta?.taskType === 'care_gap' &&
                labGapIds.has(String(task.meta?.gapId ?? '')),
            )
            .map((task) => String(task.meta?.gapId ?? '')),
        ),
      ];
      const pendingDocuments = documents
        .filter((doc) => doc.type === 'lab_report' && !doc.verifiedBy)
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      if (!gapIds.length || !pendingDocuments.length) continue;
      items.push({
        patientId: patient.id,
        patientName: patient.name,
        documentCount: pendingDocuments.length,
        latestAt: pendingDocuments[0].createdAt,
        gapIds,
        documents: pendingDocuments.slice(0, 5).map((doc) => ({
          id: doc.id,
          examDate: doc.metadata?.examDate,
          institution: doc.metadata?.institution,
          createdAt: doc.createdAt,
        })),
      });
    }
    const query = String(options.q ?? '').trim().toLowerCase();
    const gapId = String(options.gapId ?? '').trim();
    const filtered = items.filter(
      (item) =>
        (!query || item.patientName.toLowerCase().includes(query)) &&
        (!gapId || item.gapIds.includes(gapId)),
    );
    filtered.sort((a, b) => b.latestAt.localeCompare(a.latestAt));
    const pageSize = Math.max(1, Math.min(Number(options.pageSize) || 10, 50));
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.max(1, Math.min(Number(options.page) || 1, totalPages));
    const start = (page - 1) * pageSize;
    await this.store.addAudit({
      tenantId: patients[0]?.tenantId ?? 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'knowledge.pending_lab_review.view',
      resourceType: 'knowledge',
      purpose: 'care',
      result: 'success',
    });
    return {
      items: filtered.slice(start, start + pageSize),
      summary: {
        patients: total,
        documents: filtered.reduce(
          (sum, item) => sum + item.documentCount,
          0,
        ),
      },
      page,
      pageSize,
      total,
      totalPages,
      hasMore: page < totalPages,
    };
  }

  async educationFeedbackSummary(user: AuthUser) {
    const [patients, access, audit] = await Promise.all([
      this.store.listPatients(),
      this.store.listPatientCareAccess(),
      this.store.queryAudit({
        action: 'update',
        resourceType: 'knowledge.patient_education.feedback',
        limit: 500,
      }),
    ]);
    const latest = new Map<
      string,
      { patientId: string; cardId: string; helpful: boolean; note: string; at: string }
    >();
    for (const entry of audit.items) {
      if (!entry.patientId) continue;
      try {
        const payload = JSON.parse(entry.reason ?? '{}') as {
          cardId?: string;
          helpful?: boolean;
          note?: string;
        };
        if (!payload.cardId) continue;
        const key = `${entry.patientId}:${payload.cardId}`;
        if (!latest.has(key)) {
          latest.set(key, {
            patientId: entry.patientId,
            cardId: payload.cardId,
            helpful: Boolean(payload.helpful),
            note: payload.note ?? '',
            at: entry.occurredAt,
          });
        }
      } catch {
        // Ignore malformed audit payloads.
      }
    }
    const visible = new Map<string, { id: string; name: string }>();
    for (const patient of patients) {
      if (await isPrimaryClinicianFor(this.store, user.userId, patient.id)) {
        visible.set(patient.id, { id: patient.id, name: patient.name });
        continue;
      }
      const granted = access.some(
        (item) =>
          item.patientId === patient.id &&
          isCareAccessActive(item) &&
          item.userId === user.userId,
      );
      if (granted) visible.set(patient.id, { id: patient.id, name: patient.name });
    }
    const groups = new Map<
      string,
      {
        cardId: string;
        diseaseId: string;
        sectionKey: string;
        helpful: number;
        notHelpful: number;
        lastNote: string;
        lastAt: string;
        patients: Array<{ patientId: string; name: string; note: string; helpful: boolean; at: string }>;
      }
    >();
    for (const item of latest.values()) {
      if (!visible.has(item.patientId)) continue;
      const [diseaseId, sectionKey] = item.cardId.split(':');
      const group = groups.get(item.cardId) ?? {
        cardId: item.cardId,
        diseaseId,
        sectionKey,
        helpful: 0,
        notHelpful: 0,
        lastNote: '',
        lastAt: '',
        patients: [],
      };
      if (item.helpful) group.helpful += 1;
      else group.notHelpful += 1;
      if (item.at > group.lastAt) {
        group.lastAt = item.at;
        if (!item.helpful && item.note) group.lastNote = item.note;
      }
      if (group.patients.length < 5) {
        group.patients.push({
          patientId: item.patientId,
          name: visible.get(item.patientId)?.name ?? item.patientId,
          note: item.note,
          helpful: item.helpful,
          at: item.at,
        });
      }
      groups.set(item.cardId, group);
    }
    return {
      items: [...groups.values()].sort(
        (a, b) => b.notHelpful - a.notHelpful || b.lastAt.localeCompare(a.lastAt),
      ),
      summary: {
        cards: groups.size,
        notHelpful: [...groups.values()].reduce(
          (sum, item) => sum + item.notHelpful,
          0,
        ),
      },
    };
  }

  async careGaps(
    user: AuthUser,
    patientId: string,
    options: { includeKnowledge?: boolean } = {},
  ) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const diseases = [...new Set(
      (patient.diseases ?? [])
        .map((code) => DISEASE_MAP[code])
        .filter((code): code is string => Boolean(code)),
    )];
    if (!diseases.length) {
      return {
        items: [] as CareGap[],
        summary: { total: 0, high: 0, medium: 0, low: 0 },
        recentlyCompleted: [],
        pendingLabReview: null,
        meta: {
          patientId: patient.id,
          diseases: [],
          knowledgeAvailable: false,
          message: '当前患者病种尚未映射到知识库',
        },
        disclaimer:
          '缺口仅基于平台内已有记录，不代表实际未做；请结合病历核对，不替代医师判断。',
      };
    }

    const [measurements, labs, followUps, documents] = await Promise.all([
      this.store.listMeasurements(patient.id),
      this.store.listLabResults(patient.id),
      this.store.listFollowUps(patient.id),
      this.store.listDocuments(patient.id),
    ]);
    const now = Date.now();
    const daysSince = (value?: string | null): number | null => {
      if (!value) return null;
      const time = new Date(value).getTime();
      if (!Number.isFinite(time)) return null;
      return Math.floor((now - time) / 86_400_000);
    };
    const latestMeasurement = (type: string) =>
      measurements
        .filter((item) => item.type === type)
        .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt))[0];
    const latestLab = (patterns: RegExp[]) =>
      labs
        .map((item) => ({
          item,
          label: `${item.code ?? ''} ${item.labName ?? ''}`,
          at: item.collectedAt ?? item.reportedAt ?? item.createdAt,
        }))
        .filter((entry) => patterns.some((pattern) => pattern.test(entry.label)))
        .sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
    const latestCompletedFollowUp = followUps
      .filter((item) => item.completedAt)
      .sort((a, b) => String(b.completedAt).localeCompare(String(a.completedAt)))[0];
    const followUpDays = daysSince(latestCompletedFollowUp?.completedAt);
    const gaps: CareGap[] = [];
    const push = (gap: CareGap) => gaps.push(gap);
    const hba1c = latestLab([/hba1c|糖化血红蛋白|糖化/i]);
    const egfr = latestLab([/egfr|肾小球滤过/i]);
    const uacr = latestLab([/uacr|尿微量白蛋白|尿白蛋白|尿肌酐比|尿白蛋白\/肌酐/i]);
    const ldl = latestLab([/ldl|低密度脂蛋白/i]);
    const bp = latestMeasurement('blood_pressure');
    const bpValues = (bp?.values ?? {}) as Record<string, unknown>;
    const systolic = Number(bpValues.systolic);
    const diastolic = Number(bpValues.diastolic);
    const bpDays = daysSince(bp?.measuredAt);

    if (diseases.includes('hypertension')) {
      if (bpDays === null || bpDays > 90) {
        push({
          id: 'htn-bp-monitoring',
          diseaseId: 'hypertension',
          diseaseName: DISEASE_LABELS.hypertension,
          title: bpDays === null ? '平台内尚无血压记录' : `近 ${bpDays} 天无血压记录`,
          detail:
            '家庭血压是评估达标和调整随访的重要依据；请核对是否已在外院测量，并安排规范家庭血压监测。',
          priority: 'medium',
          category: 'monitoring',
        });
      } else if (
        Number.isFinite(systolic) &&
        Number.isFinite(diastolic) &&
        (systolic >= 140 || diastolic >= 90)
      ) {
        const needFollowUp = followUpDays === null || followUpDays > 28;
        if (needFollowUp) {
          push({
            id: 'htn-uncontrolled',
            diseaseId: 'hypertension',
            diseaseName: DISEASE_LABELS.hypertension,
            title: `最近血压 ${systolic}/${diastolic} mmHg，未达目标`,
            detail:
              '最近一次家庭血压高于常见管理目标，且近 4 周无随访记录；建议 2–4 周内复测并评估，是否需要调整方案由医师判断。',
            priority: 'high',
            category: 'control',
          });
        }
      }
    }

    if (diseases.includes('t2dm')) {
      const hba1cDays = daysSince(hba1c?.at);
      if (hba1cDays === null || hba1cDays > 180) {
        push({
          id: 't2dm-hba1c',
          diseaseId: 't2dm',
          diseaseName: DISEASE_LABELS.t2dm,
          title:
            hba1cDays === null
              ? '近 6 个月无 HbA1c 记录'
              : `HbA1c 已 ${hba1cDays} 天未复查`,
          detail:
            '多数糖尿病患者建议每 3–6 个月复查 HbA1c；请核对平台外检验结果，并结合血糖控制情况安排复查。',
          priority: 'medium',
          category: 'monitoring',
        });
      }
    }

    if (diseases.includes('t2dm') || diseases.includes('chronic-kidney-disease')) {
      const kidneyDays = Math.max(
        ...[daysSince(egfr?.at), daysSince(uacr?.at)].map((value) =>
          value === null ? 9999 : value,
        ),
      );
      if (kidneyDays > 365) {
        push({
          id: 'kidney-screening',
          diseaseId: diseases.includes('chronic-kidney-disease')
            ? 'chronic-kidney-disease'
            : 't2dm',
          diseaseName: diseases.includes('chronic-kidney-disease')
            ? DISEASE_LABELS['chronic-kidney-disease']
            : DISEASE_LABELS.t2dm,
          title: '近 1 年无 eGFR / UACR 记录',
          detail:
            '糖尿病和慢性肾脏病均需定期评估肾功能与尿白蛋白；请核对是否已有检验，并安排 eGFR、UACR 复查。',
          priority: 'high',
          category: 'screening',
        });
      }
    }

    if (diseases.includes('chronic-kidney-disease')) {
      const egfrDays = daysSince(egfr?.at);
      if (egfrDays !== null && egfrDays > 180) {
        push({
          id: 'ckd-egfr',
          diseaseId: 'chronic-kidney-disease',
          diseaseName: DISEASE_LABELS['chronic-kidney-disease'],
          title: `eGFR 已 ${egfrDays} 天未复查`,
          detail:
            'CKD 患者通常需按分期每 3–12 个月复查 eGFR；请结合肾功能、钾和用药情况安排复查。',
          priority: 'high',
          category: 'monitoring',
        });
      }
    }

    if (diseases.includes('dyslipidemia')) {
      const ldlDays = daysSince(ldl?.at);
      if (ldlDays === null || ldlDays > 365) {
        push({
          id: 'lipid-ldl',
          diseaseId: 'dyslipidemia',
          diseaseName: DISEASE_LABELS.dyslipidemia,
          title:
            ldlDays === null
              ? '近 1 年无 LDL-C 记录'
              : `LDL-C 已 ${ldlDays} 天未复查`,
          detail:
            '血脂管理需要按心血管风险分层设定目标并定期复查；请核对检验结果，由医师评估是否达标。',
          priority: 'medium',
          category: 'monitoring',
        });
      }
    }

    const labGapIds = new Set([
      't2dm-hba1c',
      'kidney-screening',
      'ckd-egfr',
      'lipid-ldl',
    ]);
    const pendingLabDocuments = gaps.some((gap) => labGapIds.has(gap.id))
      ? documents
          .filter((doc) => doc.type === 'lab_report' && !doc.verifiedBy)
          .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      : [];
    const pendingLabReview = pendingLabDocuments.length
      ? {
          count: pendingLabDocuments.length,
          latestAt: pendingLabDocuments[0].createdAt,
        }
      : null;

    let knowledgeAvailable = false;
    let contentVersion = '';
    try {
      if (options.includeKnowledge === false) throw new Error('skip');
      const context = (await this.request('/v1/knowledge/context', {
        method: 'POST',
        body: JSON.stringify({
          diseases,
          scene: 'care_plan',
          sections: ['management', 'lab_tests', 'prevention'],
          limit: 10,
        }),
      })) as {
        data?: KnowledgeCard[];
        meta?: Record<string, unknown>;
      };
      const cards = context.data ?? [];
      knowledgeAvailable = cards.length > 0;
      for (const gap of gaps) {
        const card = cards.find(
          (item) =>
            item.diseaseId === gap.diseaseId &&
            ['management', 'lab_tests', 'prevention'].includes(item.sectionKey),
        );
        if (card) {
          gap.knowledgeRef = {
            diseaseId: card.diseaseId,
            sectionKey: card.sectionKey,
            title: card.sectionTitle || card.diseaseName,
            version: card.version,
            reviewDue: card.reviewDue,
            citations: (card.citations ?? []).slice(0, 2),
          };
        }
      }
      contentVersion = String(context.meta?.contentVersion ?? '');
    } catch {
      knowledgeAvailable = false;
    }

    const openCareGapTasks = followUps.filter(
      (item) =>
        !item.completedAt &&
        item.meta?.taskType === 'care_gap' &&
        item.meta?.gapId,
    );
    for (const task of openCareGapTasks) {
      const gapId = String(task.meta?.gapId ?? '');
      if (gaps.some((item) => item.id === gapId)) continue;
      const closedAt = new Date().toISOString();
      await this.store.updateFollowUp(task.id, {
        completedAt: closedAt,
        outcome: 'completed',
        planChanges: '对应指南随访缺口已补齐，系统自动完成。',
      });
      await this.store.addAudit({
        tenantId: patient.tenantId,
        actorId: user.userId,
        actorRole: user.role,
        action: 'knowledge.care_gap.task_auto_close',
        resourceType: 'follow_up',
        resourceId: task.id,
        patientId: patient.id,
        purpose: 'care',
        result: 'success',
        reason: JSON.stringify({ gapId }),
      });
      await this.store.addNotification({
        userId: patient.userId,
        title: '复查任务已完成',
        body: `您的复查记录已收到，随访任务“${String(task.assessment ?? '').split('\n')[0].replace('指南随访缺口：', '')}”已自动完成。`,
        patientId: patient.id,
        followUpId: task.id,
        link: '/plan',
      });
    }

    const relatedDataFor = (gapId?: string) => {
      if (!gapId) return [];
      const result: Array<{ label: string; value: string; at: string }> = [];
      if (gapId.startsWith('htn-')) {
        const bp = latestMeasurement('blood_pressure');
        if (bp) {
          const values = (bp.values ?? {}) as Record<string, unknown>;
          const systolic = Number(values.systolic);
          const diastolic = Number(values.diastolic);
          if (Number.isFinite(systolic) && Number.isFinite(diastolic)) {
            result.push({
              label: '血压',
              value: `${systolic}/${diastolic} mmHg`,
              at: bp.measuredAt,
            });
          }
        }
      }
      const addLab = (label: string, entry?: { item: { valueNum: number; unit: string; collectedAt: string; reportedAt?: string; createdAt: string } }) => {
        if (!entry) return;
        result.push({
          label,
          value: `${entry.item.valueNum} ${entry.item.unit}`.trim(),
          at: entry.item.collectedAt ?? entry.item.reportedAt ?? entry.item.createdAt,
        });
      };
      if (gapId === 't2dm-hba1c') {
        addLab('HbA1c', latestLab([/hba1c|糖化血红蛋白|糖化/i]));
      } else if (gapId === 'kidney-screening') {
        addLab('eGFR', latestLab([/egfr|肾小球滤过/i]));
        addLab('UACR', latestLab([/uacr|尿微量白蛋白|尿白蛋白|尿肌酐比|尿白蛋白\/肌酐/i]));
      } else if (gapId === 'ckd-egfr') {
        addLab('eGFR', latestLab([/egfr|肾小球滤过/i]));
      } else if (gapId === 'lipid-ldl') {
        addLab('LDL-C', latestLab([/ldl|低密度脂蛋白/i]));
      }
      return result.slice(0, 2);
    };

    const recentlyCompleted = await Promise.all(
      followUps
        .filter(
          (item) =>
            item.completedAt &&
            item.meta?.taskType === 'care_gap' &&
            item.meta?.gapId,
        )
        .sort((a, b) =>
          String(b.completedAt).localeCompare(String(a.completedAt)),
        )
        .slice(0, 5)
        .map(async (item) => {
          const autoCompleted = String(item.planChanges ?? '').includes(
            '系统自动完成',
          );
          const provider = autoCompleted
            ? undefined
            : await this.store.findUserById(item.providerId);
          return {
            taskId: item.id,
            gapId: String(item.meta?.gapId ?? ''),
            diseaseId: String(item.meta?.diseaseId ?? ''),
            title: String(item.assessment ?? '')
              .split('\n')[0]
              .replace(/^指南随访缺口：/, ''),
            detail: String(item.assessment ?? '')
              .split('\n')
              .slice(1)
              .join('\n'),
            planChanges: item.planChanges ?? '',
            knowledgeRef: item.meta?.knowledgeRef,
            completedAt: item.completedAt,
            autoCompleted,
            completedByName: autoCompleted
              ? '系统自动核对'
              : provider?.name ?? '医护手动完成',
            relatedData: relatedDataFor(String(item.meta?.gapId ?? '')),
          };
        }),
    );

    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'knowledge.care_gap.view',
      resourceType: 'knowledge',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: JSON.stringify({ diseases, gaps: gaps.map((gap) => gap.id) }),
    });

    return {
      items: gaps.sort((a, b) => {
        const rank = { high: 0, medium: 1, low: 2 };
        return rank[a.priority] - rank[b.priority];
      }),
      summary: {
        total: gaps.length,
        high: gaps.filter((gap) => gap.priority === 'high').length,
        medium: gaps.filter((gap) => gap.priority === 'medium').length,
        low: gaps.filter((gap) => gap.priority === 'low').length,
      },
      recentlyCompleted,
      pendingLabReview,
      meta: {
        patientId: patient.id,
        diseases,
        knowledgeAvailable,
        contentVersion: contentVersion ?? '',
      },
      disclaimer:
        '缺口仅基于平台内已有记录，不代表实际未做；请结合病历核对，不替代医师判断。',
    };
  }

  async careGapTaskDetail(user: AuthUser, patientId: string, taskId: string) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const task = (await this.store.listFollowUps(patient.id)).find(
      (item) => item.id === taskId,
    );
    if (!task || task.meta?.taskType !== 'care_gap') {
      throw new NotFoundException('随访任务不存在');
    }
    const auditPage = await this.store.queryAudit({
      patientId: patient.id,
      limit: 500,
    });
    const audit = await Promise.all(
      auditPage.items
        .filter((entry) => entry.resourceId === task.id)
        .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
        .map(async (entry) => {
          let payload: Record<string, unknown> = {};
          try {
            payload = JSON.parse(entry.reason ?? '{}') as Record<string, unknown>;
          } catch {
            payload = {};
          }
          const kind =
            typeof payload.kind === 'string'
              ? payload.kind
              : payload.trigger === 'data_submission'
                ? 'auto_close'
                : payload.dueAt
                  ? 'create'
                  : 'update';
          const actor =
            entry.actorId === '00000000-0000-0000-0000-000000000000'
              ? undefined
              : await this.store.findUserById(entry.actorId);
          return {
            id: entry.id,
            action: kind,
            at: entry.occurredAt,
            actorName: actor?.name ?? (kind === 'auto_close' ? '系统自动核对' : '医护'),
            note: typeof payload.note === 'string' ? payload.note : '',
          };
        }),
    );
    return {
      task,
      title: String(task.assessment ?? '')
        .split('\n')[0]
        .replace(/^指南随访缺口：/, ''),
      detail: String(task.assessment ?? '').split('\n').slice(1).join('\n'),
      knowledgeRef: task.meta?.knowledgeRef,
      audit,
    };
  }

  async closeCareGapTask(
    user: AuthUser,
    patientId: string,
    taskId: string,
    note?: string,
  ) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const task = (await this.store.listFollowUps(patient.id)).find(
      (item) => item.id === taskId,
    );
    if (!task || task.meta?.taskType !== 'care_gap') {
      throw new NotFoundException('随访任务不存在');
    }
    if (task.completedAt) {
      return { task, closed: false, message: '任务已经完成' };
    }
    const closeReason = String(note ?? '').trim();
    if (!closeReason) {
      throw new BadRequestException('请填写关闭说明');
    }
    const closedAt = new Date().toISOString();
    const completed = await this.store.updateFollowUp(task.id, {
      completedAt: closedAt,
      outcome: 'completed',
      planChanges: `医护手动关闭：${closeReason}`,
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'knowledge.care_gap.task_manual_close',
      resourceType: 'follow_up',
      resourceId: task.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: JSON.stringify({
        kind: 'manual_close',
        note: closeReason,
      }),
    });
    await this.store.addNotification({
      userId: patient.userId,
      title: '复查任务已完成',
      body: `医护已确认您的复查任务完成：${String(task.assessment ?? '')
        .split('\n')[0]
        .replace(/^指南随访缺口：/, '')}。`,
      patientId: patient.id,
      followUpId: task.id,
      link: '/plan',
    });
    return { task: completed ?? task, closed: true };
  }

  async reopenCareGapTask(
    user: AuthUser,
    patientId: string,
    taskId: string,
    reason?: string,
  ) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const task = (await this.store.listFollowUps(patient.id)).find(
      (item) => item.id === taskId,
    );
    if (!task || task.meta?.taskType !== 'care_gap') {
      throw new NotFoundException('随访任务不存在');
    }
    if (!task.completedAt) {
      return { reopened: false, task, message: '任务尚未完成' };
    }
    const reopenReason = String(reason ?? '').trim();
    if (!reopenReason) {
      throw new BadRequestException('请填写重新打开原因');
    }
    const note = `医护重新打开：${reopenReason}`;
    const reopened = await this.store.reopenFollowUp(task.id, note);
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'knowledge.care_gap.task_reopen',
      resourceType: 'follow_up',
      resourceId: task.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: JSON.stringify({
        kind: 'reopen',
        note: reopenReason,
      }),
    });
    await this.store.addNotification({
      userId: patient.userId,
      title: '复查任务重新打开',
      body: `医护重新打开了复查任务：${String(task.assessment ?? '')
        .split('\n')[0]
        .replace(/^指南随访缺口：/, '')}。请继续按计划完成。`,
      patientId: patient.id,
      followUpId: task.id,
      link: '/plan',
    });
    return { reopened: true, task: reopened ?? task };
  }

  async createCareGapTask(
    user: AuthUser,
    patientId: string,
    gapId: string,
    scheduledAt?: string,
  ) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const gapResult = await this.careGaps(user, patientId);
    const gap = gapResult.items.find((item) => item.id === gapId);
    if (!gap) {
      throw new BadRequestException('该随访缺口已不存在，请刷新后重试');
    }
    const followUps = await this.store.listFollowUps(patient.id);
    const taskMarker = `指南随访缺口：${gap.title}`;
    const existing = followUps.find(
      (item) =>
        !item.completedAt &&
        ((item.meta?.taskType === 'care_gap' && item.meta?.gapId === gapId) ||
          String(item.assessment ?? '').startsWith(taskMarker)),
    );
    if (existing) {
      return {
        created: false,
        task: existing,
        gap,
        message: '该缺口已有未完成随访任务',
      };
    }
    let due = new Date(Date.now() + 7 * 86_400_000);
    if (scheduledAt) {
      const parsed = new Date(scheduledAt);
      if (!Number.isFinite(parsed.getTime())) {
        throw new BadRequestException('随访时间格式不正确');
      }
      due = parsed;
    }
    const providerId = await this.store.getProviderProfileId(user.userId);
    if (!providerId) {
      throw new BadRequestException('当前账号未配置医护档案，无法创建随访任务');
    }
    const task = await this.store.addFollowUp({
      patientId: patient.id,
      type: 'phone',
      scheduledAt: due.toISOString(),
      channel: 'care_gap',
      assessment: `指南随访缺口：${gap.title}\n${gap.detail}`.slice(0, 2000),
      meta: {
        taskType: 'care_gap',
        source: 'knowledge',
        gapId: gap.id,
        diseaseId: gap.diseaseId,
        knowledgeRef: gap.knowledgeRef,
      },
      providerId,
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'knowledge.care_gap.task_create',
      resourceType: 'follow_up',
      resourceId: task.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: JSON.stringify({ gapId, diseaseId: gap.diseaseId, dueAt: due.toISOString() }),
    });
    await this.store.addNotification({
      userId: patient.userId,
      title: '新的复查提醒',
      body: `医护已为您安排复查：${gap.title}。请在 ${due.toLocaleDateString('zh-CN')} 前完成，并在 App 中记录结果。`,
      patientId: patient.id,
      followUpId: task.id,
      link: '/plan',
    });
    return { created: true, task, gap, dueAt: due.toISOString() };
  }

  async carePlanDraft(user: AuthUser, patientId: string): Promise<CarePlanDraft> {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const context = (await this.contextForPatient(
      user,
      patientId,
      'care_plan',
      12,
    )) as {
      data: KnowledgeCard[];
      meta: Record<string, unknown>;
    };
    const cards = context.data ?? [];
    if (!cards.length) {
      throw new BadRequestException(
        '当前患者没有可用的知识卡，无法生成管理计划草案',
      );
    }

    const linesOf = (card: KnowledgeCard): string[] => {
      const content = card.content;
      if (Array.isArray(content)) {
        return content
          .map((item) =>
            typeof item === 'string'
              ? item
              : item && typeof item === 'object'
                ? JSON.stringify(item)
                : '',
          )
          .map((item) => item.replace(/\s+/g, ' ').trim())
          .filter(Boolean);
      }
      if (typeof content === 'string') {
        return content
          .split(/\n+/)
          .map((item) => item.replace(/\s+/g, ' ').trim())
          .filter(Boolean);
      }
      return card.summary ? [card.summary] : [];
    };
    const uniq = (items: string[]) => [...new Set(items.map((item) => item.trim()).filter(Boolean))];
    const bySection = (key: string) =>
      uniq(cards.filter((card) => card.sectionKey === key).flatMap(linesOf));
    const compact = (text: string, size = 180) =>
      text.length <= size ? text : `${text.slice(0, size - 1)}…`;
    const sentences = (items: string[]) =>
      uniq(
        items.flatMap((item) =>
          item
            .split(/[。；;]\s*/)
            .map((part) => part.replace(/^[^：:]{1,12}[：:]\s*/, '').trim())
            .filter((part) => part.length >= 4),
        ),
      );
    const management = sentences(bySection('management'));
    const education = sentences(bySection('education'));
    const referral = sentences(bySection('referral'));

    const used = new Set<string>();
    const take = (items: string[], pattern: RegExp, limit: number) => {
      const matched = items.filter(
        (item) => pattern.test(item) && !used.has(item),
      );
      const chosen = (matched.length ? matched : items)
        .filter((item) => !used.has(item))
        .slice(0, limit)
        .map((item) => compact(item));
      chosen.forEach((item) => used.add(item));
      return chosen;
    };

    const goals = take(
      management,
      /目标|控制在|HbA1c\s*[<＜]|LDL|血压\s*[<＜]|血糖\s*[<＜]|体重.*%/i,
      6,
    );
    const monitoring = take(
      management,
      /监测|复查|随访|测量|每年|每\d+.*(周|月)|家庭自测/i,
      6,
    );
    const treatment = sentences(bySection('treatment'));
    const lifestyleSource = treatment.length ? treatment : management;
    const lifestyle = take(
      lifestyleSource,
      /生活方式|饮食|膳食|限盐|食盐|钠|运动|活动|戒烟|限酒|饮酒|体重|睡眠|心理|康复|非药物/i,
      6,
    );

    const followUp =
      management.find((item) => /随访/.test(item)) ??
      management.find((item) => /复诊|复查/.test(item)) ??
      '按管理计划定期随访，未达标者缩短随访间隔。';
    const escalation = referral.slice(0, 6).map((item) => compact(item)).join('\n');
    const diseaseNames = uniq(cards.map((card) => card.diseaseName));
    const sourceVersion = String(context.meta?.contentVersion ?? '');
    const knowledgeRefs = uniq(
      cards.map(
        (card) =>
          `${card.diseaseId}|${card.sectionKey}|${card.version}|${card.reviewDue}`,
      ),
    ).map((key) => {
      const [diseaseId, sectionKey, version, reviewDue] = key.split('|');
      return { diseaseId, sectionKey, version, reviewDue };
    });
    const citations = uniq(
      cards.flatMap((card) => (card.citations ?? []).map((item) => item.title)),
    ).slice(0, 5);
    const notes = [
      `本草案由知识库 ${sourceVersion} 生成，引用 ${knowledgeRefs.length} 个知识章节。`,
      '请医师逐项核对目标、监测、随访和转诊指征，完成个体化调整后保存并签名；系统不会自动签名或自动改药。',
      citations.length ? `主要依据：${citations.join('；')}` : '',
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 1000);

    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'knowledge.care_plan.draft',
      resourceType: 'knowledge',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: JSON.stringify({
        sourceVersion,
        knowledgeRefs: knowledgeRefs.length,
      }),
    });

    return {
      title: `指南建议管理计划（${diseaseNames.join('、')}）`.slice(0, 200),
      goals: goals.length ? goals : management.slice(0, 3),
      monitoring,
      lifestyle,
      education: education.slice(0, 5).map((item) => compact(item, 160)),
      followUp: followUp.slice(0, 1000),
      escalation: escalation.slice(0, 1000) || undefined,
      notes,
      requiresReview: true,
      generatedAt: new Date().toISOString(),
      sourceVersion,
      knowledgeRefs,
    };
  }

  private async dietPlan(patient: Record<string, unknown>) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(`${this.baseUrl}/v1/diet/plan`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(this.token ? { 'X-Internal-Token': this.token } : {}),
        },
        body: JSON.stringify({ patient, days: 3 }),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new BadGatewayException(
          `膳食知识库返回 ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`,
        );
      }
      const payload = (await response.json()) as {
        data?: Record<string, unknown>;
      };
      if (!payload.data) throw new BadGatewayException('膳食知识库返回空结果');
      return payload.data;
    } finally {
      clearTimeout(timer);
    }
  }

  private async request(
    path: string,
    init: RequestInit = {},
  ): Promise<{ data: KnowledgeCard[] | Record<string, unknown>; meta: Record<string, unknown> }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(this.token ? { 'X-Internal-Token': this.token } : {}),
          ...(init.headers ?? {}),
        },
      });
      if (response.status === 404) {
        throw new NotFoundException('知识条目不存在');
      }
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new BadGatewayException(
          `知识服务返回 ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`,
        );
      }
      return (await response.json()) as {
        data: KnowledgeCard[] | Record<string, unknown>;
        meta: Record<string, unknown>;
      };
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof BadGatewayException) {
        throw error;
      }
      throw new ServiceUnavailableException(
        '知识服务暂不可用，请稍后重试；临床业务不受影响',
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
