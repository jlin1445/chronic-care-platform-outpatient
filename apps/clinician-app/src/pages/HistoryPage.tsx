import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import type { Alert } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { saveOrShareBlob } from '../core/fileDelivery';
import { Layout } from '../components/Layout';
import { Empty, ErrorBanner, Loading, SeverityBadge } from '../components/ui';
import {
  dispositionLabel,
  formatDateTime,
} from '../core/format';

const PAGE_SIZE = 12;
const SEVERITIES = ['all', 'S0', 'S1', 'S2', 'S3'] as const;
const DISPOSITIONS = [
  'all',
  'resolved',
  'referred',
  'patient_declined',
  'unable_to_contact',
  'false_positive',
] as const;

export function HistoryPage() {
  const { logout } = useAuth();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [severity, setSeverity] = useState<(typeof SEVERITIES)[number]>('all');
  const [disposition, setDisposition] =
    useState<(typeof DISPOSITIONS)[number]>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setPage(0);
  }, [query, severity, disposition, from, to]);

  async function load() {
    setLoading(true);
    setError('');
    try {
      setAlerts(
        await api.get<Alert[]>('/clinician/alerts?status=closed'),
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        logout();
        return;
      }
      setError(err instanceof Error ? err.message : '历史预警加载失败');
    } finally {
      setLoading(false);
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const fromAt = from ? new Date(`${from}T00:00:00`).getTime() : null;
    const toAt = to ? new Date(`${to}T23:59:59`).getTime() : null;
    return alerts.filter((alert) => {
      if (severity !== 'all' && alert.severity !== severity) return false;
      if (disposition !== 'all' && alert.disposition !== disposition) {
        return false;
      }
      const closedAt = new Date(
        alert.closedAt ?? alert.createdAt,
      ).getTime();
      if (fromAt !== null && closedAt < fromAt) return false;
      if (toAt !== null && closedAt > toAt) return false;
      if (!q) return true;
      return [
        alert.patientName,
        alert.patientId,
        alert.message,
        alert.ruleId,
        alert.closeNote,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(q));
    });
  }, [alerts, query, severity, disposition, from, to]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  async function exportCsv() {
    const header = [
      '患者姓名',
      '患者ID',
      '级别',
      '规则',
      '关闭结果',
      '关闭时间',
      '预警摘要',
      '关闭说明',
    ];
    const rows = filtered.map((alert) => [
      alert.patientName ?? '',
      alert.patientId,
      alert.severity,
      alert.ruleId,
      dispositionLabel(alert.disposition),
      formatDateTime(alert.closedAt ?? alert.createdAt),
      alert.message,
      alert.closeNote ?? '',
    ]);
    const csv = [header, ...rows]
      .map((row) =>
        row
          .map((value) => `"${String(value).replace(/"/g, '""')}"`)
          .join(','),
      )
      .join('\r\n');
    const blob = new Blob([`\uFEFF${csv}`], {
      type: 'text/csv;charset=utf-8',
    });
    await saveOrShareBlob(
      blob,
      `alerts-history-${new Date().toISOString().slice(0, 10)}.csv`,
    );
  }

  return (
    <Layout title="历史预警">
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>已关闭预警</h2>
            <p>关闭记录保留用于追溯；按级别、结果、日期和患者筛选。</p>
          </div>
          <button
            type="button"
            className="button secondary"
            onClick={exportCsv}
            disabled={filtered.length === 0}
          >
            导出 CSV
          </button>
        </div>

        <div className="filter-bar">
          <label className="filter-field">
            <span>级别</span>
            <select
              className="input"
              value={severity}
              onChange={(event) =>
                setSeverity(event.target.value as (typeof SEVERITIES)[number])
              }
            >
              {SEVERITIES.map((item) => (
                <option key={item} value={item}>
                  {item === 'all' ? '全部' : item}
                </option>
              ))}
            </select>
          </label>
          <label className="filter-field">
            <span>关闭结果</span>
            <select
              className="input"
              value={disposition}
              onChange={(event) =>
                setDisposition(
                  event.target.value as (typeof DISPOSITIONS)[number],
                )
              }
            >
              {DISPOSITIONS.map((item) => (
                <option key={item} value={item}>
                  {item === 'all' ? '全部' : dispositionLabel(item)}
                </option>
              ))}
            </select>
          </label>
          <label className="filter-field">
            <span>开始日期</span>
            <input
              className="input"
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            />
          </label>
          <label className="filter-field">
            <span>结束日期</span>
            <input
              className="input"
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
            />
          </label>
          <label className="filter-field grow">
            <span>搜索</span>
            <input
              className="input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="患者姓名/ID/规则/摘要"
            />
          </label>
        </div>

        {loading ? <Loading /> : null}
        {error ? <ErrorBanner message={error} /> : null}

        {!loading && filtered.length === 0 ? (
          <Empty>没有匹配的历史预警。</Empty>
        ) : null}

        {!loading && filtered.length > 0 ? (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>患者</th>
                    <th>级别</th>
                    <th>规则</th>
                    <th>关闭结果</th>
                    <th>关闭时间</th>
                    <th>摘要</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((alert) => (
                    <tr key={alert.id}>
                      <td>
                        <strong>{alert.patientName ?? alert.patientId}</strong>
                        <div className="muted tiny">{alert.patientId}</div>
                      </td>
                      <td>
                        <SeverityBadge severity={alert.severity} />
                      </td>
                      <td className="muted small">{alert.ruleId}</td>
                      <td>{dispositionLabel(alert.disposition)}</td>
                      <td>{formatDateTime(alert.closedAt ?? alert.createdAt)}</td>
                      <td className="history-summary">{alert.message}</td>
                      <td>
                        <Link
                          className="button ghost small-button"
                          to={`/alerts/${alert.id}`}
                        >
                          查看
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pagination">
              <span className="muted small">
                共 {filtered.length} 条 · 第 {page + 1}/{pageCount} 页
              </span>
              <div className="row">
                <button
                  type="button"
                  className="button secondary"
                  disabled={page === 0}
                  onClick={() => setPage((value) => Math.max(0, value - 1))}
                >
                  上一页
                </button>
                <button
                  type="button"
                  className="button secondary"
                  disabled={page + 1 >= pageCount}
                  onClick={() =>
                    setPage((value) => Math.min(pageCount - 1, value + 1))
                  }
                >
                  下一页
                </button>
              </div>
            </div>
          </>
        ) : null}
      </section>
    </Layout>
  );
}
