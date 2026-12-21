import { useEffect, useRef, useState } from 'react';
import {
  api,
  downloadFile,
  uploadFile,
  ApiError,
} from '../api/client';
import { Layout } from '../components/Layout';
import { ErrorBanner } from '../components/ui';
import { saveOrShareBlob } from '../core/fileDelivery';

interface PreviewRow {
  sheet: string;
  rowNumber: number;
  status: 'valid' | 'error' | 'skipped';
  patient: string;
  description: string;
  errors: string[];
}

interface BatchRow {
  sheet: string;
  rowNumber: number;
  status: string;
  patient: string;
  description: string;
  errors: string[];
}

interface ImportJobStatus {
  id: string;
  status: string;
  result?: ImportPreview;
  batchId?: string;
  error?: string;
}

interface ImportBatch {
  id: string;
  fileName: string;
  status: string;
  totalRows: number;
  importedRows: number;
  skippedRows: number;
  errorRows: number;
  createdAt: string;
  rolledBackAt?: string;
  importedIds?: { rows?: BatchRow[] };
}

interface PatientSearchResult {
  id: string;
  name: string;
  phone: string;
  organizationId?: string;
}

interface Identifier {
  id: string;
  externalPatientId: string;
  sourceSystem: string;
  patientId: string;
  patientName: string;
  createdAt: string;
}

interface IdentifierImportResult {
  mode?: 'preview' | 'commit';
  canCommit?: boolean;
  totalRows: number;
  linked: number;
  skipped: number;
  errorRows: number;
  rows: Array<{
    rowNumber: number;
    hisPatientId: string;
    patientName: string;
    status: string;
    message: string;
  }>;
}

interface ImportPreview {
  mode: 'preview' | 'commit';
  totalRows: number;
  validRows: number;
  skippedRows: number;
  errorRows: number;
  canCommit: boolean;
  imported: number;
  rows: PreviewRow[];
}

const STATUS_LABEL: Record<PreviewRow['status'], string> = {
  valid: '可导入',
  error: '需修正',
  skipped: '已存在',
};

export function DataImportPage() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [result, setResult] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [batchBusy, setBatchBusy] = useState('');
  const [detailBatch, setDetailBatch] = useState<ImportBatch | null>(null);
  const [identifiers, setIdentifiers] = useState<Identifier[]>([]);
  const [externalId, setExternalId] = useState('');
  const [patientQuery, setPatientQuery] = useState('');
  const [patientResults, setPatientResults] = useState<PatientSearchResult[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<PatientSearchResult | null>(null);
  const [mappingBusy, setMappingBusy] = useState('');
  const [identifierResult, setIdentifierResult] = useState<IdentifierImportResult | null>(null);
  const [mappingPreview, setMappingPreview] = useState<IdentifierImportResult | null>(null);
  const [mappingFile, setMappingFile] = useState<File | null>(null);
  const mappingFileRef = useRef<HTMLInputElement | null>(null);

  async function loadBatches() {
    try {
      setBatches(await api.get<ImportBatch[]>('/clinician/imports/batches'));
    } catch {
      // Batch history is supplementary; do not block the import form.
    }
  }

  async function loadIdentifiers() {
    try {
      setIdentifiers(await api.get<Identifier[]>('/clinician/imports/identifiers'));
    } catch {
      // Mapping list is supplementary.
    }
  }

  async function searchPatients() {
    if (patientQuery.trim().length < 2) return;
    setMappingBusy('search');
    setError('');
    try {
      setPatientResults(
        await api.get<PatientSearchResult[]>(
          `/clinician/imports/patients?q=${encodeURIComponent(patientQuery.trim())}`,
        ),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '患者搜索失败');
    } finally {
      setMappingBusy('');
    }
  }

  async function bindIdentifier() {
    if (!externalId.trim() || !selectedPatient) {
      setError('请填写 HIS 患者ID并选择平台患者');
      return;
    }
    setMappingBusy('bind');
    setError('');
    try {
      await api.post('/clinician/imports/identifiers', {
        externalPatientId: externalId.trim(),
        patientId: selectedPatient.id,
      });
      setExternalId('');
      setSelectedPatient(null);
      setPatientQuery('');
      setPatientResults([]);
      await loadIdentifiers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '绑定失败');
    } finally {
      setMappingBusy('');
    }
  }

  useEffect(() => {
    void loadBatches();
    void loadIdentifiers();
  }, []);

  async function downloadTemplate() {
    setError('');
    try {
      const blob = await downloadFile('/clinician/imports/template');
      await saveOrShareBlob(blob, '医院数据导入模板.xlsx');
    } catch (err) {
      setError(err instanceof Error ? err.message : '模板下载失败');
    }
  }

  async function downloadMappingTemplate() {
    const blob = new Blob(
      [
        'HIS患者ID,患者手机号,患者ID\n',
        'HIS-0001,13800000001,\n',
      ],
      { type: 'text/csv;charset=utf-8' },
    );
    await saveOrShareBlob(blob, 'HIS患者ID映射模板.csv');
  }

  async function previewMappingFile(nextFile: File) {
    setMappingFile(nextFile);
    setMappingBusy('preview');
    setError('');
    setIdentifierResult(null);
    setMappingPreview(null);
    try {
      setMappingPreview(
        await uploadFile<IdentifierImportResult>(
          '/clinician/imports/identifiers/import/preview',
          nextFile,
        ),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '映射预检失败');
    } finally {
      setMappingBusy('');
    }
  }

  async function commitMappingFile() {
    if (!mappingFile || !mappingPreview?.canCommit) return;
    setMappingBusy('commit');
    setError('');
    try {
      const data = await uploadFile<IdentifierImportResult>(
        '/clinician/imports/identifiers/import',
        mappingFile,
      );
      setIdentifierResult(data);
      setMappingPreview(null);
      setMappingFile(null);
      await loadIdentifiers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '映射批量导入失败');
    } finally {
      setMappingBusy('');
    }
  }

  async function previewFile(nextFile: File) {
    setFile(nextFile);
    setPreview(null);
    setResult(null);
    setError('');
    setBusy('preview');
    try {
      const data = await uploadFile<ImportPreview>(
        '/clinician/imports/preview',
        nextFile,
      );
      setPreview(data);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : '文件预检失败，请稍后重试',
      );
    } finally {
      setBusy('');
    }
  }

  async function commit() {
    if (!file || !preview?.canCommit) return;
    setBusy('commit');
    setError('');
    try {
      const job = await uploadFile<{ id: string; status: string }>(
        '/clinician/imports/commit-async',
        file,
      );
      let finished: ImportJobStatus | null = null;
      for (let attempt = 0; attempt < 120; attempt += 1) {
        const status = await api.get<ImportJobStatus>(
          `/clinician/imports/jobs/${job.id}`,
        );
        if (status.status === 'completed' && status.result) {
          finished = status;
          break;
        }
        if (status.status === 'failed') {
          throw new Error(status.error || '后台导入失败');
        }
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
      }
      if (!finished?.result) throw new Error('导入超时，请稍后查看批次记录');
      const data = finished.result;
      setResult(data);
      if (data.errorRows > 0) {
        setPreview(data);
      }
      await loadBatches();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : '导入失败，请稍后重试',
      );
    } finally {
      setBusy('');
    }
  }

  return (
    <Layout title="医院数据导入">
      <div className="page-head">
        <div>
          <h2 style={{ margin: 0 }}>医院数据导入</h2>
          <p className="muted small" style={{ margin: '5px 0 0' }}>
            仅限本机构患者；导入数据标记为“医院导入”，历史数据不会触发患者端急救提示。
          </p>
        </div>
        <button
          type="button"
          className="button secondary"
          onClick={() => void downloadTemplate()}
        >
          下载 Excel 模板
        </button>
      </div>

      {error ? <ErrorBanner message={error} /> : null}

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>1. 选择文件</h2>
            <p>支持 .xlsx / .csv，单次最多 5000 行；可导入患者资料、诊断、体征、检验和用药，请使用系统模板。</p>
          </div>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          hidden
          onChange={(event) => {
            const next = event.target.files?.[0];
            if (next) void previewFile(next);
            event.target.value = '';
          }}
        />
        <button
          type="button"
          className="button primary"
          onClick={() => inputRef.current?.click()}
          disabled={Boolean(busy)}
        >
          {busy === 'preview' ? '预检中…' : '选择文件并预检'}
        </button>
        {file ? (
          <p className="muted small" style={{ marginBottom: 0 }}>
            已选择：{file.name} · {(file.size / 1024).toFixed(1)} KB
          </p>
        ) : null}
      </section>

      {preview ? (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>2. 预检结果</h2>
              <p>确认前不会写入任何健康数据。</p>
            </div>
            {preview.canCommit ? (
              <button
                type="button"
                className="button primary"
                onClick={() => void commit()}
                disabled={Boolean(busy)}
              >
                {busy === 'commit' ? '导入中…' : `确认导入 ${preview.validRows} 条`}
              </button>
            ) : (
              <button type="button" className="button" disabled>
                请先修正错误行
              </button>
            )}
          </div>

          <div className="import-summary">
            <div>
              <strong>{preview.totalRows}</strong>
              <span>总行数</span>
            </div>
            <div>
              <strong>{preview.validRows}</strong>
              <span>可导入</span>
            </div>
            <div>
              <strong>{preview.errorRows}</strong>
              <span>错误</span>
            </div>
            <div>
              <strong>{preview.skippedRows}</strong>
              <span>已存在</span>
            </div>
          </div>

          {preview.rows.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Sheet</th>
                    <th>行</th>
                    <th>状态</th>
                    <th>患者</th>
                    <th>内容</th>
                    <th>问题</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((row) => (
                    <tr key={`${row.sheet}-${row.rowNumber}`}>
                      <td>{row.sheet}</td>
                      <td>{row.rowNumber}</td>
                      <td>
                        <span
                          className={`badge ${
                            row.status === 'valid'
                              ? 'badge success'
                              : row.status === 'error'
                                ? 'badge danger'
                                : ''
                          }`}
                        >
                          {STATUS_LABEL[row.status]}
                        </span>
                      </td>
                      <td>{row.patient}</td>
                      <td>{row.description || '—'}</td>
                      <td className={row.errors.length ? 'text-danger' : ''}>
                        {row.errors.length ? row.errors.join('；') : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {preview.totalRows > preview.rows.length ? (
            <p className="muted tiny">
              仅展示前 {preview.rows.length} 行，共 {preview.totalRows} 行。
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>HIS 患者ID映射</h2>
            <p>绑定后，医院 Excel 可以只用 HIS 患者ID匹配；解绑不会删除历史导入数据。</p>
          </div>
          <div className="row-actions">
            <button
              type="button"
              className="button ghost"
              onClick={() => void downloadMappingTemplate()}
            >
              下载映射模板
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={() => mappingFileRef.current?.click()}
              disabled={mappingBusy === 'import'}
            >
              {mappingBusy === 'preview' ? '预检中…' : '批量导入映射'}
            </button>
          </div>
        </div>
        <input
          ref={mappingFileRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          hidden
          onChange={(event) => {
            const next = event.target.files?.[0];
            if (next) void previewMappingFile(next);
            event.target.value = '';
          }}
        />
        {mappingPreview ? (
          <div className="mapping-import-result">
            <strong>
              映射预检：可绑定 {mappingPreview.linked}，跳过 {mappingPreview.skipped}，
              错误 {mappingPreview.errorRows}
            </strong>
            {mappingPreview.rows.some((row) => row.status === 'error') ? (
              <ul>
                {mappingPreview.rows
                  .filter((row) => row.status === 'error')
                  .slice(0, 20)
                  .map((row) => (
                    <li key={row.rowNumber}>
                      第 {row.rowNumber} 行：{row.hisPatientId || '未填写'} — {row.message}
                    </li>
                  ))}
              </ul>
            ) : null}
            {mappingPreview.canCommit ? (
              <button
                type="button"
                className="button primary"
                style={{ marginTop: 8 }}
                onClick={() => void commitMappingFile()}
                disabled={mappingBusy === 'commit'}
              >
                {mappingBusy === 'commit'
                  ? '导入中…'
                  : `确认建立 ${mappingPreview.linked} 条映射`}
              </button>
            ) : null}
          </div>
        ) : null}
        {identifierResult ? (
          <div className="mapping-import-result">
            <strong>
              映射导入：成功 {identifierResult.linked}，跳过 {identifierResult.skipped}，
              错误 {identifierResult.errorRows}
            </strong>
          </div>
        ) : null}
        <div className="mapping-form">
          <input
            className="input"
            placeholder="HIS 患者ID"
            value={externalId}
            onChange={(event) => setExternalId(event.target.value)}
          />
          <input
            className="input"
            placeholder="搜索平台患者：姓名 / 手机号 / 患者ID"
            value={patientQuery}
            onChange={(event) => setPatientQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void searchPatients();
              }
            }}
          />
          <button
            type="button"
            className="button secondary"
            onClick={() => void searchPatients()}
            disabled={mappingBusy === 'search'}
          >
            {mappingBusy === 'search' ? '搜索中…' : '搜索患者'}
          </button>
        </div>
        {patientResults.length ? (
          <div className="mapping-results">
            {patientResults.map((patient) => (
              <button
                type="button"
                key={patient.id}
                className={`mapping-result${
                  selectedPatient?.id === patient.id ? ' active' : ''
                }`}
                onClick={() => setSelectedPatient(patient)}
              >
                <strong>{patient.name}</strong>
                <span>{patient.phone}</span>
              </button>
            ))}
          </div>
        ) : null}
        {selectedPatient ? (
          <p className="muted small">
            将 HIS 患者ID <strong>{externalId || '（未填写）'}</strong> 绑定到{' '}
            <strong>{selectedPatient.name}</strong>
          </p>
        ) : null}
        <button
          type="button"
          className="button primary"
          onClick={() => void bindIdentifier()}
          disabled={mappingBusy === 'bind'}
        >
          {mappingBusy === 'bind' ? '绑定中…' : '绑定 HIS 患者ID'}
        </button>

        {identifiers.length ? (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr>
                  <th>HIS 患者ID</th>
                  <th>平台患者</th>
                  <th>来源</th>
                  <th>绑定时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {identifiers.map((item) => (
                  <tr key={item.id}>
                    <td>{item.externalPatientId}</td>
                    <td>{item.patientName}</td>
                    <td>{item.sourceSystem}</td>
                    <td>{new Date(item.createdAt).toLocaleString('zh-CN')}</td>
                    <td>
                      <button
                        type="button"
                        className="button ghost small-button"
                        onClick={async () => {
                          if (!window.confirm('确认解绑这个 HIS 患者ID？')) return;
                          setMappingBusy(item.id);
                          try {
                            await api.delete(
                              `/clinician/imports/identifiers/${item.id}`,
                            );
                            await loadIdentifiers();
                          } catch (err) {
                            setError(
                              err instanceof ApiError ? err.message : '解绑失败',
                            );
                          } finally {
                            setMappingBusy('');
                          }
                        }}
                      >
                        {mappingBusy === item.id ? '解绑中…' : '解绑'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {batches.length ? (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>最近导入批次</h2>
              <p>回滚会删除该批次导入的体征、检验和用药；患者资料更新和审计记录保留。</p>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>文件</th>
                  <th>时间</th>
                  <th>导入</th>
                  <th>跳过</th>
                  <th>状态</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((batch) => (
                  <tr key={batch.id}>
                    <td>{batch.fileName}</td>
                    <td>{new Date(batch.createdAt).toLocaleString('zh-CN')}</td>
                    <td>{batch.importedRows}</td>
                    <td>{batch.skippedRows}</td>
                    <td>
                      {batch.status === 'rolled_back'
                        ? '已回滚'
                        : batch.status === 'failed'
                          ? '失败'
                          : batch.status === 'partial'
                            ? '部分完成'
                            : '已完成'}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="button ghost small-button"
                        onClick={async () => {
                          try {
                            setDetailBatch(
                              await api.get<ImportBatch>(
                                `/clinician/imports/batches/${batch.id}`,
                              ),
                            );
                          } catch {
                            setError('批次明细加载失败');
                          }
                        }}
                      >
                        明细
                      </button>
                      <button
                        type="button"
                        className="button secondary small-button"
                        disabled={
                          batch.status === 'rolled_back' ||
                          batch.status === 'failed' ||
                          Boolean(batchBusy)
                        }
                        onClick={async () => {
                          if (
                            !window.confirm(
                              '确认回滚这个导入批次？该批次导入的体征、检验、用药将被删除，患者资料更新保留。',
                            )
                          ) {
                            return;
                          }
                          setBatchBusy(batch.id);
                          setError('');
                          try {
                            await api.post(
                              `/clinician/imports/batches/${batch.id}/rollback`,
                              {},
                            );
                            await loadBatches();
                          } catch (err) {
                            setError(
                              err instanceof ApiError
                                ? err.message
                                : '回滚失败，请稍后重试',
                            );
                          } finally {
                            setBatchBusy('');
                          }
                        }}
                      >
                        {batchBusy === batch.id ? '回滚中…' : '回滚'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {detailBatch?.importedIds?.rows?.length ? (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>批次明细：{detailBatch.fileName}</h2>
              <p>共 {detailBatch.totalRows} 行，展示前 {detailBatch.importedIds.rows.length} 行。</p>
            </div>
            <button
              type="button"
              className="button ghost"
              onClick={() => setDetailBatch(null)}
            >
              关闭
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Sheet</th>
                  <th>行</th>
                  <th>状态</th>
                  <th>患者</th>
                  <th>内容</th>
                  <th>问题</th>
                </tr>
              </thead>
              <tbody>
                {detailBatch.importedIds.rows.map((row) => (
                  <tr key={`${row.sheet}-${row.rowNumber}`}>
                    <td>{row.sheet}</td>
                    <td>{row.rowNumber}</td>
                    <td>{row.status}</td>
                    <td>{row.patient}</td>
                    <td>{row.description || '—'}</td>
                    <td className={row.errors.length ? 'text-danger' : ''}>
                      {row.errors.length ? row.errors.join('；') : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {result ? (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>3. 导入完成</h2>
              <p>本次写入的数据已进入患者档案，来源标记为“医院导入”。</p>
            </div>
          </div>
          <div className="import-summary">
            <div>
              <strong>{result.imported}</strong>
              <span>已导入</span>
            </div>
            <div>
              <strong>{result.errorRows}</strong>
              <span>错误</span>
            </div>
            <div>
              <strong>{result.skippedRows}</strong>
              <span>已跳过</span>
            </div>
          </div>
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              setFile(null);
              setPreview(null);
              setResult(null);
              setError('');
            }}
          >
            继续导入下一批
          </button>
        </section>
      ) : null}
    </Layout>
  );
}



