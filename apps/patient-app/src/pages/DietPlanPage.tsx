import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, downloadFile, isNetworkError } from '../api/client';
import type { PatientCarePlan } from '../api/types';
import { AppFrame } from '../components/AppFrame';
import { ErrorBanner, Loading } from '../components/ui';
import { saveOrShareBlob } from '../core/fileDelivery';
import { formatDateTime } from '../core/format';

export function DietPlanPage() {
  const navigate = useNavigate();
  const [plan, setPlan] = useState<PatientCarePlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .get<{ plan: PatientCarePlan | null }>('/me/care-plan')
      .then((result) => {
        if (active) setPlan(result.plan);
      })
      .catch((err) => {
        if (!active) return;
        if (isNetworkError(err)) setError('网络不可用，请稍后重试。');
        else setError(err instanceof Error ? err.message : '膳食处方加载失败');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function downloadPdf() {
    if (downloading) return;
    setDownloading(true);
    setError('');
    try {
      const blob = await downloadFile('/me/education/diet-plan/pdf');
      await saveOrShareBlob(blob, `diet-plan-${plan?.version ?? 1}.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF 下载失败');
    } finally {
      setDownloading(false);
    }
  }

  const diet = plan?.dietPlan;
  const prescription = diet?.engine?.prescription;
  const exchangeRows = prescription?.exchanges?.rows ?? [];
  const menus = prescription?.menus ?? [];

  return (
    <AppFrame title="我的膳食处方">
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBanner message={error} />
      ) : !plan ? (
        <section className="card">
          <p className="muted small">医护还没有发布管理计划。</p>
        </section>
      ) : !diet ? (
        <section className="card">
          <p className="muted small">
            当前管理计划还没有膳食处方。请与医护沟通，由医护生成并签名后查看。
          </p>
        </section>
      ) : (
        <div className="stack">
          <section className="card">
            <div className="row-between">
              <div>
                <h2 className="card-title">我的膳食处方</h2>
                <p className="muted small" style={{ margin: 0 }}>
                  随管理计划 v{plan.version} 由医师签名发布
                  {plan.signedAt ? ` · ${formatDateTime(plan.signedAt)}` : ''}
                </p>
                <p className="muted tiny" style={{ margin: '6px 0 0' }}>
                  PDF 会按您当前的基础档案和最新健康记录重新生成；如与已签名计划不同，执行前请医护复核。
                </p>
              </div>
              <span className="badge">
                {diet.source === 'china-diet-kb' ? '中国膳食知识库' : '本地规则'}
              </span>
            </div>
            <div className="row-actions" style={{ marginTop: 10 }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void downloadPdf()}
                disabled={downloading || prescription?.ok === false}
              >
                {downloading ? '生成中…' : '下载最新个性化 PDF'}
              </button>
            </div>
            {prescription?.ok === false ? (
              <div className="alert alert-warning small" style={{ marginTop: 10 }}>
                食谱尚未生成完整：{prescription.error || '请补充身高、体重或检验数据后由医护重新生成。'}
              </div>
            ) : null}
          </section>

          {diet.targets?.length ? (
            <section className="card">
              <h2 className="card-title">每日目标</h2>
              <div className="metric-grid">
                {diet.targets.map((item) => (
                  <div className="metric-cell" key={item.key} title={item.rationale}>
                    <strong>{item.value}</strong>
                    <span>{item.label}</span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {exchangeRows.length ? (
            <section className="card">
              <h2 className="card-title">食物交换份</h2>
              <p className="muted small" style={{ marginTop: 0 }}>
                同类食物可按等能量互换，具体以医护处方为准。
              </p>
              <div className="detail-table-wrap">
                <table className="detail-table">
                  <thead>
                    <tr>
                      <th>类别</th>
                      <th>份数</th>
                      <th>每日克数</th>
                      <th>代表食物</th>
                    </tr>
                  </thead>
                  <tbody>
                    {exchangeRows.map((row) => (
                      <tr key={row.group}>
                        <td>{row.group}</td>
                        <td>{row.portions}</td>
                        <td>{row.grams} g</td>
                        <td>{row.rep}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {menus.length ? (
            <section className="card">
              <h2 className="card-title">三日示范食谱</h2>
              <div className="stack-sm">
                {menus.map((day) => (
                  <details key={day.day} open={day.day === 1}>
                    <summary>
                      <strong>第 {day.day} 天</strong>
                    </summary>
                    <div className="stack-sm" style={{ marginTop: 8 }}>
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
                  </details>
                ))}
              </div>
            </section>
          ) : diet.mealPattern?.length ? (
            <section className="card">
              <h2 className="card-title">三餐份量</h2>
              <div className="stack-sm">
                {diet.mealPattern.map((meal) => (
                  <div className="nutrition-meal" key={meal.meal}>
                    <strong>
                      {meal.meal} · {meal.energyKcal} kcal
                    </strong>
                    <span>主食：{meal.staple}</span>
                    <span>蛋白质：{meal.protein}</span>
                    <span>蔬菜：{meal.vegetables}</span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {diet.avoid?.length ? (
            <section className="card">
              <h2 className="card-title">避免 / 限制</h2>
              <ul className="small">
                {diet.avoid.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          ) : null}

          {diet.recommended?.length ? (
            <section className="card">
              <h2 className="card-title">推荐做法</h2>
              <ul className="small">
                {diet.recommended.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          ) : null}

          {diet.monitoring?.length ? (
            <section className="card">
              <h2 className="card-title">随访与监测</h2>
              <ul className="small">
                {diet.monitoring.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          ) : null}

          {diet.redFlags?.length ? (
            <section className="card">
              <h2 className="card-title">安全提示</h2>
              <ul className="small">
                {diet.redFlags.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          ) : null}

          {diet.disclaimer ? (
            <p className="muted tiny">{diet.disclaimer}</p>
          ) : null}

          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => navigate('/')}
          >
            返回首页
          </button>
        </div>
      )}
    </AppFrame>
  );
}
