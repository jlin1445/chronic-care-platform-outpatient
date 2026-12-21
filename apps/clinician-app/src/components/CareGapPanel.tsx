import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { ErrorBanner, Loading } from './ui';
import { formatDateTime } from '../core/format';

interface CareGapKnowledgeRef {
  diseaseId: string;
  sectionKey: string;
  title: string;
  version: string;
  reviewDue: string;
  citations: Array<{ ref: string; title: string; year?: number; url?: string }>;
}

interface CareGap {
  id: string;
  diseaseId: string;
  diseaseName: string;
  title: string;
  detail: string;
  priority: 'high' | 'medium' | 'low';
  category: string;
  knowledgeRef?: CareGapKnowledgeRef;
}

interface CompletedCareGap {
  taskId: string;
  gapId: string;
  diseaseId: string;
  title: string;
  detail?: string;
  planChanges?: string;
  knowledgeRef?: CareGapKnowledgeRef;
  completedAt?: string;
  autoCompleted: boolean;
  completedByName?: string;
  relatedData?: Array<{ label: string; value: string; at: string }>;
}

interface CareGapTaskDetail {
  task: {
    id: string;
    scheduledAt?: string;
    completedAt?: string;
    providerId?: string;
    assessment?: string;
    planChanges?: string;
  };
  title: string;
  detail: string;
  knowledgeRef?: CareGapKnowledgeRef;
  audit: Array<{
    id: string;
    action: string;
    at: string;
    actorName: string;
    note?: string;
  }>;
}

interface CareGapResponse {
  items: CareGap[];
  recentlyCompleted?: CompletedCareGap[];
  pendingLabReview?: { count: number; latestAt: string } | null;
  summary: { total: number; high: number; medium: number; low: number };
  meta?: { diseases?: string[]; knowledgeAvailable?: boolean };
  disclaimer?: string;
}

const PRIORITY_LABELS: Record<CareGap['priority'], string> = {
  high: '优先',
  medium: '关注',
  low: '提示',
};

export function CareGapPanel({ patientId }: { patientId: string }) {
  const [data, setData] = useState<CareGapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [taskState, setTaskState] = useState<Record<string, string>>({});
  const [taskError, setTaskError] = useState('');
  const [creating, setCreating] = useState('');
  const [detail, setDetail] = useState<CareGapTaskDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [closeNote, setCloseNote] = useState('');
  const [closing, setClosing] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [reopening, setReopening] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api
      .get<CareGapResponse>(
        `/clinician/knowledge/patients/${encodeURIComponent(patientId)}/care-gaps`,
      )
      .then((result) => {
        if (active) setData(result);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : '随访缺口加载失败');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [patientId]);

  async function createTask(gapId: string) {
    setCreating(gapId);
    setTaskError('');
    try {
      const result = await api.post<{
        created: boolean;
        dueAt?: string;
        message?: string;
        task?: { scheduledAt?: string };
      }>(
        `/clinician/knowledge/patients/${encodeURIComponent(patientId)}/care-gaps/${encodeURIComponent(gapId)}/task`,
        {},
      );
      const due = result.dueAt ?? result.task?.scheduledAt;
      setTaskState((current) => ({
        ...current,
        [gapId]: result.created
          ? `已生成随访任务${due ? ` · ${formatDateTime(due)}` : ''}`
          : result.message ?? '该缺口已有未完成随访任务',
      }));
    } catch (err) {
      setTaskError(err instanceof Error ? err.message : '生成随访任务失败');
    } finally {
      setCreating('');
    }
  }

  async function openDetail(taskId: string) {
    setDetailLoading(true);
    setTaskError('');
    try {
      const result = await api.get<CareGapTaskDetail>(
        `/clinician/knowledge/patients/${encodeURIComponent(patientId)}/care-gap-tasks/${encodeURIComponent(taskId)}`,
      );
      setDetail(result);
      setCloseNote('');
    } catch (err) {
      setTaskError(err instanceof Error ? err.message : '任务详情加载失败');
    } finally {
      setDetailLoading(false);
    }
  }

  async function reopenTask() {
    if (!detail) return;
    const reason = reopenReason.trim();
    if (!reason) {
      setTaskError('请填写重新打开原因');
      return;
    }
    if (!window.confirm('确认重新打开该复查任务？')) return;
    setReopening(true);
    setTaskError('');
    try {
      await api.post(
        `/clinician/knowledge/patients/${encodeURIComponent(patientId)}/care-gap-tasks/${encodeURIComponent(detail.task.id)}/reopen`,
        { reason },
      );
      const refreshed = await api.get<CareGapTaskDetail>(
        `/clinician/knowledge/patients/${encodeURIComponent(patientId)}/care-gap-tasks/${encodeURIComponent(detail.task.id)}`,
      );
      setDetail(refreshed);
      setReopenReason('');
    } catch (err) {
      setTaskError(err instanceof Error ? err.message : '重新打开任务失败');
    } finally {
      setReopening(false);
    }
  }

  async function closeTask() {
    if (!detail) return;
    const note = closeNote.trim();
    if (!note) {
      setTaskError('请填写关闭说明');
      return;
    }
    if (!window.confirm('确认关闭该复查任务？')) return;
    setClosing(true);
    setTaskError('');
    try {
      await api.post(
        `/clinician/knowledge/patients/${encodeURIComponent(patientId)}/care-gap-tasks/${encodeURIComponent(detail.task.id)}/close`,
        { note },
      );
      const refreshed = await api.get<CareGapTaskDetail>(
        `/clinician/knowledge/patients/${encodeURIComponent(patientId)}/care-gap-tasks/${encodeURIComponent(detail.task.id)}`,
      );
      setDetail(refreshed);
    } catch (err) {
      setTaskError(err instanceof Error ? err.message : '关闭任务失败');
    } finally {
      setClosing(false);
    }
  }

  return (
    <section className="panel care-gap-panel" aria-label="指南随访缺口">
      <div className="row-between care-gap-head">
        <div>
          <h2>指南随访缺口</h2>
          <p className="muted small">
            按病种检查平台内血压、检验和随访记录；只提示需核对，不替代医师判断。
          </p>
        </div>
        {data ? (
          <span className={`badge ${data.summary.high > 0 ? 'badge-warning' : 'badge-muted'}`}>
            {data.summary.total} 项
          </span>
        ) : null}
      </div>

      {data?.pendingLabReview ? (
        <div className="banner warning" style={{ marginTop: 10 }}>
          患者已上传 {data.pendingLabReview.count} 份检验报告，仍待录入结构化结果。
          <a href="#documents-section" style={{ marginLeft: 8 }}>
            去健康报告录入
          </a>
        </div>
      ) : null}
      {loading ? <Loading /> : null}
      {error ? <ErrorBanner message={error} /> : null}
      {taskError ? <ErrorBanner message={taskError} /> : null}
      {!loading && !error && data?.items.length === 0 ? (
        <p className="muted small" style={{ margin: '10px 0 0' }}>
          暂未发现明显的指南随访缺口。平台内记录不代表全部诊疗记录，仍需结合病历核对。
        </p>
      ) : null}

      {!loading && data?.items.length ? (
        <>
          <div className="care-gap-list">
            {data.items.map((item) => (
              <article className="care-gap-item" key={item.id}>
                <div className="row-between">
                  <div>
                    <span className={`care-gap-priority care-gap-${item.priority}`}>
                      {PRIORITY_LABELS[item.priority]}
                    </span>
                    <strong>{item.title}</strong>
                  </div>
                  <span className="chip">{item.diseaseName}</span>
                </div>
                <p className="muted small">{item.detail}</p>
                {item.knowledgeRef ? (
                  <div className="care-gap-evidence">
                    <span>
                      依据：{item.knowledgeRef.title} · 复审{' '}
                      {item.knowledgeRef.reviewDue || '—'}
                    </span>
                    {item.knowledgeRef.citations.slice(0, 1).map((citation) =>
                      citation.url ? (
                        <a
                          key={citation.ref}
                          href={citation.url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {citation.ref}
                        </a>
                      ) : (
                        <span key={citation.ref}>{citation.ref}</span>
                      ),
                    )}
                  </div>
                ) : null}
                <div className="care-gap-actions">
                  {taskState[item.id] ? (
                    <span className="muted tiny">{taskState[item.id]}</span>
                  ) : (
                    <button
                      type="button"
                      className="button secondary small-button"
                      onClick={() => void createTask(item.id)}
                      disabled={Boolean(creating)}
                    >
                      {creating === item.id ? '生成中…' : '生成随访任务'}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
          {data.recentlyCompleted?.length ? (
            <div className="care-gap-completed">
              <h3>最近已完成</h3>
              {data.recentlyCompleted.map((item) => (
                <details className="care-gap-completed-row" key={item.taskId}>
                  <summary>
                    <span>{item.title}</span>
                    <span className="muted tiny">
                      {item.completedAt ? formatDateTime(item.completedAt) : ''}
                      {item.autoCompleted ? ' · 系统自动完成' : ' · 已手动完成'}
                      {item.completedByName ? ` · ${item.completedByName}` : ''}
                    </span>
                  </summary>
                  <div className="care-gap-completed-detail">
                    {item.detail ? <p>{item.detail}</p> : null}
                    <p className="muted tiny">任务编号：{item.taskId}</p>
                    {item.completedByName ? (
                      <p className="muted tiny">完成人：{item.completedByName}</p>
                    ) : null}
                    {item.relatedData?.length ? (
                      <p className="muted tiny">
                        关联数据：
                        {item.relatedData
                          .map(
                            (entry) =>
                              `${entry.label} ${entry.value}（${formatDateTime(entry.at)}）`,
                          )
                          .join('；')}
                      </p>
                    ) : null}
                    <button
                      type="button"
                      className="button ghost small-button"
                      onClick={() => void openDetail(item.taskId)}
                      disabled={detailLoading}
                    >
                      查看任务详情
                    </button>
                    {item.planChanges ? (
                      <p className="muted tiny">完成说明：{item.planChanges}</p>
                    ) : null}
                    {item.knowledgeRef ? (
                      <p className="muted tiny">
                        依据：{item.knowledgeRef.title} · 版本{' '}
                        {item.knowledgeRef.version} · 复审{' '}
                        {item.knowledgeRef.reviewDue}
                      </p>
                    ) : null}
                    {item.knowledgeRef?.citations?.length ? (
                      <p className="muted tiny">
                        来源：
                        {item.knowledgeRef.citations.map((citation, index) => (
                          <span key={citation.ref}>
                            {index ? '、' : ''}
                            {citation.url ? (
                              <a href={citation.url} target="_blank" rel="noreferrer">
                                {citation.ref}
                              </a>
                            ) : (
                              citation.ref
                            )}
                          </span>
                        ))}
                      </p>
                    ) : null}
                  </div>
                </details>
              ))}
            </div>
          ) : null}
          <p className="muted tiny" style={{ margin: '8px 0 0' }}>
            {data.disclaimer}
          </p>
        </>
      ) : null}

      {detail ? (
        <div className="task-detail-backdrop" role="presentation" onClick={() => setDetail(null)}>
          <div
            className="task-detail-modal"
            role="dialog"
            aria-modal="true"
            aria-label="任务详情"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="row-between">
              <div>
                <h3>{detail.title}</h3>
                <p className="muted tiny">任务编号：{detail.task.id}</p>
              </div>
              <button type="button" className="button ghost small-button" onClick={() => setDetail(null)}>
                关闭
              </button>
            </div>
            <p className="small">{detail.detail}</p>
            <p className="muted small">
              计划时间：
              {detail.task.scheduledAt ? formatDateTime(detail.task.scheduledAt) : '—'}
              {' · '}完成时间：
              {detail.task.completedAt ? formatDateTime(detail.task.completedAt) : '未完成'}
            </p>
            {detail.knowledgeRef ? (
              <p className="muted small">
                指南依据：{detail.knowledgeRef.title} · 版本 {detail.knowledgeRef.version} · 复审{' '}
                {detail.knowledgeRef.reviewDue}
              </p>
            ) : null}
            <h4>审计时间线</h4>
            <div className="task-audit-list">
              {detail.audit.length ? (
                detail.audit.map((entry) => (
                  <div className="task-audit-row" key={entry.id}>
                    <span>{formatDateTime(entry.at)}</span>
                    <strong>{entry.actorName}</strong>
                    <span>{entry.action}</span>
                    {entry.note ? <span>{entry.note}</span> : null}
                  </div>
                ))
              ) : (
                <p className="muted small">暂无审计记录。</p>
              )}
            </div>
            {!detail.task.completedAt ? (
              <div className="task-close-box">
                <textarea
                  className="input"
                  rows={2}
                  value={closeNote}
                  onChange={(event) => setCloseNote(event.target.value)}
                  placeholder="关闭说明（必填）"
                />
                <button
                  type="button"
                  className="button primary"
                  onClick={() => void closeTask()}
                  disabled={closing}
                >
                  {closing ? '关闭中…' : '手动关闭任务'}
                </button>
              </div>
            ) : (
              <div className="task-close-box">
                <textarea
                  className="input"
                  rows={2}
                  value={reopenReason}
                  onChange={(event) => setReopenReason(event.target.value)}
                  placeholder="重新打开原因（必填）"
                />
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => void reopenTask()}
                  disabled={reopening}
                >
                  {reopening ? '重新打开中…' : '重新打开任务'}
                </button>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
