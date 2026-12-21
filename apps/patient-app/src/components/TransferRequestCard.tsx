import { useEffect, useState } from 'react';
import { api, ApiError, downloadFile, uploadFile } from '../api/client';
import { saveOrShareBlob } from '../core/fileDelivery';
import type { TransferOption, TransferRequest } from '../api/types';

const STATUS: Record<TransferRequest['status'], string> = {
  pending: '待原机构释放',
  released: '待新机构接收',
  accepted: '已转入',
  rejected: '已拒绝',
  cancelled: '已取消',
};

const TRANSFER_MATERIAL_LABELS: Record<string, string> = {
  lab_report: '检验报告',
  imaging_report: '影像报告',
  discharge_summary: '出院小结',
  outpatient_record: '门诊病历',
  prescription: '处方/用药清单',
  physical_exam: '体检报告',
  handover: '交接小结',
  transfer_handover: '转诊交接',
  other: '其他材料',
};

export function TransferRequestCard() {
  const [options, setOptions] = useState<TransferOption[]>([]);
  const [requests, setRequests] = useState<TransferRequest[]>([]);
  const [toOrgId, setToOrgId] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [downloadingPackage, setDownloadingPackage] = useState('');
  const [viewingHandover, setViewingHandover] = useState('');
  const [acknowledging, setAcknowledging] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function load() {
    const [nextOptions, nextRequests] = await Promise.all([
      api.get<TransferOption[]>('/me/transfer-options'),
      api.get<TransferRequest[]>('/me/transfer-requests'),
    ]);
    setOptions(nextOptions);
    setRequests(nextRequests);
    if (!toOrgId && nextOptions[0]) setToOrgId(nextOptions[0].id);
  }

  useEffect(() => {
    void load().catch((err) =>
      setError(err instanceof ApiError ? err.message : '转机构信息加载失败'),
    );
  }, []);

  const active = requests.find(
    (item) => item.status === 'pending' || item.status === 'released',
  );

  async function submit() {
    if (!toOrgId || busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api.post('/me/transfer-requests', {
        toOrgId,
        reason: reason.trim() || undefined,
      });
      setReason('');
      setMessage('申请已提交，等待原机构释放和新机构接收。');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '提交失败');
    } finally {
      setBusy(false);
    }
  }

  async function cancel(id: string) {
    setBusy(true);
    try {
      await api.post(`/me/transfer-requests/${id}/cancel`, {});
      setMessage('申请已取消。');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '取消失败');
    } finally {
      setBusy(false);
    }
  }

  async function viewHandover(documentId: string) {
    const preview = window.open('', '_blank');
    if (!preview) {
      setError('浏览器阻止了新窗口，请允许弹出窗口后重试。');
      return;
    }
    setViewingHandover(documentId);
    setError('');
    try {
      const blob = await downloadFile(`/me/documents/${documentId}/download`);
      const url = URL.createObjectURL(blob);
      preview.location.href = url;
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      preview.close();
      setError(err instanceof ApiError ? err.message : '交接小结打开失败');
    } finally {
      setViewingHandover('');
    }
  }

  async function acknowledgeHandover(requestId: string) {
    setAcknowledging(requestId);
    setError('');
    setMessage('');
    try {
      await api.post(
        `/me/transfer-requests/${requestId}/handover/acknowledge`,
        {},
      );
      setMessage('已确认收阅交接小结。');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '确认失败');
    } finally {
      setAcknowledging('');
    }
  }

  async function downloadPackage(documentId: string) {
    setDownloadingPackage(documentId);
    setError('');
    try {
      const blob = await downloadFile(`/me/documents/${documentId}/download`);
      await saveOrShareBlob(blob, `handover-${documentId.slice(0, 8)}.zip`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '资料包下载失败');
    } finally {
      setDownloadingPackage('');
    }
  }

  async function uploadMaterial(requestId: string) {
    if (!file || uploading) return;
    setUploading(true);
    setError('');
    setMessage('');
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('type', 'other');
      await uploadFile(`/me/transfer-requests/${requestId}/documents`, form);
      setFile(null);
      setMessage('转机构材料已上传，新机构接收后可查看。');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '材料上传失败');
    } finally {
      setUploading(false);
    }
  }

  return (
    <section className="card">
      <h2 className="card-title">转机构申请</h2>
      <p className="muted small">
        转机构后历史记录仍保留，由新机构医护接手管理。
      </p>
      {error ? <div className="transfer-message error">{error}</div> : null}
      {message ? <div className="transfer-message success">{message}</div> : null}
      {active ? (
        <div className="transfer-current">
          <strong>{STATUS[active.status]}</strong>
          <div className="small">
            {active.fromOrgName ?? '当前机构'} → {active.toOrgName ?? active.toOrgId}
          </div>
          {active.slaDueAt ? (
            <div className="tiny muted">
              {active.overdue
                ? '机构处理已超时，请耐心等待或联系医护'
                : `机构处理时限：${new Date(active.slaDueAt).toLocaleString('zh-CN')}`}
            </div>
          ) : null}
          {active.status === 'pending' ? (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => void cancel(active.id)}
            >
              取消申请
            </button>
          ) : null}
          <div className="transfer-material">
            <strong>转诊材料</strong>
            {(active.documents ?? []).length ? (
              <ul>
                {(active.documents ?? []).map((doc) => (
                  <li key={doc.id}>
                    {TRANSFER_MATERIAL_LABELS[doc.type] ?? '材料'} · {new Date(doc.createdAt).toLocaleDateString('zh-CN')}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="tiny muted">尚未上传材料。</div>
            )}
            <input
              className="input"
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.heic"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
            <button
              type="button"
              className="btn btn-ghost"
              disabled={!file || uploading}
              onClick={() => void uploadMaterial(active.id)}
            >
              {uploading ? '上传中…' : '上传转诊材料'}
            </button>
          </div>
        </div>
      ) : (
        <div className="stack-sm">
          <label className="field">
            <span>目标医疗机构</span>
            <select
              className="input"
              value={toOrgId}
              onChange={(event) => setToOrgId(event.target.value)}
            >
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>申请原因（可选）</span>
            <input
              className="input"
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="如：搬家、转诊、长期居住地变更"
            />
          </label>
          <button
            type="button"
            className="btn btn-block"
            disabled={busy || !toOrgId}
            onClick={() => void submit()}
          >
            {busy ? '提交中…' : '提交转机构申请'}
          </button>
        </div>
      )}
      {requests.length ? (
        <div className="transfer-history">
          {requests.slice(0, 5).map((item) => (
            <div className="transfer-row" key={item.id}>
              <span>{item.toOrgName ?? item.toOrgId}</span>
              <strong>{STATUS[item.status]}</strong>
              <span className="tiny muted">
                {new Date(item.createdAt).toLocaleDateString('zh-CN')}
              </span>
              <div className="transfer-row-actions">
                {item.handover ? (
                  <button
                    type="button"
                    className="btn btn-ghost transfer-package-button"
                    title={`SHA256: ${item.handover.sha256}`}
                    disabled={viewingHandover === item.handover.id}
                    onClick={() => void viewHandover(item.handover!.id)}
                  >
                    {viewingHandover === item.handover.id ? '打开中…' : '查看小结'}
                  </button>
                ) : null}
                {item.package ? (
                  <button
                    type="button"
                    className="btn btn-ghost transfer-package-button"
                    title={`SHA256: ${item.package.sha256}`}
                    disabled={downloadingPackage === item.package.id}
                    onClick={() => void downloadPackage(item.package!.id)}
                  >
                    {downloadingPackage === item.package.id ? '下载中…' : '资料包'}
                  </button>
                ) : null}
                {item.handover ? (
                  item.handoverAcknowledgedAt ? (
                    <span className="tiny muted">已确认</span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost transfer-package-button"
                      disabled={acknowledging === item.id}
                      onClick={() => void acknowledgeHandover(item.id)}
                    >
                      {acknowledging === item.id ? '确认中…' : '确认已阅'}
                    </button>
                  )
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

