import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { PatientTargets } from '../api/types';
import { ErrorBanner } from './ui';

export function PatientTargetsPanel({
  patientId,
  initial,
}: {
  patientId: string;
  initial?: PatientTargets | null;
}) {
  const [targets, setTargets] = useState<PatientTargets | null>(
    initial ?? null,
  );
  const [ldl, setLdl] = useState('');
  const [uric, setUric] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setTargets(initial ?? null);
    setLdl(
      initial?.ldlTarget !== undefined ? String(initial.ldlTarget) : '',
    );
    setUric(
      initial?.uricAcidTarget !== undefined
        ? String(initial.uricAcidTarget)
        : '',
    );
    setNote(initial?.note ?? '');
  }, [initial]);

  async function save() {
    setError('');
    setSuccess('');
    if (!ldl.trim() && !uric.trim()) {
      setError('请至少填写 LDL-C 或尿酸目标；如需恢复默认请点“使用默认目标”。');
      return;
    }
    setSaving(true);
    try {
      const updated = await api.put<PatientTargets>(
        `/clinician/patients/${patientId}/targets`,
        {
          ...(ldl.trim() ? { ldlTarget: Number(ldl) } : {}),
          ...(uric.trim() ? { uricAcidTarget: Number(uric) } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        },
      );
      setTargets(updated);
      setSuccess('个体化目标已保存，后续预警按此目标判断。');
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function reset() {
    if (!window.confirm('恢复为按疾病风险分层的默认目标？')) return;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      await api.delete(`/clinician/patients/${patientId}/targets`);
      setTargets(null);
      setLdl('');
      setUric('');
      setNote('');
      setSuccess('已恢复默认目标。');
    } catch (err) {
      setError(err instanceof Error ? err.message : '恢复默认目标失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="panel"
      style={{ marginTop: 12, background: '#f8fafc' }}
    >
      <div className="row-between">
        <h3 style={{ margin: 0 }}>个体化管理目标</h3>
        {targets ? (
          <span className="status status-acknowledged">已设置</span>
        ) : (
          <span className="muted small">使用风险分层默认</span>
        )}
      </div>
      <p className="muted small">
        LDL-C 与尿酸异常预警会优先使用这里的目标；留空则按疾病风险默认。
      </p>
      {error ? <ErrorBanner message={error} /> : null}
      {success ? <div className="banner success">{success}</div> : null}
      <div className="row-actions" style={{ flexWrap: 'wrap', gap: 8 }}>
        <label className="field" style={{ flex: '1 1 160px' }}>
          <span>LDL-C 目标（mmol/L）</span>
          <input
            className="input"
            inputMode="decimal"
            value={ldl}
            onChange={(event) => setLdl(event.target.value)}
            placeholder="如 2.6"
          />
        </label>
        <label className="field" style={{ flex: '1 1 160px' }}>
          <span>尿酸目标（μmol/L）</span>
          <input
            className="input"
            inputMode="decimal"
            value={uric}
            onChange={(event) => setUric(event.target.value)}
            placeholder="如 420"
          />
        </label>
      </div>
      <label className="field">
        <span>说明（可选）</span>
        <input
          className="input"
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="如：冠心病极高危，LDL-C 目标 1.8"
        />
      </label>
      <div className="row-actions">
        <button
          type="button"
          className="button primary"
          onClick={() => void save()}
          disabled={saving}
        >
          {saving ? '保存中…' : '保存目标'}
        </button>
        {targets ? (
          <button
            type="button"
            className="button ghost"
            onClick={() => void reset()}
            disabled={saving}
          >
            使用默认目标
          </button>
        ) : null}
      </div>
    </div>
  );
}
