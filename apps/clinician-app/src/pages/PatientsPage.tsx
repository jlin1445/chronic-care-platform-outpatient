import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError, downloadFile } from '../api/client';
import type { PatientAccessSummary, PatientSummary } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Layout } from '../components/Layout';
import { Empty, ErrorBanner, Loading } from '../components/ui';
import { diseaseLabel, formatDateTime } from '../core/format';
import { saveOrShareBlob } from '../core/fileDelivery';

interface ExportRequest {
  id: string;
  patientIds: string[];
  fromDate?: string;
  toDate?: string;
  status: string;
  reviewNote?: string;
  createdAt: string;
}

interface ExportJobRow {
  id: string;
  status: string;
  fileName?: string;
  fileSize?: number;
  error?: string;
  createdAt: string;
  completedAt?: string;
  expiresAt?: string;
  patientCount: number;
}

interface ExportJobStatus {
  id: string;
  status: string;
  fileName?: string;
  fileSize?: number;
  error?: string;
}

interface ExportHistoryItem {
  id: string;
  action: string;
  reason?: string;
  result: string;
  occurredAt: string;
  patientId?: string;
}

export function PatientsPage() {
  const { logout } = useAuth();
  const [patients, setPatients] = useState<PatientSummary[]>([]);
  const [accessSummary, setAccessSummary] =
    useState<PatientAccessSummary | null>(null);
  const [searchResults, setSearchResults] = useState<PatientSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [accessFilter, setAccessFilter] = useState<
    'all' | 'co_managed' | 'mine'
  >('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchFrom, setBatchFrom] = useState(() => new Date(Date.now() - 89 * 86400000).toISOString().slice(0, 10));
  const [batchTo, setBatchTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [batchExporting, setBatchExporting] = useState(false);
  const [exportHistory, setExportHistory] = useState<ExportHistoryItem[]>([]);
  const [exportRequests, setExportRequests] = useState<ExportRequest[]>([]);
  const [exportJobs, setExportJobs] = useState<ExportJobRow[]>([]);
  const [approvalMessage, setApprovalMessage] = useState('');

  useEffect(() => {
    void load();
    void loadExportHistory();
    void loadExportRequests();
    void loadExportJobs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let active = true;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const rows = await api.get<PatientSummary[]>(
          `/clinician/patients/search?q=${encodeURIComponent(q)}`,
        );
        if (active) setSearchResults(rows);
      } catch (err) {
        if (active) {
          setSearchResults([]);
          setError(err instanceof Error ? err.message : '患者搜索失败');
        }
      } finally {
        if (active) setSearching(false);
      }
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  async function loadExportJobs() {
    try {
      setExportJobs(
        await api.get<ExportJobRow[]>('/clinician/exports/jobs'),
      );
    } catch {
      // Job history is supplementary.
    }
  }

  async function loadExportRequests() {
    try {
      setExportRequests(
        await api.get<ExportRequest[]>('/clinician/exports/requests'),
      );
    } catch {
      // Requests are supplementary.
    }
  }

  async function loadExportHistory() {
    try {
      const page = await api.get<{ items: ExportHistoryItem[] }>(
        '/clinician/export-history',
      );
      setExportHistory(page.items);
    } catch {
      // History is supplementary.
    }
  }

  async function load() {
    setLoading(true);
    setError('');
    try {
      const [rows, summary] = await Promise.all([
        api.get<PatientSummary[]>('/clinician/patients'),
        api.get<PatientAccessSummary>('/clinician/patients/summary'),
      ]);
      setPatients(rows);
      setAccessSummary(summary);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        logout();
        return;
      }
      setError(err instanceof Error ? err.message : '患者列表加载失败');
    } finally {
      setLoading(false);
    }
  }

  const filtered = useMemo(() => {
    const source = query.trim() ? searchResults : patients;
    return source.filter((patient) => {
      const matchesAccess =
        accessFilter === 'all' ||
        (accessFilter === 'mine'
          ? patient.responsibleForMe === true
          : (patient.accessTypes ?? []).includes('co_managed'));
      return matchesAccess;
    });
  }, [patients, searchResults, query, accessFilter]);

  function toggleSelected(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected((current) => {
      if (filtered.every((patient) => current.has(patient.id))) {
        const next = new Set(current);
        filtered.forEach((patient) => next.delete(patient.id));
        return next;
      }
      const next = new Set(current);
      filtered.forEach((patient) => next.add(patient.id));
      return next;
    });
  }

  async function exportSelected() {
    if (!selected.size) return;
    setBatchExporting(true);
    setError('');
    setApprovalMessage('');
    try {
      if (selected.size > 20) {
        await api.post('/clinician/exports/requests', {
          patientIds: [...selected],
          from: batchFrom,
          to: batchTo,
        });
        setApprovalMessage(
          `已提交审批：${selected.size} 位患者。管理员批准后可在“我的导出申请”下载。`,
        );
        setBatchOpen(false);
        setSelected(new Set());
        await loadExportRequests();
        return;
      }
      const job = await api.post<{ id: string; status: string }>(
        '/clinician/exports/jobs',
        {
          patientIds: [...selected],
          from: batchFrom,
          to: batchTo,
        },
      );
      setApprovalMessage('后台导出任务已创建，正在生成文件…');
      let finished: ExportJobStatus | null = null;
      for (let attempt = 0; attempt < 80; attempt += 1) {
        const status = await api.get<ExportJobStatus>(
          `/clinician/exports/jobs/${job.id}`,
        );
        if (status.status === 'completed') {
          finished = status;
          break;
        }
        if (status.status === 'failed') {
          throw new Error(status.error || '后台导出失败');
        }
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
      }
      if (!finished) throw new Error('导出超时，请稍后在导出记录中重试');
      const blob = await downloadFile(
        `/clinician/exports/jobs/${job.id}/download`,
      );
      await saveOrShareBlob(
        blob,
        finished.fileName ?? `患者批量数据-${new Date().toISOString().slice(0, 10)}.zip`,
      );
      setApprovalMessage('后台导出完成，文件已下载。');
      setBatchOpen(false);
      await Promise.all([loadExportHistory(), loadExportJobs()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : '批量导出失败');
    } finally {
      setBatchExporting(false);
    }
  }

  async function downloadApprovedRequest(request: ExportRequest) {
    setBatchExporting(true);
    setError('');
    try {
      const job = await api.post<{ id: string; status: string }>(
        `/clinician/exports/requests/${request.id}/start`,
        {},
      );
      let finished: ExportJobStatus | null = null;
      for (let attempt = 0; attempt < 120; attempt += 1) {
        const status = await api.get<ExportJobStatus>(
          `/clinician/exports/jobs/${job.id}`,
        );
        if (status.status === 'completed') {
          finished = status;
          break;
        }
        if (status.status === 'failed') {
          throw new Error(status.error || '审批导出失败');
        }
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
      }
      if (!finished) throw new Error('导出超时，请稍后在后台导出记录查看');
      const blob = await downloadFile(
        `/clinician/exports/jobs/${job.id}/download`,
      );
      await saveOrShareBlob(
        blob,
        finished.fileName ??
          `患者批量数据-${new Date().toISOString().slice(0, 10)}.zip`,
      );
      await Promise.all([
        loadExportRequests(),
        loadExportHistory(),
        loadExportJobs(),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : '下载失败');
    } finally {
      setBatchExporting(false);
    }
  }

  const filterOptions: Array<{
    value: 'all' | 'co_managed' | 'mine';
    label: string;
  }> = [
    { value: 'all', label: '我的全部' },
    { value: 'mine', label: '我负责' },
    { value: 'co_managed', label: '共管患者' },
  ];

  return (
    <Layout title="患者">
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>我的患者</h2>
            <p>
              仅显示分配给您负责或明确授权共管的患者；未指派患者只计入本院在管人数，请在管理后台指定责任医护。
            </p>
          </div>
          <input
            className="input search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索姓名/手机/身份证/ID"
            aria-label="搜索患者"
          />
        </div>

        {accessSummary ? (
          <div className="patient-access-summary" aria-label="患者授权概况">
            <div>
              <strong>{accessSummary.hospitalManaged}</strong>
              <span>本院在管人数</span>
            </div>
            <div>
              <strong>{accessSummary.assignedToMe}</strong>
              <span>我负责</span>
            </div>
            <div>
              <strong>{accessSummary.coManaged}</strong>
              <span>共管授权</span>
            </div>
            <div>
              <strong>{accessSummary.unassignedInHospital}</strong>
              <span>未指派/未授权</span>
            </div>
          </div>
        ) : null}

        <div className="access-filter">
          {filterOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`button ${accessFilter === option.value ? 'primary' : 'ghost'} small-button`}
              onClick={() => setAccessFilter(option.value)}
            >
              {option.label}
              {option.value === 'all'
                ? ` ${patients.length}`
                : option.value === 'mine'
                  ? ` ${patients.filter((patient) => patient.responsibleForMe).length}`
                  : ` ${
                      patients.filter((patient) =>
                        (patient.accessTypes ?? []).includes('co_managed'),
                      ).length
                    }`}
            </button>
          ))}
        </div>

        <div className="row-actions" style={{ marginBottom: 12 }}>
          <button
            type="button"
            className="button primary small-button"
            onClick={() => setBatchOpen((value) => !value)}
            disabled={!selected.size}
          >
            批量导出已选 {selected.size} 人
          </button>
        </div>

        {batchOpen ? (
          <section className="panel" aria-label="批量导出患者数据">
            <div className="row-between">
              <div>
                <h3>批量导出患者数据</h3>
                <p className="muted small">
                  每位患者一个 Excel，打包为 ZIP；只导出平台产生的数据。
                </p>
              </div>
              <button
                type="button"
                className="button ghost small-button"
                onClick={() => setBatchOpen(false)}
              >
                取消
              </button>
            </div>
            <div className="form-grid">
              <label className="field">
                <span>开始日期</span>
                <input
                  className="input"
                  type="date"
                  value={batchFrom}
                  onChange={(event) => setBatchFrom(event.target.value)}
                />
              </label>
              <label className="field">
                <span>结束日期</span>
                <input
                  className="input"
                  type="date"
                  value={batchTo}
                  onChange={(event) => setBatchTo(event.target.value)}
                />
              </label>
            </div>
            <button
              type="button"
              className="button primary"
              onClick={() => void exportSelected()}
              disabled={batchExporting}
            >
              {batchExporting
                ? '处理中…'
                : selected.size > 20
                  ? `提交审批（${selected.size} 人）`
                  : `导出 ${selected.size} 位患者`}
            </button>
          </section>
        ) : null}

        {loading || searching ? <Loading /> : null}
        {error ? <ErrorBanner message={error} /> : null}

        {!loading && filtered.length === 0 ? (
          <Empty>
            {query.trim()
              ? '没有匹配的患者。手机号和身份证号需完整输入。'
              : '没有分配给您的患者。请联系管理员分配责任医护。'}
          </Empty>
        ) : null}

        {!loading && filtered.length > 0 ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label="全选当前患者"
                      checked={
                        filtered.length > 0 &&
                        filtered.every((patient) => selected.has(patient.id))
                      }
                      onChange={toggleAll}
                    />
                  </th>
                  <th>患者</th>
                  <th>疾病</th>
                  <th>来源</th>
                  <th>最近记录</th>
                  <th>开放预警</th>
                  <th>同意</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((patient) => (
                  <tr key={patient.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`选择 ${patient.displayName}`}
                        checked={selected.has(patient.id)}
                        onChange={() => toggleSelected(patient.id)}
                      />
                    </td>
                    <td>
                      <strong>{patient.displayName}</strong>
                      <div className="muted tiny">{patient.id}</div>
                      <div className="access-tags" style={{ marginTop: 4 }}>
                        {patient.responsibleForMe ? (
                          <span className="access-tag managing">我负责</span>
                        ) : patient.primaryClinicianName ? (
                          <span className="access-tag resident">
                            责任：{patient.primaryClinicianName}
                          </span>
                        ) : (
                          <span className="muted tiny">未指定责任医护</span>
                        )}
                      </div>
                    </td>
                    <td>
                      {patient.diseases.length
                        ? patient.diseases.map((item) => diseaseLabel(item)).join('、')
                        : '—'}
                    </td>
                    <td>
                      <div className="access-tags">
                        {(patient.accessTypes ?? []).includes('managing') ? (
                          <span className="access-tag managing">本院管理</span>
                        ) : null}
                        {(patient.accessTypes ?? []).includes('resident') ? (
                          <span className="access-tag resident">本院签约</span>
                        ) : null}
                        {(patient.accessTypes ?? []).includes('co_managed') ? (
                          <span
                            className="access-tag co-managed"
                            title={(patient.coManagedOrgNames ?? []).join('、')}
                          >
                            共管
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td>{formatDateTime(patient.lastMeasurementAt)}</td>
                    <td>
                      {patient.openAlerts > 0 ? (
                        <span className="count-badge">{patient.openAlerts}</span>
                      ) : (
                        '0'
                      )}
                    </td>
                    <td>{patient.consentActive ? '已同意' : '未同意'}</td>
                    <td>
                      <Link className="button ghost small-button" to={`/patients/${patient.id}`}>
                        患者 360
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {exportJobs.length ? (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>后台导出记录</h2>
              <p>关闭页面后仍可在这里查看并下载已完成的导出文件。</p>
            </div>
            <button
              type="button"
              className="button ghost small-button"
              onClick={() => void loadExportJobs()}
            >
              刷新
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>创建时间</th>
                  <th>患者数</th>
                  <th>状态</th>
                  <th>文件</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {exportJobs.map((job) => (
                  <tr key={job.id}>
                    <td>{formatDateTime(job.createdAt)}</td>
                    <td>{job.patientCount}</td>
                    <td>
                      {job.status === 'completed'
                        ? '已完成'
                        : job.status === 'failed'
                          ? '失败'
                          : job.status === 'expired'
                            ? '已过期'
                            : job.status === 'running'
                              ? '生成中'
                              : '排队中'}
                    </td>
                    <td>{job.fileName ?? (job.error || '—')}</td>
                    <td>
                      {job.status === 'completed' ? (
                        <button
                          type="button"
                          className="button primary small-button"
                          onClick={async () => {
                            try {
                              const blob = await downloadFile(
                                `/clinician/exports/jobs/${job.id}/download`,
                              );
                              await saveOrShareBlob(
                                blob,
                                job.fileName ?? '患者批量数据.zip',
                              );
                            } catch (err) {
                              setError(
                                err instanceof Error ? err.message : '下载失败',
                              );
                            }
                          }}
                        >
                          下载
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {approvalMessage ? (
        <div className="alert alert-success" role="status">
          {approvalMessage}
        </div>
      ) : null}

      {exportRequests.length ? (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>我的导出申请</h2>
              <p>超过 20 位患者需要管理员审批；批准后可下载一次。</p>
            </div>
            <button
              type="button"
              className="button ghost small-button"
              onClick={() => void loadExportRequests()}
            >
              刷新
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>申请时间</th>
                  <th>患者数</th>
                  <th>时间范围</th>
                  <th>状态</th>
                  <th>说明</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {exportRequests.map((request) => (
                  <tr key={request.id}>
                    <td>{formatDateTime(request.createdAt)}</td>
                    <td>{request.patientIds.length}</td>
                    <td>
                      {request.fromDate || '不限'} 至 {request.toDate || '不限'}
                    </td>
                    <td>
                      {request.status === 'pending'
                        ? '待审批'
                        : request.status === 'approved'
                          ? '已批准'
                          : request.status === 'rejected'
                            ? '已拒绝'
                            : '已下载'}
                    </td>
                    <td>{request.reviewNote ?? '—'}</td>
                    <td>
                      {request.status === 'approved' ? (
                        <button
                          type="button"
                          className="button primary small-button"
                          disabled={batchExporting}
                          onClick={() => void downloadApprovedRequest(request)}
                        >
                          下载
                        </button>
                      ) : request.status === 'pending' ? (
                        <button
                          type="button"
                          className="button ghost small-button"
                          disabled={batchExporting}
                          onClick={async () => {
                            if (!window.confirm('确认撤回这个导出申请？')) return;
                            try {
                              await api.delete(
                                `/clinician/exports/requests/${request.id}`,
                              );
                              await loadExportRequests();
                            } catch (err) {
                              setError(
                                err instanceof Error ? err.message : '撤回失败',
                              );
                            }
                          }}
                        >
                          撤回
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {exportHistory.length ? (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>最近导出</h2>
              <p>仅显示当前账号发起的导出；文件不长期保存，如需重新获取请再次导出。</p>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>时间</th>
                  <th>类型</th>
                  <th>范围/说明</th>
                  <th>结果</th>
                </tr>
              </thead>
              <tbody>
                {exportHistory.map((item) => (
                  <tr key={item.id}>
                    <td>{formatDateTime(item.occurredAt)}</td>
                    <td>
                      {item.action === 'clinician.patients.export_batch'
                        ? '批量导出'
                        : '单患者导出'}
                    </td>
                    <td>{item.reason ?? '—'}</td>
                    <td>{item.result === 'success' ? '成功' : '拒绝'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </Layout>
  );
}
