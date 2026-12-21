import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, downloadFile, uploadFile } from '../api/client';
import { saveOrShareBlob } from '../core/fileDelivery';
import type { DocumentRecord, LabResult } from '../api/types';
import { AppFrame } from '../components/AppFrame';
import { ErrorBanner, Loading } from '../components/ui';

const DOCUMENT_TYPES = [
  { value: 'lab_report', label: '检验报告' },
  { value: 'imaging_report', label: '影像报告' },
  { value: 'discharge_summary', label: '出院小结' },
  { value: 'outpatient_record', label: '门诊病历' },
  { value: 'prescription', label: '处方/用药清单' },
  { value: 'physical_exam', label: '体检报告' },
  { value: 'other', label: '其他' },
];

function typeLabel(type: string): string {
  return DOCUMENT_TYPES.find((item) => item.value === type)?.label ?? '报告';
}

function formatDate(value?: string): string {
  if (!value) return '日期未填';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('zh-CN');
}

export function DocumentsPage() {
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [labResults, setLabResults] = useState<LabResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState<'patient_photo' | 'patient_pdf'>(
    'patient_pdf',
  );
  const [type, setType] = useState('lab_report');
  const [examDate, setExamDate] = useState('');
  const [institution, setInstitution] = useState('');
  const [department, setDepartment] = useState('');
  const [pageCount, setPageCount] = useState('');
  const [note, setNote] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const [items, labs] = await Promise.all([
        api.get<DocumentRecord[]>('/me/documents'),
        api.get<LabResult[]>('/me/lab-results'),
      ]);
      setDocuments(items);
      setLabResults(labs);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function chooseFile(next: File | null, nextSource: 'patient_photo' | 'patient_pdf') {
    setFile(next);
    setSource(nextSource);
    setError('');
    setSuccess('');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!file) {
      setError('请先拍照或选择 PDF/图片');
      return;
    }
    if (!examDate) {
      setError('请填写检查/报告日期');
      return;
    }
    if (!institution.trim()) {
      setError('请填写医疗机构');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('单个文件不能超过 10 MB');
      return;
    }
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('type', type);
      form.append('examDate', examDate);
      form.append('institution', institution.trim());
      if (department.trim()) form.append('department', department.trim());
      if (pageCount.trim()) form.append('pageCount', pageCount.trim());
      if (note.trim()) form.append('note', note.trim());
      form.append('source', source);
      form.append('consentVersion', 'care-v1');
      await uploadFile<DocumentRecord>('/me/documents', form);
      setSuccess('报告已上传，医护端可在患者 360 查看。');
      setFile(null);
      setExamDate('');
      setInstitution('');
      setDepartment('');
      setPageCount('');
      setNote('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '上传失败，请重试');
    } finally {
      setSaving(false);
    }
  }

  async function download(doc: DocumentRecord) {
    setDownloading(doc.id);
    setError('');
    try {
      const blob = await downloadFile(`/me/documents/${doc.id}/download`);
      const extension =
        doc.mime === 'application/pdf'
          ? 'pdf'
          : doc.mime === 'image/png'
            ? 'png'
            : 'jpg';
      await saveOrShareBlob(blob, `健康报告-${doc.id.slice(0, 8)}.${extension}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '下载失败');
    } finally {
      setDownloading('');
    }
  }

  return (
    <AppFrame title="健康报告">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
        <Link className="btn btn-ghost" to="/profile">
          ← 返回我的
        </Link>
        <span className="muted small">支持 PDF / 图片，单文件 ≤10 MB</span>
      </div>

      {error ? <ErrorBanner message={error} /> : null}
      {success ? <div className="alert alert-success small">{success}</div> : null}

      <form className="card stack" onSubmit={submit}>
        <div>
          <h2 className="card-title">上传检查报告</h2>
          <p className="card-subtitle">
            拍照或选择 PDF；请填写报告日期和医疗机构，方便医护在患者 360 中找到原始依据。
          </p>
        </div>

        <div className="input-row" style={{ gap: 10 }}>
          <label className="btn btn-secondary" style={{ flex: 1, textAlign: 'center' }}>
            拍照上传
            <input
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              onChange={(event) => {
                chooseFile(event.target.files?.[0] ?? null, 'patient_photo');
                event.target.value = '';
              }}
            />
          </label>
          <label className="btn btn-secondary" style={{ flex: 1, textAlign: 'center' }}>
            选择 PDF/图片
            <input
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/heic,image/heif"
              hidden
              onChange={(event) => {
                chooseFile(event.target.files?.[0] ?? null, 'patient_pdf');
                event.target.value = '';
              }}
            />
          </label>
        </div>

        {file ? (
          <div className="alert alert-info small">
            已选择：{file.name}（{(file.size / 1024).toFixed(0)} KB）
          </div>
        ) : null}

        <div className="field">
          <label className="label" htmlFor="doc-type">
            报告类型
          </label>
          <select
            id="doc-type"
            className="input"
            value={type}
            onChange={(event) => setType(event.target.value)}
          >
            {DOCUMENT_TYPES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label className="label" htmlFor="doc-date">
            检查/报告日期
          </label>
          <input
            id="doc-date"
            className="input"
            type="date"
            value={examDate}
            onChange={(event) => setExamDate(event.target.value)}
          />
        </div>

        <div className="field">
          <label className="label" htmlFor="doc-institution">
            医疗机构
          </label>
          <input
            id="doc-institution"
            className="input"
            placeholder="如 天河区沙河街道社区卫生服务中心"
            value={institution}
            onChange={(event) => setInstitution(event.target.value)}
          />
        </div>

        <div className="input-row">
          <div className="field" style={{ flex: 1 }}>
            <label className="label" htmlFor="doc-department">
              科室（可选）
            </label>
            <input
              id="doc-department"
              className="input"
              value={department}
              onChange={(event) => setDepartment(event.target.value)}
            />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label className="label" htmlFor="doc-pages">
              页数（可选）
            </label>
            <input
              id="doc-pages"
              className="input"
              inputMode="numeric"
              placeholder="如 2"
              value={pageCount}
              onChange={(event) => setPageCount(event.target.value.replace(/\D/g, ''))}
            />
          </div>
        </div>

        <div className="field">
          <label className="label" htmlFor="doc-note">
            备注（可选）
          </label>
          <input
            id="doc-note"
            className="input"
            placeholder="如 住院期间检查、复查报告"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </div>

        <button className="btn btn-block" type="submit" disabled={saving}>
          {saving ? '上传中…' : '上传报告'}
        </button>
        <p className="footer-note">
          报告是原始证据，不会自动诊断或开药；医护需结合报告和测量数据判断。
        </p>
      </form>

      <section className="card">
        <h2 className="card-title">我的报告</h2>
        {loading ? (
          <Loading />
        ) : documents.length === 0 ? (
          <p className="muted small">还没有上传报告。</p>
        ) : (
          <div className="stack">
            {documents.map((doc) => (
              <div
                key={doc.id}
                className="card"
                style={{ boxShadow: 'none', border: '1px solid #e2e8f0' }}
              >
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <strong>{typeLabel(doc.type)}</strong>
                  <span className="muted small">
                    {doc.verifiedBy ? '医护已核对 · ' : '待医护核对 · '}
                    {formatDate(doc.metadata?.examDate)}
                  </span>
                </div>
                <p className="muted small" style={{ margin: '6px 0' }}>
                  {doc.metadata?.institution ?? '机构未填'}
                  {doc.metadata?.department ? ` · ${doc.metadata.department}` : ''}
                  {doc.metadata?.pageCount ? ` · ${doc.metadata.pageCount} 页` : ''}
                </p>
                {doc.metadata?.metadataIncomplete ? (
                  <p className="small" style={{ color: '#b45309', margin: '0 0 6px' }}>
                    信息不完整：缺少日期或机构，建议补录。
                  </p>
                ) : null}
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <span className="muted tiny">
                    {(doc.size / 1024).toFixed(0)} KB ·{' '}
                    {new Date(doc.createdAt).toLocaleString('zh-CN')}
                  </span>
                  <button
                    className="btn btn-secondary"
                    type="button"
                    disabled={downloading === doc.id}
                    onClick={() => void download(doc)}
                  >
                    {downloading === doc.id ? '下载中…' : '查看/下载'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <h2 className="card-title">我的检验指标</h2>
        {labResults.length === 0 ? (
          <p className="muted small">
            医护核对报告后录入的检验指标会显示在这里。
          </p>
        ) : (
          <div className="stack">
            {labResults.map((lab) => (
              <div
                key={lab.id}
                className="row-between"
                style={{
                  borderBottom: '1px solid #e2e8f0',
                  paddingBottom: 8,
                }}
              >
                <div>
                  <strong>{lab.code}</strong>
                  <p className="muted small" style={{ margin: 0 }}>
                    {new Date(lab.collectedAt).toLocaleDateString('zh-CN')}
                    {lab.refRange ? ` · 参考 ${lab.refRange}` : ''}
                  </p>
                </div>
                <strong>
                  {lab.valueNum} {lab.unit}
                </strong>
              </div>
            ))}
          </div>
        )}
      </section>
    </AppFrame>
  );
}
