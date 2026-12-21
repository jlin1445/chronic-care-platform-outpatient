import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError, downloadFile } from '../api/client';
import type {
  FollowUp,
  HandoverCandidate,
  PartnerOrganizationOption,
  PartnerServiceRequest,
  PatientDetail,
  ReminderReceipt,
} from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { saveOrShareBlob } from '../core/fileDelivery';
import { Layout } from '../components/Layout';
import { CarePlanPanel } from '../components/CarePlanPanel';
import { PartnerServicePanel } from '../components/PartnerServicePanel';
import { NutritionPanel } from '../components/NutritionPanel';
import { KnowledgePanel } from '../components/KnowledgePanel';
import { HealthTrendPanel } from '../components/HealthTrendPanel';
import { CareGapPanel } from '../components/CareGapPanel';
import { NextActionCard } from '../components/NextActionCard';
import { PatientTargetsPanel } from '../components/PatientTargetsPanel';
import { ReferralPanel } from '../components/ReferralPanel';
import { Empty, ErrorBanner, Loading, SeverityBadge, StatusBadge } from '../components/ui';
import {
  diseaseLabel,
  followUpOutcomeLabel,
  followUpTypeLabel,
  formatDateTime,
  measurementContext,
  measurementLabel,
  measurementValue,
  otherMeasurementSummary,
  triggerSummary,
} from '../core/format';
import { sortAlerts } from '../core/severity';
import { followUpTemplatesFor, nextAtFromDays } from '../core/followUpTemplates';

const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  lab_report: '检验报告',
  imaging_report: '影像报告',
  discharge_summary: '出院小结',
  outpatient_record: '门诊病历',
  prescription: '处方/用药清单',
  physical_exam: '体检报告',
  other: '其他报告',
};

const FOLLOW_UP_TYPES = [
  { value: 'phone', label: '电话' },
  { value: 'video', label: '视频' },
  { value: 'clinic', label: '门诊' },
  { value: 'home', label: '家庭' },
  { value: 'message', label: '消息' },
];

const OUTCOMES = [
  { value: 'completed', label: '已完成' },
  { value: 'declined', label: '患者拒绝' },
  { value: 'unable_to_contact', label: '无法联系' },
];

function toIso(value: string): string | undefined {
  return value ? new Date(value).toISOString() : undefined;
}

function WaistHeightTrend({
  heightCm,
  series,
}: {
  heightCm?: number;
  series: NonNullable<PatientDetail['bmiTrend']>['series'];
}) {
  const points = series.filter(
    (item) => item.waistCm !== undefined && item.waistCm > 0,
  );
  if (points.length < 2) {
    return (
      <p className="muted small">
        至少需要 2 次腰围记录才能生成腰围/腰高比趋势。
      </p>
    );
  }
  const width = 680;
  const height = 220;
  const left = 34;
  const right = 18;
  const top = 20;
  const bottom = 34;
  const waists = points.map((item) => item.waistCm as number);
  const ratios = points.map((item) =>
    heightCm ? (item.waistCm as number) / heightCm : 0,
  );
  const minWaist = Math.min(...waists) - 2;
  const maxWaist = Math.max(...waists) + 2;
  const minRatio = Math.min(...ratios) - 0.03;
  const maxRatio = Math.max(...ratios) + 0.03;
  const x = (index: number) =>
    left +
    (index / Math.max(1, points.length - 1)) *
      (width - left - right);
  const yWaist = (value: number) =>
    top +
    ((maxWaist - value) / Math.max(0.1, maxWaist - minWaist)) *
      (height - top - bottom);
  const yRatio = (value: number) =>
    top +
    ((maxRatio - value) / Math.max(0.01, maxRatio - minRatio)) *
      (height - top - bottom);
  return (
    <div style={{ marginTop: 8 }}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="患者腰围与腰高比趋势折线图"
        style={{ width: '100%', height: 'auto', display: 'block' }}
      >
        {[0, 1, 2, 3].map((line) => (
          <line
            key={line}
            x1={left}
            x2={width - right}
            y1={top + (line * (height - top - bottom)) / 3}
            y2={top + (line * (height - top - bottom)) / 3}
            stroke="#e2e8f0"
            strokeWidth="1"
          />
        ))}
        <polyline
          points={points
            .map(
              (item, index) =>
                `${x(index)},${yWaist(item.waistCm as number)}`,
            )
            .join(' ')}
          fill="none"
          stroke="#2563eb"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {heightCm ? (
          <polyline
            points={ratios
              .map((ratio, index) => `${x(index)},${yRatio(ratio)}`)
              .join(' ')}
            fill="none"
            stroke="#7c3aed"
            strokeWidth="2"
            strokeDasharray="6 4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
        {points.map((item, index) => (
          <g key={`${item.at}-${index}`}>
            <circle
              cx={x(index)}
              cy={yWaist(item.waistCm as number)}
              r="3.5"
              fill="#2563eb"
            />
            {heightCm ? (
              <circle
                cx={x(index)}
                cy={yRatio(ratios[index])}
                r="3"
                fill="#7c3aed"
              />
            ) : null}
          </g>
        ))}
        <text x={left} y={height - 10} fontSize="10" fill="#64748b">
          {points[0].at.slice(5, 10)}
        </text>
        <text
          x={width - right}
          y={height - 10}
          textAnchor="end"
          fontSize="10"
          fill="#64748b"
        >
          {points[points.length - 1].at.slice(5, 10)}
        </text>
      </svg>
      <div className="row-actions small">
        <span style={{ color: '#2563eb' }}>━ 腰围 cm</span>
        {heightCm ? (
          <span style={{ color: '#7c3aed' }}>┅ 腰高比</span>
        ) : null}
        <span className="muted">
          最新 {waists[waists.length - 1]} cm
          {heightCm
            ? ` · 腰高比 ${(waists[waists.length - 1] / heightCm).toFixed(3)}`
            : ''}
        </span>
      </div>
    </div>
  );
}

export function PatientDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { logout } = useAuth();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const fromLabReview = searchParams.get('from') === 'lab-reviews';
  const returnQ = searchParams.get('returnQ') ?? '';
  const returnGapId = searchParams.get('returnGapId') ?? '';
  const returnPage = searchParams.get('returnPage') ?? '1';
  const [continuousEntry, setContinuousEntry] = useState(true);
  const [labSavedMessage, setLabSavedMessage] = useState('');
  const documentsRef = useRef<HTMLDivElement | null>(null);
  const [patient, setPatient] = useState<PatientDetail | null>(null);
  const [handoverOpen, setHandoverOpen] = useState(false);
  const [handoverCandidates, setHandoverCandidates] = useState<
    HandoverCandidate[]
  >([]);
  const [handoverTo, setHandoverTo] = useState('');
  const [handoverReason, setHandoverReason] = useState('');
  const [handoverSummary, setHandoverSummary] = useState('');
  const [handoverSaving, setHandoverSaving] = useState(false);
  const [taskActionId, setTaskActionId] = useState('');
  const [remindingId, setRemindingId] = useState('');
  const [receipts, setReceipts] = useState<ReminderReceipt[]>([]);
  const [documentDownloading, setDocumentDownloading] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportFrom, setExportFrom] = useState(() => new Date(Date.now() - 89 * 86400000).toISOString().slice(0, 10));
  const [exportTo, setExportTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [documentVerifying, setDocumentVerifying] = useState('');
  const [labFormDoc, setLabFormDoc] = useState('');
  const [labCode, setLabCode] = useState('');
  const [labValue, setLabValue] = useState('');
  const [labUnit, setLabUnit] = useState('mmol/L');
  const [labRefRange, setLabRefRange] = useState('');
  const [labCollectedAt, setLabCollectedAt] = useState('');
  const [labSaving, setLabSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [templateId, setTemplateId] = useState('');
  const [type, setType] = useState('phone');
  const [outcome, setOutcome] = useState('completed');
  const [nextAt, setNextAt] = useState('');
  const [assessment, setAssessment] = useState('');
  const [planChanges, setPlanChanges] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [partnerOrgs, setPartnerOrgs] = useState<PartnerOrganizationOption[]>([]);
  const [partnerRequests, setPartnerRequests] = useState<PartnerServiceRequest[]>([]);
  const [partnerOrgId, setPartnerOrgId] = useState('');
  const [partnerScope, setPartnerScope] = useState('lifestyle,education');
  const [partnerNote, setPartnerNote] = useState('');
  const [partnerSaving, setPartnerSaving] = useState(false);
  const [partnerMessage, setPartnerMessage] = useState('');
  const [signingHandover, setSigningHandover] = useState(false);
  const [archivingHandover, setArchivingHandover] = useState(false);
  const [packagingHandover, setPackagingHandover] = useState(false);
  const [archivingPackage, setArchivingPackage] = useState(false);

  useEffect(() => {
    if (!patient || location.hash !== '#alerts-section') return;
    const timer = window.setTimeout(() => {
      document
        .getElementById('alerts-section')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [patient, location.hash]);

  useEffect(() => {
    if (!patient || location.hash !== '#documents-section') return;
    const timer = window.setTimeout(() => {
      documentsRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [patient, location.hash]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const [next, orgs, requests, receiptRows] = await Promise.all([
        api.get<PatientDetail>(`/clinician/patients/${id}`),
        api.get<PartnerOrganizationOption[]>('/clinician/partner-organizations'),
        api.get<PartnerServiceRequest[]>(
          `/clinician/patients/${id}/partner-requests`,
        ),
        api
          .get<ReminderReceipt[]>(
            `/clinician/patients/${id}/reminder-receipts`,
          )
          .catch(() => [] as ReminderReceipt[]),
      ]);
      setPatient(next);
      setPartnerOrgs(orgs);
      setPartnerRequests(requests);
      setReceipts(receiptRows);
      if (!partnerOrgId && orgs.length) setPartnerOrgId(orgs[0].id);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        logout();
        return;
      }
      setError(err instanceof Error ? err.message : '患者加载失败');
    } finally {
      setLoading(false);
    }
  }

  async function signTransferHandover() {
    if (!patient || signingHandover) return;
    setSigningHandover(true);
    try {
      await api.post(
        `/clinician/patients/${patient.id}/transfer-handover/sign`,
        {},
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '交接小结签名失败');
    } finally {
      setSigningHandover(false);
    }
  }

  async function archiveTransferHandover() {
    if (!patient || archivingHandover) return;
    setArchivingHandover(true);
    setError('');
    try {
      const archived = await api.post<{ id: string }>(
        `/clinician/patients/${patient.id}/transfer-handover/pdf`,
        {},
      );
      await downloadPatientDocument(archived.id, 'other');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '交接小结归档失败');
    } finally {
      setArchivingHandover(false);
    }
  }

  async function archiveHandoverPackage() {
    if (!patient || archivingPackage) return;
    setArchivingPackage(true);
    setError('');
    try {
      const archived = await api.post<{ id: string }>(
        `/clinician/patients/${patient.id}/transfer-handover/package/archive`,
        {},
      );
      await downloadPatientDocument(archived.id, 'other');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '资料包归档失败');
    } finally {
      setArchivingPackage(false);
    }
  }

  async function downloadHandoverPackage() {
    if (!patient || packagingHandover) return;
    setPackagingHandover(true);
    setError('');
    try {
      const blob = await downloadFile(
        `/clinician/patients/${patient.id}/transfer-handover/package`,
      );
      await saveOrShareBlob(blob, `handover-${patient.id.slice(0, 8)}.zip`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '交接资料包下载失败');
    } finally {
      setPackagingHandover(false);
    }
  }

  function printTransferHandover() {
    const handover = patient?.transferHandover;
    if (!handover?.summary) return;
    const printWindow = window.open('', '_blank', 'width=900,height=1200');
    if (!printWindow) {
      setError('浏览器阻止了打印窗口，请允许弹出窗口后重试。');
      return;
    }
    const escape = (value: unknown) =>
      String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;');
    const signed =
      handover.status === 'signed'
        ? `已签名 · ${escape(handover.signedByName ?? '医护')} · ${escape(
            handover.signedAt ? formatDateTime(handover.signedAt) : '',
          )}`
        : '草稿（未签名）';
    const rows = [
      ['患者', handover.summary.patientName ?? patient?.displayName ?? ''],
      [
        '疾病',
        (handover.summary.diseases ?? [])
          .map((item) => diseaseLabel(item))
          .join('、') || '未记录',
      ],
      ['原机构', handover.fromOrgName ?? '—'],
      ['新机构', handover.toOrgName ?? '—'],
      ['接收时间', handover.acceptedAt ? formatDateTime(handover.acceptedAt) : '—'],
      [
        '首次随访',
        `${followUpTypeLabel(handover.summary.followUpType ?? '')} · ${
          handover.summary.followUpOutcome
            ? followUpOutcomeLabel(handover.summary.followUpOutcome)
            : '未记录'
        }`,
      ],
      [
        '首访完成',
        handover.summary.followUpCompletedAt
          ? formatDateTime(handover.summary.followUpCompletedAt)
          : '—',
      ],
      ['评估', handover.summary.assessment ?? '未填写'],
      ['计划调整', handover.summary.planChanges ?? '未填写'],
      [
        '下次随访',
        handover.summary.nextAt ? formatDateTime(handover.summary.nextAt) : '未安排',
      ],
    ];
    printWindow.document.write(`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8" />
<title>转机构交接小结</title>
<style>
  @page { size: A4; margin: 18mm; }
  * { box-sizing: border-box; }
  body { margin: 0; color: #0f172a; font-family: "Microsoft YaHei", "PingFang SC", sans-serif; font-size: 12px; line-height: 1.6; }
  .brand { color: #0f766e; font-size: 12px; letter-spacing: 1px; }
  h1 { margin: 6px 0 2px; font-size: 22px; }
  .meta { color: #64748b; font-size: 11px; }
  .status { display: inline-block; margin-top: 14px; padding: 4px 10px; border: 1px solid #0f766e; color: #0f766e; border-radius: 4px; font-size: 11px; }
  table { width: 100%; border-collapse: collapse; margin-top: 18px; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 10px; vertical-align: top; text-align: left; }
  th { width: 22%; background: #f1f5f9; color: #334155; font-weight: 600; }
  .footer { margin-top: 24px; padding-top: 10px; border-top: 1px solid #cbd5e1; color: #64748b; font-size: 10px; }
  @media print { .status { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
</style></head><body>
  <div class="brand">顺心健康 · 慢病协同管理平台</div>
  <h1>转机构交接小结</h1>
  <div class="meta">生成时间：${escape(new Date().toLocaleString('zh-CN'))}</div>
  <div class="status">${signed}</div>
  <table>${rows
    .map(
      ([label, value]) =>
        `<tr><th>${escape(label)}</th><td>${escape(value)}</td></tr>`,
    )
    .join('')}</table>
  <div class="footer">
    本文件由顺心健康慢病协同管理平台生成；签名信息以系统记录为准。<br />
    患者：${escape(patient?.displayName ?? '')} · 患者编号：${escape(patient?.id ?? '')}
  </div>
  <script>window.onload = function () { window.focus(); window.print(); };</script>
</body></html>`);
    printWindow.document.close();
  }

  async function requestPartnerService() {
    if (!patient || partnerSaving) return;
    if (!partnerOrgId) {
      setPartnerMessage('请选择合作方机构');
      return;
    }
    const note = partnerNote.trim();
    if (note.length < 2) {
      setPartnerMessage('请填写服务申请说明');
      return;
    }
    setPartnerSaving(true);
    setPartnerMessage('');
    try {
      await api.post(`/clinician/patients/${patient.id}/partner-requests`, {
        partnerOrgId,
        scopes: partnerScope.split(','),
        note,
      });
      setPartnerNote('');
      setPartnerMessage('服务申请已提交，等待合作方接单。');
      await load();
    } catch (err) {
      setPartnerMessage(err instanceof Error ? err.message : '申请提交失败');
    } finally {
      setPartnerSaving(false);
    }
  }

  async function acknowledgePartnerRequest(requestId: string) {
    try {
      await api.post(
        `/clinician/patients/${patient?.id}/partner-requests/${requestId}/acknowledge`,
        {},
      );
      setPartnerMessage('已确认合作方接单，可开始协作。');
      await load();
    } catch (err) {
      setPartnerMessage(err instanceof Error ? err.message : '确认失败');
    }
  }

  async function cancelPartnerRequest(requestId: string) {
    const reason = window.prompt('撤回原因', '');
    if (!reason?.trim()) return;
    try {
      await api.post(
        `/clinician/patients/${patient?.id}/partner-requests/${requestId}/cancel`,
        { reason: reason.trim() },
      );
      setPartnerMessage('服务申请已撤回。');
      await load();
    } catch (err) {
      setPartnerMessage(err instanceof Error ? err.message : '撤回失败');
    }
  }

  async function completePartnerRequest(requestId: string) {
    if (!window.confirm('确认该合作方服务已完成？完成后服务分配将终止。')) return;
    try {
      await api.post(
        `/clinician/patients/${patient?.id}/partner-requests/${requestId}/complete`,
        {},
      );
      setPartnerMessage('合作方服务已标记完成。');
      await load();
    } catch (err) {
      setPartnerMessage(err instanceof Error ? err.message : '完成失败');
    }
  }

  function partnerRequestStatus(status: string): string {
    if (status === 'pending') return '待接单';
    if (status === 'accepted') return '已接单';
    if (status === 'acknowledged') return '已确认合作';
    if (status === 'rejected') return '已拒绝';
    if (status === 'cancelled') return '已撤回';
    if (status === 'completed') return '已完成';
    return status;
  }

  function applyFollowUpTemplate() {
    const template = followUpTemplatesFor(patient?.diseases ?? []).find(
      (item) => item.value === templateId,
    );
    if (!template) return;
    setAssessment(template.assessment);
    setPlanChanges(template.planChanges);
    setNextAt(nextAtFromDays(template.nextDays));
  }

  async function saveFollowUp() {
    if (!patient || saving) return;
    if (assessment.trim().length < 2) {
      setFormError('请填写随访评估（至少 2 个字）');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      await api.post(`/clinician/patients/${patient.id}/follow-ups`, {
        type,
        outcome,
        completedAt: new Date().toISOString(),
        nextAt: toIso(nextAt),
        assessment: assessment.trim(),
        planChanges: planChanges.trim() || undefined,
      });
      setAssessment('');
      setPlanChanges('');
      setNextAt('');
      setShowForm(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '随访保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function remindFollowUp(followUpId: string) {
    if (!patient) return;
    setRemindingId(followUpId);
    setError('');
    try {
      await api.post(
        `/clinician/patients/${patient.id}/follow-ups/${followUpId}/remind`,
        {},
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '提醒发送失败');
    } finally {
      setRemindingId('');
    }
  }

  async function openHandover() {
    if (!patient) return;
    setHandoverOpen(true);
    setHandoverReason('');
    setHandoverSummary('');
    setHandoverTo('');
    setError('');
    try {
      const candidates = await api.get<HandoverCandidate[]>(
        `/clinician/handovers/candidates?patientId=${encodeURIComponent(patient.id)}`,
      );
      setHandoverCandidates(candidates);
      if (candidates[0]) setHandoverTo(candidates[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : '可接收医护加载失败');
    }
  }

  async function submitHandover() {
    if (!patient || handoverSaving) return;
    if (!handoverTo) {
      setError('请选择接收医护');
      return;
    }
    if (handoverReason.trim().length < 5) {
      setError('请填写至少 5 个字的移交原因');
      return;
    }
    setHandoverSaving(true);
    setError('');
    try {
      await api.post(`/clinician/patients/${patient.id}/handovers`, {
        toUserId: handoverTo,
        reason: handoverReason.trim(),
        summary: handoverSummary.trim() || undefined,
      });
      setHandoverOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '移交提交失败');
    } finally {
      setHandoverSaving(false);
    }
  }

  async function actOnRetestTask(
    followUpId: string,
    action: 'complete' | 'postpone',
  ) {
    if (!patient) return;
    setTaskActionId(followUpId);
    setError('');
    try {
      await api.post(
        `/clinician/patients/${patient.id}/follow-ups/${followUpId}/action`,
        { action, days: 7 },
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '任务操作失败');
    } finally {
      setTaskActionId('');
    }
  }

  const alerts = patient ? sortAlerts(patient.alerts) : [];
  const followUps: FollowUp[] = patient?.followUps ?? [];

  function openLabForm(documentId: string, examDate?: string) {
    setLabFormDoc(documentId);
    setLabCode('');
    setLabValue('');
    setLabUnit('mmol/L');
    setLabRefRange('');
    setLabCollectedAt(examDate ?? new Date().toISOString().slice(0, 10));
    setError('');
  }

  function backToLabReviews() {
    const back = new URLSearchParams();
    if (returnQ) back.set('q', returnQ);
    if (returnGapId) back.set('gapId', returnGapId);
    if (returnPage && returnPage !== '1') back.set('page', returnPage);
    navigate(`/lab-reviews${back.toString() ? `?${back.toString()}` : ''}`, {
      state: { message: '检验指标已保存，列表已刷新。' },
    });
  }

  async function saveLabResult(documentId: string) {
    if (!patient || labSaving) return;
    if (!labCode.trim() || !labValue.trim() || !labUnit.trim() || !labCollectedAt) {
      setError('请填写检验项目、结果、单位和采样日期');
      return;
    }
    const value = Number(labValue);
    if (!Number.isFinite(value)) {
      setError('检验结果必须是数字');
      return;
    }
    setLabSaving(true);
    setError('');
    try {
      await api.post(
        `/clinician/patients/${patient.id}/documents/${documentId}/lab-results`,
        {
          code: labCode.trim(),
          valueNum: value,
          unit: labUnit.trim(),
          refRange: labRefRange.trim() || undefined,
          collectedAt: new Date(`${labCollectedAt}T00:00:00`).toISOString(),
        },
      );
      setLabFormDoc('');
      await load();
      if (fromLabReview) {
        if (continuousEntry) {
          setLabSavedMessage('已保存，可继续录入下一份；完成后点击“返回待录入检验”。');
        } else {
          backToLabReviews();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '检验指标保存失败');
    } finally {
      setLabSaving(false);
    }
  }

  async function verifyPatientDocument(documentId: string) {
    if (!patient) return;
    setDocumentVerifying(documentId);
    setError('');
    try {
      await api.post(
        `/clinician/patients/${patient.id}/documents/${documentId}/verify`,
        {},
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '报告核对失败');
    } finally {
      setDocumentVerifying('');
    }
  }

  async function exportPatientData() {
    if (!patient) return;
    setExporting(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (exportFrom) params.set('from', exportFrom);
      if (exportTo) params.set('to', exportTo);
      const blob = await downloadFile(
        `/clinician/patients/${patient.id}/export?${params.toString()}`,
      );
      await saveOrShareBlob(
        blob,
        `${patient.displayName}-慢病管理数据-${new Date().toISOString().slice(0, 10)}.xlsx`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '患者数据导出失败');
      setExportOpen(false);
    } finally {
      setExporting(false);
    }
  }

  async function downloadPatientDocument(documentId: string, type: string) {
    if (!patient) return;
    setDocumentDownloading(documentId);
    setError('');
    try {
      const blob = await downloadFile(
        `/clinician/patients/${patient.id}/documents/${documentId}/download`,
      );
      await saveOrShareBlob(
        blob,
        `${DOCUMENT_TYPE_LABELS[type] ?? '报告'}-${documentId.slice(0, 8)}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '报告下载失败');
    } finally {
      setDocumentDownloading('');
    }
  }

  function scrollToSection(id: string) {
    document
      .getElementById(id)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const otherRecords =
    patient?.measurements.filter((item) => item.type === 'other') ?? [];
  const recentMeasurements =
    patient?.measurements
      .filter((item) => item.type !== 'other')
      .slice(0, 12) ?? [];

  return (
    <Layout title="患者 360">
      <button type="button" className="button ghost back-button" onClick={() => navigate(-1)}>
        ← 返回患者列表
      </button>

      {fromLabReview ? (
        <div className="banner info" style={{ marginBottom: 10 }}>
          <div className="row-between" style={{ gap: 12, flexWrap: 'wrap' }}>
            <span>
              从“待录入检验”进入 · 连续录入模式
              {labSavedMessage ? ` · ${labSavedMessage}` : ''}
            </span>
            <div className="row-actions" style={{ gap: 10 }}>
              <label className="small" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <input
                  type="checkbox"
                  checked={!continuousEntry}
                  onChange={(event) => setContinuousEntry(!event.target.checked)}
                />
                保存后返回列表
              </label>
              <button type="button" className="button secondary small-button" onClick={backToLabReviews}>
                返回待录入检验
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {loading ? <Loading /> : null}
      {error ? <ErrorBanner message={error} /> : null}

      {patient ? (
        <>
        <div className="patient-action-bar">
          <div className="patient-action-summary">
            <strong>{patient.displayName}</strong>
            <span>
              {patient.alerts.filter((item) => item.status !== 'closed').length}{' '}
              条待处理预警
              {patient.bmiTrend?.latestBmi
                ? ` · BMI ${patient.bmiTrend.latestBmi}`
                : ''}
              {patient.primaryClinicianName
                ? ` · 责任医护 ${patient.primaryClinicianName}`
                : ' · 未设置责任医护'}
            </span>
          </div>
          <div className="patient-action-buttons">
            <button
              type="button"
              className="button secondary small-button"
              onClick={() => scrollToSection('followup-section')}
            >
              记录随访
            </button>
            <button
              type="button"
              className="button secondary small-button"
              onClick={() => scrollToSection('care-plan-section')}
            >
              管理计划
            </button>
            <button
              type="button"
              className="button secondary small-button"
              onClick={() => scrollToSection('referral-section')}
            >
              转诊
            </button>
            <button
              type="button"
              className="button secondary small-button"
              onClick={() => void openHandover()}
            >
              {patient.handoverPending ? '移交待接收' : '移交患者'}
            </button>
            <button
              type="button"
              className="button ghost small-button"
              onClick={() => scrollToSection('alerts-section')}
            >
              预警
            </button>
            <button
              type="button"
              className="button ghost small-button"
              onClick={() => setExportOpen(true)}
              disabled={exporting}
            >
              导出 Excel
            </button>
          </div>
        </div>
        {exportOpen ? (
          <section className="panel export-panel" aria-label="导出患者数据">
            <div className="row-between">
              <div>
                <h2>导出患者数据</h2>
                <p>仅导出平台产生的体征、管理计划、随访；HIS 导入数据不回传。</p>
              </div>
              <button
                type="button"
                className="button ghost small-button"
                onClick={() => setExportOpen(false)}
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
                  value={exportFrom}
                  onChange={(event) => setExportFrom(event.target.value)}
                />
              </label>
              <label className="field">
                <span>结束日期</span>
                <input
                  className="input"
                  type="date"
                  value={exportTo}
                  onChange={(event) => setExportTo(event.target.value)}
                />
              </label>
            </div>
            <button
              type="button"
              className="button primary"
              onClick={() => void exportPatientData()}
              disabled={exporting}
            >
              {exporting ? '生成中…' : '生成 Excel'}
            </button>
          </section>
        ) : null}
        <NextActionCard
          patient={patient}
          onOpenAlerts={() => scrollToSection('alerts-section')}
          onFollowUp={() => scrollToSection('followup-section')}
          onCarePlan={() => scrollToSection('care-plan-section')}
        />
        {handoverOpen ? (
          <section className="panel" aria-label="患者移交">
            <div className="row-between">
              <div>
                <h2>移交患者</h2>
                <p className="muted small">
                  接收医护确认后，责任医护将变更为对方；原医护保留病历查阅权限。
                </p>
              </div>
              <button
                type="button"
                className="button ghost small-button"
                onClick={() => setHandoverOpen(false)}
              >
                取消
              </button>
            </div>
            <div className="form-grid">
              <label className="field">
                <span>接收医护</span>
                <select
                  className="input"
                  value={handoverTo}
                  onChange={(event) => setHandoverTo(event.target.value)}
                >
                  {handoverCandidates.length === 0 ? (
                    <option value="">暂无可接收医护</option>
                  ) : null}
                  {handoverCandidates.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}（{item.role === 'specialist' ? '专科' : '全科'}）
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>移交原因</span>
                <input
                  className="input"
                  value={handoverReason}
                  onChange={(event) => setHandoverReason(event.target.value)}
                  placeholder="例如：岗位调整、休长假、分工调整"
                  maxLength={200}
                />
              </label>
              <label className="field">
                <span>交接说明</span>
                <textarea
                  className="input textarea"
                  rows={3}
                  value={handoverSummary}
                  onChange={(event) => setHandoverSummary(event.target.value)}
                  placeholder="待办事项、风险点、近期随访安排"
                  maxLength={1000}
                />
              </label>
            </div>
            <button
              type="button"
              className="button primary"
              disabled={handoverSaving || handoverCandidates.length === 0}
              onClick={() => void submitHandover()}
            >
              {handoverSaving ? '提交中…' : '提交移交'}
            </button>
          </section>
        ) : null}

        <CareGapPanel patientId={patient.id} />
        <KnowledgePanel patientId={patient.id} />
        <HealthTrendPanel patient={patient} />

        <div className="detail-grid">
          <section className="panel">
            <div className="row-between">
              <div>
                <h2>{patient.displayName}</h2>
                <p className="muted small">{patient.id}</p>
              </div>
              <span
                className={`status ${
                  patient.consents.some((c) => !c.revokedAt) ? 'status-closed' : 'status-open'
                }`}
              >
                {patient.consents.some((c) => !c.revokedAt) ? '已同意' : '未同意'}
              </span>
            </div>

            <h3>疾病</h3>
            <div className="chip-row">
              {patient.diseases.length ? (
                patient.diseases.map((disease) => (
                  <span className="chip" key={disease}>
                    {diseaseLabel(disease)}
                  </span>
                ))
              ) : (
                <span className="muted">—</span>
              )}
            </div>

            <h3>患者特点</h3>
            <div className="chip-row">
              {patient.baseline?.characteristics?.length ? (
                patient.baseline.characteristics.map((item) => (
                  <span className="chip" key={item}>
                    {item}
                  </span>
                ))
              ) : (
                <span className="muted">未记录</span>
              )}
            </div>

            <h3>管理分类</h3>
            <div className="chip-row">
              {patient.baseline?.managementCategories?.length ? (
                patient.baseline.managementCategories.map((item) => (
                  <span className="chip" key={item}>
                    {{ hypertension: '高血压', diabetes: '糖尿病', suboptimal_health: '亚健康状态', health_management: '健康管理' }[item] ?? item}
                  </span>
                ))
              ) : (
                <span className="muted">未记录</span>
              )}
            </div>

            <PatientTargetsPanel
              patientId={patient.id}
              initial={patient.targets}
            />

            <h3>基础档案</h3>
            <div className="baseline-grid">
              <div>
                <span>年龄 / 联系电话</span>
                <strong>
                  {patient.baseline?.age ?? '—'} 岁 /{' '}
                  {patient.baseline?.contactPhone ?? '未记录'}
                </strong>
              </div>
              <div>
                <span>现住址</span>
                <strong>{patient.baseline?.currentAddress ?? '未记录'}</strong>
              </div>
              <div>
                <span>身高 / 体重</span>
                <strong>
                  {patient.baseline?.heightCm ?? '—'} cm /{' '}
                  {patient.baseline?.weightKg ?? '—'} kg
                </strong>
              </div>
              <div>
                <span>BMI</span>
                <strong>
                  {patient.baseline?.bmi ?? '—'}
                  {patient.baseline?.bmiCategory
                    ? ` · ${patient.baseline.bmiCategory}`
                    : ''}
                </strong>
              </div>
              <div>
                <span>腰围 / 性别</span>
                <strong>
                  {patient.baseline?.waistCm ?? '—'} cm /{' '}
                  {patient.baseline?.sex === 'male'
                    ? '男'
                    : patient.baseline?.sex === 'female'
                      ? '女'
                      : '未记录'}
                </strong>
              </div>
              <div>
                <span>吸烟</span>
                <strong>
                  {{
                    never: '从不',
                    former: '已戒',
                    current: '目前吸烟',
                    unknown: '未记录',
                  }[patient.baseline?.smokingStatus ?? 'unknown'] ??
                    patient.baseline?.smokingStatus ??
                    '未记录'}
                </strong>
              </div>
              <div>
                <span>饮酒</span>
                <strong>
                  {{
                    none: '不饮',
                    occasional: '偶尔',
                    regular: '经常',
                    unknown: '未记录',
                  }[patient.baseline?.alcoholUse ?? 'unknown'] ??
                    patient.baseline?.alcoholUse ??
                    '未记录'}
                </strong>
              </div>
              <div>
                <span>过敏史</span>
                <strong>
                  {patient.baseline?.allergies.length
                    ? patient.baseline.allergies.join('、')
                    : '未记录'}
                </strong>
              </div>
              <div>
                <span>家族史</span>
                <strong>
                  {patient.baseline?.familyHistory.length
                    ? patient.baseline.familyHistory.join('、')
                    : '未记录'}
                </strong>
              </div>
            </div>
            {patient.baseline?.weightAdvice ? (
              <p className="baseline-advice">{patient.baseline.weightAdvice}</p>
            ) : null}

            <h3>体重与 BMI</h3>
            {patient.bmiTrend ? (
              <>
                <div className="baseline-grid">
                  <div>
                    <span>最新体重</span>
                    <strong>
                      {patient.bmiTrend.latestWeight ?? '—'} kg
                    </strong>
                  </div>
                  <div>
                    <span>最新 BMI</span>
                    <strong>
                      {patient.bmiTrend.latestBmi ?? '—'} ·{' '}
                      {patient.bmiTrend.bmiCategory}
                    </strong>
                  </div>
                  <div>
                    <span>目标 BMI</span>
                    <strong>{patient.bmiTrend.targetRange}</strong>
                  </div>
                  <div>
                    <span>最新腰围</span>
                    <strong>
                      {patient.bmiTrend.latestWaist ?? '—'} cm
                    </strong>
                  </div>
                  <div>
                    <span>腰围评估</span>
                    <strong>
                      {patient.bmiTrend.waistLabel ?? '待评估'}
                      {patient.bmiTrend.waistThreshold
                        ? ` · 阈值 ${patient.bmiTrend.waistThreshold} cm`
                        : ''}
                    </strong>
                  </div>
                  <div>
                    <span>腰高比</span>
                    <strong>
                      {patient.bmiTrend.waistHeightRatio ?? '—'} ·{' '}
                      {patient.bmiTrend.waistHeightLabel ?? '待评估'}
                    </strong>
                  </div>
                  <div>
                    <span>腰围测量质量</span>
                    <strong>
                      {patient.bmiTrend.waistQualityLabel ?? '待评估'}
                    </strong>
                  </div>
                  <div>
                    <span>记录次数</span>
                    <strong>{patient.bmiTrend.count}</strong>
                  </div>
                </div>
                {patient.bmiTrend.waistRetestSuggested ? (
                  <p className="baseline-advice">
                    最近一次腰围测量方法不完整，建议复测后再用于风险评估。
                  </p>
                ) : null}
                {patient.bmiTrend.series.length >= 2 ? (
                  <div
                    className="chart"
                    aria-label="患者体重与 BMI 趋势柱状图"
                    style={{ marginTop: 12 }}
                  >
                    {patient.bmiTrend.series.slice(-14).map((point, index) => {
                      const weight = point.weightKg;
                      const maxWeight = Math.max(
                        ...patient.bmiTrend!.series.map((item) => item.weightKg),
                        1,
                      );
                      return (
                        <div
                          className="bar-wrap"
                          key={`${point.at}-${index}`}
                          title={`${point.at.slice(0, 10)} · ${weight} kg · BMI ${point.bmi ?? '—'}`}
                        >
                          <div
                            className="bar"
                            style={{
                              height: `${Math.max(8, Math.min(100, (weight / maxWeight) * 100))}%`,
                            }}
                          />
                          <span className="bar-label">
                            {point.at.slice(5, 10)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="muted small">
                    至少需要 2 次体重记录才能生成趋势。
                  </p>
                )}
                <h4 style={{ marginBottom: 4 }}>腰围与腰高比</h4>
                <WaistHeightTrend
                  heightCm={patient.bmiTrend.heightCm}
                  series={patient.bmiTrend.series}
                />
                {patient.bmiTrend.waistHeightAdvice ? (
                  <p className="baseline-advice">
                    {patient.bmiTrend.waistHeightAdvice}
                  </p>
                ) : null}
              </>
            ) : (
              <p className="muted small">无体重数据权限或尚未记录体重。</p>
            )}

            <h3>健康生活方式</h3>
            {patient.lifestyle ? (
              <div className="baseline-grid">
                <div>
                  <span>饮食</span>
                  <strong>
                    盐：
                    {{
                      low: '清淡',
                      medium: '一般',
                      high: '偏咸',
                      unknown: '未记录',
                    }[String(patient.lifestyle.data.diet?.saltLevel ?? 'unknown')] ??
                      '未记录'}
                    ；蔬果 {String(
                      patient.lifestyle.data.diet?.vegetablesServings ?? '—',
                    )}{' '}
                    份/天
                  </strong>
                </div>
                <div>
                  <span>运动</span>
                  <strong>
                    {String(
                      patient.lifestyle.data.activity?.daysPerWeek ?? '—',
                    )}{' '}
                    天/周 ·{' '}
                    {String(
                      patient.lifestyle.data.activity?.minutesPerDay ?? '—',
                    )}{' '}
                    分钟/次
                  </strong>
                </div>
                <div>
                  <span>睡眠 / 压力</span>
                  <strong>
                    {String(patient.lifestyle.data.sleep?.hours ?? '—')} 小时 ·{' '}
                    {String(patient.lifestyle.data.stress?.score ?? '—')}/10
                  </strong>
                </div>
                <div>
                  <span>目标</span>
                  <strong>
                    {patient.lifestyle.data.goals?.length
                      ? patient.lifestyle.data.goals.join('、')
                      : '未设置'}
                  </strong>
                </div>
              </div>
            ) : (
              <p className="muted small">患者尚未提交健康生活方式打卡。</p>
            )}
            {patient.lifestyle ? (
              <p className="muted tiny">
                打卡时间：{formatDateTime(patient.lifestyle.recordedAt)}；仅用于健康管理，不替代诊疗。
              </p>
            ) : null}

            <h3>合作方健康服务</h3>
            <p className="muted small">
              将非医疗的生活方式、教育和随访服务申请发给合作方；合作方接单后分配健康管理师。
            </p>
            {partnerOrgs.length === 0 ? (
              <p className="muted small">当前没有可用的合作方机构。</p>
            ) : (
              <div className="form-grid">
                <label className="field">
                  <span>合作方机构</span>
                  <select
                    className="input"
                    value={partnerOrgId}
                    onChange={(event) => setPartnerOrgId(event.target.value)}
                  >
                    {partnerOrgs.map((org) => (
                      <option key={org.id} value={org.id}>
                        {org.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>服务范围</span>
                  <select
                    className="input"
                    value={partnerScope}
                    onChange={(event) => setPartnerScope(event.target.value)}
                  >
                    <option value="lifestyle,education">生活方式 + 教育</option>
                    <option value="lifestyle,education,follow_up">
                      生活方式 + 教育 + 随访
                    </option>
                  </select>
                </label>
                <label className="field" style={{ gridColumn: '1 / -1' }}>
                  <span>申请说明</span>
                  <textarea
                    className="input"
                    rows={2}
                    value={partnerNote}
                    onChange={(event) => setPartnerNote(event.target.value)}
                    placeholder="说明希望合作方协助的服务内容，不写诊断结论。"
                  />
                </label>
                <div style={{ gridColumn: '1 / -1' }}>
                  <button
                    type="button"
                    className="button primary"
                    disabled={partnerSaving}
                    onClick={requestPartnerService}
                  >
                    {partnerSaving ? '提交中…' : '提交合作方服务申请'}
                  </button>
                </div>
              </div>
            )}
            {partnerMessage ? (
              <p className="muted small">{partnerMessage}</p>
            ) : null}
            {partnerRequests.length > 0 ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>时间</th>
                      <th>机构</th>
                      <th>范围</th>
                      <th>状态</th>
                      <th>健康管理师</th>
                      <th>说明</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {partnerRequests.map((request) => (
                      <tr key={request.id}>
                        <td>{formatDateTime(request.createdAt)}</td>
                        <td>{request.partnerOrgName ?? request.partnerOrgId}</td>
                        <td>{request.scopes.join(' / ')}</td>
                        <td>{partnerRequestStatus(request.status)}</td>
                        <td>{request.assignedMemberName ?? '—'}</td>
                        <td>{request.note}</td>
                        <td>
                          {request.status === 'pending' ||
                          request.status === 'accepted' ||
                          request.status === 'acknowledged' ? (
                            <button
                              type="button"
                              className="button ghost"
                              onClick={() => cancelPartnerRequest(request.id)}
                            >
                              撤回
                            </button>
                          ) : null}
                          {request.status === 'accepted' ? (
                            <button
                              type="button"
                              className="button secondary"
                              onClick={() => acknowledgePartnerRequest(request.id)}
                            >
                              确认合作
                            </button>
                          ) : null}
                          {request.status === 'accepted' ||
                          request.status === 'acknowledged' ? (
                            <button
                              type="button"
                              className="button secondary"
                              onClick={() => completePartnerRequest(request.id)}
                            >
                              完成
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            {otherRecords.length ? (
              <>
                <h3>其他健康记录</h3>
                <div className="followup-list">
                  {otherRecords.slice(0, 5).map((record) => (
                    <article className="followup-item" key={record.id}>
                      <div className="row-between">
                        <strong>{formatDateTime(record.measuredAt)}</strong>
                        <span className="muted small">
                          患者自报 · {record.source}
                        </span>
                      </div>
                      <p style={{ margin: '5px 0 0' }}>
                        {otherMeasurementSummary(record.values)}
                      </p>
                    </article>
                  ))}
                </div>
              </>
            ) : null}

            <h3>最近测量</h3>
            {recentMeasurements.length === 0 ? (
              <Empty>暂无其他测量记录。</Empty>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>时间</th>
                      <th>类型</th>
                      <th>值</th>
                      <th>测量条件</th>
                      <th>来源</th>
                      <th>评估</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentMeasurements.map((measurement) => (
                      <tr key={measurement.id}>
                        <td>{formatDateTime(measurement.measuredAt)}</td>
                        <td>{measurementLabel(measurement.type)}</td>
                        <td>{measurementValue(measurement.type, measurement.values)}</td>
                        <td className="muted small">
                          {measurementContext(measurement.type, measurement.context)}
                        </td>
                        <td>{measurement.source}</td>
                        <td>
                          {measurement.evaluation?.severity ? (
                            <SeverityBadge severity={measurement.evaluation.severity} />
                          ) : (
                            measurement.evaluation?.status ?? '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div id="documents-section" ref={documentsRef}>
            <h3>健康报告</h3>
            {(patient.documents ?? []).length === 0 ? (
              <Empty>患者尚未上传报告。</Empty>
            ) : (
              <div className="followup-list">
                {(patient.documents ?? []).map((doc) => (
                  <article className="followup-item" key={doc.id}>
                    <div className="row-between">
                      <strong>{DOCUMENT_TYPE_LABELS[doc.type] ?? '报告'}</strong>
                      <span className="muted small">
                        {doc.verifiedBy ? '已核对 · ' : '待核对 · '}
                        {doc.metadata?.examDate
                          ? new Date(doc.metadata.examDate).toLocaleDateString('zh-CN')
                          : '日期未填'}
                      </span>
                    </div>
                    <p className="muted small" style={{ margin: '4px 0' }}>
                      {doc.metadata?.institution ?? '机构未填'}
                      {doc.metadata?.department ? ` · ${doc.metadata.department}` : ''}
                      {doc.metadata?.pageCount ? ` · ${doc.metadata.pageCount} 页` : ''}
                    </p>
                    {doc.metadata?.metadataIncomplete ? (
                      <p className="small" style={{ color: '#b45309', margin: '0 0 4px' }}>
                        信息不完整，建议向患者补录日期/机构。
                      </p>
                    ) : null}
                    <div className="row" style={{ gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={documentDownloading === doc.id}
                        onClick={() => void downloadPatientDocument(doc.id, doc.type)}
                      >
                        {documentDownloading === doc.id ? '下载中…' : '查看/下载'}
                      </button>
                      {!doc.verifiedBy ? (
                        <button
                          type="button"
                          className="btn"
                          disabled={documentVerifying === doc.id}
                          onClick={() => void verifyPatientDocument(doc.id)}
                        >
                          {documentVerifying === doc.id ? '核对中…' : '标记已核对'}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() =>
                          openLabForm(doc.id, doc.metadata?.examDate)
                        }
                      >
                        录入检验指标
                      </button>
                    </div>

                    {(patient.labResults ?? [])
                      .filter((lab) => lab.documentId === doc.id)
                      .map((lab) => (
                        <p
                          key={lab.id}
                          className="small"
                          style={{ margin: '6px 0 0' }}
                        >
                          检验：{lab.code} {lab.valueNum} {lab.unit}
                          {lab.refRange ? `（参考 ${lab.refRange}）` : ''}
                        </p>
                      ))}

                    {labFormDoc === doc.id ? (
                      <div
                        className="card"
                        style={{
                          boxShadow: 'none',
                          border: '1px solid #e2e8f0',
                          marginTop: 8,
                        }}
                      >
                        <div className="row-between">
                          <strong className="small">录入检验指标</strong>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={() => setLabFormDoc('')}
                          >
                            取消
                          </button>
                        </div>
                        <div className="input-row" style={{ marginTop: 8 }}>
                          <label className="field" style={{ flex: 1 }}>
                            <span>项目</span>
                            <input
                              className="input"
                              placeholder="如 HbA1c"
                              value={labCode}
                              onChange={(event) => setLabCode(event.target.value)}
                            />
                          </label>
                          <label className="field" style={{ flex: 1 }}>
                            <span>结果</span>
                            <input
                              className="input"
                              inputMode="decimal"
                              value={labValue}
                              onChange={(event) => setLabValue(event.target.value)}
                            />
                          </label>
                          <label className="field" style={{ flex: 1 }}>
                            <span>单位</span>
                            <input
                              className="input"
                              value={labUnit}
                              onChange={(event) => setLabUnit(event.target.value)}
                            />
                          </label>
                        </div>
                        <div className="input-row" style={{ marginTop: 8 }}>
                          <label className="field" style={{ flex: 1 }}>
                            <span>参考范围（可选）</span>
                            <input
                              className="input"
                              value={labRefRange}
                              onChange={(event) => setLabRefRange(event.target.value)}
                            />
                          </label>
                          <label className="field" style={{ flex: 1 }}>
                            <span>采样日期</span>
                            <input
                              className="input"
                              type="date"
                              value={labCollectedAt}
                              onChange={(event) => setLabCollectedAt(event.target.value)}
                            />
                          </label>
                        </div>
                        <button
                          type="button"
                          className="btn"
                          disabled={labSaving}
                          onClick={() => void saveLabResult(doc.id)}
                          style={{ marginTop: 8 }}
                        >
                          {labSaving ? '保存中…' : '保存检验指标'}
                        </button>
                      </div>
                    ) : null}
                  </article>
                ))}
              </div>
            )}
            </div>

            <h3>检验指标</h3>
            {(patient.labResults ?? []).length === 0 ? (
              <Empty>暂无结构化检验指标。</Empty>
            ) : (
              <ul className="small">
                {(patient.labResults ?? []).map((lab) => (
                  <li key={lab.id}>
                    {new Date(lab.collectedAt).toLocaleDateString('zh-CN')} ·{' '}
                    {lab.code} {lab.valueNum} {lab.unit}
                    {lab.refRange ? `（参考 ${lab.refRange}）` : ''}
                  </li>
                ))}
              </ul>
            )}

            <h3>用药清单</h3>
            {(patient.medications ?? []).length === 0 ? (
              <Empty>暂无用药记录。</Empty>
            ) : (
              <div className="followup-list">
                {patient.medications.map((medication) => (
                  <article className="followup-item" key={medication.id}>
                    <div className="row-between">
                      <strong>{medication.name}</strong>
                      <span
                        className={`status ${
                          medication.status === 'active' ? 'status-closed' : 'status-open'
                        }`}
                      >
                        {medication.status === 'active' ? '在用' : '已停用'}
                      </span>
                    </div>
                    <p className="muted small">
                      {medication.dose ?? '—'}
                      {medication.doseUnit ? ` ${medication.doseUnit}` : ''}
                      {medication.frequency ? ` · ${medication.frequency}` : ''}
                      {medication.route ? ` · ${medication.route}` : ''}
                    </p>
                    {medication.allergyWarning ? (
                      <p className="med-warning">{medication.allergyWarning}</p>
                    ) : null}
                  </article>
                ))}
              </div>
            )}

            <div
              className="row-between section-heading"
              id="followup-section"
            >
              <h3>随访记录</h3>
              <button
                type="button"
                className="button secondary small-button"
                onClick={() => {
                  setShowForm((value) => !value);
                  setFormError('');
                }}
              >
                {showForm ? '收起' : '新增随访'}
              </button>
            </div>

            {showForm ? (
              <div className="followup-form">
                {formError ? <ErrorBanner message={formError} /> : null}
                <div className="followup-template-bar">
                  <label className="field" style={{ margin: 0 }}>
                    <span>随访模板</span>
                    <select
                      className="input"
                      value={templateId}
                      onChange={(event) => setTemplateId(event.target.value)}
                    >
                      <option value="">选择病种模板…</option>
                      {followUpTemplatesFor(patient.diseases).map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="button secondary small-button"
                    disabled={!templateId}
                    onClick={applyFollowUpTemplate}
                  >
                    套用模板
                  </button>
                  <span className="muted tiny">模板只辅助记录，需医护核对后保存。</span>
                </div>
                <div className="form-grid">
                  <label className="field">
                    <span>随访方式</span>
                    <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
                      {FOLLOW_UP_TYPES.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>结果</span>
                    <select
                      className="input"
                      value={outcome}
                      onChange={(e) => setOutcome(e.target.value)}
                    >
                      {OUTCOMES.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="field">
                  <span>评估（必填）</span>
                  <textarea
                    className="input textarea"
                    rows={3}
                    value={assessment}
                    onChange={(e) => setAssessment(e.target.value)}
                    placeholder="症状、复测值、依从性、障碍。"
                  />
                </label>
                <label className="field">
                  <span>计划调整</span>
                  <textarea
                    className="input textarea"
                    rows={2}
                    value={planChanges}
                    onChange={(e) => setPlanChanges(e.target.value)}
                    placeholder="例如：维持原方案，1 周后复测。"
                  />
                </label>
                <label className="field">
                  <span>下次随访（可选）</span>
                  <input
                    className="input"
                    type="datetime-local"
                    value={nextAt}
                    onChange={(e) => setNextAt(e.target.value)}
                  />
                </label>
                <button className="button primary" type="button" onClick={saveFollowUp} disabled={saving}>
                  {saving ? '保存中…' : '保存随访'}
                </button>
              </div>
            ) : null}

            {receipts.length > 0 ? (
              <div className="reminder-receipts">
                <strong className="small">患者提醒回执</strong>
                {receipts.slice(0, 3).map((receipt) => (
                  <div className="reminder-receipt" key={receipt.id}>
                    <span>{receipt.title}</span>
                    <span
                      className={
                        receipt.readAt
                          ? 'badge success'
                          : 'badge warning'
                      }
                    >
                      {receipt.readAt ? '已读' : '未读'}
                    </span>
                    <small className="muted tiny">
                      {formatDateTime(receipt.createdAt)}
                    </small>
                  </div>
                ))}
              </div>
            ) : null}

            {followUps.length === 0 ? (
              <Empty>还没有随访记录。</Empty>
            ) : (
              <div className="followup-list">
                {followUps.map((item) => (
                  <article className="followup-item" key={item.id}>
                    <div className="row-between">
                      <strong>
                        {followUpTypeLabel(item.type)} · {followUpOutcomeLabel(item.outcome)}
                      </strong>
                      <span className="muted tiny">{formatDateTime(item.completedAt ?? item.createdAt)}</span>
                    </div>
                    {item.assessment ? <p>{item.assessment}</p> : null}
                    {item.patientResponse ? (
                      <p className="muted small">
                        患者反馈：
                        {item.patientResponse.response === 'acknowledged'
                          ? '我已知晓'
                          : item.patientResponse.response === 'reschedule'
                            ? '需要改约'
                            : '暂不方便'}
                        {item.patientResponse.note
                          ? `（${item.patientResponse.note}）`
                          : ''}
                        {' · '}
                        {formatDateTime(item.patientResponse.respondedAt)}
                      </p>
                    ) : null}
                    {item.planChanges ? (
                      <p className="muted small">计划：{item.planChanges}</p>
                    ) : null}
                    {item.nextAt ? (
                      <p className="muted tiny">下次随访：{formatDateTime(item.nextAt)}</p>
                    ) : null}
                    {!item.completedAt && (item.reminderCount ?? 0) > 0 ? (
                      <p className="muted tiny">
                        患者已收到 {item.reminderCount} 次随访提醒
                        {item.lastRemindedAt
                          ? ` · 最近 ${formatDateTime(item.lastRemindedAt)}`
                          : ''}
                      </p>
                    ) : null}
                    {!item.completedAt &&
                    (item.meta?.taskType === 'plan_follow_up' ||
                      item.meta?.taskType === 'subsequent_follow_up' ||
                      String(item.assessment ?? '').startsWith(
                        '管理计划随访：',
                      ) ||
                      String(item.assessment ?? '').startsWith(
                        '后续随访：',
                      )) ? (
                      <div className="row-actions" style={{ marginTop: 6 }}>
                        <button
                          type="button"
                          className="button ghost small-button"
                          disabled={remindingId === item.id}
                          onClick={() => void remindFollowUp(item.id)}
                        >
                          {remindingId === item.id ? '发送中…' : '提醒患者'}
                        </button>
                      </div>
                    ) : null}
                    {(item.meta?.taskType === 'waist_retest' ||
                      String(item.assessment ?? '').startsWith(
                        '腰围复测',
                      )) &&
                    !item.completedAt ? (
                      <div className="row-actions" style={{ marginTop: 6 }}>
                        <button
                          type="button"
                          className="button secondary small-button"
                          disabled={taskActionId === item.id}
                          onClick={() =>
                            void actOnRetestTask(item.id, 'complete')
                          }
                        >
                          关闭任务
                        </button>
                        <button
                          type="button"
                          className="button ghost small-button"
                          disabled={taskActionId === item.id}
                          onClick={() =>
                            void actOnRetestTask(item.id, 'postpone')
                          }
                        >
                          延期 7 天
                        </button>
                      </div>
                    ) : null}
                  </article>
                ))}
              </div>
            )}
          </section>

          <aside className="stack">
            <NutritionPanel patientId={patient.id} />
            <div id="care-plan-section">
              <CarePlanPanel patientId={patient.id} />
            </div>
            <div id="referral-section">
              <ReferralPanel patientId={patient.id} />
            </div>
            <PartnerServicePanel patientId={patient.id} />
            <section className="panel">
              <h2>转机构时间线</h2>
              {(patient.transferTimeline ?? []).length === 0 ? (
                <p className="muted">暂无转机构记录。</p>
              ) : (
                <div className="event-timeline" style={{ marginTop: 0, borderTop: 0, paddingTop: 0 }}>
                  {(patient.transferTimeline ?? []).map((event) => (
                    <div className="event-item" key={event.id}>
                      <strong>{event.title}</strong>
                      {event.detail ? (
                        <span className="muted small">{event.detail}</span>
                      ) : null}
                      <span className="muted tiny">{formatDateTime(event.at)}</span>
                    </div>
                  ))}
                </div>
              )}
              {(patient.transferDocuments ?? []).length ? (
                <div className="event-timeline">
                  <h3>转诊材料</h3>
                  {(patient.transferDocuments ?? []).map((doc) => (
                    <div className="event-item" key={doc.id}>
                      <strong>{DOCUMENT_TYPE_LABELS[doc.type] ?? doc.type}</strong>
                      <span className="muted tiny">
                        上传 {formatDateTime(doc.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </section>
            {patient.transferHandover ? (
              <section className="panel">
                <h2>转机构交接小结</h2>
                {patient.transferHandover.status === 'pending_first_followup' ? (
                  <p className="muted">完成首次随访后生成交接小结。</p>
                ) : (
                  <div className="stack-sm">
                    <div className="muted small">
                      {patient.transferHandover.fromOrgName ?? '原机构'} →{' '}
                      {patient.transferHandover.toOrgName ?? '新机构'}
                      {patient.transferHandover.acceptedAt
                        ? ` · 接收 ${formatDateTime(patient.transferHandover.acceptedAt)}`
                        : ''}
                    </div>
                    <div className="event-item">
                      <strong>
                        {followUpTypeLabel(
                          patient.transferHandover.summary?.followUpType ?? '',
                        )}
                        {patient.transferHandover.summary?.followUpOutcome
                          ? ` · ${followUpOutcomeLabel(
                              patient.transferHandover.summary.followUpOutcome,
                            )}`
                          : ''}
                      </strong>
                      <span className="muted tiny">
                        {patient.transferHandover.summary?.followUpCompletedAt
                          ? formatDateTime(
                              patient.transferHandover.summary.followUpCompletedAt,
                            )
                          : ''}
                      </span>
                    </div>
                    <div>
                      <span className="muted tiny">评估</span>
                      <p className="small">
                        {patient.transferHandover.summary?.assessment ?? '未填写'}
                      </p>
                    </div>
                    <div>
                      <span className="muted tiny">计划调整</span>
                      <p className="small">
                        {patient.transferHandover.summary?.planChanges ?? '未填写'}
                      </p>
                    </div>
                    <div>
                      <span className="muted tiny">下次随访</span>
                      <p className="small">
                        {patient.transferHandover.summary?.nextAt
                          ? formatDateTime(patient.transferHandover.summary.nextAt)
                          : '未安排'}
                      </p>
                    </div>
                    {patient.transferHandover.status === 'signed' ? (
                      <>
                        <p className="muted tiny">
                          已签名 · {patient.transferHandover.signedByName ?? '医护'} ·{' '}
                          {patient.transferHandover.signedAt
                            ? formatDateTime(patient.transferHandover.signedAt)
                            : ''}
                        </p>
                        <p className="muted tiny">
                          {patient.transferHandover.acknowledgedAt
                            ? `患者已确认 · ${formatDateTime(patient.transferHandover.acknowledgedAt)}`
                            : '待患者确认'}
                        </p>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="button primary"
                        disabled={signingHandover}
                        onClick={() => void signTransferHandover()}
                      >
                        {signingHandover ? '签名中…' : '确认并签名交接小结'}
                      </button>
                    )}
                    <div className="row-actions">
                      <button
                        type="button"
                        className="button secondary"
                        onClick={printTransferHandover}
                      >
                        打印 / 导出 PDF
                      </button>
                      {patient.transferHandover.status === 'signed' ? (
                        <>
                          <button
                            type="button"
                            className="button primary"
                            disabled={archivingHandover}
                            onClick={() => void archiveTransferHandover()}
                          >
                            {archivingHandover
                              ? '归档中…'
                              : patient.transferHandover.archivedDocumentId
                                ? '下载归档 PDF'
                                : '归档 PDF 并下载'}
                          </button>
                          <button
                            type="button"
                            className="button secondary"
                            disabled={packagingHandover}
                            onClick={() => void downloadHandoverPackage()}
                          >
                            {packagingHandover ? '打包中…' : '下载交接资料包'}
                          </button>
                          <button
                            type="button"
                            className="button secondary"
                            disabled={archivingPackage}
                            onClick={() => void archiveHandoverPackage()}
                          >
                            {archivingPackage
                              ? '归档中…'
                              : patient.transferHandover.archivedPackageDocumentId
                                ? '下载归档资料包'
                                : '归档资料包'}
                          </button>
                        </>
                      ) : null}
                    </div>
                    {patient.transferHandover.archivedPackageSha256 ? (
                      <p className="muted tiny" style={{ wordBreak: 'break-all' }}>
                        资料包 SHA256：{patient.transferHandover.archivedPackageSha256}
                      </p>
                    ) : null}
                  </div>
                )}
              </section>
            ) : null}
            <section className="panel" id="alerts-section">
              <h2>预警</h2>
              {alerts.length === 0 ? (
                <Empty>暂无预警。</Empty>
              ) : (
                <div className="mini-alert-list">
                  {alerts.map((alert) => (
                    <Link to={`/alerts/${alert.id}`} key={alert.id} className="mini-alert">
                      <div className="row-between">
                        <SeverityBadge severity={alert.severity} />
                        <StatusBadge status={alert.status} />
                      </div>
                      <span className="muted small">{triggerSummary(alert.trigger)}</span>
                      <span className="muted tiny">{formatDateTime(alert.createdAt)}</span>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            <section className="panel">
              <h2>知情同意</h2>
              {patient.consents.length === 0 ? (
                <p className="muted">未记录同意。</p>
              ) : (
                patient.consents.map((consent) => (
                  <div key={`${consent.purpose}-${consent.grantedAt}`} className="consent-line">
                    <strong>{consent.purpose}</strong> · {consent.version}
                    <div className="muted tiny">
                      {formatDateTime(consent.grantedAt)}
                      {consent.revokedAt ? ` · 撤回 ${formatDateTime(consent.revokedAt)}` : ''}
                    </div>
                  </div>
                ))
              )}
            </section>
          </aside>
        </div>
        </>
      ) : null}
    </Layout>
  );
}
