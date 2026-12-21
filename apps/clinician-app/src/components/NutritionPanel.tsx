import { useState } from 'react';
import { api } from '../api/client';
import { ErrorBanner } from './ui';
import { NUTRITION_PREFILL_EVENT } from '../core/carePlanDraft';

interface NutritionDraft {
  patient: {
    id?: string;
    name: string;
    sex?: string;
    age?: number;
    heightCm?: number;
    weightKg?: number;
    bmi?: number;
    diseases: string[];
  };
  energyKcal: number;
  proteinG: { min: number; max: number };
  carbohydrateG: { min: number; max: number };
  fatG: { min: number; max: number };
  targets: Array<{ key: string; label: string; value: string; rationale: string }>;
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
    diseaseName: string;
    sectionKey: string;
    version: string;
    reviewDue: string;
  }>;
  source?: 'china-diet-kb' | 'local-rules';
  engine?: {
    plan?: Record<string, unknown>;
    prescription?: {
      ok?: boolean;
      error?: string;
      menus?: Array<{
        day: number;
        meals: Array<{
          name: string;
          energy_kcal?: number;
          items?: Array<{ food?: string; display?: string; group?: string }>;
        }>;
      }>;
      exchanges?: {
        rows?: Array<{
          group: string;
          portions: number;
          grams: number;
          rep: string;
          kcal: number;
          tip?: string;
        }>;
      };
      conflicts?: Array<Record<string, unknown>>;
    };
  };
  disclaimer: string;
}

const CONFIDENCE_LABEL = {
  high: '数据较完整',
  medium: '部分数据缺失',
  low: '数据不足，需重点复核',
};

export function NutritionPanel({ patientId }: { patientId: string }) {
  const [draft, setDraft] = useState<NutritionDraft | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  async function generate() {
    setLoading(true);
    setError('');
    setSent(false);
    try {
      setDraft(
        await api.post<NutritionDraft>(
          `/clinician/knowledge/patients/${patientId}/nutrition-draft`,
          {},
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '膳食草案生成失败');
    } finally {
      setLoading(false);
    }
  }

  function sendToCarePlan() {
    if (!draft) return;
    const lifestyle = [
      `能量：${draft.energyKcal} kcal/日`,
      `蛋白质：${draft.proteinG.min}–${draft.proteinG.max} g/日`,
      `碳水：${draft.carbohydrateG.min}–${draft.carbohydrateG.max} g/日`,
      `脂肪：${draft.fatG.min}–${draft.fatG.max} g/日`,
      ...draft.targets
        .filter((item) => ['fiber', 'salt', 'potassium', 'phosphorus'].includes(item.key))
        .map((item) => `${item.label}：${item.value}`),
      ...draft.mealPattern.map(
        (meal) =>
          `${meal.meal}：约 ${meal.energyKcal} kcal；${meal.staple}；${meal.protein}；${meal.vegetables}`,
      ),
      ...draft.avoid.map((item) => `避免/限制：${item}`),
    ];
    window.dispatchEvent(
      new CustomEvent(NUTRITION_PREFILL_EVENT, {
        detail: {
          lifestyle,
          notes: `膳食草案由知识库和患者数据生成，数据完整度：${CONFIDENCE_LABEL[draft.confidence]}。需医师复核；不能替代营养科会诊。`,
          dietPlan: {
            version: 1,
            source: draft.source ?? 'local-rules',
            generatedAt: new Date().toISOString(),
            patientId,
            patient: draft.patient,
            energyKcal: draft.energyKcal,
            proteinG: draft.proteinG,
            carbohydrateG: draft.carbohydrateG,
            fatG: draft.fatG,
            targets: draft.targets,
            mealPattern: draft.mealPattern,
            avoid: draft.avoid,
            recommended: draft.recommended,
            monitoring: draft.monitoring,
            redFlags: draft.redFlags,
            dataGaps: draft.dataGaps,
            confidence: draft.confidence,
            knowledgeRefs: draft.knowledgeRefs,
            disclaimer: draft.disclaimer,
            engine: draft.engine,
          },
        },
      }),
    );
    setSent(true);
  }

  return (
    <section className="panel" id="nutrition-section">
      <div className="panel-header">
        <div>
          <h2>个体化膳食处方（草案）</h2>
          <p>
            结合病种、BMI、eGFR、HbA1c、LDL、饮食打卡和过敏史生成；需医师审核后写入管理计划。
          </p>
        </div>
        <button
          type="button"
          className="button secondary"
          onClick={() => void generate()}
          disabled={loading}
        >
          {loading ? '计算中…' : draft ? '重新生成' : '生成草案'}
        </button>
      </div>

      {error ? <ErrorBanner message={error} /> : null}

      {!draft && !loading ? (
        <p className="muted small">
          生成后会显示能量、蛋白质、碳水、脂肪、盐、钾、磷目标，早餐/午餐/晚餐份量，以及需要避免的食物。
        </p>
      ) : null}

      {draft ? (
        <div className="stack" style={{ marginTop: 10 }}>
          <div className="row-between">
            <span className="badge">
              {draft.patient.name} · {draft.patient.diseases.join('、') || '未登记病种'}
            </span>
            <span className={`badge ${draft.confidence === 'high' ? 'badge-success' : 'badge-warning'}`}>
              {CONFIDENCE_LABEL[draft.confidence]}
            </span>
            <span className="badge">
              {draft.source === 'china-diet-kb' ? '中国膳食知识库' : '本地规则'}
            </span>
          </div>

          {draft.dataGaps.length ? (
            <div className="alert alert-info small">
              <strong>需要补充或复核</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {draft.dataGaps.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {draft.redFlags.length ? (
            <div className="alert alert-warning small">
              <strong>安全提示</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {draft.redFlags.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="metric-grid">
            {draft.targets.map((item) => (
              <div className="metric-cell" key={item.key} title={item.rationale}>
                <strong>{item.value}</strong>
                <span>{item.label}</span>
              </div>
            ))}
          </div>

          {draft.engine?.prescription?.ok === false ? (
            <div className="alert alert-warning small">
              膳食知识库食谱生成未完成：
              {draft.engine.prescription.error || '请补充身高、体重、疾病或检验数据'}
            </div>
          ) : null}

          {draft.engine?.prescription?.exchanges?.rows?.length ? (
            <details>
              <summary className="small" style={{ cursor: 'pointer' }}>
                食物交换份（中国食物交换份法）
              </summary>
              <div className="table-wrap" style={{ marginTop: 8 }}>
                <table>
                  <thead>
                    <tr>
                      <th>类别</th>
                      <th>份数</th>
                      <th>克数</th>
                      <th>代表食物</th>
                      <th>能量</th>
                    </tr>
                  </thead>
                  <tbody>
                    {draft.engine.prescription.exchanges.rows.map((row) => (
                      <tr key={row.group}>
                        <td>{row.group}</td>
                        <td>{row.portions}</td>
                        <td>{row.grams} g</td>
                        <td>{row.rep}</td>
                        <td>{row.kcal} kcal</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ) : null}

          {draft.engine?.prescription?.menus?.length ? (
            <details>
              <summary className="small" style={{ cursor: 'pointer' }}>
                三日示范食谱
              </summary>
              <div className="stack-sm" style={{ marginTop: 8 }}>
                {draft.engine.prescription.menus.map((day) => (
                  <div key={day.day}>
                    <strong className="small">第 {day.day} 天</strong>
                    {day.meals.map((meal) => (
                      <div className="nutrition-meal" key={`${day.day}-${meal.name}`}>
                        <strong>
                          {meal.name} · {meal.energy_kcal ?? '—'} kcal
                        </strong>
                        <span>
                          {(meal.items ?? [])
                            .map((item) => item.display ?? item.food ?? '')
                            .filter(Boolean)
                            .join('、') || '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </details>
          ) : null}

          <div>
            <h3 style={{ fontSize: 14 }}>三餐份量示例</h3>
            <div className="stack-sm">
              {draft.mealPattern.map((meal) => (
                <div className="nutrition-meal" key={meal.meal}>
                  <strong>{meal.meal} · {meal.energyKcal} kcal</strong>
                  <span>主食：{meal.staple}</span>
                  <span>蛋白质：{meal.protein}</span>
                  <span>蔬菜：{meal.vegetables}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="detail-grid">
            <div>
              <h3 style={{ fontSize: 14 }}>推荐做法</h3>
              <ul className="small">
                {draft.recommended.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div>
              <h3 style={{ fontSize: 14 }}>避免 / 限制</h3>
              <ul className="small">
                {draft.avoid.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </div>

          <div>
            <h3 style={{ fontSize: 14 }}>随访与监测</h3>
            <ul className="small">
              {draft.monitoring.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>

          <p className="muted tiny">
            依据：
            {draft.knowledgeRefs.length
              ? draft.knowledgeRefs
                  .map(
                    (item) =>
                      `${item.diseaseName}/${item.sectionKey}${item.version ? ` v${item.version}` : ''}`,
                  )
                  .join('；')
              : '未取得知识库章节引用'}
          </p>
          <p className="muted tiny" style={{ marginBottom: 0 }}>
            {draft.disclaimer}
          </p>

          <div className="row-actions">
            <button type="button" className="button primary" onClick={sendToCarePlan}>
              写入慢病管理计划
            </button>
            {sent ? <span className="badge badge-success">已填入计划草稿，请审核签名</span> : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
