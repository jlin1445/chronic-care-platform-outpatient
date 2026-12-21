import { useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';
import type { Severity } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { saveOrShareBlob } from '../core/fileDelivery';
import { Layout } from '../components/Layout';
import { Empty, ErrorBanner, Loading, SeverityBadge } from '../components/ui';
import { formatDateTime } from '../core/format';

interface ArchiveCandidate {
  id: string;
  patientId: string;
  patientName?: string;
  severity: Severity;
  closedAt?: string;
  closeNote?: string;
  message: string;
}

interface ArchivePreview {
  mode: 'test' | 'aged';
  days: number;
  total: number;
  candidates: ArchiveCandidate[];
}

interface ArchivedAlert {
  id: string;
  patientId: string;
  patientName?: string;
  severity: Severity;
  message: string;
  closedAt?: string;
  closeNote?: string;
  archivedAt?: string;
  testData?: boolean;
}

interface AuditEntry {
  action: string;
  resourceType: string;
  actorId: string;
  occurredAt: string;
  result: string;
}

type Mode = 'test' | 'aged';

export function MaintenancePage() {
  const { logout } = useAuth();
  const [mode, setMode] = useState<Mode>('test');
  const [days, setDays] = useState('90');
  const [preview, setPreview] = useState<ArchivePreview | null>(null);
  const [archived, setArchived] = useState<ArchivedAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [applying, setApplying] = useState(false);
  const [result, setResult] = useState('');

  useEffect(() => {
    void loadPreview(mode);
    void loadArchived();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  async function loadArchived() {
    try {
      const result = await api.get<{ alerts: ArchivedAlert[] }>(
        '/admin/maintenance/archived',
      );
      setArchived(result.alerts);
    } catch {
      // The main preview already reports authorization/API failures.
    }
  }

  async function restore(id: string) {
    setError('');
    try {
      await api.post('/admin/maintenance/restore', { ids: [id] });
      setResult('已恢复 1 条归档预警；它会重新出现在历史默认列表。');
      await Promise.all([loadPreview(mode), loadArchived()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : '恢复失败');
    }
  }

  async function exportAudit() {
    try {
      const rows = await api.get<AuditEntry[]>(
        '/admin/audit-logs?limit=500',
      );
      const header = ['时间', '动作', '资源类型', '操作者', '结果'];
      const csv = [header, ...rows.map((row) => [
        formatDateTime(row.occurredAt),
        row.action,
        row.resourceType,
        row.actorId,
        row.result,
      ])]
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
        `audit-${new Date().toISOString().slice(0, 10)}.csv`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '审计导出失败');
    }
  }

  async function loadPreview(nextMode: Mode) {
    setLoading(true);
    setError('');
    setConfirmed(false);
    setResult('');
    try {
      setPreview(
        await api.get<ArchivePreview>(
          `/admin/maintenance/archive-preview?mode=${nextMode}&days=${Number(days) || 90}`,
        ),
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        logout();
        return;
      }
      setError(err instanceof Error ? err.message : '预览加载失败');
    } finally {
      setLoading(false);
    }
  }

  async function apply() {
    if (!preview || !confirmed || applying) return;
    setApplying(true);
    setError('');
    try {
      const applied = await api.post<{
        archived: number;
        total: number;
      }>('/admin/maintenance/archive', {
        mode,
        days: Number(days) || 90,
        dryRun: false,
      });
      setResult(
        `已软归档 ${applied.archived} 条，保留在数据库中，不再出现在工作台和历史默认列表。`,
      );
      await loadPreview(mode);
    } catch (err) {
      setError(err instanceof Error ? err.message : '归档失败');
    } finally {
      setApplying(false);
    }
  }

  return (
    <Layout title="数据维护">
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>历史数据归档</h2>
            <p>
              只做软归档，不物理删除；历史标记记录只匹配内部标记的已关闭预警，归档后仍可在审计中追溯。
            </p>
          </div>
          <button type="button" className="button secondary" onClick={exportAudit}>
            导出审计 CSV
          </button>
        </div>

        <div className="filter-bar">
          <label className="filter-field">
            <span>归档类型</span>
            <select
              className="input"
              value={mode}
              onChange={(event) => setMode(event.target.value as Mode)}
            >
              <option value="test">历史标记记录</option>
              <option value="aged">较早关闭数据</option>
            </select>
          </label>
          <label className="filter-field">
            <span>较早天数</span>
            <input
              className="input"
              inputMode="numeric"
              value={days}
              disabled={mode === 'test'}
              onChange={(event) => setDays(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="button secondary"
            onClick={() => void loadPreview(mode)}
            disabled={loading}
          >
            重新预览
          </button>
        </div>

        {loading ? <Loading /> : null}
        {error ? <ErrorBanner message={error} /> : null}
        {result ? <div className="alert alert-success">{result}</div> : null}

        {!loading && preview ? (
          <>
            <p className="muted small">
              共 {preview.total} 条候选；只展示前 50 条，执行时按候选集合处理。
            </p>
            {preview.candidates.length === 0 ? (
              <Empty>当前没有符合条件的记录。</Empty>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>患者</th>
                      <th>级别</th>
                      <th>关闭时间</th>
                      <th>关闭说明</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.candidates.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <strong>{item.patientName ?? item.patientId}</strong>
                          <div className="muted tiny">{item.patientId}</div>
                        </td>
                        <td>
                          <SeverityBadge severity={item.severity} />
                        </td>
                        <td>{formatDateTime(item.closedAt)}</td>
                        <td className="history-summary">
                          {item.closeNote ?? item.message}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <label className="check-row" style={{ marginTop: 14 }}>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              <span>
                <strong>确认软归档</strong>
                <span className="muted small">
                  归档后不会出现在工作台/历史默认列表，但数据库和审计记录仍保留。
                </span>
              </span>
            </label>
            <button
              type="button"
              className="button primary block"
              onClick={apply}
              disabled={!confirmed || applying || preview.total === 0}
            >
              {applying ? '归档中…' : `确认归档 ${preview.total} 条`}
            </button>
          </>
        ) : null}
      </section>

      <section className="panel" style={{ marginTop: 16 }}>
        <div className="panel-header">
          <div>
            <h2>已归档记录</h2>
            <p>可逐条恢复；恢复后会重新进入历史默认列表，并写入审计。</p>
          </div>
          <span className="muted small">{archived.length} 条</span>
        </div>
        {archived.length === 0 ? (
          <Empty>当前没有已归档记录。</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>患者</th>
                  <th>级别</th>
                  <th>归档时间</th>
                  <th>关闭说明</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {archived.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.patientName ?? item.patientId}</strong>
                      <div className="muted tiny">{item.patientId}</div>
                    </td>
                    <td>
                      <SeverityBadge severity={item.severity} />
                    </td>
                    <td>{formatDateTime(item.archivedAt)}</td>
                    <td className="history-summary">
                      {item.closeNote ?? item.message}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="button secondary small-button"
                        onClick={() => void restore(item.id)}
                      >
                        恢复
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </Layout>
  );
}
