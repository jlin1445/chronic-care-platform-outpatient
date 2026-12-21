import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { Layout } from '../components/Layout';
import { Empty, ErrorBanner, Loading } from '../components/ui';
import { formatDateTime } from '../core/format';

interface PendingLabDocument {
  id: string;
  examDate?: string;
  institution?: string;
  createdAt: string;
}

interface PendingLabReview {
  patientId: string;
  patientName: string;
  documentCount: number;
  latestAt: string;
  gapIds: string[];
  documents: PendingLabDocument[];
}

interface PendingLabReviewsResponse {
  items: PendingLabReview[];
  summary: { patients: number; documents: number };
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
}

const GAP_LABELS: Record<string, string> = {
  't2dm-hba1c': 'HbA1c',
  'kidney-screening': 'eGFR / UACR',
  'ckd-egfr': 'eGFR',
  'lipid-ldl': 'LDL-C',
};

export function LabReviewPage() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [data, setData] = useState<PendingLabReviewsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [gapFilter, setGapFilter] = useState(searchParams.get('gapId') ?? '');
  const [query, setQuery] = useState(searchParams.get('q') ?? '');
  const [page, setPage] = useState(
    Math.max(1, Number(searchParams.get('page')) || 1),
  );
  const [reloadKey, setReloadKey] = useState(0);
  const message = (location.state as { message?: string } | null)?.message;

  useEffect(() => {
    const next = new URLSearchParams();
    if (query.trim()) next.set('q', query.trim());
    if (gapFilter) next.set('gapId', gapFilter);
    if (page > 1) next.set('page', String(page));
    setSearchParams(next, { replace: true });
  }, [query, gapFilter, page, setSearchParams]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({
      q: query.trim(),
      gapId: gapFilter,
      page: String(page),
      pageSize: '10',
    });
    api
      .get<PendingLabReviewsResponse>(
        `/clinician/knowledge/pending-lab-reviews?${params.toString()}`,
      )
      .then((result) => {
        if (active) setData(result);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : '待录入检验加载失败');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [query, gapFilter, page, reloadKey]);

  return (
    <Layout title="待录入检验">
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>待录入检验</h2>
            <p>患者已上传检验报告，且仍存在检验类指南缺口。</p>
          </div>
          {data ? (
            <span className="badge badge-warning">
              {data.summary.patients} 人 · {data.summary.documents} 份
            </span>
          ) : null}
        </div>

        {message ? <div className="banner success">{message}</div> : null}

        <div className="row-actions" style={{ marginTop: 8, gap: 8, flexWrap: 'wrap' }}>
          <input
            className="input"
            style={{ maxWidth: 220 }}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
            placeholder="搜索患者姓名"
            aria-label="搜索患者姓名"
          />
          <select
            className="input"
            style={{ maxWidth: 220 }}
            value={gapFilter}
            onChange={(event) => {
              setGapFilter(event.target.value);
              setPage(1);
            }}
            aria-label="按缺口类型筛选"
          >
            <option value="">全部缺口类型</option>
            {Object.entries(GAP_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="button secondary"
            onClick={() => setReloadKey((value) => value + 1)}
            disabled={loading}
          >
            刷新
          </button>
        </div>

        {loading ? <Loading /> : null}
        {error ? <ErrorBanner message={error} /> : null}
        {!loading && !error && !data?.items.length ? (
          <Empty>
            {query || gapFilter
              ? '当前筛选条件下没有待录入检验。'
              : '当前没有待录入检验。'}
          </Empty>
        ) : null}
        {!loading && data?.items.length ? (
          <div className="stack" style={{ marginTop: 12 }}>
            {data.items.map((item) => (
              <article key={item.patientId} className="card" style={{ margin: 0, padding: 14 }}>
                <div className="row-between">
                  <div>
                    <strong>{item.patientName}</strong>
                    <p className="muted small" style={{ margin: '4px 0 0' }}>
                      未录入：{item.gapIds.map((id) => GAP_LABELS[id] ?? id).join('、')}
                    </p>
                  </div>
                  <span className="badge badge-warning">{item.documentCount} 份报告</span>
                </div>
                <div className="stack-sm" style={{ marginTop: 10 }}>
                  {item.documents.map((doc) => (
                    <div className="row-between small" key={doc.id}>
                      <span>
                        {doc.examDate ?? '日期未填'} · {doc.institution ?? '机构未填'}
                      </span>
                      <span className="muted tiny">{formatDateTime(doc.createdAt)}</span>
                    </div>
                  ))}
                </div>
                <div className="row-actions" style={{ marginTop: 10 }}>
                  <Link
                    className="button primary small-button"
                    to={`/patients/${item.patientId}?from=lab-reviews&returnQ=${encodeURIComponent(
                      query,
                    )}&returnGapId=${encodeURIComponent(
                      gapFilter,
                    )}&returnPage=${page}#documents-section`}
                  >
                    去录入检验
                  </Link>
                </div>
              </article>
            ))}
            <div className="row-between" style={{ marginTop: 8 }}>
              <span className="muted small">
                第 {data.page} / {data.totalPages} 页，共 {data.total} 人
              </span>
              <div className="row-actions">
                <button
                  type="button"
                  className="button secondary small-button"
                  disabled={data.page <= 1 || loading}
                  onClick={() => setPage((value) => Math.max(1, value - 1))}
                >
                  上一页
                </button>
                <button
                  type="button"
                  className="button secondary small-button"
                  disabled={!data.hasMore || loading}
                  onClick={() => setPage((value) => value + 1)}
                >
                  下一页
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </section>
    </Layout>
  );
}
