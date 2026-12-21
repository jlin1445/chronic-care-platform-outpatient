import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError, downloadFile } from '../api/client';
import type {
  CareOrganizationOption,
  Consent,
  Medication,
  PatientBaseline,
  PatientProfile,
} from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { AppFrame } from '../components/AppFrame';
import { AppUpdateCard } from '../components/AppUpdateCard';
import { CareTeamCard } from '../components/CareTeamCard';
import { WaistGuide } from '../components/WaistGuide';
import { ErrorBanner, Loading, Modal } from '../components/ui';
import { TransferRequestCard } from '../components/TransferRequestCard';
import { formatDateTime } from '../core/format';
import { saveOrShareBlob } from '../core/fileDelivery';
import { localStorageQueue } from '../core/offlineQueue';
import { useInstallPrompt } from '../pwa';
import {
  applyPatientTextSize,
  loadPatientPreferences,
  savePatientPreferences,
  type ReminderWindow,
} from '../core/patientPreferences';

const CARE_SCOPE_OPTIONS = [
  ['vitals', '体征'],
  ['medications', '用药'],
  ['labs', '检验'],
  ['documents', '文书'],
  ['alerts', '预警'],
  ['followups', '随访'],
  ['referrals', '转诊'],
] as const;

interface MedicationPreset {
  name: string;
  dose: string;
  unit: string;
  frequency: string;
}

const MEDICATION_PRESET_GROUPS: Array<{
  label: string;
  options: MedicationPreset[];
}> = [
  {
    label: '糖尿病',
    options: [
      { name: '二甲双胍片', dose: '500', unit: 'mg', frequency: '每日 2 次' },
      { name: '二甲双胍缓释片', dose: '500', unit: 'mg', frequency: '每日 1 次' },
      { name: '格列美脲', dose: '2', unit: 'mg', frequency: '每日 1 次' },
      { name: '阿卡波糖', dose: '50', unit: 'mg', frequency: '每日 3 次' },
      { name: '西格列汀', dose: '100', unit: 'mg', frequency: '每日 1 次' },
      { name: '达格列净', dose: '10', unit: 'mg', frequency: '每日 1 次' },
      { name: '恩格列净', dose: '10', unit: 'mg', frequency: '每日 1 次' },
      { name: '甘精胰岛素', dose: '10', unit: 'U', frequency: '每晚 1 次' },
    ],
  },
  {
    label: '高血压',
    options: [
      { name: '氨氯地平', dose: '5', unit: 'mg', frequency: '每日 1 次' },
      { name: '硝苯地平控释片', dose: '30', unit: 'mg', frequency: '每日 1 次' },
      { name: '缬沙坦', dose: '80', unit: 'mg', frequency: '每日 1 次' },
      { name: '氯沙坦', dose: '50', unit: 'mg', frequency: '每日 1 次' },
      { name: '厄贝沙坦', dose: '150', unit: 'mg', frequency: '每日 1 次' },
      { name: '培哚普利', dose: '4', unit: 'mg', frequency: '每日 1 次' },
      { name: '美托洛尔缓释片', dose: '47.5', unit: 'mg', frequency: '每日 1 次' },
      { name: '比索洛尔', dose: '5', unit: 'mg', frequency: '每日 1 次' },
      { name: '氢氯噻嗪', dose: '25', unit: 'mg', frequency: '每日 1 次' },
    ],
  },
  {
    label: '高脂血症',
    options: [
      { name: '阿托伐他汀', dose: '20', unit: 'mg', frequency: '每晚 1 次' },
      { name: '瑞舒伐他汀', dose: '10', unit: 'mg', frequency: '每晚 1 次' },
      { name: '辛伐他汀', dose: '20', unit: 'mg', frequency: '每晚 1 次' },
      { name: '普伐他汀', dose: '20', unit: 'mg', frequency: '每晚 1 次' },
      { name: '匹伐他汀', dose: '2', unit: 'mg', frequency: '每晚 1 次' },
      { name: '依折麦布', dose: '10', unit: 'mg', frequency: '每日 1 次' },
      { name: '非诺贝特', dose: '200', unit: 'mg', frequency: '每日 1 次' },
      { name: '依洛尤单抗', dose: '140', unit: 'mg', frequency: '每 2 周 1 次' },
    ],
  },
];

const MEDICATION_DOSE_NOTE =
  '以下为常见示例剂量，仅用于录入快捷选择，不构成处方；请按医生开具的药品、剂量和频次填写。';

const CHARACTERISTIC_OPTIONS = [
  '脑卒中',
  '冠心病',
  '心衰',
  '孕产妇',
  '残疾人',
  '吸烟',
  '饮酒',
  '运动量过少',
  '心理压力',
  '饮食过咸',
  '饮食辛辣',
  '尿蛋白',
  '动脉粥样硬化',
  '眼部疾病',
  '肾脏疾患',
  '服药不规律',
  '自测习惯不好',
];

const ORG_TYPE_LABELS: Record<string, string> = {
  primary_care: '社区卫生服务中心',
  hospital: '医院',
  network: '医疗集团',
  health_authority: '卫生健康行政部门',
};

const ORG_LEVEL_LABELS: Record<string, string> = {
  tertiary: '三级',
  secondary: '二级',
  primary: '基层',
  city_health: '市级',
  district_health: '区级',
};

const MANAGEMENT_CATEGORY_OPTIONS = [
  { value: 'hypertension', label: '高血压' },
  { value: 'diabetes', label: '糖尿病' },
  { value: 'dyslipidemia', label: '高脂血症' },
  { value: 'hyperuricemia', label: '高尿酸血症' },
  { value: 'obesity', label: '肥胖症' },
  { value: 'suboptimal_health', label: '亚健康状态' },
  { value: 'health_management', label: '健康管理' },
];

type ServiceStatus = {
  tier: 'free' | 'paid';
  packageName: string | null;
  startAt: string | null;
  endAt: string | null;
  durationMonths: number | null;
};

export function ProfilePage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [profile, setProfile] = useState<PatientProfile | null>(null);
  const [consents, setConsents] = useState<Consent[]>([]);
  const [careOrganizations, setCareOrganizations] = useState<
    CareOrganizationOption[]
  >([]);
  const [consentOrgId, setConsentOrgId] = useState('');
  const [consentScopes, setConsentScopes] = useState<string[]>([
    'vitals',
    'medications',
  ]);
  const [consentExpiry, setConsentExpiry] = useState('');
  const [consentSaving, setConsentSaving] = useState(false);
  const [partnerConsentConfirmed, setPartnerConsentConfirmed] = useState(false);
  const [partnerShareTrends, setPartnerShareTrends] = useState(false);
  const [consentError, setConsentError] = useState('');
  const [preferredName, setPreferredName] = useState('');
  const [reminderWindow, setReminderWindow] = useState<ReminderWindow>('morning');
  const [largeText, setLargeText] = useState(false);
  const [contentTopics, setContentTopics] = useState<string[]>([]);
  const [preferenceSaved, setPreferenceSaved] = useState('');
  const [medications, setMedications] = useState<Medication[]>([]);
  const [baseline, setBaseline] = useState<PatientBaseline | null>(null);
  const [service, setService] = useState<ServiceStatus | null>(null);
  const [baselineEditing, setBaselineEditing] = useState(false);
  const [age, setAge] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [idNumber, setIdNumber] = useState('');
  const [currentAddress, setCurrentAddress] = useState('');
  const [heightCm, setHeightCm] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [waistCm, setWaistCm] = useState('');
  const [sex, setSex] = useState('unknown');
  const [smokingStatus, setSmokingStatus] = useState('unknown');
  const [alcoholUse, setAlcoholUse] = useState('unknown');
  const [allergiesText, setAllergiesText] = useState('');
  const [familyHistoryText, setFamilyHistoryText] = useState('');
  const [characteristics, setCharacteristics] = useState<string[]>([]);
  const [managementCategories, setManagementCategories] = useState<string[]>([]);
  const [otherCharacteristic, setOtherCharacteristic] = useState('');
  const [baselineSaving, setBaselineSaving] = useState(false);
  const [showMedForm, setShowMedForm] = useState(false);
  const [medPreset, setMedPreset] = useState('');
  const [medName, setMedName] = useState('');
  const [medDose, setMedDose] = useState('');
  const [medUnit, setMedUnit] = useState('mg');
  const [medFrequency, setMedFrequency] = useState('每日 1 次');
  const [medSaving, setMedSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [queueSize, setQueueSize] = useState(0);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');
  const installPrompt = useInstallPrompt();

  useEffect(() => {
    if (user) void load(user.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!user) return;
    const next = loadPatientPreferences(user.id);
    setPreferredName(next.preferredName);
    setReminderWindow(next.reminderWindow);
    setLargeText(next.largeText);
    setContentTopics(next.contentTopics);
    applyPatientTextSize(next.largeText);
  }, [user?.id]);

  function savePreferences() {
    if (!user) return;
    savePatientPreferences(user.id, {
      preferredName: preferredName.trim(),
      reminderWindow,
      largeText,
      contentTopics,
    });
    setPreferenceSaved('已保存，首页会按这个称呼和习惯提示您。');
  }

  async function load(userId: string) {
    setLoading(true);
    setError('');
    try {
      const [
        nextProfile,
        nextConsents,
        nextMedications,
        nextBaseline,
        nextOrganizations,
        nextService,
      ] = await Promise.all([
        api.get<PatientProfile>('/me'),
        api.get<Consent[]>('/me/consents'),
        api.get<Medication[]>('/me/medications'),
        api.get<PatientBaseline>('/me/baseline'),
        api.get<CareOrganizationOption[]>('/me/organizations'),
        api.get<ServiceStatus>('/me/service').catch(() => ({
          tier: 'free' as const,
          packageName: null,
          startAt: null,
          endAt: null,
          durationMonths: null,
        })),
      ]);
      setProfile(nextProfile);
      setConsents(nextConsents);
      setCareOrganizations(nextOrganizations);
      setMedications(nextMedications);
      setBaseline(nextBaseline);
      setService(nextService);
      setAge(nextBaseline.age?.toString() ?? '');
      setContactPhone(nextBaseline.contactPhone ?? '');
      setIdNumber('');
      setCurrentAddress(nextBaseline.currentAddress ?? '');
      setHeightCm(nextBaseline.heightCm?.toString() ?? '');
      setWeightKg(nextBaseline.weightKg?.toString() ?? '');
      setWaistCm(nextBaseline.waistCm?.toString() ?? '');
      setSex(nextBaseline.sex ?? 'unknown');
      setSmokingStatus(nextBaseline.smokingStatus ?? 'unknown');
      setAlcoholUse(nextBaseline.alcoholUse ?? 'unknown');
      setAllergiesText(nextBaseline.allergies.join('、'));
      setFamilyHistoryText(nextBaseline.familyHistory.join('、'));
      setCharacteristics(nextBaseline.characteristics ?? []);
      setManagementCategories(nextBaseline.managementCategories ?? []);
      setQueueSize(localStorageQueue(userId).size());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        logout();
        navigate('/login', { replace: true });
        return;
      }
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }

  function splitTags(value: string): string[] {
    return value
      .split(/[、,，\n]/)
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 20);
  }

  function toggleCharacteristic(value: string) {
    setCharacteristics((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
  }

  function toggleManagementCategory(value: string) {
    setManagementCategories((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
  }

  async function saveBaseline() {
    if (!user || baselineSaving) return;
    setBaselineSaving(true);
    setError('');
    try {
      const custom = otherCharacteristic.trim();
      const finalCharacteristics = Array.from(
        new Set([...characteristics, ...(custom ? [custom] : [])]),
      ).slice(0, 30);
      const saved = await api.put<PatientBaseline>('/me/baseline', {
        age: age.trim() ? Number(age) : undefined,
        contactPhone: contactPhone.trim() || undefined,
        idNumber: idNumber.trim() || undefined,
        currentAddress: currentAddress.trim() || undefined,
        heightCm: heightCm.trim() ? Number(heightCm) : undefined,
        weightKg: weightKg.trim() ? Number(weightKg) : undefined,
        waistCm: waistCm.trim() ? Number(waistCm) : undefined,
        sex,
        smokingStatus,
        alcoholUse,
        allergies: splitTags(allergiesText),
        familyHistory: splitTags(familyHistoryText),
        characteristics: finalCharacteristics,
        managementCategories,
      });
      setBaseline(saved);
      setIdNumber('');
      setBaselineEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '基础档案保存失败');
    } finally {
      setBaselineSaving(false);
    }
  }

  async function changePassword() {
    if (newPassword.length < 8) {
      setPasswordError('新密码至少 8 位');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('两次输入的新密码不一致');
      return;
    }
    setPasswordSaving(true);
    setPasswordError('');
    setPasswordSuccess('');
    try {
      await api.post('/account/password', {
        currentPassword,
        newPassword,
      });
      logout();
      navigate('/login', {
        replace: true,
        state: { message: '密码已修改，请重新登录。' },
      });
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : '修改密码失败');
    } finally {
      setPasswordSaving(false);
    }
  }

  async function grantCareReceipt() {
    if (!user) return;
    if (!consentOrgId || !consentScopes.length) {
      setConsentError('请选择接收机构和至少一个数据范围');
      return;
    }
    setConsentSaving(true);
    setConsentError('');
    try {
      await api.post<Consent>('/me/consents', {
        purpose: 'referral',
        version: 'v2-cross-org',
        scope: {
          data: consentScopes,
          recipients: [consentOrgId],
        },
        recipientOrgId: consentOrgId,
        dataScopes: consentScopes,
        expiresAt: consentExpiry
          ? new Date(`${consentExpiry}T23:59:59`).toISOString()
          : undefined,
      });
      await load(user.id);
    } catch (err) {
      setConsentError(
        err instanceof Error ? err.message : '授权凭证生成失败',
      );
    } finally {
      setConsentSaving(false);
    }
  }

  async function downloadConsentReceipt(id: string) {
    setConsentError('');
    try {
      const blob = await downloadFile(`/me/consents/${id}/pdf`);
      await saveOrShareBlob(blob, `consent-${id.slice(0, 8)}.pdf`);
    } catch (err) {
      setConsentError(err instanceof Error ? err.message : '凭证下载失败');
    }
  }

  async function revokeCareReceipt(id: string) {
    if (!user) return;
    setConsentError('');
    try {
      await api.delete(`/me/consents/id/${id}`);
      await load(user.id);
    } catch (err) {
      setConsentError(err instanceof Error ? err.message : '撤回失败');
    }
  }

  function toggleConsentScope(scope: string) {
    setConsentScopes((current) =>
      current.includes(scope)
        ? current.filter((item) => item !== scope)
        : [...current, scope],
    );
  }

  async function grantPartnerConsent() {
    if (!user) return;
    if (!partnerConsentConfirmed && !hasPartnerProfile) {
      setError('请先阅读并勾选同意共享基础档案信息');
      return;
    }
    setError('');
    try {
      const scopeData = [
        'profile',
        'contact',
        'lifestyle',
        ...(partnerShareTrends ? ['vitals'] : []),
      ];
      const dataScopes = [
        'profile',
        ...(partnerShareTrends ? ['vitals'] : []),
      ];
      const consent = await api.post<Consent>('/me/consents', {
        purpose: 'partner_service',
        version: 'v1-partner-profile',
        scope: {
          data: scopeData,
          recipients: ['partner'],
        },
        dataScopes,
      });
      setConsents((current) => [...current, consent]);
      setPartnerConsentConfirmed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '授权失败');
    }
  }

  async function revokePartnerConsent() {
    if (!user) return;
    setError('');
    try {
      await api.delete<Consent>('/me/consents/partner_service');
      setConsents((current) =>
        current.map((item) =>
          item.purpose === 'partner_service' && !item.revokedAt
            ? { ...item, revokedAt: new Date().toISOString() }
            : item,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '撤回授权失败');
    }
  }

  function selectMedicationPreset(value: string) {
    setMedPreset(value);
    if (value === 'custom') {
      setMedName('');
      setMedDose('');
      setMedUnit('mg');
      setMedFrequency('每日 1 次');
      return;
    }
    const preset = MEDICATION_PRESET_GROUPS.flatMap(
      (group) => group.options,
    ).find((item) => item.name === value);
    if (!preset) return;
    setMedName(preset.name);
    setMedDose(preset.dose);
    setMedUnit(preset.unit);
    setMedFrequency(preset.frequency);
  }

  async function saveMedication() {
    if (!user || medSaving) return;
    if (!medName.trim()) {
      setError('请填写药品名称');
      return;
    }
    setMedSaving(true);
    setError('');
    try {
      await api.post<Medication>('/me/medications', {
        name: medName.trim(),
        dose: medDose.trim() ? Number(medDose) : undefined,
        doseUnit: medUnit.trim() || undefined,
        frequency: medFrequency.trim() || undefined,
      });
      setMedName('');
      setMedDose('');
      setMedPreset('');
      setShowMedForm(false);
      await load(user.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : '用药保存失败');
    } finally {
      setMedSaving(false);
    }
  }

  async function stopMedication(id: string) {
    if (!user) return;
    try {
      await api.post<Medication>(`/me/medications/${id}/stop`, {});
      await load(user.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : '停用失败');
    }
  }

  function doLogout() {
    logout();
    navigate('/login', { replace: true });
  }

  const activePartnerConsents = consents.filter(
    (item) => item.purpose === 'partner_service' && !item.revokedAt,
  );
  const activePartnerConsent =
    [...activePartnerConsents]
      .reverse()
      .find(
        (item) =>
          item.dataScopes?.includes('profile') ||
          item.dataScopes?.includes('all'),
      ) ?? activePartnerConsents.at(-1);
  const hasPartnerProfile =
    activePartnerConsent?.dataScopes?.includes('profile') ||
    activePartnerConsent?.dataScopes?.includes('all');
  const hasPartnerTrends =
    activePartnerConsent?.dataScopes?.includes('vitals') ||
    activePartnerConsent?.dataScopes?.includes('all');

  return (
    <AppFrame title="我的">
      {loading ? <Loading /> : null}
      {error ? <ErrorBanner message={error} /> : null}

      {!loading && profile ? (
        <div className="stack">
          <section className="card">
            <div className="profile-head">
              <div className="avatar" aria-hidden="true">
                {(preferredName || profile.displayName || '友').slice(0, 1)}
              </div>
              <div style={{ flex: 1 }}>
                <h2 style={{ margin: 0, fontSize: 22 }}>
                  {preferredName.trim() || profile.displayName}
                </h2>
                <p className="muted small" style={{ margin: '2px 0 0' }}>
                  我的健康档案
                </p>
              </div>
            </div>
          </section>

          <details className="profile-fold">
            <summary className="profile-fold-summary">
              <span className="profile-fold-copy">
                <strong>关怀设置</strong>
                <small>称呼、测量时间、字号和内容偏好</small>
              </span>
              <span className="profile-fold-chevron" aria-hidden="true" />
            </summary>
            <div className="profile-fold-body profile-fold-single">
          <section className="card" aria-labelledby="care-settings-title">
            <div className="row-between">
              <h2 className="card-title" id="care-settings-title">
                关怀设置
              </h2>
              <span className="muted tiny">只保存在本机</span>
            </div>
            <p className="muted small" style={{ marginTop: 0 }}>
              按您喜欢的方式称呼和提醒，不会改变医护制定的治疗计划。
            </p>
            <label className="field">
              <span>希望怎么称呼您</span>
              <input
                className="input"
                value={preferredName}
                maxLength={20}
                placeholder={`例如：${profile.displayName}`}
                onChange={(event) => {
                  setPreferredName(event.target.value);
                  setPreferenceSaved('');
                }}
              />
            </label>
            <label className="field">
              <span>您习惯的测量时间</span>
              <select
                className="input"
                value={reminderWindow}
                onChange={(event) => {
                  setReminderWindow(event.target.value as ReminderWindow);
                  setPreferenceSaved('');
                }}
              >
                <option value="morning">早饭后</option>
                <option value="afternoon">午饭后</option>
                <option value="evening">晚饭后</option>
              </select>
            </label>
            <label className="small" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={largeText}
                onChange={(event) => setLargeText(event.target.checked)}
              />
              使用更大字号，方便阅读
            </label>
            <p className="muted small" style={{ margin: '12px 0 6px' }}>
              更想先看哪些内容？（不选则全部展示）
            </p>
            <div className="chip-row">
              {[
                ['blood_pressure', '血压'],
                ['glucose', '血糖'],
                ['diet', '饮食'],
                ['exercise', '运动'],
                ['sleep', '睡眠'],
                ['psych', '心理'],
              ].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={`chip${contentTopics.includes(value) ? ' active' : ''}`}
                  aria-pressed={contentTopics.includes(value)}
                  onClick={() =>
                    setContentTopics((current) =>
                      current.includes(value)
                        ? current.filter((item) => item !== value)
                        : [...current, value],
                    )
                  }
                >
                  {label}
                </button>
              ))}
            </div>
            {preferenceSaved ? (
              <p className="badge badge-success" style={{ marginTop: 10 }}>
                {preferenceSaved}
              </p>
            ) : null}
            <button
              type="button"
              className="btn btn-secondary btn-block"
              style={{ marginTop: 10 }}
              onClick={savePreferences}
            >
              保存关怀设置
            </button>
          </section>

            </div>
          </details>

          <CareTeamCard />

          <section className="card">
            <div className="row-between">
              <h2 className="card-title">我的服务</h2>
              <span className="badge">{service?.tier === 'paid' ? '付费服务' : '基础服务'}</span>
            </div>
            <p className="muted small" style={{ marginTop: 0 }}>
              {service?.tier === 'paid'
                ? `${service.packageName ?? '个性化服务'}${service.endAt ? ` · 有效期至 ${formatDateTime(service.endAt)}` : ''}`
                : '基础随访、健康教育和生活方式指导。'}
            </p>
            <p className="muted tiny" style={{ margin: '6px 0 0' }}>
              服务机构：{profile.managingOrganization?.name ?? '暂未分配'}
            </p>
          </section>

          <details className="profile-fold">
            <summary className="profile-fold-summary">
              <span className="profile-fold-copy">
                <strong>健康档案</strong>
                <small>基础档案、管理分类、健康报告和用药</small>
              </span>
              <span className="profile-fold-chevron" aria-hidden="true" />
            </summary>
            <div className="profile-fold-body">
          <section className="card">
            <div className="row-between">
              <h2 className="card-title">管理分类</h2>
              <span className="muted tiny">来自基础档案</span>
            </div>
            <div className="chip-row">
              {baseline?.managementCategories.length ? (
                baseline.managementCategories.map((item) => (
                  <span className="chip" key={item}>
                    {MANAGEMENT_CATEGORY_OPTIONS.find(
                      (option) => option.value === item,
                    )?.label ?? item}
                  </span>
                ))
              ) : (
                <span className="muted small">暂无记录</span>
              )}
            </div>
          </section>

          <section className="card">
            <div className="row-between">
              <div>
                <h2 className="card-title">健康报告</h2>
                <p className="card-subtitle">
                  拍照或上传检验、影像、出院小结；报告作为原始证据，不自动诊断。
                </p>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => navigate('/documents')}
              >
                上传/查看
              </button>
            </div>
          </section>

          <section className="card">
            <div className="row-between">
              <h2 className="card-title">基础档案</h2>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setBaselineEditing((value) => !value)}
              >
                {baselineEditing ? '收起' : '编辑'}
              </button>
            </div>

            {!baselineEditing ? (
              <div className="stack-sm">
                <div className="small">
                  年龄 / 联系电话：{baseline?.age ?? '—'} 岁 /{' '}
                  {baseline?.contactPhone ?? '未记录'}
                </div>
                <div className="small">
                  现住址：{baseline?.currentAddress ?? '未记录'}
                </div>
                <div className="small">
                  身份证号：{baseline?.hasIdNumber ? '已登记（仅用于家庭成员匹配）' : '未登记'}
                </div>
                <div className="small">
                  身高 / 体重：{baseline?.heightCm ?? '—'} cm /{' '}
                  {baseline?.weightKg ?? '—'} kg
                </div>
                <div className="small">
                  BMI：{baseline?.bmi ?? '—'}
                  {baseline?.bmiCategory ? ` · ${baseline.bmiCategory}` : ''}
                </div>
                <div className="small">
                  腰围：{baseline?.waistCm ?? '—'} cm
                  {baseline?.sex === 'male' || baseline?.sex === 'female'
                    ? ` · 中心性肥胖阈值 ${baseline.sex === 'male' ? 90 : 85} cm`
                    : ' · 性别未记录'}
                  {baseline?.waistCm &&
                  (baseline.sex === 'male' || baseline.sex === 'female')
                    ? baseline.waistCm >= (baseline.sex === 'male' ? 90 : 85)
                      ? ' · 中心性肥胖'
                      : ' · 腰围正常'
                    : ''}
                </div>
                <div className="small">
                  吸烟：
                  {{
                    never: '从不',
                    former: '已戒',
                    current: '目前吸烟',
                    unknown: '未记录',
                  }[baseline?.smokingStatus ?? 'unknown'] ?? baseline?.smokingStatus}
                </div>
                <div className="small">
                  饮酒：
                  {{
                    none: '不饮',
                    occasional: '偶尔',
                    regular: '经常',
                    unknown: '未记录',
                  }[baseline?.alcoholUse ?? 'unknown'] ?? baseline?.alcoholUse}
                </div>
                <div className="small">
                  过敏史：{baseline?.allergies.length ? baseline.allergies.join('、') : '未记录'}
                </div>
                <div className="small">
                  家族史：
                  {baseline?.familyHistory.length
                    ? baseline.familyHistory.join('、')
                    : '未记录'}
                </div>
                <div className="small">
                  患者特点：
                  {baseline?.characteristics.length
                    ? baseline.characteristics.join('、')
                    : '未记录'}
                </div>
                <div className="small">
                  管理分类：
                  {baseline?.managementCategories.length
                    ? baseline.managementCategories
                        .map(
                          (item) =>
                            MANAGEMENT_CATEGORY_OPTIONS.find(
                              (option) => option.value === item,
                            )?.label ?? item,
                        )
                        .join('、')
                    : '未记录'}
                </div>
              </div>
            ) : (
              <div className="stack-sm">
                <div className="input-row">
                  <label className="field">
                    <span>年龄</span>
                    <input
                      className="input"
                      inputMode="numeric"
                      value={age}
                      onChange={(event) => setAge(event.target.value)}
                      placeholder="65"
                    />
                  </label>
                  <label className="field">
                    <span>联系电话</span>
                    <input
                      className="input"
                      inputMode="tel"
                      value={contactPhone}
                      onChange={(event) => setContactPhone(event.target.value)}
                      placeholder="13800000000"
                    />
                  </label>
                </div>
                <label className="field">
                  <span>身份证号</span>
                  <input
                    className="input"
                    inputMode="text"
                    autoComplete="off"
                    maxLength={18}
                    value={idNumber}
                    onChange={(event) => setIdNumber(event.target.value)}
                    placeholder={
                      baseline?.hasIdNumber
                        ? '已登记，重新输入可更新'
                        : '18 位身份证号（仅用于家庭成员匹配）'
                    }
                  />
                </label>
                <p className="muted tiny" style={{ margin: '-4px 0 2px' }}>
                  身份证号仅用于家庭成员之间匹配和查看授权，不向合作方或无关人员展示。
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ marginLeft: 6, padding: '2px 6px' }}
                    onClick={() => navigate('/family')}
                  >
                    家庭健康管理
                  </button>
                </p>
                <label className="field">
                  <span>现住址</span>
                  <input
                    className="input"
                    value={currentAddress}
                    onChange={(event) => setCurrentAddress(event.target.value)}
                    placeholder="例如：广州市天河区XX街道XX社区"
                    maxLength={200}
                  />
                </label>
                <div className="input-row">
                  <label className="field">
                    <span>身高 cm</span>
                    <input
                      className="input"
                      inputMode="decimal"
                      value={heightCm}
                      onChange={(event) => setHeightCm(event.target.value)}
                      placeholder="170"
                    />
                  </label>
                  <label className="field">
                    <span>体重 kg</span>
                    <input
                      className="input"
                      inputMode="decimal"
                      value={weightKg}
                      onChange={(event) => setWeightKg(event.target.value)}
                      placeholder="68"
                    />
                  </label>
                </div>
                <div className="input-row">
                  <label className="field">
                    <span>腰围 cm</span>
                    <input
                      className="input"
                      inputMode="decimal"
                      value={waistCm}
                      onChange={(event) => setWaistCm(event.target.value)}
                      placeholder="85"
                    />
                  </label>
                  <label className="field">
                    <span>性别</span>
                    <select
                      className="input"
                      value={sex}
                      onChange={(event) => setSex(event.target.value)}
                    >
                      <option value="unknown">未记录</option>
                      <option value="male">男</option>
                      <option value="female">女</option>
                    </select>
                  </label>
                </div>
                <WaistGuide />
                <label className="field">
                  <span>吸烟</span>
                  <select
                    className="input"
                    value={smokingStatus}
                    onChange={(event) => setSmokingStatus(event.target.value)}
                  >
                    <option value="never">从不</option>
                    <option value="former">已戒</option>
                    <option value="current">目前吸烟</option>
                    <option value="unknown">未记录</option>
                  </select>
                </label>
                <label className="field">
                  <span>饮酒</span>
                  <select
                    className="input"
                    value={alcoholUse}
                    onChange={(event) => setAlcoholUse(event.target.value)}
                  >
                    <option value="none">不饮</option>
                    <option value="occasional">偶尔</option>
                    <option value="regular">经常</option>
                    <option value="unknown">未记录</option>
                  </select>
                </label>
                <label className="field">
                  <span>过敏史（用逗号分隔）</span>
                  <input
                    className="input"
                    value={allergiesText}
                    onChange={(event) => setAllergiesText(event.target.value)}
                    placeholder="青霉素、磺胺"
                  />
                </label>
                <label className="field">
                  <span>家族史（用逗号分隔）</span>
                  <input
                    className="input"
                    value={familyHistoryText}
                    onChange={(event) => setFamilyHistoryText(event.target.value)}
                    placeholder="高血压、糖尿病"
                  />
                </label>

                <div className="field">
                  <span>患者特点（可多选）</span>
                  <div className="chip-row">
                    {CHARACTERISTIC_OPTIONS.map((item) => (
                      <button
                        key={item}
                        type="button"
                        className={`chip${characteristics.includes(item) ? ' active' : ''}`}
                        aria-pressed={characteristics.includes(item)}
                        onClick={() => toggleCharacteristic(item)}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                  <input
                    className="input"
                    style={{ marginTop: 8 }}
                    placeholder="其它请录入"
                    value={otherCharacteristic}
                    onChange={(event) => setOtherCharacteristic(event.target.value)}
                  />
                </div>

                <div className="field">
                  <span>管理分类（可多选）</span>
                  <div className="chip-row">
                    {MANAGEMENT_CATEGORY_OPTIONS.map((item) => (
                      <button
                        key={item.value}
                        type="button"
                        className={`chip${
                          managementCategories.includes(item.value) ? ' active' : ''
                        }`}
                        aria-pressed={managementCategories.includes(item.value)}
                        onClick={() => toggleManagementCategory(item.value)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>


                <div className="service-summary">
                  <div className="row-between">
                    <strong>服务类型</strong>
                    <span className={`badge ${service?.tier === 'paid' ? 'badge-success' : ''}`}>
                      {service?.tier === 'paid' ? '付费' : '免费'}
                    </span>
                  </div>
                  {service?.tier === 'paid' ? (
                    <div className="stack-sm" style={{ marginTop: 8 }}>
                      <div className="small">套餐类型：{service.packageName ?? '—'}</div>
                      <div className="small">服务时长：{service.durationMonths ?? '—'} 个月</div>
                      <div className="small">
                        起止时间：
                        {service.startAt ? formatDateTime(service.startAt) : '—'}
                        {' 至 '}
                        {service.endAt ? formatDateTime(service.endAt) : '—'}
                      </div>
                    </div>
                  ) : (
                    <p className="muted small" style={{ margin: '8px 0 0' }}>
                      按国家基本公共卫生服务规范安排随访。
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  className="btn btn-block"
                  onClick={saveBaseline}
                  disabled={baselineSaving}
                >
                  {baselineSaving ? '保存中…' : '保存基础档案'}
                </button>
              </div>
            )}
          </section>

          <TransferRequestCard />

          <section className="card">
            <div className="row-between">
              <h2 className="card-title">我的用药</h2>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowMedForm((value) => !value)}
              >
                {showMedForm ? '收起' : '添加'}
              </button>
            </div>

            {medications.length === 0 ? (
              <p className="muted small">尚未记录用药。</p>
            ) : (
              <div className="stack-sm">
                {medications.map((item) => (
                  <div key={item.id} className="row-between">
                    <div>
                      <div>
                        <strong>{item.name}</strong>
                        <span className="muted small">
                          {' '}
                          {item.dose ?? ''}
                          {item.doseUnit ? ` ${item.doseUnit}` : ''}
                          {item.frequency ? ` · ${item.frequency}` : ''}
                        </span>
                      </div>
                      <div className="muted tiny">
                        {item.status === 'active' ? '在用' : '已停用'} ·{' '}
                        {formatDateTime(item.createdAt)}
                      </div>
                      {item.allergyWarning ? (
                        <div className="med-warning">{item.allergyWarning}</div>
                      ) : null}
                    </div>
                    {item.status === 'active' ? (
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => {
                          void stopMedication(item.id);
                        }}
                      >
                        停用
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            )}

            {showMedForm ? (
              <div className="stack-sm" style={{ marginTop: 12 }}>
                <label className="field">
                  <span>常用药快捷选择</span>
                  <select
                    className="input"
                    value={medPreset}
                    onChange={(event) =>
                      selectMedicationPreset(event.target.value)
                    }
                  >
                    <option value="">请选择分类中的常用药</option>
                    {MEDICATION_PRESET_GROUPS.map((group) => (
                      <optgroup key={group.label} label={group.label}>
                        {group.options.map((preset) => (
                          <option key={preset.name} value={preset.name}>
                            {preset.name} · {preset.dose} {preset.unit} ·{' '}
                            {preset.frequency}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                    <option value="custom">自定义药物（手动填写）</option>
                  </select>
                  <small className="muted tiny">{MEDICATION_DOSE_NOTE}</small>
                </label>
                <label className="field">
                  <span>药品名称（可修改）</span>
                  <input
                    className="input"
                    value={medName}
                    onChange={(event) => {
                      setMedName(event.target.value);
                      if (medPreset && medPreset !== 'custom') {
                        setMedPreset('custom');
                      }
                    }}
                    placeholder="选择上方常用药，或填写自定义药物"
                  />
                </label>
                <div className="input-row">
                  <label className="field">
                    <span>剂量</span>
                    <input
                      className="input"
                      inputMode="decimal"
                      value={medDose}
                      onChange={(event) => setMedDose(event.target.value)}
                      placeholder="5"
                    />
                  </label>
                  <label className="field">
                    <span>单位</span>
                    <input
                      className="input"
                      value={medUnit}
                      onChange={(event) => setMedUnit(event.target.value)}
                      placeholder="mg"
                    />
                  </label>
                </div>
                <label className="field">
                  <span>频次</span>
                  <input
                    className="input"
                    value={medFrequency}
                    onChange={(event) => setMedFrequency(event.target.value)}
                    placeholder="每日 1 次"
                  />
                </label>
                <button
                  type="button"
                  className="btn btn-block"
                  onClick={saveMedication}
                  disabled={medSaving}
                >
                  {medSaving ? '保存中…' : '保存用药'}
                </button>
              </div>
            ) : null}
          </section>

            </div>
          </details>

          <details className="profile-fold">
            <summary className="profile-fold-summary">
              <span className="profile-fold-copy">
                <strong>知情同意</strong>
                <small>授权范围、授权记录与授权凭证</small>
              </span>
              <span className="profile-fold-chevron" aria-hidden="true" />
            </summary>
            <div className="profile-fold-body">
          <section className="card">
            <div className="row-between">
              <h2 className="card-title">知情同意</h2>
              <button type="button" className="btn btn-ghost" onClick={() => navigate('/consent')}>
                查看 / 补充
              </button>
            </div>
            {consents.length === 0 ? (
              <p className="muted small">尚未签署同意。</p>
            ) : (
              <div className="stack-sm">
                {consents.map((item) => (
                  <div
                    key={item.id ?? `${item.purpose}-${item.grantedAt}`}
                    className="small"
                  >
                    <div>
                      {item.purpose} · {item.version}
                      {item.recipientOrgId
                        ? ` · ${careOrganizations.find((org) => org.id === item.recipientOrgId)?.name ?? item.recipientOrgId}`
                        : ''}
                    </div>
                    <div className="muted tiny">
                      签署：{formatDateTime(item.grantedAt)}
                      {item.expiresAt
                        ? ` · 到期：${formatDateTime(item.expiresAt)}`
                        : ''}
                      {item.revokedAt
                        ? ` · 撤回：${formatDateTime(item.revokedAt)}`
                        : ''}
                    </div>
                    {item.recipientOrgId && item.id ? (
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => void downloadConsentReceipt(item.id!)}
                        >
                          下载授权凭证
                        </button>
                        {!item.revokedAt ? (
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={() => void revokeCareReceipt(item.id!)}
                          >
                            撤回此机构授权
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
            <div className="stack-sm" style={{ marginTop: 12 }}>
              <div className="small">
                <strong>第三方健康管理服务</strong>
              </div>
              <div className="card" style={{ background: '#f8fafc', margin: 0 }}>
                <strong className="small">将向合作健康管理师共享以下基础档案：</strong>
                <p className="muted small" style={{ margin: '8px 0 0', lineHeight: 1.8 }}>
                  姓名、性别、年龄、联系方式、身高、体重、BMI、腰围、吸烟情况、饮酒情况、过敏史、家族史、疾病/管理分类、生活方式摘要。
                </p>
                <p className="muted tiny" style={{ margin: '8px 0 0' }}>
                  用于沟通、提醒、教育和随访；不共享病历、用药、检验、预警等临床数据。勾选下方“健康数据趋势”后，额外共享血压、血糖、体重趋势。
                </p>
              </div>
              {!hasPartnerProfile ? (
                <label className="small" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                  <input
                    type="checkbox"
                    checked={partnerConsentConfirmed}
                    onChange={(event) =>
                      setPartnerConsentConfirmed(event.target.checked)
                    }
                    style={{ marginTop: 3 }}
                  />
                  我已阅读并同意向合作方健康管理师共享上述基本档案信息
                </label>
              ) : null}
              {!hasPartnerTrends ? (
                <label className="small" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                  <input
                    type="checkbox"
                    checked={partnerShareTrends}
                    onChange={(event) =>
                      setPartnerShareTrends(event.target.checked)
                    }
                    style={{ marginTop: 3 }}
                  />
                  同时共享健康数据趋势（血压、血糖、体重，不含病历/用药/预警）
                </label>
              ) : null}
              {activePartnerConsent ? (
                <div className="row-actions">
                  <span className={`badge ${hasPartnerProfile ? 'badge-success' : 'badge-warning'}`}>
                    {hasPartnerProfile
                      ? hasPartnerTrends
                        ? '已授权基础情况与健康趋势'
                        : '已授权基础情况'
                      : hasPartnerTrends
                        ? '已授权趋势'
                        : '仅授权生活方式'}
                  </span>
                  {!hasPartnerProfile || (!hasPartnerTrends && partnerShareTrends) ? (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={grantPartnerConsent}
                      disabled={!partnerConsentConfirmed && !hasPartnerProfile}
                    >
                      补充授权基础档案/健康趋势
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={revokePartnerConsent}
                  >
                    撤回授权
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={grantPartnerConsent}
                  disabled={!partnerConsentConfirmed && !hasPartnerProfile}
                >
                  授权并共享基础档案/健康趋势
                </button>
              )}
            </div>
            <div className="stack-sm" style={{ marginTop: 16 }}>
              <div className="small">
                <strong>跨机构数据授权</strong>
              </div>
              <p className="muted tiny" style={{ margin: 0 }}>
                仅显示与您存在签约、共管或转诊关系的机构。授权后可在到期前随时撤回。
              </p>
              <select
                className="input"
                value={consentOrgId}
                onChange={(event) => setConsentOrgId(event.target.value)}
                aria-label="选择接收机构"
              >
                <option value="">选择接收机构</option>
                {careOrganizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                    {org.reason ? `（${org.reason}）` : ''}
                  </option>
                ))}
              </select>
              <div className="access-filter">
                {CARE_SCOPE_OPTIONS.map(([value, label]) => (
                  <label key={value} className="small">
                    <input
                      type="checkbox"
                      checked={consentScopes.includes(value)}
                      onChange={() => toggleConsentScope(value)}
                    />{' '}
                    {label}
                  </label>
                ))}
              </div>
              <label className="field">
                <span className="label">到期日期（可选）</span>
                <input
                  className="input"
                  type="date"
                  value={consentExpiry}
                  onChange={(event) => setConsentExpiry(event.target.value)}
                />
              </label>
              {consentError ? <ErrorBanner message={consentError} /> : null}
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void grantCareReceipt()}
                disabled={consentSaving}
              >
                {consentSaving ? '生成中…' : '生成授权凭证'}
              </button>
            </div>
          </section>

            </div>
          </details>

          <details className="profile-fold">
            <summary className="profile-fold-summary">
              <span className="profile-fold-copy">
                <strong>设置与安全</strong>
                <small>登录密码、离线队列与设备管理</small>
              </span>
              <span className="profile-fold-chevron" aria-hidden="true" />
            </summary>
            <div className="profile-fold-body">
          <section className="card">
            <h2 className="card-title">修改登录密码</h2>
            <p className="muted small">修改后当前登录仍有效，下次登录使用新密码。</p>
            {passwordError ? <ErrorBanner message={passwordError} /> : null}
            {passwordSuccess ? (
              <p className="badge badge-success" style={{ marginBottom: 10 }}>
                {passwordSuccess}
              </p>
            ) : null}
            <div className="field">
              <label className="label" htmlFor="current-password">
                当前密码
              </label>
              <input
                id="current-password"
                className="input"
                type="password"
                autoComplete="current-password"
                maxLength={64}
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="new-password">
                新密码
              </label>
              <input
                id="new-password"
                className="input"
                type="password"
                autoComplete="new-password"
                maxLength={64}
                placeholder="至少 8 位"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="confirm-password">
                确认新密码
              </label>
              <input
                id="confirm-password"
                className="input"
                type="password"
                autoComplete="new-password"
                maxLength={64}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-block"
              onClick={changePassword}
              disabled={passwordSaving}
            >
              {passwordSaving ? '保存中…' : '修改密码'}
            </button>
          </section>

          <section className="card">
            <div className="row-between">
              <div>
                <h2 className="card-title">离线队列</h2>
                <p className="muted small" style={{ margin: 0 }}>
                  联网后自动同步；失败会保留。
                </p>
              </div>
              <span className={`badge ${queueSize > 0 ? 'badge-warning' : 'badge-success'}`}>
                {queueSize} 条
              </span>
            </div>
          </section>

            </div>
          </details>

          <section className="card">
            {installPrompt.available ? (
              <button
                type="button"
                className="btn btn-block"
                onClick={() => {
                  void installPrompt.install();
                }}
              >
                安装到手机
              </button>
            ) : null}
            {installPrompt.installed ? (
              <p className="muted small" style={{ textAlign: 'center' }}>
                已安装到主屏幕
              </p>
            ) : null}
            <button type="button" className="btn btn-secondary btn-block" onClick={() => setPrivacyOpen(true)}>
              数据权利与安全说明
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-block"
              onClick={async () => {
                try {
                  await api.post('/account/logout-all', {});
                } finally {
                  doLogout();
                }
              }}
            >
              退出所有设备
            </button>
            <button type="button" className="btn btn-secondary btn-block" onClick={doLogout}>
              退出登录
            </button>
          </section>

          <AppUpdateCard />

          <p className="footer-note">顺心健康 · 慢病管理服务 · 不替代医师诊断</p>
        </div>
      ) : null}

      <Modal open={privacyOpen} title="数据权利与安全说明" onClose={() => setPrivacyOpen(false)}>
        <p className="muted small">
          您可以查看、复制、更正、撤回授权或申请删除健康数据。法定病历按法规留存；撤回授权后，新的健康数据将停止采集，医护端不再看到新的共享数据。
        </p>
        <p className="muted small">
          健康数据通过加密传输、访问控制、审计与最小权限保护；请妥善保管账号并在授权范围内使用。
        </p>
        <button type="button" className="btn btn-block" onClick={() => setPrivacyOpen(false)}>
          我知道了
        </button>
      </Modal>
    </AppFrame>
  );
}
