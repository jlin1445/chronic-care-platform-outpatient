import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { CarePlan, CarePlanCollection } from '../api/types';
import { ErrorBanner, Loading } from './ui';
import { formatDateTime } from '../core/format';
import { CARE_PLAN_PREFILL_EVENT, NUTRITION_PREFILL_EVENT, type CarePlanDraft, type NutritionPrefill } from '../core/carePlanDraft';

function lines(value: string): string[] {
  return value
    .split('\n')
    .map((item) => item.trim())
    .filter(Boolean);
}

function text(items?: string[]): string {
  return (items ?? []).join('\n');
}

function isGuidelinePlan(plan?: CarePlan | null): boolean {
  return Boolean(
    plan &&
      (plan.title.includes('指南建议') ||
        plan.notes?.includes('指南依据')),
  );
}

export function CarePlanPanel({ patientId }: { patientId: string }) {
  const [data, setData] = useState<CarePlanCollection | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState('慢病管理计划');
  const [goals, setGoals] = useState('');
  const [monitoring, setMonitoring] = useState('');
  const [lifestyle, setLifestyle] = useState('');
  const [education, setEducation] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [escalation, setEscalation] = useState('');
  const [notes, setNotes] = useState('');
  const [dietPlan, setDietPlan] = useState<Record<string, unknown> | undefined>(undefined);
  const [pathwayReviewed, setPathwayReviewed] = useState(false);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId]);

  useEffect(() => {
    function onPrefill(event: Event) {
      const detail = (event as CustomEvent<CarePlanDraft>).detail;
      if (!detail) return;
      setTitle(detail.title || '慢病管理计划');
      setGoals(text(detail.goals));
      setMonitoring(text(detail.monitoring));
      setLifestyle(text(detail.lifestyle));
      setEducation(text(detail.education));
      setFollowUp(detail.followUp ?? '');
      setEscalation(detail.escalation ?? '');
      setNotes(detail.notes ?? '');
      setDietPlan(undefined);
      setPathwayReviewed(false);
      setEditing(true);
      setError('');
      window.setTimeout(() => {
        document
          .getElementById('care-plan-section')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 50);
    }
    function onNutritionPrefill(event: Event) {
      const detail = (event as CustomEvent<NutritionPrefill>).detail;
      if (!detail) return;
      setLifestyle((current) =>
        [current, ...detail.lifestyle].filter(Boolean).join('\n'),
      );
      setGoals((current) =>
        current.trim()
          ? current
          : '按个体化膳食处方执行，逐步达到体重和代谢目标',
      );
      if (detail.notes) {
        setNotes((current) => [current, detail.notes].filter(Boolean).join('\n'));
      }
      if (detail.dietPlan) setDietPlan(detail.dietPlan);
      setEditing(true);
      setError('');
      window.setTimeout(() => {
        document
          .getElementById('care-plan-section')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 50);
    }
    window.addEventListener(CARE_PLAN_PREFILL_EVENT, onPrefill);
    window.addEventListener(NUTRITION_PREFILL_EVENT, onNutritionPrefill);
    return () => {
      window.removeEventListener(CARE_PLAN_PREFILL_EVENT, onPrefill);
      window.removeEventListener(NUTRITION_PREFILL_EVENT, onNutritionPrefill);
    };
  }, []);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const result = await api.get<CarePlanCollection>(
        `/clinician/patients/${patientId}/care-plans`,
      );
      setData(result);
      setDietPlan(result.draft?.dietPlan ?? result.active?.dietPlan);
      setPathwayReviewed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '管理计划加载失败');
    } finally {
      setLoading(false);
    }
  }

  function fill(plan: CarePlan | null) {
    setTitle(plan?.title ?? '慢病管理计划');
    setGoals(text(plan?.goals));
    setMonitoring(text(plan?.monitoring));
    setLifestyle(text(plan?.lifestyle));
    setEducation(text(plan?.education));
    setFollowUp(plan?.followUp ?? '');
    setEscalation(plan?.escalation ?? '');
    setNotes(plan?.notes ?? '');
    setDietPlan(plan?.dietPlan);
    setPathwayReviewed(false);
    setEditing(true);
    setError('');
  }

  function payload() {
    return {
      title: title.trim() || '慢病管理计划',
      goals: lines(goals),
      monitoring: lines(monitoring),
      lifestyle: lines(lifestyle),
      education: lines(education),
      followUp: followUp.trim() || undefined,
      escalation: escalation.trim() || undefined,
      notes: notes.trim() || undefined,
      dietPlan,
    };
  }

  async function saveDraft() {
    const body = payload();
    if (body.goals.length === 0) {
      setError('请至少填写一个管理目标');
      return;
    }
    setSaving(true);
    setError('');
    try {
      if (data?.draft) {
        await api.put(`/clinician/care-plans/${data.draft.id}`, body);
      } else {
        await api.post(
          `/clinician/patients/${patientId}/care-plans`,
          body,
        );
      }
      setEditing(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function sign() {
    if (!data?.draft) {
      setError('请先保存草稿再签名发布');
      return;
    }
    if (isGuidelinePlan(data.draft) && !pathwayReviewed) {
      setError('请先确认已核对指南路径建议，再签名发布');
      return;
    }
    if (
      !confirm(
        `确认由当前医师签名并发布 v${data.draft.version}？发布后旧版本自动失效，计划不可原地修改。`,
      )
    ) {
      return;
    }
    setSaving(true);
    setError('');
    try {
      await api.post(`/clinician/care-plans/${data.draft.id}/sign`, {
        pathwayReviewed: isGuidelinePlan(data.draft)
          ? pathwayReviewed
          : undefined,
      });
      setEditing(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '签名发布失败');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <Loading />;

  const active = data?.active ?? null;
  const draft = data?.draft ?? null;

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>慢病管理计划</h2>
          <p>
            医师签名后患者可见；修改生成新版本，不自动改药、不生成处方。
          </p>
        </div>
        {!editing ? (
          <button
            className="button primary"
            type="button"
            onClick={() => fill(draft ?? active)}
          >
            {draft ? '编辑草稿' : active ? '新建新版本' : '新建计划'}
          </button>
        ) : null}
      </div>
      {error ? <ErrorBanner message={error} /> : null}

      {active && !editing ? (
        <div style={{ marginTop: 14 }}>
          <div
            style={{
              display: 'flex',
              gap: 10,
              alignItems: 'center',
              flexWrap: 'wrap',
            }}
          >
            <strong>
              v{active.version} · {active.title}
            </strong>
            <span className="badge success">已生效</span>
            <span className="muted small">
              签名时间 {active.signedAt ? formatDateTime(active.signedAt) : '—'}
            </span>
          </div>
          <PlanSummary plan={active} />
        </div>
      ) : !editing ? (
        <p className="muted" style={{ marginTop: 14 }}>
          尚未发布管理计划。可先保存草稿，再由医师签名发布。
        </p>
      ) : null}

      {draft && !editing ? (
        <div
          style={{
            marginTop: 16,
            paddingTop: 12,
            borderTop: '1px solid #e2e8f0',
          }}
        >
          <p className="muted small">
            草稿 v{draft.version} 尚未发布，患者不可见。
          </p>
          {isGuidelinePlan(draft) ? (
            <div className="pathway-review">
              <strong>指南路径草稿</strong>
              <p>
                本计划由病种管理路径自动生成，需医师核对目标、监测、随访和转诊红线后签名。
                签名后患者可见。
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={pathwayReviewed}
                  onChange={(event) => setPathwayReviewed(event.target.checked)}
                />
                我已核对指南路径建议，并完成必要的个体化调整
              </label>
            </div>
          ) : null}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              className="button secondary"
              type="button"
              onClick={() => fill(draft)}
            >
              编辑草稿
            </button>
            <button
              className="button primary"
              type="button"
              onClick={() => void sign()}
              disabled={
                saving || (isGuidelinePlan(draft) && !pathwayReviewed)
              }
            >
              签名发布
            </button>
          </div>
        </div>
      ) : null}

      {editing ? (
        <div style={{ marginTop: 14 }}>
          <label className="field">
            <span>计划名称</span>
            <input
              className="input"
              value={title}
              maxLength={200}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="field">
            <span>管理目标（每行一条，至少一条）</span>
            <textarea
              className="input textarea"
              rows={4}
              value={goals}
              onChange={(event) => setGoals(event.target.value)}
              placeholder="例如：家庭血压稳定在 140/90 mmHg 以下"
            />
          </label>
          <label className="field">
            <span>监测计划（每行一条）</span>
            <textarea
              className="input textarea"
              rows={3}
              value={monitoring}
              onChange={(event) => setMonitoring(event.target.value)}
              placeholder="例如：每日晨起测血压并记录"
            />
          </label>
          <label className="field">
            <span>生活方式（每行一条）</span>
            <textarea
              className="input textarea"
              rows={3}
              value={lifestyle}
              onChange={(event) => setLifestyle(event.target.value)}
              placeholder="例如：限盐 < 5g/日"
            />
          </label>
          <label className="field">
            <span>健康教育（每行一条）</span>
            <textarea
              className="input textarea"
              rows={3}
              value={education}
              onChange={(event) => setEducation(event.target.value)}
              placeholder="例如：识别脑卒中征象"
            />
          </label>
          <label className="field">
            <span>随访安排</span>
            <textarea
              className="input textarea"
              rows={2}
              value={followUp}
              onChange={(event) => setFollowUp(event.target.value)}
              placeholder="例如：2 周后电话随访"
            />
          </label>
          <label className="field">
            <span>升级/转诊阈值</span>
            <textarea
              className="input textarea"
              rows={2}
              value={escalation}
              onChange={(event) => setEscalation(event.target.value)}
              placeholder="例如：胸痛或意识改变立即拨打 120"
            />
          </label>
          <label className="field">
            <span>备注</span>
            <textarea
              className="input textarea"
              rows={2}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>
          {isGuidelinePlan(draft) ? (
            <label className="pathway-review-check">
              <input
                type="checkbox"
                checked={pathwayReviewed}
                onChange={(event) => setPathwayReviewed(event.target.checked)}
              />
              我已核对指南路径建议，并完成必要的个体化调整
            </label>
          ) : null}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              className="button primary"
              type="button"
              onClick={() => void saveDraft()}
              disabled={saving}
            >
              保存草稿
            </button>
            {draft ? (
              <button
                className="button secondary"
                type="button"
                onClick={() => void sign()}
                disabled={
                  saving ||
                  (isGuidelinePlan(draft) && !pathwayReviewed)
                }
              >
                签名发布
              </button>
            ) : null}
            <button
              className="button ghost"
              type="button"
              onClick={() => setEditing(false)}
              disabled={saving}
            >
              取消
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function PlanSummary({ plan }: { plan: CarePlan }) {
  const noteLines = (plan.notes ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const teamLine = noteLines.find((line) => line.startsWith('建议团队：'));
  const guidelineLine = noteLines.find((line) => line.startsWith('指南依据：'));
  const otherNotes = noteLines
    .filter((line) => line !== teamLine && line !== guidelineLine)
    .join('\n');
  const blocks: Array<[string, string[] | undefined]> = [
    ['管理目标', plan.goals],
    ['监测计划', plan.monitoring],
    ['生活方式', plan.lifestyle],
    ['健康教育', plan.education],
    ['随访安排', plan.followUp ? [plan.followUp] : []],
    ['升级/转诊阈值', plan.escalation ? [plan.escalation] : []],
  ];
  return (
    <div style={{ marginTop: 10 }}>
      {isGuidelinePlan(plan) ? (
        <div className="pathway-source">
          <strong>指南路径来源</strong>
          <p>本计划由病种管理路径规则生成，已由医师核对后发布。</p>
          {teamLine ? <p>{teamLine.replace('建议团队：', '建议团队：')}</p> : null}
          {guidelineLine ? (
            <p>{guidelineLine.replace('指南依据：', '指南依据：')}</p>
          ) : null}
        </div>
      ) : null}
      {blocks
        .filter(([, items]) => items && items.length > 0)
        .map(([label, items]) => (
          <div key={label} style={{ marginTop: 8 }}>
            <strong className="small">{label}</strong>
            <ul style={{ margin: '4px 0 0', paddingLeft: 20 }}>
              {items!.map((item) => (
                <li key={item} className="small">
                  {item}
                </li>
              ))}
            </ul>
          </div>
        ))}
      {otherNotes ? (
        <p className="muted small" style={{ marginTop: 8 }}>
          备注：{otherNotes}
        </p>
      ) : null}
    </div>
  );
}
