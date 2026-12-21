import { useEffect, useId, useState } from 'react';
import type { CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import type { Measurement, MeasurementResponse, PatientBaseline } from '../api/types';
import { AppFrame } from '../components/AppFrame';
import { ErrorBanner } from '../components/ui';
import { formatDateTime } from '../core/format';
import { newClientRequestId } from '../core/id';
import {
  labReference,
  labStatus,
  labStatusLabel,
  referenceText,
  type LabReferenceKey,
} from '../core/labReferences';

const SYMPTOMS = [
  '头晕',
  '头痛',
  '胸闷',
  '胸痛',
  '心悸',
  '气短',
  '呼吸困难',
  '乏力',
  '水肿',
  '视物模糊',
  '肢体麻木',
  '口干多饮',
  '多尿',
  '伤口愈合慢',
  '关节红肿热痛',
  '痛风石',
];

const CRITICAL_SYMPTOMS = new Set([
  '胸闷',
  '胸痛',
  '气短',
  '呼吸困难',
  '意识改变',
  '言语不清',
]);

interface LabFieldProps {
  label: string;
  referenceKey: LabReferenceKey;
  sex?: string | null;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  style?: CSSProperties;
}

function LabField({
  label,
  referenceKey,
  sex,
  value,
  onChange,
  placeholder,
  style,
}: LabFieldProps) {
  const id = useId();
  const reference = labReference(referenceKey, sex);
  const status = labStatus(value, reference);
  const statusText = labStatusLabel(status);
  return (
    <label
      className={`field lab-field ${status === 'unknown' ? '' : `is-${status}`}`}
      style={style}
    >
      <span>
        {label}（{reference.unit}）
      </span>
      <input
        className="input lab-input"
        inputMode="decimal"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-describedby={`${id}-reference`}
        autoComplete="off"
      />
      <small
        id={`${id}-reference`}
        className="lab-reference"
        aria-live="polite"
      >
        {statusText ? (
          <strong className="lab-status">{statusText}</strong>
        ) : null}
        <span>
          {statusText ? ' · ' : ''}正常参考：{referenceText(reference)}
        </span>
        {reference.note ? (
          <span className="lab-reference-note"> · {reference.note}</span>
        ) : null}
      </small>
    </label>
  );
}

function localInputValue(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function summary(measurement: Measurement): string {
  const values = measurement.values as Record<string, unknown>;
  const parts: string[] = [];
  const lipid = [
    ['总胆固醇', values.totalCholesterol],
    ['甘油三酯', values.triglycerides],
    ['LDL-C', values.ldl],
    ['HDL-C', values.hdl],
  ].filter(([, value]) => value !== undefined && value !== null);
  if (lipid.length) {
    parts.push(
      lipid.map(([label, value]) => `${label} ${value}`).join(' / ') +
        ' mmol/L',
    );
  }
  if (values.uricAcid !== undefined && values.uricAcid !== null) {
    parts.push(`尿酸 ${values.uricAcid} μmol/L`);
  }
  if (values.hba1c !== undefined && values.hba1c !== null) {
    parts.push(`HbA1c ${values.hba1c}%`);
  }
  if (values.cPeptide !== undefined && values.cPeptide !== null) {
    parts.push(`C 肽 ${values.cPeptide} ng/mL`);
  }
  const symptoms = Array.isArray(values.symptoms)
    ? values.symptoms.map(String)
    : [];
  if (symptoms.length) parts.push(symptoms.join('、'));
  if (typeof values.otherSymptom === 'string' && values.otherSymptom.trim()) {
    parts.push(`其他：${values.otherSymptom.trim()}`);
  }
  return parts.join('；') || '已记录';
}

export function OtherRecordPage() {
  const navigate = useNavigate();
  const [measuredAt, setMeasuredAt] = useState(localInputValue());
  const [totalCholesterol, setTotalCholesterol] = useState('');
  const [triglycerides, setTriglycerides] = useState('');
  const [ldl, setLdl] = useState('');
  const [hdl, setHdl] = useState('');
  const [uricAcid, setUricAcid] = useState('');
  const [hba1c, setHba1c] = useState('');
  const [cPeptide, setCPeptide] = useState('');
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [otherSymptom, setOtherSymptom] = useState('');
  const [recent, setRecent] = useState<Measurement[]>([]);
  const [baseline, setBaseline] = useState<PatientBaseline | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [evaluation, setEvaluation] = useState<
    MeasurementResponse['evaluation'] | null
  >(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      api.get<Measurement[]>('/me/measurements?type=other').catch(() => []),
      api.get<PatientBaseline>('/me/baseline').catch(() => null),
    ]).then(([items, profile]) => {
      setRecent(items.slice(0, 5));
      setBaseline(profile);
    });
  }, []);

  function toggleSymptom(value: string) {
    setSymptoms((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
  }

  function optionalNumber(
    label: string,
    value: string,
    min: number,
    max: number,
  ): number | undefined {
    if (!value.trim()) return undefined;
    const number = Number(value);
    if (!Number.isFinite(number) || number < min || number > max) {
      throw new Error(`${label}应在 ${min}–${max} 之间`);
    }
    return Math.round(number * 100) / 100;
  }

  async function submit() {
    setError('');
    setSuccess('');
    setEvaluation(null);
    const values: Record<string, unknown> = {};
    try {
      const tc = optionalNumber('总胆固醇', totalCholesterol, 1, 20);
      const tg = optionalNumber('甘油三酯', triglycerides, 0.1, 30);
      const ldlValue = optionalNumber('LDL-C', ldl, 0.1, 15);
      const hdlValue = optionalNumber('HDL-C', hdl, 0.1, 10);
      const ua = optionalNumber('尿酸', uricAcid, 50, 1500);
      const a1c = optionalNumber('HbA1c', hba1c, 3, 20);
      const cp = optionalNumber('C 肽', cPeptide, 0.01, 20);
      if (tc !== undefined) values.totalCholesterol = tc;
      if (tg !== undefined) values.triglycerides = tg;
      if (ldlValue !== undefined) values.ldl = ldlValue;
      if (hdlValue !== undefined) values.hdl = hdlValue;
      if (ua !== undefined) values.uricAcid = ua;
      if (a1c !== undefined) values.hba1c = a1c;
      if (cp !== undefined) values.cPeptide = cp;
      if (symptoms.length) values.symptoms = symptoms;
      if (otherSymptom.trim()) values.otherSymptom = otherSymptom.trim();
      if (!Object.keys(values).length) {
        setError('请至少填写一项检查结果或症状');
        return;
      }
      if (Number.isNaN(new Date(measuredAt).getTime())) {
        setError('请选择有效的记录时间');
        return;
      }
      setSaving(true);
      const result = await api.post<MeasurementResponse>('/me/measurements', {
        type: 'other',
        measuredAt: new Date(measuredAt).toISOString(),
        source: 'patient',
        values,
        context: {},
        clientRequestId: newClientRequestId(),
      });
      setSuccess('其他健康记录已保存。');
      setEvaluation(result.evaluation?.severity ? result.evaluation : null);
      setTotalCholesterol('');
      setTriglycerides('');
      setLdl('');
      setHdl('');
      setUricAcid('');
      setHba1c('');
      setCPeptide('');
      setSymptoms([]);
      setOtherSymptom('');
      setMeasuredAt(localInputValue());
      setRecent((current) => [result.measurement, ...current].slice(0, 5));
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败，请重试');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppFrame title="其他健康记录" back>
      <div className="card">
        <h2 className="card-title">血脂、尿酸、糖化血红蛋白与 C 肽</h2>
        <p className="card-subtitle">
          记录高脂血症、高尿酸血症、血糖相关检查结果和常见慢病症状；可只填一项。
          参考范围因实验室、性别、年龄不同，请以报告单为准。
        </p>
        {error ? <ErrorBanner message={error} /> : null}
        {success ? <div className="banner success">{success}</div> : null}
        {evaluation ? (
          <div
            className={`alert ${
              evaluation.severity === 'S0' ? 'alert-error' : 'alert-warning'
            }`}
            style={{ marginBottom: 12 }}
          >
            <strong>
              {evaluation.severity} · 需要关注
            </strong>
            <p style={{ margin: '5px 0 0' }}>{evaluation.message}</p>
          </div>
        ) : null}

        <label className="field">
          <span>记录时间</span>
          <input
            className="input"
            type="datetime-local"
            value={measuredAt}
            onChange={(event) => setMeasuredAt(event.target.value)}
          />
        </label>

        <h3 className="today-section-title">血糖相关检查</h3>
        <div className="row-actions" style={{ flexWrap: 'wrap' }}>
          <LabField
            label="糖化血红蛋白 HbA1c"
            referenceKey="hba1c"
            sex={baseline?.sex}
            value={hba1c}
            onChange={setHba1c}
            placeholder="例如 6.2"
            style={{ flex: '1 1 45%' }}
          />
          <LabField
            label="C 肽 C-Peptide"
            referenceKey="cPeptide"
            sex={baseline?.sex}
            value={cPeptide}
            onChange={setCPeptide}
            placeholder="例如 2.1"
            style={{ flex: '1 1 45%' }}
          />
        </div>

        <h3 className="today-section-title">高脂血症检查</h3>
        <div className="row-actions" style={{ flexWrap: 'wrap' }}>
          <LabField
            label="总胆固醇 TC"
            referenceKey="totalCholesterol"
            sex={baseline?.sex}
            value={totalCholesterol}
            onChange={setTotalCholesterol}
            placeholder="例如 5.2"
            style={{ flex: '1 1 45%' }}
          />
          <LabField
            label="甘油三酯 TG"
            referenceKey="triglycerides"
            sex={baseline?.sex}
            value={triglycerides}
            onChange={setTriglycerides}
            placeholder="例如 1.7"
            style={{ flex: '1 1 45%' }}
          />
          <LabField
            label="低密度脂蛋白 LDL-C"
            referenceKey="ldl"
            sex={baseline?.sex}
            value={ldl}
            onChange={setLdl}
            placeholder="例如 3.1"
            style={{ flex: '1 1 45%' }}
          />
          <LabField
            label="高密度脂蛋白 HDL-C"
            referenceKey="hdl"
            sex={baseline?.sex}
            value={hdl}
            onChange={setHdl}
            placeholder="例如 1.2"
            style={{ flex: '1 1 45%' }}
          />
        </div>

        <h3 className="today-section-title">高尿酸血症检查</h3>
        <LabField
          label="血尿酸 UA"
          referenceKey="uricAcid"
          sex={baseline?.sex}
          value={uricAcid}
          onChange={setUricAcid}
          placeholder="例如 420"
        />

        <h3 className="today-section-title">常见症状（可多选）</h3>
        <div className="row-actions" style={{ flexWrap: 'wrap', gap: 8 }}>
          {SYMPTOMS.map((symptom) => (
            <button
              key={symptom}
              type="button"
              className={`chip ${symptoms.includes(symptom) ? 'active' : ''}`}
              aria-pressed={symptoms.includes(symptom)}
              onClick={() => toggleSymptom(symptom)}
            >
              {symptom}
            </button>
          ))}
        </div>
        {symptoms.some((symptom) => CRITICAL_SYMPTOMS.has(symptom)) ? (
          <div className="alert alert-error" style={{ marginTop: 10 }}>
            如正在出现胸痛、呼吸困难、意识改变或言语不清，请立即拨打 120，不要等待 App
            回复。
          </div>
        ) : null}

        <label className="field" style={{ marginTop: 12 }}>
          <span>其他症状（可自主输入）</span>
          <input
            className="input"
            maxLength={200}
            value={otherSymptom}
            onChange={(event) => setOtherSymptom(event.target.value)}
            placeholder="例如：夜间脚趾疼痛"
          />
        </label>

        <button
          className="btn btn-primary btn-block"
          type="button"
          onClick={() => void submit()}
          disabled={saving}
        >
          {saving ? '保存中…' : '保存其他记录'}
        </button>
      </div>

      {recent.length ? (
        <section className="card">
          <div className="row-between">
            <h2 className="card-title">最近记录</h2>
            <button
              className="btn btn-ghost"
              type="button"
              onClick={() => navigate('/trends')}
            >
              查看趋势
            </button>
          </div>
          <div className="today-list">
            {recent.map((item) => (
              <div className="today-item" key={item.id}>
                <span>
                  <strong>{formatDateTime(item.measuredAt)}</strong>
                  <small>{summary(item)}</small>
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </AppFrame>
  );
}
