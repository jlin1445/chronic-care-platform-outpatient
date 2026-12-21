import { useEffect, useState } from 'react';
import { api } from '../api/client';
import {
  CARE_PLAN_PREFILL_EVENT,
  type CarePlanDraft,
} from '../core/carePlanDraft';

interface Citation {
  ref: string;
  title: string;
  year?: number;
  url?: string;
}

interface KnowledgeCard {
  diseaseId: string;
  diseaseName: string;
  sectionKey: string;
  sectionTitle: string;
  summary: string;
  patientVisible: boolean;
  version: string;
  lastReviewed: string;
  reviewDue: string;
  citations: Citation[];
}

interface KnowledgeResponse {
  data: KnowledgeCard[];
  meta?: { count?: number; message?: string };
}

interface EducationFeedbackResponse {
  items: Array<{
    id: string;
    cardId: string;
    helpful: boolean;
    note: string;
    at: string;
  }>;
  summary: { helpful: number; notHelpful: number };
}

export function KnowledgePanel({ patientId }: { patientId: string }) {
  const [cards, setCards] = useState<KnowledgeCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [emptyMessage, setEmptyMessage] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [draft, setDraft] = useState<CarePlanDraft | null>(null);
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftError, setDraftError] = useState('');
  const [feedback, setFeedback] = useState<EducationFeedbackResponse | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setEmptyMessage('');
    api
      .get<KnowledgeResponse>(
        `/clinician/knowledge/patients/${encodeURIComponent(patientId)}/context?scene=patient360&limit=6`,
      )
      .then((result) => {
        if (!active) return;
        setCards(result.data ?? []);
        if (!(result.data ?? []).length) {
          setEmptyMessage(
            result.meta?.message ?? '当前患者暂无可匹配的知识卡',
          );
        }
      })
      .catch((err) => {
        if (!active) return;
        setCards([]);
        setError(err instanceof Error ? err.message : '知识卡加载失败');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    api
      .get<EducationFeedbackResponse>(
        `/clinician/knowledge/patients/${encodeURIComponent(patientId)}/education-feedback`,
      )
      .then((result) => {
        if (active) setFeedback(result);
      })
      .catch(() => {
        if (active) setFeedback(null);
      });
    return () => {
      active = false;
    };
  }, [patientId, reloadKey]);

  async function generateDraft() {
    setDraftLoading(true);
    setDraftError('');
    try {
      const result = await api.post<{ data: CarePlanDraft }>(
        `/clinician/knowledge/patients/${encodeURIComponent(patientId)}/care-plan/draft`,
        {},
      );
      setDraft(result.data);
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : '管理计划草案生成失败');
    } finally {
      setDraftLoading(false);
    }
  }

  function applyDraft() {
    if (!draft) return;
    window.dispatchEvent(
      new CustomEvent<CarePlanDraft>(CARE_PLAN_PREFILL_EVENT, {
        detail: draft,
      }),
    );
    setDraft(null);
  }

  return (
    <section className="panel knowledge-panel" aria-label="指南知识卡">
      <div className="row-between knowledge-panel-head">
        <div>
          <h2>指南知识卡</h2>
          <p className="muted small">
            根据当前病种自动匹配；内容为临床参考，需结合患者具体情况判断。
          </p>
        </div>
        <div className="knowledge-actions">
          <button
            type="button"
            className="button ghost small-button"
            onClick={() => setReloadKey((value) => value + 1)}
            disabled={loading}
          >
            {loading ? '加载中…' : '刷新'}
          </button>
          <button
            type="button"
            className="button primary small-button"
            onClick={() => void generateDraft()}
            disabled={loading || draftLoading || !cards.length}
          >
            {draftLoading ? '生成中…' : '生成管理计划草案'}
          </button>
        </div>
      </div>

      {error ? (
        <div className="banner error knowledge-state">
          {error}
          <button
            type="button"
            className="button ghost small-button"
            onClick={() => setReloadKey((value) => value + 1)}
          >
            重试
          </button>
        </div>
      ) : null}

      {!error && !loading && !cards.length ? (
        <p className="muted small knowledge-state">{emptyMessage}</p>
      ) : null}

      {draftError ? (
        <div className="banner error knowledge-state">{draftError}</div>
      ) : null}

      {feedback && feedback.items.length ? (
        <div className="knowledge-feedback">
          <div className="row-between">
            <strong>患者教育反馈</strong>
            <span className="muted small">
              有帮助 {feedback.summary.helpful} · 没看懂 {feedback.summary.notHelpful}
            </span>
          </div>
          {feedback.items
            .filter((item) => !item.helpful)
            .slice(0, 3)
            .map((item) => {
              const card = cards.find(
                (entry) =>
                  `${entry.diseaseId}:${entry.sectionKey}` === item.cardId,
              );
              return (
                <p className="small" key={item.id} style={{ margin: '4px 0 0' }}>
                  没看懂：{card?.sectionTitle ?? item.cardId}
                  {item.note ? ` · ${item.note}` : ''}
                </p>
              );
            })}
        </div>
      ) : null}

      {draft ? (
        <div className="knowledge-draft">
          <div className="row-between knowledge-draft-head">
            <div>
              <strong>管理计划草案已生成</strong>
              <p className="muted small">
                仅为草稿，不会自动保存或签名；请核对后填入管理计划。
              </p>
            </div>
            <div className="knowledge-actions">
              <button
                type="button"
                className="button primary small-button"
                onClick={applyDraft}
              >
                填入管理计划
              </button>
              <button
                type="button"
                className="button ghost small-button"
                onClick={() => setDraft(null)}
              >
                关闭
              </button>
            </div>
          </div>
          <dl className="knowledge-draft-grid">
            <div><dt>计划名称</dt><dd>{draft.title}</dd></div>
            <div><dt>管理目标</dt><dd>{draft.goals.join('；') || '—'}</dd></div>
            <div><dt>监测计划</dt><dd>{draft.monitoring.join('；') || '—'}</dd></div>
            <div><dt>生活方式</dt><dd>{draft.lifestyle.join('；') || '—'}</dd></div>
            <div><dt>患者教育</dt><dd>{draft.education.join('；') || '—'}</dd></div>
            <div><dt>随访安排</dt><dd>{draft.followUp || '—'}</dd></div>
            <div><dt>转诊/红线</dt><dd>{draft.escalation || '—'}</dd></div>
          </dl>
          <div className="knowledge-draft-actions">
            <span className="muted small">
              引用 {draft.knowledgeRefs.length} 个知识章节 · 来源版本 {draft.sourceVersion}
            </span>
            <button
              type="button"
              className="button primary small-button"
              onClick={applyDraft}
            >
              填入管理计划
            </button>
          </div>
        </div>
      ) : null}

      {cards.length ? (
        <div className="knowledge-grid">
          {cards.map((card) => {
            const citations = card.citations ?? [];
            const patientFeedback = feedback?.items.find(
              (item) =>
                item.cardId === `${card.diseaseId}:${card.sectionKey}`,
            );
            return (
              <article
                className="knowledge-card"
                key={`${card.diseaseId}-${card.sectionKey}`}
              >
                <div className="knowledge-card-top">
                  <span className="chip">{card.diseaseName}</span>
                  <span className="knowledge-section">{card.sectionTitle}</span>
                </div>
                <p className="knowledge-summary">{card.summary}</p>
                {patientFeedback ? (
                  <p className="knowledge-patient-feedback">
                    患者反馈：
                    {patientFeedback.helpful ? '有帮助' : '没看懂'}
                    {patientFeedback.note ? ` · ${patientFeedback.note}` : ''}
                  </p>
                ) : null}
                <div className="knowledge-foot">
                  <span>
                    v{card.version} · 复审 {card.reviewDue}
                  </span>
                  <span>{citations.length} 条依据</span>
                </div>
                {citations.length ? (
                  <div className="knowledge-citations">
                    {citations.slice(0, 2).map((citation) =>
                      citation.url ? (
                        <a
                          key={`${card.diseaseId}-${card.sectionKey}-${citation.ref}`}
                          href={citation.url}
                          target="_blank"
                          rel="noreferrer"
                          title={citation.title}
                        >
                          {citation.ref} · {citation.title}
                        </a>
                      ) : (
                        <span key={`${card.diseaseId}-${card.sectionKey}-${citation.ref}`}>
                          {citation.ref} · {citation.title}
                        </span>
                      ),
                    )}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
