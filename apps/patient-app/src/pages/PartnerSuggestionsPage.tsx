import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { AppFrame } from '../components/AppFrame';
import { ErrorBanner, Loading } from '../components/ui';
import { formatDateTime } from '../core/format';

interface PartnerSuggestion {
  id: string;
  type: 'lifestyle' | 'education';
  title: string;
  content: { goal?: string; advice?: string; precautions?: string };
  sourceRefs?: string[];
  reviewerName?: string;
  reviewNote?: string;
  signedAt?: string;
  createdAt: string;
}

export function PartnerSuggestionsPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<PartnerSuggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api
      .get<PartnerSuggestion[]>('/me/partner-suggestions')
      .then((result) => {
        if (active) setItems(result);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : '健康建议加载失败');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <AppFrame title="医护确认的建议">
      {loading ? <Loading /> : null}
      {error ? <ErrorBanner message={error} /> : null}
      {!loading && !error && !items.length ? (
        <section className="card">
          <p className="muted small">当前没有医护确认的健康建议。</p>
        </section>
      ) : null}
      {!loading && items.length ? (
        <div className="stack">
          {items.map((item) => (
            <section className="card" key={item.id}>
              <div className="row-between">
                <div>
                  <h2 className="card-title">{item.title}</h2>
                  <p className="muted small" style={{ margin: 0 }}>
                    {item.type === 'lifestyle' ? '生活方式建议' : '健康教育建议'}
                    {item.reviewerName ? ` · 医护 ${item.reviewerName}` : ''}
                  </p>
                </div>
                <span className="badge badge-success">医护已确认</span>
              </div>
              {item.content.goal ? (
                <p className="small" style={{ marginBottom: 6 }}>
                  <strong>目标：</strong>
                  {item.content.goal}
                </p>
              ) : null}
              <p className="small" style={{ whiteSpace: 'pre-wrap' }}>
                {item.content.advice}
              </p>
              {item.content.precautions ? (
                <p className="small" style={{ marginBottom: 6 }}>
                  <strong>注意事项：</strong>
                  {item.content.precautions}
                </p>
              ) : null}
              {item.reviewNote ? (
                <p className="muted small">
                  <strong>医护说明：</strong>
                  {item.reviewNote}
                </p>
              ) : null}
              <p className="muted tiny" style={{ marginBottom: 0 }}>
                医护签名：
                {item.signedAt ? formatDateTime(item.signedAt) : '已确认'}
              </p>
            </section>
          ))}
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => navigate('/')}
          >
            返回首页
          </button>
        </div>
      ) : null}
    </AppFrame>
  );
}
