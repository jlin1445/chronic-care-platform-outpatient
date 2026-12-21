import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { Layout } from '../components/Layout';
import { Empty, ErrorBanner, Loading } from '../components/ui';
import { formatDateTime } from '../core/format';
import type { ReferralTarget } from '../api/types';

interface PartnerSuggestion {
  id: string;
  patientId: string;
  patientName: string;
  partnerOrgName?: string;
  memberName?: string;
  type: 'lifestyle' | 'education';
  title: string;
  content: {
    goal?: string;
    advice?: string;
    precautions?: string;
    domains?: Record<string, { goal?: string; actions?: string }>;
    screeningRisk?: {
      overall?: 'low' | 'medium' | 'high';
      flags?: string[];
      exercise?: string;
      sleep?: string;
      psych?: string;
    };
    reviewAt?: string;
  };
  sourceRefs?: string[];
  status: string;
  riskFlags?: string[];
  highRisk?: boolean;
  highRiskReasons?: string[];
  version: number;
  submittedAt?: string;
  createdAt: string;
}

export function PartnerSuggestionPage() {
  const [items, setItems] = useState<PartnerSuggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [active, setActive] = useState<PartnerSuggestion | null>(null);
  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState('');
  const [advice, setAdvice] = useState('');
  const [precautions, setPrecautions] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [screeningReviewed, setScreeningReviewed] = useState(false);
  const [domainDrafts, setDomainDrafts] = useState<
    Record<string, { goal: string; actions: string }>
  >({});
  const [saving, setSaving] = useState(false);
  const [referralTargets, setReferralTargets] = useState<ReferralTarget[]>([]);
  const [referralTargetId, setReferralTargetId] = useState('');
  const [referralBusy, setReferralBusy] = useState('');
  const [referralMessage, setReferralMessage] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const [nextItems, targets] = await Promise.all([
        api.get<PartnerSuggestion[]>('/clinician/partner-suggestions'),
        api.get<ReferralTarget[]>('/clinician/referral-targets').catch(() => []),
      ]);
      setItems(nextItems);
      setReferralTargets(targets);
      setReferralTargetId(targets[0]?.id ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : '待审核建议加载失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function open(item: PartnerSuggestion) {
    setActive(item);
    setTitle(item.title);
    setGoal(item.content.goal ?? '');
    setAdvice(item.content.advice ?? '');
    setPrecautions(item.content.precautions ?? '');
    setReviewNote('');
    setScreeningReviewed(false);
    setReferralMessage('');
    setDomainDrafts(
      Object.fromEntries(
        ['diet', 'exercise', 'sleep', 'psych'].map((key) => [
          key,
          {
            goal: item.content.domains?.[key]?.goal ?? '',
            actions: item.content.domains?.[key]?.actions ?? '',
          },
        ]),
      ),
    );
    setError('');
  }

  async function createReferral(kind: 'psychiatry' | 'sleep') {
    if (!active) return;
    if (!referralTargetId) {
      setReferralMessage('请先选择接收机构');
      return;
    }
    setReferralBusy(kind);
    setReferralMessage('');
    try {
      await api.post(`/clinician/patients/${active.patientId}/referrals`, {
        toOrgId: referralTargetId,
        reason:
          kind === 'psychiatry'
            ? '生活方式处方心理筛查高风险，需精神科/心理治疗评估'
            : '生活方式处方睡眠筛查提示睡眠呼吸暂停高风险，需睡眠专科评估',
        urgency: 'urgent',
        notes: `来源：合作方生活方式处方 ${active.id}；${active.content.screeningRisk?.flags?.join('、') ?? ''}`,
      });
      setReferralMessage(
        kind === 'psychiatry' ? '已创建精神科转介单' : '已创建睡眠专科转介单',
      );
    } catch (err) {
      setReferralMessage(err instanceof Error ? err.message : '转介创建失败');
    } finally {
      setReferralBusy('');
    }
  }

  async function review(action: 'approve' | 'changes' | 'reject') {
    if (!active) return;
    if (action !== 'approve' && !reviewNote.trim()) {
      setError('退回或拒绝必须填写审核说明');
      return;
    }
    if (
      !confirm(
        action === 'approve'
          ? '确认审核通过并签名？签名后患者会收到该建议。'
          : action === 'changes'
            ? '确认退回合作方修改？'
            : '确认拒绝该建议？',
      )
    ) {
      return;
    }
    setSaving(true);
    setError('');
    try {
      await api.post(`/clinician/partner-suggestions/${active.id}/review`, {
        action,
        title,
        goal,
        advice,
        precautions,
        reviewNote: reviewNote.trim() || undefined,
        screeningReviewed,
        domains: active.content.domains ? domainDrafts : undefined,
      });
      setActive(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '审核失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Layout title="待审核建议">
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>合作方健康建议</h2>
            <p>
              合作方只能提交生活方式/健康教育建议；必须由医护审核、修改并签名后患者才可见。
            </p>
          </div>
          <span className="badge badge-warning">{items.length} 条待审核</span>
        </div>

        {loading ? <Loading /> : null}
        {error ? <ErrorBanner message={error} /> : null}
        {!loading && !error && !items.length ? (
          <Empty>当前没有待审核的合作方建议。</Empty>
        ) : null}

        {!loading && items.length ? (
          <div className="stack" style={{ marginTop: 12 }}>
            {items.map((item) => (
              <article className="card" key={item.id} style={{ padding: 14 }}>
                <div className="row-between">
                  <div>
                    <strong>{item.patientName}</strong>
                    <p className="muted small" style={{ margin: '4px 0 0' }}>
                      {item.type === 'lifestyle' ? '生活方式建议' : '健康教育建议'} ·{' '}
                      {item.partnerOrgName ?? '合作方'}
                      {item.memberName ? ` / ${item.memberName}` : ''}
                    </p>
                  </div>
                  <span className="badge badge-warning">待审核 v{item.version}</span>
                </div>
                <h3 style={{ margin: '10px 0 4px' }}>{item.title}</h3>
                <p className="muted small">{item.content.advice}</p>
                {item.content.domains ? (
                  <p className="muted tiny">
                    四领域生活方式处方 · 复评 {item.content.reviewAt || '未填'}
                    {item.content.screeningRisk?.overall === 'high'
                      ? ' · 筛查高风险'
                      : ''}
                  </p>
                ) : null}
                {item.highRisk ? (
                  <div className="alert alert-warning small">
                    高风险患者：{(item.highRiskReasons ?? []).join('、')}，请重点审核并补充随访建议。
                  </div>
                ) : null}
                {item.riskFlags?.length ? (
                  <div className="alert alert-warning small">
                    风险标记：{item.riskFlags.join('、')}
                  </div>
                ) : null}
                <div className="row-between" style={{ marginTop: 8 }}>
                  <span className="muted tiny">
                    提交 {item.submittedAt ? formatDateTime(item.submittedAt) : formatDateTime(item.createdAt)}
                  </span>
                  <button
                    type="button"
                    className="button primary small-button"
                    onClick={() => open(item)}
                  >
                    审核
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : null}
      </section>

      {active ? (
        <div className="modal-backdrop" role="presentation">
          <div className="modal" role="dialog" aria-modal="true">
            <div className="row-between">
              <h2>审核合作方建议</h2>
              <button
                type="button"
                className="button ghost small-button"
                onClick={() => setActive(null)}
              >
                关闭
              </button>
            </div>
            <p className="muted small">
              {active.patientName} · {active.partnerOrgName}
            </p>
            {active.content.domains ? (
              <div className="stack" style={{ marginBottom: 10 }}>
                {(
                  [
                    ['diet', '饮食'],
                    ['exercise', '运动'],
                    ['sleep', '睡眠'],
                    ['psych', '心理'],
                  ] as Array<[string, string]>
                ).map(([key, label]) => {
                  const domain = active.content.domains?.[key];
                  if (!domain?.goal && !domain?.actions) return null;
                  return (
                    <div key={key} className="card" style={{ padding: 10 }}>
                      <strong>{label}</strong>
                      <label className="field">
                        <span>目标</span>
                        <textarea
                          className="input"
                          rows={2}
                          value={domainDrafts[key]?.goal ?? ''}
                          onChange={(e) =>
                            setDomainDrafts((prev) => ({
                              ...prev,
                              [key]: {
                                goal: e.target.value,
                                actions: prev[key]?.actions ?? '',
                              },
                            }))
                          }
                        />
                      </label>
                      <label className="field">
                        <span>具体做法</span>
                        <textarea
                          className="input"
                          rows={3}
                          value={domainDrafts[key]?.actions ?? ''}
                          onChange={(e) =>
                            setDomainDrafts((prev) => ({
                              ...prev,
                              [key]: {
                                goal: prev[key]?.goal ?? '',
                                actions: e.target.value,
                              },
                            }))
                          }
                        />
                      </label>
                    </div>
                  );
                })}
                {active.content.screeningRisk ? (
                  <div
                    className={`alert ${
                      active.content.screeningRisk.overall === 'high'
                        ? 'alert-warning'
                        : 'alert-info'
                    } small`}
                  >
                    筛查：运动 {active.content.screeningRisk.exercise ?? '未评'} /
                    睡眠 {active.content.screeningRisk.sleep ?? '未评'} /
                    心理 {active.content.screeningRisk.psych ?? '未评'}
                    {active.content.screeningRisk.flags?.length
                      ? `；${active.content.screeningRisk.flags.join('、')}`
                      : ''}
                  </div>
                ) : null}
                {active.content.screeningRisk?.overall === 'high' ? (
                  <label className="field checkbox">
                    <input
                      type="checkbox"
                      checked={screeningReviewed}
                      onChange={(e) => setScreeningReviewed(e.target.checked)}
                    />
                    <span>我已核对运动/睡眠/心理高风险，并完成必要转介或调整</span>
                  </label>
                ) : null}
                <div className="card" style={{ padding: 10 }}>
                  <strong>专科转介</strong>
                  <p className="muted small">
                    心理高风险可转精神科/心理治疗；睡眠呼吸暂停高风险可转睡眠专科。
                  </p>
                  <label className="field">
                    <span>接收机构</span>
                    <select
                      className="input"
                      value={referralTargetId}
                      onChange={(e) => setReferralTargetId(e.target.value)}
                    >
                      <option value="">请选择</option>
                      {referralTargets.map((target) => (
                        <option key={target.id} value={target.id}>
                          {target.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="button secondary small-button"
                      disabled={Boolean(referralBusy)}
                      onClick={() => void createReferral('psychiatry')}
                    >
                      创建精神科转介单
                    </button>
                    <button
                      type="button"
                      className="button secondary small-button"
                      disabled={Boolean(referralBusy)}
                      onClick={() => void createReferral('sleep')}
                    >
                      创建睡眠专科转介单
                    </button>
                  </div>
                  {referralMessage ? (
                    <p className="small" style={{ marginBottom: 0 }}>
                      {referralMessage}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}
            <label className="field">
              <span>标题</span>
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
            </label>
            <label className="field">
              <span>患者目标</span>
              <textarea className="input" rows={2} value={goal} onChange={(e) => setGoal(e.target.value)} />
            </label>
            <label className="field">
              <span>建议内容</span>
              <textarea className="input" rows={6} value={advice} onChange={(e) => setAdvice(e.target.value)} />
            </label>
            <label className="field">
              <span>注意事项</span>
              <textarea className="input" rows={3} value={precautions} onChange={(e) => setPrecautions(e.target.value)} />
            </label>
            <label className="field">
              <span>审核说明（退回/拒绝必填）</span>
              <textarea className="input" rows={3} value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} />
            </label>
            <div className="row-actions" style={{ marginTop: 12 }}>
              <button className="button primary" type="button" disabled={saving} onClick={() => void review('approve')}>
                通过并签名
              </button>
              <button className="button secondary" type="button" disabled={saving} onClick={() => void review('changes')}>
                退回修改
              </button>
              <button className="button danger" type="button" disabled={saving} onClick={() => void review('reject')}>
                拒绝
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </Layout>
  );
}
