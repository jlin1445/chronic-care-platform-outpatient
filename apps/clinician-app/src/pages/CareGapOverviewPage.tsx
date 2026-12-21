import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { Layout } from '../components/Layout';
import { Empty, ErrorBanner, Loading } from '../components/ui';
import type { CareGapOverview, CareGapOverviewItem } from '../api/types';

const PRIORITY_LABELS: Record<string, string> = {
  high: '优先',
  medium: '关注',
  low: '常规',
};

const PRIORITY_CLASS: Record<string, string> = {
  high: 'badge danger',
  medium: 'badge warn',
  low: 'badge',
};

export function CareGapOverviewPage() {
  const [data, setData] = useState<CareGapOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [priority, setPriority] = useState<'all' | 'high' | 'medium'>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState('');
  const [created, setCreated] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState('');

  async function load(manual = false) {
    if (manual) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      setData(await api.get<CareGapOverview>('/clinician/care-gaps/overview'));
    } catch (err) {
      setError(err instanceof Error ? err.message : '管理缺口加载失败');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    const keyword = query.trim();
    return (data?.items ?? []).filter((item) => {
      const matchesPriority = priority === 'all' || item.priority === priority;
      const matchesQuery =
        !keyword ||
        item.patientName.includes(keyword) ||
        item.title.includes(keyword) ||
        item.diseaseName.includes(keyword);
      return matchesPriority && matchesQuery;
    });
  }, [data, priority, query]);

  const groups = useMemo(() => {
    const map = new Map<
      string,
      { patientId: string; patientName: string; items: CareGapOverviewItem[] }
    >();
    for (const item of filtered) {
      const current = map.get(item.patientId) ?? {
        patientId: item.patientId,
        patientName: item.patientName,
        items: [],
      };
      current.items.push(item);
      map.set(item.patientId, current);
    }
    return [...map.values()].sort((a, b) =>
      a.patientName.localeCompare(b.patientName, 'zh-CN'),
    );
  }, [filtered]);

  const allVisibleSelected =
    filtered.length > 0 &&
    filtered.every((item) => selected.has(`${item.patientId}:${item.gapId}`));

  function toggle(item: CareGapOverviewItem) {
    const key = `${item.patientId}:${item.gapId}`;
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleAll() {
    setSelected((current) => {
      const next = new Set(current);
      if (allVisibleSelected) {
        for (const item of filtered) next.delete(`${item.patientId}:${item.gapId}`);
      } else {
        for (const item of filtered) next.add(`${item.patientId}:${item.gapId}`);
      }
      return next;
    });
  }

  async function createTasks(items: CareGapOverviewItem[]) {
    if (!items.length || busy) return;
    setBusy('batch');
    setNotice('');
    let ok = 0;
    let failed = 0;
    for (const item of items) {
      try {
        await api.post(
          `/clinician/knowledge/patients/${encodeURIComponent(item.patientId)}/care-gaps/${encodeURIComponent(item.gapId)}/task`,
          {},
        );
        ok += 1;
        setCreated((current) => {
          const next = new Set(current);
          next.add(`${item.patientId}:${item.gapId}`);
          return next;
        });
      } catch {
        failed += 1;
      }
    }
    setBusy('');
    setSelected(new Set());
    setNotice(
      `已创建 ${ok} 条随访任务${failed ? `，${failed} 条失败（可能已存在任务）` : ''}。`,
    );
    await load();
  }

  async function createOne(item: CareGapOverviewItem) {
    if (busy) return;
    setBusy(`${item.patientId}:${item.gapId}`);
    setError('');
    try {
      await api.post(
        `/clinician/knowledge/patients/${encodeURIComponent(item.patientId)}/care-gaps/${encodeURIComponent(item.gapId)}/task`,
        {},
      );
      setCreated((current) => {
        const next = new Set(current);
        next.add(`${item.patientId}:${item.gapId}`);
        return next;
      });
      setNotice(`已为 ${item.patientName} 创建随访任务。`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建随访任务失败');
    } finally {
      setBusy('');
    }
  }

  const selectedItems = filtered.filter((item) =>
    selected.has(`${item.patientId}:${item.gapId}`),
  );

  if (loading) return <Layout title="管理缺口"><Loading /></Layout>;

  return (
    <Layout title="管理缺口">
      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <div className="banner success">{notice}</div> : null}

      <section className="panel">
        <div className="row-between" style={{ gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ margin: 0 }}>主动管理缺口</h2>
            <p className="muted small" style={{ margin: '5px 0 0' }}>
              基于平台内已有记录识别监测、复查和随访缺口；不代表实际未做，需结合病历核对。
            </p>
          </div>
          <div className="row-actions" style={{ gap: 8 }}>
            <button
              type="button"
              className="button secondary"
              onClick={() => void load(true)}
              disabled={refreshing}
            >
              {refreshing ? '刷新中…' : '刷新'}
            </button>
            <button
              type="button"
              className="button primary"
              disabled={!selectedItems.length || busy === 'batch'}
              onClick={() => void createTasks(selectedItems)}
            >
              {busy === 'batch'
                ? '创建中…'
                : `批量创建任务${selectedItems.length ? `（${selectedItems.length}）` : ''}`}
            </button>
          </div>
        </div>

        <div className="care-gap-summary-grid">
          <div><strong>{data?.summary.total ?? 0}</strong><span>缺口总数</span></div>
          <div><strong>{data?.summary.patients ?? 0}</strong><span>涉及患者</span></div>
          <div className="danger-text"><strong>{data?.summary.high ?? 0}</strong><span>优先处理</span></div>
          <div><strong>{data?.summary.medium ?? 0}</strong><span>需要关注</span></div>
          <div><strong>{data?.summary.openTasks ?? 0}</strong><span>已建任务</span></div>
        </div>

        <div className="row-between" style={{ gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
          <div className="row-actions" style={{ gap: 6 }}>
            {(['all', 'high', 'medium'] as const).map((item) => (
              <button
                key={item}
                type="button"
                className={`button ${priority === item ? 'primary' : 'ghost'} small-button`}
                onClick={() => setPriority(item)}
              >
                {item === 'all' ? '全部' : PRIORITY_LABELS[item]}
              </button>
            ))}
            <label className="checkbox-line small">
              <input type="checkbox" checked={allVisibleSelected} onChange={toggleAll} />
              全选当前结果
            </label>
          </div>
          <input
            className="input search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索患者 / 缺口"
            aria-label="搜索管理缺口"
          />
        </div>
      </section>

      {groups.length === 0 ? (
        <Empty>当前没有匹配的管理缺口。</Empty>
      ) : (
        <div className="care-gap-patient-list">
          {groups.map((group) => (
            <section className="panel" key={group.patientId}>
              <div className="row-between">
                <div>
                  <Link to={`/patients/${encodeURIComponent(group.patientId)}`}>
                    <strong>{group.patientName}</strong>
                  </Link>
                  <span className="muted small" style={{ marginLeft: 8 }}>
                    {group.items.length} 项缺口
                  </span>
                </div>
                <Link
                  className="button ghost small-button"
                  to={`/patients/${encodeURIComponent(group.patientId)}`}
                >
                  打开患者 360
                </Link>
              </div>
              <div className="care-gap-overview-list">
                {group.items.map((item) => {
                  const key = `${item.patientId}:${item.gapId}`;
                  const isCreated = item.openTask || created.has(key);
                  return (
                    <article className="care-gap-overview-row" key={key}>
                      <label className="checkbox-line">
                        <input
                          type="checkbox"
                          checked={selected.has(key)}
                          onChange={() => toggle(item)}
                          aria-label={`选择 ${item.patientName} 的 ${item.title}`}
                        />
                      </label>
                      <div className="care-gap-overview-main">
                        <div className="row-actions" style={{ gap: 6, flexWrap: 'wrap' }}>
                          <span className={PRIORITY_CLASS[item.priority]}>
                            {PRIORITY_LABELS[item.priority]}
                          </span>
                          <span className="badge">{item.diseaseName}</span>
                          {isCreated ? <span className="badge success">已建任务</span> : null}
                        </div>
                        <strong>{item.title}</strong>
                        <p className="muted small">{item.detail}</p>
                      </div>
                      <button
                        type="button"
                        className="button secondary small-button"
                        disabled={isCreated || Boolean(busy)}
                        onClick={() => void createOne(item)}
                      >
                        {busy === key ? '创建中…' : isCreated ? '已创建' : '创建随访'}
                      </button>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </Layout>
  );
}
