import { useEffect, useState } from 'react';
import { api } from '../api/client';

export interface AlertKnowledgeCardItem {
  diseaseId: string;
  diseaseName: string;
  sectionKey: string;
  sectionTitle: string;
  summary: string;
  version: string;
  reviewDue: string;
  citations: Array<{ ref: string; title: string; year?: number; url?: string }>;
}

export function AlertKnowledgeCard({
  patientId,
  actionLabel,
  onUse,
  onSendMessage,
}: {
  patientId: string;
  actionLabel?: string;
  onUse?: (card: AlertKnowledgeCardItem) => void;
  onSendMessage?: (card: AlertKnowledgeCardItem) => void;
}) {
  const [cards, setCards] = useState<AlertKnowledgeCardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api
      .get<{ data: AlertKnowledgeCardItem[] }>(
        `/clinician/knowledge/patients/${encodeURIComponent(patientId)}/context?scene=alert&limit=3`,
      )
      .then((result) => {
        if (active) setCards(result.data ?? []);
      })
      .catch((err) => {
        if (active) {
          setCards([]);
          setError(err instanceof Error ? err.message : '指南依据加载失败');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [patientId]);

  if (loading) {
    return (
      <section className="alert-knowledge" aria-label="指南依据">
        <div className="row-between">
          <h3>指南依据</h3>
          <span className="muted tiny">加载中…</span>
        </div>
      </section>
    );
  }

  if (error || !cards.length) {
    return (
      <section className="alert-knowledge" aria-label="指南依据">
        <div className="row-between">
          <h3>指南依据</h3>
          <span className="muted tiny">
            {error ? '暂不可用，不影响预警处置' : '当前病种暂无匹配条目'}
          </span>
        </div>
      </section>
    );
  }

  return (
    <section className="alert-knowledge" aria-label="指南依据">
      <div className="row-between">
        <div>
          <h3>指南依据</h3>
          <p className="muted tiny">
            按当前患者病种自动匹配，供处置时参考；需结合具体情况判断。
          </p>
        </div>
        <span className="muted tiny">来源版本 {cards[0]?.version}</span>
      </div>
      <div className="alert-knowledge-grid">
        {cards.map((card) => (
          <article
            className="alert-knowledge-item"
            key={`${card.diseaseId}-${card.sectionKey}`}
          >
            <div className="alert-knowledge-head">
              <span className="chip">{card.diseaseName}</span>
              <strong>{card.sectionTitle}</strong>
            </div>
            <p>{card.summary}</p>
            <div className="alert-knowledge-foot">
              <span>复审 {card.reviewDue}</span>
              <span>{card.citations?.length ?? 0} 条依据</span>
            </div>
            <div className="alert-knowledge-actions">
              {actionLabel && onUse ? (
                <button
                  type="button"
                  className="button secondary small-button"
                  onClick={() => onUse(card)}
                >
                  {actionLabel}
                </button>
              ) : null}
              {onSendMessage ? (
                <button
                  type="button"
                  className="button ghost small-button"
                  onClick={() => onSendMessage(card)}
                >
                  发给患者
                </button>
              ) : null}
            </div>
            {card.citations?.length ? (
              <div className="knowledge-citations">
                {card.citations.slice(0, 1).map((citation) =>
                  citation.url ? (
                    <a
                      key={citation.ref}
                      href={citation.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {citation.ref} · {citation.title}
                    </a>
                  ) : (
                    <span key={citation.ref}>
                      {citation.ref} · {citation.title}
                    </span>
                  ),
                )}
              </div>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  );
}
