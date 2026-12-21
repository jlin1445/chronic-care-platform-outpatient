/* Zero-build admin console. Same-origin /v1 API, behind Cloudflare Access. */
(() => {
  const SESSION_KEY = 'cc.admin.session.v1';
  const LAST_ACCOUNT_KEY = 'cc.admin.lastAccount.v1';
  const OTP = '123456';
  let session = loadSession();
  let preview = null;
  let archived = [];
  let audit = [];
  let auditPage = 1;
  let auditTotal = 0;
  let exportApprovals = [];
  const auditPageSize = 20;
  let configuration = null;
  let directory = null;
  let profileChanges = [];
  let transferRequests = [];
  let patientCareAccess = [];
  const DEFAULT_CARE_ACCESS_SCOPES = [
    'profile',
    'vitals',
    'medications',
    'labs',
    'alerts',
    'followups',
    'referrals',
  ];
  let patientCareOrganizations = { currentManagingOrgId: null, organizations: [] };
  let patientResponsibility = null;
  let patientConsents = [];
  let onCallEntries = [];
  let editingOnCallId = '';
  let onCallTemplates = [];
  let onCallHolidays = [];
  let holidayPreview = null;
  let holidayPreviewTab = 'valid';
  let holidayPreviewPage = 0;
  let holidayPreviewSelected = new Set();
  let editingTemplateId = '';
  let patientInvites = [];
  let editingPatientId = '';
  let lookupPatientId = '';
  let editingStaffId = '';
  let editingStaffMfaRequired = false;
  let inviteOrgs = [];
  let servicePackages = [];
  let serviceBenefitCatalog = [];
  let editingServicePackageId = '';
  let staffMembers = [];
  let staffOrgs = [];
  let partnerOrgs = [];
  let partnerAssignments = [];
  let partnerMembers = [];
  const selectedArchived = new Set();
  let currentTab = 'overview';
  let profileChangeFilter = 'pending';
  let directoryExpanded = new Set();
  let directoryFavorites = new Set();
  let directoryLocalFavorites = new Set();
  let directoryFavoriteOnly = false;
  let directoryRecentOnly = false;
  let directoryRecent = [];
  let directoryRecentVisits = new Map();
  let directoryMigrationDismissed = false;
  let directorySort = 'default';
  try {
    const savedFavorites = JSON.parse(
      localStorage.getItem('cc.admin.directory.favorites') || '[]',
    );
    if (Array.isArray(savedFavorites)) {
      directoryFavorites = new Set(savedFavorites);
      directoryLocalFavorites = new Set(savedFavorites);
    }
    directorySort =
      localStorage.getItem('cc.admin.directory.sort') === 'name'
        ? 'name'
        : 'default';
    const savedRecent = JSON.parse(
      localStorage.getItem('cc.admin.directory.recent') || '[]',
    );
    if (Array.isArray(savedRecent)) {
      directoryRecent = savedRecent.filter((id) => typeof id === 'string').slice(0, 8);
    }
  } catch {
    directoryFavorites = new Set();
    directoryLocalFavorites = new Set();
  }
  try {
    const savedExpanded = JSON.parse(
      localStorage.getItem('cc.admin.directory.expanded') || '[]',
    );
    if (Array.isArray(savedExpanded)) directoryExpanded = new Set(savedExpanded);
  } catch {
    directoryExpanded = new Set();
  }
  const directoryQuery = {
    page: 1,
    search: '',
    district: '',
    level: '',
    status: '',
  };

  const ADMIN_TAB_ACCESS = {
    sys_admin: [
      'overview',
      'maintenance',
      'audit',
      'breakglass',
      'config',
      'directory',
      'staff',
      'invites',
      'family',
      'service-packages',
      'logins',
      'account',
      'partner',
    ],
    city_admin: [
      'overview',
      'audit',
      'directory',
      'staff',
      'service-packages',
      'logins',
      'account',
    ],
    district_admin: [
      'overview',
      'audit',
      'directory',
      'staff',
      'service-packages',
      'logins',
      'account',
    ],
    network_admin: [
      'overview',
      'audit',
      'directory',
      'staff',
      'service-packages',
      'logins',
      'account',
    ],
    region_admin: [
      'overview',
      'audit',
      'breakglass',
      'directory',
      'staff',
      'invites',
      'family',
      'service-packages',
      'logins',
      'account',
    ],
    org_admin: [
      'overview',
      'audit',
      'directory',
      'staff',
      'invites',
      'family',
      'service-packages',
      'logins',
      'account',
    ],
    auditor: [
      'overview',
      'audit',
      'logins',
      'account',
    ],
    dpo: [
      'overview',
      'audit',
      'logins',
      'account',
    ],
  };
  const ADMIN_TABS = [
    'overview',
    'maintenance',
    'audit',
    'breakglass',
    'config',
    'directory',
    'staff',
    'invites',
    'family',
    'logins',
    'account',
    'partner',
    'service-packages',
  ];

  function adminTabAccess() {
    return ADMIN_TAB_ACCESS[session?.user?.role] ?? ['overview', 'account'];
  }

  function canAdminTab(tab) {
    return adminTabAccess().includes(tab);
  }
  let dashboardDemo = false;
  let mfaChallengeToken = '';
  let mfaSetupMode = false;
  let lastDashboard = null;
  let lastMetrics = [];

  const $ = (id) => document.getElementById(id);

  function loadSession() {
    try {
      // Admin sessions are tab-scoped. A previous super-admin login must not
      // survive on a shared browser and then be inherited by another account
      // after using the patient/data display.
      const raw = sessionStorage.getItem(SESSION_KEY);
      // Remove the legacy persistent token; it is not a valid tab session.
      localStorage.removeItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function saveSession(next) {
    session = next;
    if (next) {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
    } else {
      sessionStorage.removeItem(SESSION_KEY);
    }
    localStorage.removeItem(SESSION_KEY);
  }

  function loadLastAccount() {
    try {
      return localStorage.getItem(LAST_ACCOUNT_KEY) || '';
    } catch {
      return '';
    }
  }

  function saveLastAccount(account) {
    try {
      localStorage.setItem(LAST_ACCOUNT_KEY, String(account || '').trim());
    } catch {
      // Remembering the account is a convenience, never a login requirement.
    }
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleString('zh-CN', { hour12: false });
  }

  function severity(value) {
    const level = ['S0', 'S1', 'S2', 'S3'].includes(value) ? value : 'S3';
    return `<span class="severity ${level}">${level}</span>`;
  }

  let refreshPromise = null;

  async function refreshSession() {
    if (refreshPromise) return refreshPromise;
    refreshPromise = (async () => {
      if (!session?.token) throw new Error('登录已过期，请重新登录');
      const response = await fetch('/v1/auth/refresh', {
        method: 'POST',
        headers: { authorization: `Bearer ${session.token}` },
      });
      if (!response.ok) throw new Error('登录已过期，请重新登录');
      const body = await response.json();
      saveSession({ token: body.accessToken, user: body.user });
      return body.accessToken;
    })().finally(() => {
      refreshPromise = null;
    });
    return refreshPromise;
  }

  async function api(path, options = {}, retried = false) {
    const isForm = options.body instanceof FormData;
    const headers = {
      ...(options.body && !isForm
        ? { 'content-type': 'application/json' }
        : {}),
    };
    if (session?.token) headers.authorization = `Bearer ${session.token}`;
    const response = await fetch(`/v1${path}`, { ...options, headers });
    let body = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    if (
      response.status === 401 &&
      session?.token &&
      !retried &&
      !path.startsWith('/auth/')
    ) {
      try {
        await refreshSession();
        return api(path, options, true);
      } catch {
        // Fall through to logout.
      }
    }
    if (response.status === 401) {
      logout();
      throw new Error('登录已过期，请重新登录');
    }
    if (!response.ok) {
      const message =
        body?.message ??
        (Array.isArray(body?.errors) ? body.errors.join('；') : null) ??
        `请求失败（${response.status}）`;
      throw new Error(message);
    }
    return body;
  }

  function showMessage(kind, message) {
    const node = kind === 'success' ? $('global-success') : $('global-error');
    node.textContent = message;
    node.hidden = false;
    setTimeout(() => {
      node.hidden = true;
    }, 5000);
  }

  function logout() {
    saveSession(null);
    $('app-view').hidden = true;
    $('login-view').hidden = false;
    $('phone').value = loadLastAccount();
    $('password').value = '';
  }

  async function login(event) {
    event.preventDefault();
    $('login-error').hidden = true;
    const account = $('phone').value.trim();
    const password = $('password').value;
    if (!/^1\d{10}$/.test(account) && !/^[A-Za-z0-9_.-]{4,64}$/.test(account)) {
      $('login-error').textContent = '请输入管理员账号或 11 位手机号';
      $('login-error').hidden = false;
      return;
    }
    if (password.length < 8) {
      $('login-error').textContent = '密码至少 8 位';
      $('login-error').hidden = false;
      return;
    }
    try {
      const result = await api('/auth/password/login', {
        method: 'POST',
        body: JSON.stringify({ phone: account, password }),
      });
      if (result.mfaRequired) {
        mfaChallengeToken = result.challengeToken;
        $('login-form').hidden = true;
        $('setup-form').hidden = true;
        $('mfa-login-form').hidden = false;
        $('mfa-login-code').value = '';
        $('mfa-login-error').hidden = true;
        $('mfa-login-code').focus();
        return;
      }
      if (result.mfaSetupRequired) {
        saveSession({ token: result.accessToken, user: result.user });
        mfaSetupMode = true;
        await enterApp();
        return;
      }
      if (!['org_admin', 'region_admin', 'district_admin', 'network_admin', 'city_admin', 'sys_admin', 'auditor', 'dpo'].includes(result.user?.role)) {
        throw new Error('该账号不是管理员账号');
      }
      saveSession({ token: result.accessToken, user: result.user });
      saveLastAccount(account);
      await enterApp();
    } catch (error) {
      $('login-error').textContent =
        error instanceof Error ? error.message : '登录失败';
      $('login-error').hidden = false;
    }
  }

  async function verifyMfaLogin(event) {
    event.preventDefault();
    const code = $('mfa-login-code').value.trim();
    $('mfa-login-error').hidden = true;
    if (!code) {
      $('mfa-login-error').textContent = '请输入动态码或恢复码';
      $('mfa-login-error').hidden = false;
      return;
    }
    try {
      const result = await api('/auth/mfa/verify', {
        method: 'POST',
        body: JSON.stringify({ challengeToken: mfaChallengeToken, code }),
      });
      if (!result.accessToken) throw new Error('MFA 验证失败');
      saveSession({ token: result.accessToken, user: result.user });
      mfaChallengeToken = '';
      $('mfa-login-form').hidden = true;
      await enterApp();
    } catch (error) {
      $('mfa-login-error').textContent =
        error instanceof Error ? error.message : '动态码验证失败';
      $('mfa-login-error').hidden = false;
    }
  }

  function cancelMfaLogin() {
    mfaChallengeToken = '';
    $('mfa-login-form').hidden = true;
    $('login-form').hidden = false;
    $('mfa-login-code').value = '';
    $('mfa-login-error').hidden = true;
  }

  async function setupAdmin(event) {
    event.preventDefault();
    $('login-error').hidden = true;
    const phone = $('setup-phone').value.trim();
    const setupToken = $('setup-token').value;
    const password = $('setup-password').value;
    if (!/^1\d{10}$/.test(phone)) {
      $('login-error').textContent = '请输入 11 位管理员手机号';
      $('login-error').hidden = false;
      return;
    }
    if (password.length < 8) {
      $('login-error').textContent = '新密码至少 8 位';
      $('login-error').hidden = false;
      return;
    }
    if (password !== $('setup-confirm').value) {
      $('login-error').textContent = '两次输入的新密码不一致';
      $('login-error').hidden = false;
      return;
    }
    try {
      await api('/auth/admin/setup', {
        method: 'POST',
        body: JSON.stringify({ phone, setupToken, password }),
      });
      $('phone').value = phone;
      $('password').value = '';
      $('setup-form').hidden = true;
      $('login-form').hidden = false;
      $('login-error').textContent = '管理员密码已设置，请登录。';
      $('login-error').className = 'alert success';
      $('login-error').hidden = false;
    } catch (error) {
      $('login-error').textContent =
        error instanceof Error ? error.message : '设置密码失败';
      $('login-error').className = 'alert error';
      $('login-error').hidden = false;
    }
  }

  async function changeAdminPassword() {
    const currentPassword = $('account-current').value;
    const newPassword = $('account-new').value;
    if (newPassword.length < 8) {
      $('account-error').textContent = '新密码至少 8 位';
      $('account-error').hidden = false;
      return;
    }
    if (newPassword !== $('account-confirm').value) {
      $('account-error').textContent = '两次输入的新密码不一致';
      $('account-error').hidden = false;
      return;
    }
    try {
      await api('/account/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      logout();
      $('login-error').textContent = '密码已修改，请重新登录。';
      $('login-error').className = 'alert success';
      $('login-error').hidden = false;
    } catch (error) {
      $('account-error').textContent =
        error instanceof Error ? error.message : '修改密码失败';
      $('account-error').hidden = false;
    }
  }

  async function logoutAllAdminSessions() {
    try {
      await api('/account/logout-all', { method: 'POST' });
    } finally {
      logout();
    }
  }

  async function enterApp() {
    $('login-view').hidden = true;
    $('app-view').hidden = false;
    if (!mfaSetupMode) {
      try {
        const profile = await api('/account/profile');
        mfaSetupMode = Boolean(profile.mfaSetupRequired);
      } catch {
        // Normal API handling will surface an expired session if needed.
      }
    }
    if (mfaSetupMode) {
      const tabs = document.querySelector('.tabs');
      if (tabs) tabs.hidden = true;
      document.querySelectorAll('.main > section').forEach((panel) => {
        panel.hidden = panel.id !== 'account-panel';
      });
      $('account-panel').hidden = false;
      $('mfa-gate-continue').hidden = true;
      $('security-reminder-text').textContent =
        '请先完成 MFA 绑定，绑定成功后才能使用管理后台其他功能。';
      $('security-reminder').hidden = false;
      await loadAccountProfile();
      return;
    }
    const tabs = document.querySelector('.tabs');
    if (tabs) tabs.hidden = false;
    const adminOrganization =
      session?.user?.organizationName ?? session?.user?.organizationId ?? '';
    $('admin-name').textContent = `${session?.user?.name ?? '管理员'}（${roleLabel(
      session?.user?.role,
    )}）${adminOrganization ? ` · ${adminOrganization}` : ''}`;
    $('tab-overview').textContent =
      session?.user?.role === 'org_admin'
        ? '机构总览'
        : ['sys_admin', 'city_admin'].includes(session?.user?.role)
          ? '全域总览'
          : '区域总览';
    $('dash-demo-toggle').hidden = ![
      'sys_admin',
      'city_admin',
    ].includes(session?.user?.role);
    const access = adminTabAccess();
    ADMIN_TABS.forEach((tab) => {
      const element = $(`tab-${tab}`);
      if (element) element.hidden = !access.includes(tab);
    });
    switchTab(access.includes(currentTab) ? currentTab : 'overview');
    if (access.includes('audit')) void loadExportApprovals();
    await Promise.all([
      loadNotifications(),
      loadSecurityReminder(),
      access.includes('maintenance') ? loadPreview() : Promise.resolve(),
      access.includes('maintenance') ? loadArchived() : Promise.resolve(),
      access.includes('maintenance') ? loadBackupStatus() : Promise.resolve(),
    ]);
    startDashboardClock();
    window.setInterval(loadNotifications, 30000);
  }

  function updateApply() {
    const button = $('apply');
    const enabled = Boolean(preview && preview.total > 0 && $('confirm').checked);
    button.disabled = !enabled;
    button.textContent = preview
      ? `确认归档 ${preview.total} 条`
      : '确认归档';
  }

  async function loadBackupStatus() {
    try {
      const data = await api('/admin/maintenance/backup-status');
      const rows = [
        ['本地备份', data.local],
        ['本地恢复', data.localRestore],
        ['异地加密上传', data.offsite],
        ['异地加密恢复', data.offsiteRestore],
      ];
      $('backup-status').innerHTML = `
        <p class="${data.stale ? 'alert error' : 'muted small'}">
          ${data.stale ? '最近备份超过 36 小时或缺失' : '备份在 36 小时内更新'}
          · 检查时间 ${formatDate(data.checkedAt)}
          · 最近备份 ${data.latestTime ? formatDate(data.latestTime) : '—'}
        </p>
        <table><thead><tr><th>环节</th><th>状态</th><th>时间</th><th>大小</th><th>校验/说明</th></tr></thead><tbody>
        ${rows
          .map(([label, item]) => {
            const status = item?.status ?? '缺失';
            const cls =
              status === 'ok'
                ? 'badge success'
                : status === 'missing' || !item
                  ? 'badge'
                  : 'badge warning';
            const check =
              item?.sha256
                ? `SHA256 ${String(item.sha256).slice(0, 12)}…`
                : item?.message ?? '—';
            return `<tr><td>${label}</td><td><span class="${cls}">${escapeHtml(status)}</span></td><td>${item?.time ? formatDate(item.time) : '—'}</td><td>${item?.bytes ?? item?.downloadBytes ?? '—'}</td><td class="muted small">${escapeHtml(check)}${item?.encrypted ? ' · 加密' : ''}</td></tr>`;
          })
          .join('')}
        </tbody></table>`;
    } catch (error) {
      $('backup-status').innerHTML = `<p class="alert error">${escapeHtml(error.message)}</p>`;
    }
  }

  async function loadPreview() {
    try {
      const mode = $('mode').value;
      const days = Math.min(Math.max(Number($('days').value) || 90, 1), 3650);
      preview = await api(
        `/admin/maintenance/archive-preview?mode=${encodeURIComponent(
          mode,
        )}&days=${days}`,
      );
      $('preview-summary').textContent = `共 ${preview.total} 条候选；只展示前 50 条，执行时按候选集合处理。`;
      renderPreview();
      updateApply();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function renderPreview() {
    const container = $('preview-table');
    if (!preview || !preview.candidates.length) {
      container.innerHTML = '<div class="empty">当前没有符合条件的记录。</div>';
      return;
    }
    container.innerHTML = `
      <table>
        <thead><tr><th>患者</th><th>级别</th><th>关闭时间</th><th>关闭说明</th></tr></thead>
        <tbody>
          ${preview.candidates
            .map(
              (item) => `
              <tr>
                <td>
                  <strong>${escapeHtml(item.patientName ?? item.patientId)}</strong>
                  <div class="patient-id">${escapeHtml(item.patientId)}</div>
                </td>
                <td>${severity(item.severity)}</td>
                <td>${formatDate(item.closedAt)}</td>
                <td class="history-summary">${escapeHtml(
                  item.closeNote ?? item.message,
                )}</td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table>`;
  }

  async function applyArchive() {
    if (!preview || !$('confirm').checked) return;
    try {
      const result = await api('/admin/maintenance/archive', {
        method: 'POST',
        body: JSON.stringify({
          mode: $('mode').value,
          days: Math.max(Number($('days').value) || 90, 1),
          dryRun: false,
        }),
      });
      $('confirm').checked = false;
      showMessage(
        'success',
        `已软归档 ${result.archived} 条；数据库和审计记录仍保留。`,
      );
      await Promise.all([loadPreview(), loadArchived()]);
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function loadArchived() {
    try {
      const result = await api('/admin/maintenance/archived');
      archived = result.alerts ?? [];
      const ids = new Set(archived.map((item) => item.id));
      for (const id of [...selectedArchived]) {
        if (!ids.has(id)) selectedArchived.delete(id);
      }
      $('archived-count').textContent = `${result.total ?? archived.length} 条`;
      renderArchived();
      updateRestoreSelected();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function updateRestoreSelected() {
    const button = $('restore-selected');
    button.disabled = selectedArchived.size === 0;
    button.textContent = selectedArchived.size
      ? `恢复所选（${selectedArchived.size}）`
      : '恢复所选';
  }

  function renderArchived() {
    const container = $('archived-table');
    if (!archived.length) {
      container.innerHTML = '<div class="empty">当前没有已归档记录。</div>';
      return;
    }
    container.innerHTML = `
      <table>
        <thead><tr><th><input id="select-all-archived" type="checkbox" /></th><th>患者</th><th>级别</th><th>归档时间</th><th>关闭说明</th><th></th></tr></thead>
        <tbody>
          ${archived
            .map(
              (item) => `
              <tr>
                <td><input class="archived-check" data-id="${escapeHtml(
                  item.id,
                )}" type="checkbox" ${
                  selectedArchived.has(item.id) ? 'checked' : ''
                } /></td>
                <td>
                  <strong>${escapeHtml(item.patientName ?? item.patientId)}</strong>
                  <div class="patient-id">${escapeHtml(item.patientId)}</div>
                </td>
                <td>${severity(item.severity)}</td>
                <td>${formatDate(item.archivedAt)}</td>
                <td class="history-summary">${escapeHtml(
                  item.closeNote ?? item.message,
                )}</td>
                <td><button class="button secondary small-button restore" data-id="${escapeHtml(
                  item.id,
                )}" type="button">恢复</button></td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table>`;
    container.querySelectorAll('.restore').forEach((button) => {
      button.addEventListener('click', () => restore(button.dataset.id));
    });
    container.querySelectorAll('.archived-check').forEach((checkbox) => {
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) selectedArchived.add(checkbox.dataset.id);
        else selectedArchived.delete(checkbox.dataset.id);
        updateRestoreSelected();
      });
    });
    $('select-all-archived').addEventListener('change', (event) => {
      const checked = event.target.checked;
      for (const item of archived) {
        if (checked) selectedArchived.add(item.id);
        else selectedArchived.delete(item.id);
      }
      container.querySelectorAll('.archived-check').forEach((checkbox) => {
        checkbox.checked = checked;
      });
      updateRestoreSelected();
    });
  }

  async function restore(id) {
    selectedArchived.delete(id);
    try {
      await api('/admin/maintenance/restore', {
        method: 'POST',
        body: JSON.stringify({ ids: [id] }),
      });
      showMessage('success', '已恢复 1 条归档预警；恢复操作已写入审计。');
      await Promise.all([loadPreview(), loadArchived()]);
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function restoreSelected() {
    if (!selectedArchived.size) return;
    const ids = [...selectedArchived];
    try {
      const result = await api('/admin/maintenance/restore', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      });
      selectedArchived.clear();
      showMessage(
        'success',
        `已恢复 ${result.restored} 条归档预警；恢复操作已写入审计。`,
      );
      await Promise.all([loadPreview(), loadArchived()]);
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function loadConfiguration() {
    try {
      configuration = await api('/admin/maintenance/configuration');
      renderConfiguration();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function renderConfiguration() {
    if (!configuration) return;
    const weight = configuration.followUp?.weightChange ?? {};
    const s0 = configuration.escalation?.s0 ?? {};
    const diseases = configuration.diseases?.enabled ?? [];
    $('config-content').innerHTML = `
      <div class="config-grid">
        <div class="config-card">
          <h3>租户</h3>
          <dl>
            <dt>ID</dt><dd>${escapeHtml(configuration.tenant?.id)}</dd>
            <dt>名称</dt><dd>${escapeHtml(configuration.tenant?.name)}</dd>
            <dt>时区</dt><dd>${escapeHtml(configuration.tenant?.timezone)}</dd>
            <dt>地区码</dt><dd>${escapeHtml(configuration.tenant?.regionCode)}</dd>
          </dl>
        </div>
        <div class="config-card">
          <h3>体重变化随访</h3>
          <dl>
            <dt>观察窗口</dt><dd>${escapeHtml(weight.windowDays)} 天</dd>
            <dt>变化阈值</dt><dd>${escapeHtml(weight.thresholdPercent)}%</dd>
            <dt>去重天数</dt><dd>${escapeHtml(weight.dedupeDays)} 天</dd>
            <dt>S2 SLA</dt><dd>${escapeHtml(weight.slaHours)} 小时</dd>
          </dl>
        </div>
        <div class="config-card">
          <h3>S0 升级</h3>
          <dl>
            <dt>认领 SLA</dt><dd>${escapeHtml(s0.ackSlaMinutes)} 分钟</dd>
            <dt>步骤</dt><dd>${(s0.steps ?? [])
              .map((step) => `${step.delayMinutes} 分钟 ${step.channel}`)
              .map(escapeHtml)
              .join('<br />')}</dd>
            <dt>适配器</dt><dd>${escapeHtml(s0.adapterStatus ?? 'policy_only')}</dd>
          </dl>
        </div>
        <div class="config-card">
          <h3>启用病种</h3>
          <p>${diseases.map((item) => escapeHtml(item)).join('、') || '—'}</p>
        </div>
      </div>
      <h3 style="margin-top:18px">原始配置（只读）</h3>
      <pre class="config-pre">${escapeHtml(
        JSON.stringify(
          {
            followUp: configuration.followUp,
            escalation: configuration.escalation,
          },
          null,
          2,
        ),
      )}</pre>`;
  }

  async function loadDirectory() {
    try {
      directory = await api('/admin/maintenance/directory');
      const changes = await api(
        '/admin/maintenance/organization-profile-changes?status=all',
      );
      profileChanges = changes?.requests ?? [];
      const favorites = await api('/admin/maintenance/organization-favorites');
      directoryFavorites = new Set(favorites?.organizationIds ?? []);
      directoryLocalFavorites = new Set(
        [...directoryLocalFavorites].filter((id) => !directoryFavorites.has(id)),
      );
      const recent = await api('/admin/maintenance/organization-recent-visits');
      directoryRecent = Array.isArray(recent?.organizationIds)
        ? recent.organizationIds
        : [];
      directoryRecentVisits = new Map(
        (Array.isArray(recent?.visits) ? recent.visits : []).map((item) => [
          item.organizationId,
          item.visitedAt,
        ]),
      );
      localStorage.setItem(
        'cc.admin.directory.recent',
        JSON.stringify(directoryRecent),
      );
      transferRequests = await api('/admin/patient-transfer-requests');
      renderDirectory();
      renderTransferRequests();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function renderTransferRequests() {
    const panel = $('transfer-request-panel');
    panel.hidden = transferRequests.length === 0;
    if (!transferRequests.length) return;
    const statusLabel = {
      pending: '待原机构释放',
      released: '待新机构接收',
      accepted: '已接收',
      rejected: '已拒绝',
      cancelled: '已取消',
    };
    $('transfer-request-list').innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>患者</th><th>原机构</th><th>目标机构</th><th>状态</th><th>申请时间</th><th>处理时限</th><th>首访医护</th><th>操作</th></tr></thead>
      <tbody>${transferRequests
        .map(
          (item) => `<tr><td>${escapeHtml(item.patientName ?? '患者')}</td><td>${escapeHtml(item.fromOrgName ?? '—')}</td><td>${escapeHtml(item.toOrgName ?? item.toOrgId)}</td><td>${escapeHtml(statusLabel[item.status] ?? item.status)}${item.followUpEscalationCount ? `<div class="muted small">已升级 ${item.followUpEscalationCount} 次</div>` : ''}</td><td>${formatDate(item.createdAt)}</td><td>${item.slaDueAt ? (item.overdue ? '<strong style="color:#b91c1c">已超时</strong>' : formatDate(item.slaDueAt)) : '—'}</td><td>${
            item.followUpAssignedToName
              ? escapeHtml(item.followUpAssignedToName)
              : item.status === 'accepted' && (item.followUpCandidates ?? []).length
                ? `<select class="input transfer-assignee" data-id="${escapeHtml(item.id)}">${(item.followUpCandidates ?? [])
                    .map(
                      (candidate) =>
                        `<option value="${escapeHtml(candidate.id)}">${escapeHtml(candidate.name)}</option>`,
                    )
                    .join('')}</select>`
                : item.status === 'accepted'
                  ? '<span class="muted">无可用医护</span>'
                  : '—'
          }</td><td class="row-actions">${
            item.status === 'pending'
              ? `<button class="button secondary small-button transfer-release" data-id="${escapeHtml(item.id)}" type="button">原机构释放</button>`
              : ''
          }${
            item.status === 'released'
              ? `<button class="button primary small-button transfer-accept" data-id="${escapeHtml(item.id)}" type="button">新机构接收</button>`
              : ''
          }${
            item.status === 'accepted' &&
            !item.followUpAssignedToName &&
            (item.followUpCandidates ?? []).length
              ? `<button class="button secondary small-button transfer-assign" data-id="${escapeHtml(item.id)}" type="button">指派首访</button>`
              : ''
          }${
            ['pending', 'released'].includes(item.status)
              ? `<button class="button secondary small-button transfer-reject" data-id="${escapeHtml(item.id)}" type="button">拒绝</button>`
              : ''
          }</td></tr>`,
        )
        .join('')}</tbody></table></div>`;
    document.querySelectorAll('.transfer-release').forEach((button) => {
      button.addEventListener('click', () =>
        actOnTransfer(button.dataset.id, 'release'),
      );
    });
    document.querySelectorAll('.transfer-accept').forEach((button) => {
      button.addEventListener('click', () =>
        actOnTransfer(button.dataset.id, 'accept'),
      );
    });
    document.querySelectorAll('.transfer-reject').forEach((button) => {
      button.addEventListener('click', () =>
        actOnTransfer(button.dataset.id, 'reject'),
      );
    });
    document.querySelectorAll('.transfer-assign').forEach((button) => {
      button.addEventListener('click', () => assignTransferFollowUp(button));
    });
  }

  async function assignTransferFollowUp(button) {
    const row = button.closest('tr');
    const select = row?.querySelector('.transfer-assignee');
    if (!select?.value) {
      showMessage('error', '请选择首访医护');
      return;
    }
    try {
      await api(
        `/admin/patient-transfer-requests/${button.dataset.id}/assign-followup`,
        {
          method: 'POST',
          body: JSON.stringify({ clinicianId: select.value }),
        },
      );
      showMessage('success', '首次随访任务已指派。');
      await loadDirectory();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function actOnTransfer(id, action) {
    let body = {};
    if (action === 'reject') {
      const reason = prompt('请填写拒绝原因（可留空）：', '');
      if (reason === null) return;
      body = { reason: reason.trim() || undefined };
    }
    try {
      await api(`/admin/patient-transfer-requests/${id}/${action}`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      showMessage('success', '转机构申请状态已更新。');
      await loadDirectory();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function renderOrganizationCreatePanel() {
    const role = session?.user?.role;
    const canCreate = [
      'sys_admin',
      'city_admin',
      'district_admin',
      'network_admin',
      'region_admin',
    ].includes(role);
    $('organization-create-panel').hidden = !canCreate;
    if (!canCreate) return;
    const orgs = (directory.organizations ?? []).filter((org) =>
      ['health_authority', 'network', 'hospital', 'primary_care', 'site', 'department'].includes(org.type),
    );
    const canCreateTop = ['sys_admin', 'city_admin', 'region_admin'].includes(role);
    $('org-parent').innerHTML =
      (canCreateTop ? '<option value="">顶级机构</option>' : '') +
      orgs
        .map(
          (org) =>
            `<option value="${escapeHtml(org.id)}">${escapeHtml(org.name)}</option>`,
        )
        .join('');
    const ownOrg = session?.user?.organizationId;
    if (!canCreateTop) {
      if (ownOrg && orgs.some((org) => org.id === ownOrg)) {
        $('org-parent').value = ownOrg;
      } else if (orgs[0]) {
        $('org-parent').value = orgs[0].id;
      }
    }
    $('organization-rename-panel').hidden = false;
    const manageable = (directory.organizations ?? []).filter(
      (org) => role === 'sys_admin' || org.source !== 'config',
    );
    const renameSelect = $('org-rename-id');
    const currentRename = renameSelect.value;
    renameSelect.innerHTML = manageable.length
      ? manageable
          .map(
            (org) =>
              `<option value="${escapeHtml(org.id)}">${escapeHtml(org.name)}（${escapeHtml(org.id)}）</option>`,
          )
          .join('')
      : '<option value="">没有可改名的后台机构</option>';
    if (currentRename && manageable.some((org) => org.id === currentRename)) {
      renameSelect.value = currentRename;
    }
    const fillRenameName = () => {
      const selected = manageable.find(
        (org) => org.id === renameSelect.value,
      );
      $('org-rename-name').value = selected?.name ?? '';
    };
    renameSelect.onchange = fillRenameName;
    fillRenameName();
  }

  async function renameOrganization() {
    const id = $('org-rename-id').value;
    const name = $('org-rename-name').value.trim();
    if (!id || !name) {
      showMessage('error', '请选择机构并填写新名称');
      return;
    }
    try {
      const updated = await api(
        `/admin/staff/organizations/${encodeURIComponent(id)}/name`,
        {
          method: 'PATCH',
          body: JSON.stringify({ name }),
        },
      );
      showMessage('success', `机构名称已更新：${updated.name}`);
      await loadDirectory();
      await refreshCareAccessForCurrentPatient();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function refreshCareAccessForCurrentPatient() {
    const userId = $('affiliate-user')?.value;
    if (userId) {
      await loadPatientCareAccess(userId);
    }
  }

  async function createOrganization() {
    const name = $('org-name').value.trim();
    if (!name) {
      showMessage('error', '请填写机构名称');
      return;
    }
    const parentId = $('org-parent').value || undefined;
    const duplicate = (directory?.organizations ?? []).find(
      (org) =>
        org.name.trim().toLocaleLowerCase('zh-CN') ===
          name.toLocaleLowerCase('zh-CN') &&
        (org.adminParentId ?? null) === (parentId ?? null),
    );
    if (duplicate) {
      showMessage(
        'error',
        `同一上级机构下已存在同名机构「${duplicate.name}」（${duplicate.id}）。请换一个名称，或先在下方“修改机构名称”中修正已有机构。`,
      );
      return;
    }
    try {
      const created = await api('/admin/staff/organizations', {
        method: 'POST',
        body: JSON.stringify({
          name,
          parentId,
          type: $('org-type').value,
          adminLevel: $('org-level').value,
        }),
      });
      $('org-name').value = '';
      showMessage(
        'success',
        `机构已创建：${created.name}（${created.id}）。请到“机构人员”创建账号。`,
      );
      await loadDirectory();
      await refreshCareAccessForCurrentPatient();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function renderPatientBindingPanel() {
    const role = session?.user?.role;
    const canBind = ['sys_admin', 'org_admin', 'region_admin'].includes(role);
    $('patient-binding-panel').hidden = !canBind;
    if (!canBind) return;
    const patients = (directory.users ?? []).filter(
      (user) => user.role === 'patient',
    );
    const orgs = (directory.organizations ?? []).filter((org) =>
      ['hospital', 'primary_care', 'site'].includes(org.type),
    );
    $('patient-bind-user').innerHTML = patients.length
      ? patients
          .map(
            (patient) =>
              `<option value="${escapeHtml(patient.id)}">${escapeHtml(patient.name)}（${escapeHtml(patient.organizationName ?? '未绑定')}）</option>`,
          )
          .join('')
      : '<option value="">暂无可调整患者</option>';
    $('patient-bind-target').innerHTML =
      '<option value="">解除绑定</option>' +
      orgs
        .map(
          (org) =>
            `<option value="${escapeHtml(org.id)}">${escapeHtml(org.name)}</option>`,
        )
        .join('');
    const selectPatient = () => {
      const patient = patients.find(
        (item) => item.id === $('patient-bind-user').value,
      );
      if (patient?.organizationId) {
        $('patient-bind-target').value = patient.organizationId;
      }
    };
    $('patient-bind-user').onchange = selectPatient;
    selectPatient();
    setupBulkResponsiblePanel(patients, orgs);
  }

  function setupBulkResponsiblePanel(patients, orgs) {
    const orgSelect = $('bulk-assign-org');
    const clinicianSelect = $('bulk-assign-clinician');
    const patientSelect = $('bulk-assign-patients');
    const hint = $('bulk-assign-hint');
    if (!orgSelect || !clinicianSelect || !patientSelect) return;
    orgSelect.innerHTML =
      '<option value="">全部机构</option>' +
      orgs
        .map(
          (org) =>
            `<option value="${escapeHtml(org.id)}">${escapeHtml(org.name)}</option>`,
        )
        .join('');
    const render = () => {
      const organizationId = orgSelect.value;
      const filteredPatients = patients.filter(
        (patient) =>
          !organizationId || patient.organizationId === organizationId,
      );
      const filteredClinicians = (directory.users ?? []).filter(
        (member) =>
          ['gp', 'specialist'].includes(member.role) &&
          member.status !== 'disabled' &&
          (!organizationId || member.organizationId === organizationId),
      );
      patientSelect.innerHTML = filteredPatients.length
        ? filteredPatients
            .map(
              (patient) =>
                `<option value="${escapeHtml(patient.id)}">${escapeHtml(patient.name)}（${escapeHtml(patient.organizationName ?? '未绑定')}）</option>`,
            )
            .join('')
        : '<option value="">该机构暂无患者</option>';
      clinicianSelect.innerHTML =
        '<option value="">请选择医护</option>' +
        filteredClinicians
          .map(
            (member) =>
              `<option value="${escapeHtml(member.id)}">${escapeHtml(member.name)}（${roleLabel(member.role)}）</option>`,
          )
          .join('');
      hint.textContent = `${filteredPatients.length} 位患者，${filteredClinicians.length} 位可选医护。`;
    };
    orgSelect.onchange = render;
    render();
  }

  async function bulkAssignResponsibility() {
    const patientSelect = $('bulk-assign-patients');
    const clinicianId = $('bulk-assign-clinician').value;
    const patientIds = Array.from(patientSelect.selectedOptions)
      .map((option) => option.value)
      .filter(Boolean);
    const clinician = (directory.users ?? []).find(
      (member) => member.id === clinicianId,
    );
    if (!patientIds.length) {
      showMessage('error', '请选择至少一位患者');
      return;
    }
    if (!clinician) {
      showMessage('error', '请选择目标责任医护');
      return;
    }
    if (
      !confirm(
        `确认将 ${patientIds.length} 位患者分配给 ${clinician.name}？原责任医护将失去访问，预警和待随访会自动改派。`,
      )
    ) {
      return;
    }
    const button = $('bulk-assign-save');
    button.disabled = true;
    button.textContent = '分配中…';
    let done = 0;
    const errors = [];
    try {
      for (const patientId of patientIds) {
        try {
          await api(`/admin/patient-bindings/${patientId}/responsibility`, {
            method: 'POST',
            body: JSON.stringify({
              clinicianId,
              reason: '管理后台批量分配',
            }),
          });
          done += 1;
        } catch (error) {
          errors.push(error.message);
        }
      }
      if (errors.length) {
        showMessage(
          'error',
          `已分配 ${done} 位，失败 ${errors.length} 位：${errors[0]}`,
        );
      } else {
        showMessage('success', `已将 ${done} 位患者分配给 ${clinician.name}。`);
      }
      await loadDirectory();
    } finally {
      button.disabled = false;
      button.textContent = '批量分配';
    }
  }

  function clinicalOrganizations() {
    return (directory.organizations ?? []).filter((org) =>
      ['hospital', 'primary_care', 'site'].includes(org.type),
    );
  }

  async function loadPatientCareAccess(userId) {
    if (!userId) {
      patientCareAccess = [];
      renderCareAccessList();
      return;
    }
    try {
      const [access, organizations] = await Promise.all([
        api(`/admin/patient-bindings/${userId}/care-access`),
        api(`/admin/patient-bindings/${userId}/care-access/organizations`),
      ]);
      patientCareAccess = access;
      patientCareOrganizations = organizations;
      renderCareAccessOrgOptions();
      renderCareAccessList();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function renderCareAccessList() {
    const target = $('care-access-list');
    if (!patientCareAccess.length) {
      target.innerHTML = '<p class="muted small">暂无共管机构。</p>';
      return;
    }
    const scopeLabels = {
      all: '全部',
      profile: '基础档案',
      vitals: '体征',
      medications: '用药',
      labs: '检验',
      documents: '文书',
      alerts: '预警',
      followups: '随访',
      referrals: '转诊',
    };
    const purposeLabels = {
      care: '诊疗',
      co_management: '共管',
      referral: '转诊',
      quality_review: '质控',
    };
    target.innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>共管机构</th><th>状态</th><th>范围 / 目的</th><th>授予时间</th><th>到期</th><th>操作</th></tr></thead>
      <tbody>${patientCareAccess
        .map(
          (item) => {
            const active =
              item.status === 'active' &&
              (!item.expiresAt ||
                new Date(item.expiresAt).getTime() > Date.now());
            return `<tr>
            <td>${escapeHtml(item.organizationName ?? item.organizationId)}<div class="patient-id">${escapeHtml(item.userName ?? '机构级')}</div></td>
            <td>${escapeHtml(active ? '生效中' : item.status === 'active' ? '已过期' : '已撤销')}</td>
            <td>${escapeHtml((item.dataScopes ?? ['all']).map((scope) => scopeLabels[scope] ?? scope).join('、'))}<div class="patient-id">${escapeHtml(purposeLabels[item.purpose] ?? item.purpose ?? '诊疗')} · ${item.consentReceiptId ? '患者凭证' : item.consentExceptionReason ? `历史例外：${item.consentExceptionReason}` : '未关联凭证'}</div></td>
            <td>${formatDate(item.createdAt)}</td>
            <td>${item.expiresAt ? formatDate(item.expiresAt) : '长期'}</td>
            <td class="row-actions">${
              active
                ? `<button class="button secondary small-button care-access-revoke" data-id="${escapeHtml(item.id)}" type="button">撤销</button>`
                : '—'
            }</td>
          </tr>`;
          },
        )
        .join('')}</tbody></table></div>`;
    document.querySelectorAll('.care-access-revoke').forEach((button) => {
      button.addEventListener('click', () =>
        revokePatientCareAccess(button.dataset.id),
      );
    });
  }

  function renderCareAccessOrgOptions() {
    const select = $('care-access-org');
    if (!select) return;
    const current = select.value;
    const organizations = patientCareOrganizations.organizations ?? [];
    select.innerHTML =
      '<option value="">选择共管机构</option>' +
      organizations
        .map((org) => {
          const suffix = org.currentManaging
            ? '（当前管理机构）'
            : org.alreadyShared
              ? '（已共管）'
              : org.agreementActive === false
                ? '（无共享协议）'
                : '';
          const disabled =
            org.currentManaging ||
            org.alreadyShared ||
            (patientCareOrganizations.agreementEnforced &&
              org.agreementActive === false);
          return `<option value="${escapeHtml(org.id)}"${disabled ? ' disabled' : ''}>${escapeHtml(org.name)}${suffix}</option>`;
        })
        .join('');
    if (
      current &&
      organizations.some(
        (org) =>
          org.id === current && !org.currentManaging && !org.alreadyShared,
      )
    ) {
      select.value = current;
    }
  }

  async function loadPatientAffiliation(userId) {
    await Promise.all([loadPatientCareAccess(userId), loadPatientConsents(userId)]);
  }

  async function loadPatientConsents(userId) {
    if (!userId) {
      patientConsents = [];
      renderCareAccessConsentOptions();
      return;
    }
    try {
      patientConsents = await api(
        `/admin/patient-bindings/${userId}/consents`,
      );
      renderCareAccessConsentOptions();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function renderCareAccessConsentOptions() {
    const select = $('care-access-consent');
    if (!select) return;
    const current = select.value;
    select.innerHTML =
      '<option value="">未关联患者凭证</option>' +
      patientConsents
        .filter((item) => item.active)
        .map(
          (item) =>
            `<option value="${escapeHtml(item.id)}">${escapeHtml(item.organizationName ?? '全部机构')} · ${escapeHtml((item.dataScopes ?? ['all']).map(partnerScopeLabel).join('/'))} · ${item.expiresAt ? formatDate(item.expiresAt) : '长期'}</option>`,
        )
        .join('');
    if (patientConsents.some((item) => item.id === current && item.active)) {
      select.value = current;
    }
  }

  function renderPatientAffiliationPanel() {
    const role = session?.user?.role;
    const canManage = ['sys_admin', 'org_admin', 'region_admin'].includes(role);
    $('patient-affiliation-panel').hidden = !canManage;
    if (!canManage) return;
    const patients = (directory.users ?? []).filter(
      (user) => user.role === 'patient',
    );
    const orgs = clinicalOrganizations();
    const currentUser = $('affiliate-user').value;
    $('affiliate-user').innerHTML = patients.length
      ? patients
          .map(
            (patient) =>
              `<option value="${escapeHtml(patient.id)}" data-org="${escapeHtml(patient.organizationId ?? '')}">${escapeHtml(patient.name)}（${escapeHtml(patient.organizationName ?? '未绑定')}）</option>`,
          )
          .join('')
      : '<option value="">暂无患者</option>';
    if (currentUser && patients.some((patient) => patient.id === currentUser)) {
      $('affiliate-user').value = currentUser;
    }
    const orgOptions = (selected) =>
      '<option value="">不修改 / 未设置</option>' +
      orgs
        .map(
          (org) =>
            `<option value="${escapeHtml(org.id)}"${org.id === selected ? ' selected' : ''}>${escapeHtml(org.name)}</option>`,
        )
        .join('');
    const selectedPatient = patients.find(
      (patient) => patient.id === $('affiliate-user').value,
    );
    $('patient-mpi').textContent = selectedPatient?.id ?? '—';
    $('affiliate-resident-org').innerHTML = orgOptions(
      selectedPatient?.residentOrgId ?? '',
    );
    $('affiliate-managing-org').innerHTML = orgOptions(
      selectedPatient?.organizationId ?? '',
    );
    renderCareAccessOrgOptions();
    const fillCareAccessUsers = () => {
      const organizationId = $('care-access-org').value;
      const clinicians = (directory.users ?? []).filter(
        (member) =>
          ['gp', 'specialist'].includes(member.role) &&
          member.organizationId === organizationId,
      );
      $('care-access-user').innerHTML =
        '<option value="">机构级（不指定）</option>' +
        clinicians
          .map(
            (member) =>
              `<option value="${escapeHtml(member.id)}">${escapeHtml(member.name)}</option>`,
          )
          .join('');
    };
    $('care-access-org').onchange = fillCareAccessUsers;
    fillCareAccessUsers();
    $('affiliate-user').onchange = () => {
      const patient = patients.find(
        (item) => item.id === $('affiliate-user').value,
      );
      $('affiliate-resident-org').value = patient?.residentOrgId ?? '';
      $('affiliate-managing-org').value = patient?.organizationId ?? '';
      $('patient-mpi').textContent = patient?.id ?? '—';
      fillResponsibleUsers();
      void loadPatientAffiliation($('affiliate-user').value);
      void loadPatientResponsibility($('affiliate-user').value);
    };
    $('affiliate-save').onclick = savePatientAffiliation;
    $('responsible-save').onclick = savePatientResponsibility;
  $('bulk-assign-save').onclick = bulkAssignResponsibility;
    $('care-access-grant').onclick = grantPatientCareAccess;
    fillResponsibleUsers();
    void loadPatientAffiliation($('affiliate-user').value);
    void loadPatientResponsibility($('affiliate-user').value);
  }

  function fillResponsibleUsers() {
    const patient = (directory.users ?? []).find(
      (item) => item.id === $('affiliate-user').value,
    );
    const orgIds = new Set(
      [patient?.organizationId, patient?.residentOrgId].filter(Boolean),
    );
    const clinicians = (directory.users ?? []).filter(
      (member) =>
        ['gp', 'specialist'].includes(member.role) &&
        member.status !== 'disabled' &&
        orgIds.has(member.organizationId),
    );
    const select = $('responsible-user');
    const current = select.value;
    select.innerHTML =
      '<option value="">请选择医护</option>' +
      clinicians
        .map(
          (member) =>
            `<option value="${escapeHtml(member.id)}">${escapeHtml(member.name)}（${member.role === 'specialist' ? '专科' : '全科'}）</option>`,
        )
        .join('');
    if (current && clinicians.some((member) => member.id === current)) {
      select.value = current;
    }
  }

  function renderPatientResponsibility() {
    const current = patientResponsibility?.primaryClinicianName;
    $('responsible-current').textContent = current || '未指定';
    const pending = patientResponsibility?.pendingHandovers ?? 0;
    $('responsible-hint').textContent = pending
      ? `当前有 ${pending} 条待接收移交；直接调整会自动取消这些待接收移交。`
      : current
        ? '确认调整后，原责任医护将失去该患者的列表和患者 360 访问权限。'
        : '该患者尚未指定责任医护，确认后立即生效。';
    if (current && !$('responsible-user').value) {
      const option = Array.from($('responsible-user').options).find(
        (item) => item.textContent.startsWith(current),
      );
      if (option) $('responsible-user').value = option.value;
    }
  }

  async function loadPatientResponsibility(userId) {
    if (!userId) {
      patientResponsibility = null;
      renderPatientResponsibility();
      return;
    }
    try {
      patientResponsibility = await api(
        `/admin/patient-bindings/${userId}/responsibility`,
      );
      renderPatientResponsibility();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function savePatientResponsibility() {
    const userId = $('affiliate-user').value;
    const clinicianId = $('responsible-user').value;
    if (!userId) {
      showMessage('error', '请选择患者');
      return;
    }
    if (!clinicianId) {
      showMessage('error', '请选择新的责任医护');
      return;
    }
    try {
      const result = await api(
        `/admin/patient-bindings/${userId}/responsibility`,
        {
          method: 'POST',
          body: JSON.stringify({
            clinicianId,
            reason: $('responsible-reason').value.trim() || undefined,
          }),
        },
      );
      showMessage(
        'success',
        `责任医护已调整为 ${result.primaryClinicianName ?? '所选医护'}。`,
      );
      $('responsible-reason').value = '';
      await loadDirectory();
      await loadPatientResponsibility(userId);
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function savePatientAffiliation() {
    const userId = $('affiliate-user').value;
    if (!userId) {
      showMessage('error', '请选择患者');
      return;
    }
    try {
      await api(`/admin/patient-bindings/${userId}/affiliations`, {
        method: 'PUT',
        body: JSON.stringify({
          residentOrgId: $('affiliate-resident-org').value || undefined,
          managingOrgId: $('affiliate-managing-org').value || undefined,
        }),
      });
      showMessage('success', '患者签约/管理归属已保存。');
      await loadDirectory();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function grantPatientCareAccess() {
    const userId = $('affiliate-user').value;
    const organizationId = $('care-access-org').value;
    if (!userId || !organizationId) {
      showMessage('error', '请选择患者和共管机构');
      return;
    }
    try {
      const scopes = Array.from(
        document.querySelectorAll(
          'input[name="care-access-scope"]:checked',
        ),
      ).map((input) => input.value);
      const consentReceiptId = $('care-access-consent').value || undefined;
      const legacyException = $('care-access-legacy').checked;
      const legacyReason = $('care-access-legacy-reason').value.trim();
      const purpose = $('care-access-purpose').value;
      const expiresAt =
        $('care-access-expiry').value ||
        (purpose === 'co_management'
          ? new Date(Date.now() + 90 * 24 * 60 * 60 * 1000)
              .toISOString()
              .slice(0, 10)
          : undefined);
      if (!consentReceiptId && !legacyException) {
        showMessage('error', '新共管必须关联患者授权凭证，或勾选历史授权例外并填写原因');
        return;
      }
      if (legacyException && !legacyReason) {
        showMessage('error', '历史授权例外必须填写原因');
        return;
      }
      if (consentReceiptId && legacyException) {
        showMessage('error', '患者凭证与历史例外不能同时选择');
        return;
      }
      await api(`/admin/patient-bindings/${userId}/care-access`, {
        method: 'POST',
        body: JSON.stringify({
          organizationId,
          userId: $('care-access-user').value || undefined,
          dataScopes: scopes.length ? scopes : DEFAULT_CARE_ACCESS_SCOPES,
          purpose,
          expiresAt,
          consentReceiptId,
          legacyException,
          legacyReason: legacyException ? legacyReason : undefined,
        }),
      });
      showMessage('success', '共管机构已授权。');
      await loadPatientCareAccess(userId);
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function revokePatientCareAccess(accessId) {
    const userId = $('affiliate-user').value;
    if (!userId) return;
    try {
      await api(
        `/admin/patient-bindings/${userId}/care-access/${accessId}`,
        { method: 'DELETE' },
      );
      showMessage('success', '共管授权已撤销。');
      await loadPatientCareAccess(userId);
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function renderOrganizationOnCallPanel() {
    const allowed = [
      'sys_admin',
      'city_admin',
      'district_admin',
      'network_admin',
      'org_admin',
      'region_admin',
    ].includes(session?.user?.role);
    $('organization-on-call-panel').hidden = !allowed;
    if (!allowed) return;
    const orgs = clinicalOrganizations();
    const current = $('on-call-org').value;
    $('on-call-org').innerHTML =
      '<option value="">选择机构</option>' +
      orgs
        .map(
          (org) =>
            `<option value="${escapeHtml(org.id)}">${escapeHtml(org.name)}</option>`,
        )
        .join('');
    if (current && orgs.some((org) => org.id === current)) {
      $('on-call-org').value = current;
    }
    const fillUsers = () => {
      const organizationId = $('on-call-org').value;
      const members = (directory.users ?? []).filter(
        (member) =>
          member.organizationId === organizationId &&
          ['gp', 'specialist', 'org_admin'].includes(member.role),
      );
      $('on-call-user').innerHTML =
        '<option value="">选择值班人员</option>' +
        members
          .map(
            (member) =>
              `<option value="${escapeHtml(member.id)}">${escapeHtml(member.name)}（${escapeHtml(roleLabel(member.role))}）</option>`,
          )
          .join('');
    };
    $('on-call-org').onchange = () => {
      fillUsers();
      void loadOnCall();
      void loadOrgLogo();
      renderOnCallTemplateMapping();
    };
    $('on-call-save').onclick = saveOnCall;
    $('on-call-cancel').onclick = resetOnCallForm;
    $('on-call-copy').onclick = copyOnCall;
    $('on-call-copy-target').onchange = renderOnCallMapping;
    $('on-call-template-save').onclick = saveOnCallTemplate;
    $('on-call-template-apply').onclick = applyOnCallTemplate;
    $('on-call-template-select').onchange = renderOnCallTemplateMapping;
    $('on-call-export-xlsx').onclick = () => exportOnCall('xlsx');
    $('on-call-export-pdf').onclick = () => exportOnCall('pdf');
    $('holiday-save').onclick = saveHoliday;
    $('holiday-import').onclick = importHolidays;
    $('org-logo-upload').onclick = uploadOrgLogo;
    $('org-logo-delete').onclick = deleteOrgLogo;
    $('holiday-import-upload').onclick = uploadHolidayFile;
    $('holiday-import-preview').onclick = previewHolidayFile;
    const weekInput = $('on-call-export-week');
    if (!weekInput.value) {
      const now = new Date();
      weekInput.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    }
    weekInput.value = normalizeMonday(weekInput.value);
    if (!$('holiday-date').value) {
      $('holiday-date').value = weekInput.value;
    }
    weekInput.onchange = () => {
      weekInput.value = normalizeMonday(weekInput.value);
      updateWeekLabel();
      void loadHolidays();
    };
    updateWeekLabel();
    void loadHolidays();
    $('on-call-template-add-row').onclick = () => addTemplateRow();
    $('on-call-template-save-content').onclick = saveTemplateContent;
    $('on-call-template-cancel-content').onclick = closeTemplateEditor;
    fillUsers();
    void loadOnCall();
    void loadOnCallTemplates();
    void loadOrgLogo();
  }

  function resetOnCallForm() {
    editingOnCallId = '';
    $('on-call-save').textContent = '新增班次';
    $('on-call-cancel').hidden = true;
  }

  function editOnCall(id) {
    const item = onCallEntries.find((entry) => entry.id === id);
    if (!item) return;
    editingOnCallId = id;
    $('on-call-user').value = item.userId;
    $('on-call-start').value = minutesToTime(item.startMinute);
    $('on-call-end').value =
      item.endMinute >= 1440 ? '23:59' : minutesToTime(item.endMinute);
    document.querySelectorAll('input[name="on-call-weekday"]').forEach((input) => {
      input.checked = item.weekdays.split(',').includes(input.value);
    });
    $('on-call-save').textContent = '更新班次';
    $('on-call-cancel').hidden = false;
  }

  async function loadOnCall() {
    const organizationId = $('on-call-org').value;
    const orgs = clinicalOrganizations().filter(
      (org) => org.id !== organizationId,
    );
    $('on-call-copy-target').innerHTML =
      '<option value="">选择目标机构</option>' +
      orgs
        .map(
          (org) =>
            `<option value="${escapeHtml(org.id)}">${escapeHtml(org.name)}</option>`,
        )
        .join('');
    if (!organizationId) {
      $('on-call-list').innerHTML = '';
      return;
    }
    try {
      onCallEntries = await api(
        `/admin/staff/organizations/${organizationId}/on-call`,
      );
      $('on-call-list').innerHTML = onCallEntries.length
        ? `<div class="table-wrap"><table><thead><tr><th>值班人员</th><th>时段</th><th>操作</th></tr></thead><tbody>${onCallEntries
            .map(
              (item) => `<tr><td>${escapeHtml(item.userName ?? item.userId)}</td><td>${escapeHtml(item.weekdays.split(',').map((day) => weekdayLabel(day)).join('、'))} ${minutesToTime(item.startMinute)}-${minutesToTime(item.endMinute)}</td><td class="row-actions"><button class="button ghost small-button on-call-edit" data-id="${escapeHtml(item.id)}" type="button">编辑</button><button class="button secondary small-button on-call-delete" data-id="${escapeHtml(item.id)}" type="button">删除</button></td></tr>`,
            )
            .join('')}</tbody></table></div>`
        : '<p class="muted small">当前机构未配置值班负责人。</p>';
      document.querySelectorAll('.on-call-edit').forEach((button) => {
        button.addEventListener('click', () => editOnCall(button.dataset.id));
      });
      document.querySelectorAll('.on-call-delete').forEach((button) => {
        button.addEventListener('click', () => void deleteOnCall(button.dataset.id));
      });
      renderOnCallMapping();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function timeToMinutes(value) {
    const [hours, minutes] = value.split(':').map(Number);
    return hours * 60 + minutes;
  }

  function normalizeMonday(value) {
    const date = new Date(`${value}T00:00:00`);
    if (Number.isNaN(date.getTime())) return value;
    const day = date.getDay() || 7;
    date.setDate(date.getDate() - day + 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function isoWeekNumber(value) {
    const date = new Date(`${value}T00:00:00Z`);
    const day = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    return Math.ceil(
      ((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7,
    );
  }

  function updateWeekLabel() {
    const value = $('on-call-export-week').value;
    $('on-call-week-label').textContent = value
      ? `${value.slice(0, 4)} 年第 ${isoWeekNumber(value)} 周`
      : '';
  }

  function minutesToTime(value) {
    const hours = Math.floor(value / 60);
    const minutes = value % 60;
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  }

  function weekdayLabel(value) {
    return {
      1: '周一',
      2: '周二',
      3: '周三',
      4: '周四',
      5: '周五',
      6: '周六',
      7: '周日',
    }[value] ?? value;
  }

  async function saveOnCall() {
    const organizationId = $('on-call-org').value;
    const userId = $('on-call-user').value;
    if (!organizationId || !userId) {
      showMessage('error', '请选择机构和值班人员');
      return;
    }
    const weekdays = Array.from(
      document.querySelectorAll('input[name="on-call-weekday"]:checked'),
    )
      .map((input) => input.value)
      .join(',');
    if (!weekdays) {
      showMessage('error', '请至少选择一个值班星期');
      return;
    }
    const startMinute = timeToMinutes($('on-call-start').value || '00:00');
    const endMinute = timeToMinutes($('on-call-end').value || '23:59');
    try {
      const path = editingOnCallId
        ? `/admin/staff/organizations/${organizationId}/on-call/${editingOnCallId}`
        : `/admin/staff/organizations/${organizationId}/on-call`;
      await api(path, {
        method: editingOnCallId ? 'PUT' : 'POST',
        body: JSON.stringify({
          userId,
          weekdays,
          startMinute: String(startMinute),
          endMinute: String(endMinute),
        }),
      });
      showMessage(
        'success',
        editingOnCallId ? '机构值班班次已更新。' : '机构值班班次已新增。',
      );
      resetOnCallForm();
      await loadOnCall();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function renderOnCallMapping() {
    const targetId = $('on-call-copy-target').value;
    const sourceUsers = [
      ...new Map(
        onCallEntries.map((entry) => [
          entry.userId,
          (directory.users ?? []).find((user) => user.id === entry.userId),
        ]),
      ).values(),
    ].filter(Boolean);
    if (!targetId || !sourceUsers.length) {
      $('on-call-mappings').innerHTML = '';
      return;
    }
    $('on-call-mappings').innerHTML = `<div class="table-wrap"><table><thead><tr><th>源机构人员</th><th>目标机构人员</th></tr></thead><tbody>${sourceUsers
      .map((sourceUser) => {
        const candidates = (directory.users ?? []).filter(
          (member) =>
            member.organizationId === targetId &&
            member.role === sourceUser.role,
        );
        return `<tr><td>${escapeHtml(sourceUser.name)}<div class="patient-id">${escapeHtml(roleLabel(sourceUser.role))}</div></td><td><select class="input on-call-mapping" data-source="${escapeHtml(sourceUser.id)}"><option value="">自动（同角色唯一）</option>${candidates
          .map(
            (member) =>
              `<option value="${escapeHtml(member.id)}">${escapeHtml(member.name)}</option>`,
          )
          .join('')}</select></td></tr>`;
      })
      .join('')}</tbody></table></div><p class="muted small">目标机构同角色多人时，请手工选择对应人员。</p>`;
  }

  async function copyOnCall() {
    const sourceOrganizationId = $('on-call-org').value;
    const targetOrganizationId = $('on-call-copy-target').value;
    if (!sourceOrganizationId || !targetOrganizationId) {
      showMessage('error', '请选择源机构和目标机构');
      return;
    }
    const mappings = {};
    document.querySelectorAll('.on-call-mapping').forEach((select) => {
      if (select.value) mappings[select.dataset.source] = select.value;
    });
    try {
      const result = await api(
        `/admin/staff/organizations/${sourceOrganizationId}/on-call/copy`,
        {
          method: 'POST',
          body: JSON.stringify({ targetOrganizationId, mappings }),
        },
      );
      showMessage('success', `已复制 ${result.copied} 个班次。`);
      await loadOnCall();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function exportOnCall(format) {
    const organizationId = $('on-call-org').value;
    if (!organizationId) {
      showMessage('error', '请先选择机构');
      return;
    }
    try {
      const weekStart = $('on-call-export-week').value;
      const response = await fetch(
        `/v1/admin/staff/organizations/${organizationId}/on-call/export?format=${format}&weekStart=${encodeURIComponent(weekStart)}`,
        { headers: { authorization: `Bearer ${session.token}` } },
      );
      if (!response.ok) throw new Error('导出失败');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `on-call-${weekStart}.${format}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function loadHolidays() {
    const start = $('on-call-export-week').value;
    if (!start) return;
    const date = new Date(`${start}T00:00:00`);
    date.setDate(date.getDate() + 6);
    const end = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    try {
      onCallHolidays = await api(
        `/admin/staff/holidays?from=${start}&to=${end}`,
      );
      $('holiday-list').innerHTML = onCallHolidays.length
        ? `<div class="table-wrap"><table><thead><tr><th>日期</th><th>名称</th><th>类型</th><th>操作</th></tr></thead><tbody>${onCallHolidays
            .map(
              (item) => `<tr><td>${escapeHtml(item.date)}</td><td>${escapeHtml(item.name)}</td><td>${item.kind === 'workday' ? '调休上班' : '法定节假日'}</td><td><button class="button secondary small-button holiday-delete" data-id="${escapeHtml(item.id)}" type="button">删除</button></td></tr>`,
            )
            .join('')}</tbody></table></div>`
        : '<p class="muted small">本周未配置节假日/调休。</p>';
      document.querySelectorAll('.holiday-delete').forEach((button) => {
        button.addEventListener('click', () => void deleteHoliday(button.dataset.id));
      });
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function saveHoliday() {
    const date = $('holiday-date').value;
    const name = $('holiday-name').value.trim();
    if (!date || !name) {
      showMessage('error', '请填写节假日日期和名称');
      return;
    }
    try {
      await api('/admin/staff/holidays', {
        method: 'POST',
        body: JSON.stringify({
          date,
          name,
          kind: $('holiday-kind').value,
        }),
      });
      showMessage('success', '节假日已保存。');
      $('holiday-name').value = '';
      await loadHolidays();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function importHolidays() {
    const lines = $('holiday-import-text')
      .value.split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (!lines.length) {
      showMessage('error', '请粘贴要导入的节假日');
      return;
    }
    const items = lines.map((line) => {
      const [date, name, rawKind] = line
        .split(/[,\t]/)
        .map((part) => part.trim());
      const kind =
        rawKind === 'workday' || rawKind === '调休上班'
          ? 'workday'
          : 'holiday';
      return { date, name, kind };
    });
    try {
      const result = await api('/admin/staff/holidays/import', {
        method: 'POST',
        body: JSON.stringify({ items }),
      });
      showMessage('success', `已导入 ${result.imported} 条节假日。`);
      $('holiday-import-text').value = '';
      await loadHolidays();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function previewHolidayFile() {
    const file = $('holiday-import-file').files[0];
    if (!file) {
      showMessage('error', '请选择 CSV 或 Excel 文件');
      return;
    }
    const form = new FormData();
    form.append('file', file);
    try {
      const response = await fetch(
        '/v1/admin/staff/holidays/import-preview',
        {
          method: 'POST',
          headers: { authorization: `Bearer ${session.token}` },
          body: form,
        },
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.message ?? '预览失败');
      holidayPreview = body;
      holidayPreviewTab = 'valid';
      holidayPreviewPage = 0;
      holidayPreviewSelected = new Set(body.items.map((_, index) => index));
      renderHolidayPreview();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function renderHolidayPreview() {
    if (!holidayPreview) {
      $('holiday-preview').innerHTML = '';
      return;
    }
    const { items, errors } = holidayPreview;
    const pageSize = 20;
    const active = holidayPreviewTab === 'valid' ? items : errors;
    const totalPages = Math.max(1, Math.ceil(active.length / pageSize));
    if (holidayPreviewPage >= totalPages) holidayPreviewPage = totalPages - 1;
    const start = holidayPreviewPage * pageSize;
    const pageRows = active.slice(start, start + pageSize);
    const validPageRows =
      holidayPreviewTab === 'valid'
        ? pageRows.map((item, offset) => ({ item, index: start + offset }))
        : [];
    $('holiday-preview').innerHTML = `
      <div class="panel-subsection">
        <div class="filter-bar">
          <button class="button ${holidayPreviewTab === 'valid' ? 'primary' : 'ghost'} small-button" id="holiday-tab-valid" type="button">有效行 ${items.length}</button>
          <button class="button ${holidayPreviewTab === 'errors' ? 'primary' : 'ghost'} small-button" id="holiday-tab-errors" type="button">错误行 ${errors.length}</button>
          <span class="muted small">已选 <strong id="holiday-selected-count">${holidayPreviewSelected.size}</strong> / ${items.length} 条</span>
        </div>
        <div class="table-wrap"><table><thead><tr>${
          holidayPreviewTab === 'valid'
            ? '<th><input id="holiday-select-page" type="checkbox" /></th><th>日期</th><th>名称</th><th>类型</th>'
            : '<th>行号</th><th>日期</th><th>名称</th><th>错误原因</th>'
        }</tr></thead><tbody>
          ${
            holidayPreviewTab === 'valid'
              ? validPageRows
                  .map(
                    ({ item, index }) =>
                      `<tr><td><input class="holiday-select-row" data-index="${index}" type="checkbox"${holidayPreviewSelected.has(index) ? ' checked' : ''} /></td><td>${escapeHtml(item.date)}</td><td>${escapeHtml(item.name)}</td><td>${item.kind === 'workday' ? '调休上班' : '法定节假日'}</td></tr>`,
                  )
                  .join('')
              : pageRows
                  .map(
                    (item) =>
                      `<tr><td>${item.row}</td><td>${escapeHtml(item.date || '—')}</td><td>${escapeHtml(item.name || '—')}</td><td class="danger">${escapeHtml(item.message)}</td></tr>`,
                  )
                  .join('')
          }
          ${pageRows.length ? '' : '<tr><td colspan="4" class="muted">没有数据</td></tr>'}
        </tbody></table></div>
        <div class="filter-bar">
          <button id="holiday-preview-prev" class="button ghost small-button" type="button"${holidayPreviewPage <= 0 ? ' disabled' : ''}>上一页</button>
          <span class="muted small">第 ${holidayPreviewPage + 1} / ${totalPages} 页</span>
          <button id="holiday-preview-next" class="button ghost small-button" type="button"${holidayPreviewPage >= totalPages - 1 ? ' disabled' : ''}>下一页</button>
          ${holidayPreviewTab === 'valid' ? '<button id="holiday-select-page-all" class="button ghost small-button" type="button">全选本页</button><button id="holiday-select-page-none" class="button ghost small-button" type="button">取消本页</button>' : ''}
        </div>
        <div class="filter-bar">
          <button id="holiday-import-confirm" class="button primary" type="button"${holidayPreviewSelected.size ? '' : ' disabled'}>确认导入已选 ${holidayPreviewSelected.size} 条</button>
          <button id="holiday-import-cancel" class="button ghost" type="button">取消</button>
          ${errors.length ? '<button id="holiday-import-errors" class="button ghost" type="button">下载错误行</button>' : ''}
        </div>
      </div>`;
    $('holiday-tab-valid').onclick = () => {
      holidayPreviewTab = 'valid';
      holidayPreviewPage = 0;
      renderHolidayPreview();
    };
    $('holiday-tab-errors').onclick = () => {
      holidayPreviewTab = 'errors';
      holidayPreviewPage = 0;
      renderHolidayPreview();
    };
    $('holiday-preview-prev').onclick = () => {
      holidayPreviewPage -= 1;
      renderHolidayPreview();
    };
    $('holiday-preview-next').onclick = () => {
      holidayPreviewPage += 1;
      renderHolidayPreview();
    };
    if (holidayPreviewTab === 'valid') {
      const selectPage = $('holiday-select-page');
      const pageIndices = validPageRows.map((row) => row.index);
      selectPage.checked =
        pageIndices.length > 0 &&
        pageIndices.every((index) => holidayPreviewSelected.has(index));
      selectPage.onchange = () => {
        for (const index of pageIndices) {
          if (selectPage.checked) holidayPreviewSelected.add(index);
          else holidayPreviewSelected.delete(index);
        }
        renderHolidayPreview();
      };
      $('holiday-select-page-all').onclick = () => {
        for (const index of pageIndices) holidayPreviewSelected.add(index);
        renderHolidayPreview();
      };
      $('holiday-select-page-none').onclick = () => {
        for (const index of pageIndices) holidayPreviewSelected.delete(index);
        renderHolidayPreview();
      };
      document.querySelectorAll('.holiday-select-row').forEach((input) => {
        input.onchange = () => {
          const index = Number(input.dataset.index);
          if (input.checked) holidayPreviewSelected.add(index);
          else holidayPreviewSelected.delete(index);
          $('holiday-selected-count').textContent = String(
            holidayPreviewSelected.size,
          );
          $('holiday-import-confirm').disabled =
            holidayPreviewSelected.size === 0;
          $('holiday-import-confirm').textContent = `确认导入已选 ${holidayPreviewSelected.size} 条`;
        };
      });
    }
    $('holiday-import-confirm').onclick = confirmHolidayImport;
    $('holiday-import-cancel').onclick = () => {
      holidayPreview = null;
      holidayPreviewSelected = new Set();
      renderHolidayPreview();
    };
    if (errors.length) {
      $('holiday-import-errors').onclick = downloadHolidayErrors;
    }
  }

  async function confirmHolidayImport() {
    if (!holidayPreview) return;
    const items = holidayPreview.items.filter((_, index) =>
      holidayPreviewSelected.has(index),
    );
    if (!items.length) {
      showMessage('error', '请至少选择一条有效行');
      return;
    }
    try {
      const result = await api('/admin/staff/holidays/import', {
        method: 'POST',
        body: JSON.stringify({ items }),
      });
      showMessage('success', `已导入 ${result.imported} 条节假日。`);
      holidayPreview = null;
      holidayPreviewSelected = new Set();
      $('holiday-import-file').value = '';
      renderHolidayPreview();
      await loadHolidays();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function downloadHolidayErrors() {
    if (!holidayPreview?.errors.length) return;
    const csv = [
      '行号,日期,名称,错误',
      ...holidayPreview.errors.map((item) =>
        [item.row, item.date, item.name, item.message]
          .map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`)
          .join(','),
      ),
    ].join('\n');
    const blob = new Blob([`\uFEFF${csv}`], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'holiday-import-errors.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function uploadHolidayFile() {
    const file = $('holiday-import-file').files[0];
    if (!file) {
      showMessage('error', '请选择 CSV 或 Excel 文件');
      return;
    }
    const form = new FormData();
    form.append('file', file);
    try {
      const response = await fetch('/v1/admin/staff/holidays/import-file', {
        method: 'POST',
        headers: { authorization: `Bearer ${session.token}` },
        body: form,
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message ?? '导入失败');
      showMessage('success', `已导入 ${body.imported} 条节假日。`);
      $('holiday-import-file').value = '';
      await loadHolidays();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function deleteHoliday(id) {
    try {
      await api(`/admin/staff/holidays/${id}`, { method: 'DELETE' });
      showMessage('success', '节假日已删除。');
      await loadHolidays();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function loadOrgLogo() {
    const organizationId = $('on-call-org').value;
    const preview = $('org-logo-preview');
    if (!organizationId) {
      preview.hidden = true;
      return;
    }
    try {
      const response = await fetch(
        `/v1/admin/staff/organizations/${organizationId}/logo`,
        { headers: { authorization: `Bearer ${session.token}` } },
      );
      if (!response.ok) {
        preview.hidden = true;
        return;
      }
      const blob = await response.blob();
      if (preview.dataset.url) URL.revokeObjectURL(preview.dataset.url);
      preview.src = URL.createObjectURL(blob);
      preview.dataset.url = preview.src;
      preview.hidden = false;
    } catch {
      preview.hidden = true;
    }
  }

  async function uploadOrgLogo() {
    const organizationId = $('on-call-org').value;
    const file = $('org-logo-file').files[0];
    if (!organizationId || !file) {
      showMessage('error', '请选择机构和 Logo 文件');
      return;
    }
    const form = new FormData();
    form.append('file', file);
    try {
      const response = await fetch(
        `/v1/admin/staff/organizations/${organizationId}/logo`,
        {
          method: 'POST',
          headers: { authorization: `Bearer ${session.token}` },
          body: form,
        },
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.message ?? '上传失败');
      const size = body.width
        ? `（${body.width}×${body.height}）`
        : '';
      const warning = body.warnings?.length
        ? ` ${body.warnings.join('；')}`
        : '';
      showMessage('success', `机构 Logo 已保存${size}。${warning}`);
      $('org-logo-file').value = '';
      await loadOrgLogo();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function deleteOrgLogo() {
    const organizationId = $('on-call-org').value;
    if (!organizationId) return;
    try {
      await api(`/admin/staff/organizations/${organizationId}/logo`, {
        method: 'DELETE',
      });
      showMessage('success', '机构 Logo 已删除。');
      await loadOrgLogo();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function loadOnCallTemplates() {
    try {
      onCallTemplates = await api('/admin/staff/on-call-templates');
      $('on-call-template-select').innerHTML =
        '<option value="">选择模板</option>' +
        onCallTemplates
          .map(
            (template) =>
              `<option value="${escapeHtml(template.id)}">${escapeHtml(template.name)}</option>`,
          )
          .join('');
      $('on-call-template-list').innerHTML = onCallTemplates.length
        ? `<div class="table-wrap"><table><thead><tr><th>模板</th><th>班次数</th><th>创建时间</th><th>操作</th></tr></thead><tbody>${onCallTemplates
            .map(
              (template) => `<tr><td>${escapeHtml(template.name)}</td><td>${template.shifts.length}</td><td>${formatDate(template.createdAt)}</td><td class="row-actions"><button class="button ghost small-button template-edit" data-id="${escapeHtml(template.id)}" type="button">改名</button><button class="button ghost small-button template-content" data-id="${escapeHtml(template.id)}" type="button">编辑内容</button><button class="button secondary small-button template-delete" data-id="${escapeHtml(template.id)}" type="button">删除</button></td></tr>`,
            )
            .join('')}</tbody></table></div>`
        : '<p class="muted small">暂未保存排班模板。</p>';
      renderOnCallTemplateMapping();
      document.querySelectorAll('.template-edit').forEach((button) => {
        button.addEventListener('click', () => void renameTemplate(button.dataset.id));
      });
      document.querySelectorAll('.template-content').forEach((button) => {
        button.addEventListener('click', () => openTemplateEditor(button.dataset.id));
      });
      document.querySelectorAll('.template-delete').forEach((button) => {
        button.addEventListener('click', () => void deleteTemplate(button.dataset.id));
      });
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function saveOnCallTemplate() {
    const organizationId = $('on-call-org').value;
    const name = $('on-call-template-name').value.trim();
    if (!organizationId || !name) {
      showMessage('error', '请选择机构并填写模板名称');
      return;
    }
    try {
      await api('/admin/staff/on-call-templates', {
        method: 'POST',
        body: JSON.stringify({ name, sourceOrganizationId: organizationId }),
      });
      showMessage('success', '排班模板已保存。');
      $('on-call-template-name').value = '';
      await loadOnCallTemplates();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function addTemplateRow(shift = {}) {
    const row = document.createElement('div');
    row.className = 'filter-bar template-shift-row';
    row.innerHTML = `
      <label class="filter-field"><span>角色</span><select class="input template-role">
        <option value="gp"${shift.role === 'gp' ? ' selected' : ''}>全科医师</option>
        <option value="specialist"${shift.role === 'specialist' ? ' selected' : ''}>专科医师</option>
        <option value="org_admin"${shift.role === 'org_admin' ? ' selected' : ''}>机构管理员</option>
      </select></label>
      <label class="filter-field"><span>星期（1-7，逗号分隔）</span><input class="input template-weekdays" value="${escapeHtml(shift.weekdays ?? '1,2,3,4,5')}" /></label>
      <label class="filter-field"><span>开始</span><input class="input template-start" type="time" value="${minutesToTime(shift.startMinute ?? 480)}" /></label>
      <label class="filter-field"><span>结束</span><input class="input template-end" type="time" value="${shift.endMinute >= 1440 ? '23:59' : minutesToTime(shift.endMinute ?? 1080)}" /></label>
      <button class="button ghost small-button template-row-remove" type="button">删除</button>`;
    row.querySelector('.template-row-remove').addEventListener('click', () => row.remove());
    $('on-call-template-rows').appendChild(row);
  }

  function openTemplateEditor(id) {
    const template = onCallTemplates.find((item) => item.id === id);
    if (!template) return;
    editingTemplateId = id;
    $('on-call-template-rows').innerHTML = '';
    for (const shift of template.shifts) addTemplateRow(shift);
    $('on-call-template-editor').hidden = false;
  }

  function closeTemplateEditor() {
    editingTemplateId = '';
    $('on-call-template-editor').hidden = true;
    $('on-call-template-rows').innerHTML = '';
  }

  async function saveTemplateContent() {
    const template = onCallTemplates.find(
      (item) => item.id === editingTemplateId,
    );
    if (!template) return;
    const rows = Array.from(
      document.querySelectorAll('.template-shift-row'),
    );
    const shifts = rows.map((row) => ({
      role: row.querySelector('.template-role').value,
      weekdays: row.querySelector('.template-weekdays').value.trim(),
      startMinute: timeToMinutes(row.querySelector('.template-start').value || '00:00'),
      endMinute: timeToMinutes(row.querySelector('.template-end').value || '23:59'),
    }));
    if (!shifts.length) {
      showMessage('error', '模板至少需要一个班次');
      return;
    }
    try {
      await api(`/admin/staff/on-call-templates/${editingTemplateId}`, {
        method: 'PUT',
        body: JSON.stringify({ name: template.name, shifts }),
      });
      showMessage('success', '模板内容已更新。');
      closeTemplateEditor();
      await loadOnCallTemplates();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function renameTemplate(id) {
    const template = onCallTemplates.find((item) => item.id === id);
    if (!template) return;
    const name = window.prompt('修改模板名称', template.name);
    if (!name || name.trim() === template.name) return;
    try {
      await api(`/admin/staff/on-call-templates/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ name: name.trim() }),
      });
      showMessage('success', '模板名称已更新。');
      await loadOnCallTemplates();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function deleteTemplate(id) {
    const template = onCallTemplates.find((item) => item.id === id);
    if (!template || !window.confirm(`确定删除模板“${template.name}”？`)) return;
    try {
      await api(`/admin/staff/on-call-templates/${id}`, { method: 'DELETE' });
      showMessage('success', '模板已删除。');
      await loadOnCallTemplates();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function renderOnCallTemplateMapping() {
    const organizationId = $('on-call-org').value;
    const template = onCallTemplates.find(
      (item) => item.id === $('on-call-template-select').value,
    );
    if (!organizationId || !template) {
      $('on-call-template-mappings').innerHTML = '';
      return;
    }
    const roles = [...new Set(template.shifts.map((shift) => shift.role))];
    $('on-call-template-mappings').innerHTML =
      `<div class="table-wrap"><table><thead><tr><th>模板角色</th><th>目标机构人员</th></tr></thead><tbody>${roles
        .map((role) => {
          const candidates = (directory.users ?? []).filter(
            (member) =>
              member.organizationId === organizationId &&
              member.role === role,
          );
          return `<tr><td>${escapeHtml(role)}</td><td><select class="input template-mapping" data-role="${escapeHtml(role)}"><option value="">自动（同角色唯一）</option>${candidates
            .map(
              (member) =>
                `<option value="${escapeHtml(member.id)}">${escapeHtml(member.name)}</option>`,
            )
            .join('')}</select></td></tr>`;
        })
        .join('')}</tbody></table></div><p class="muted small">目标机构同角色多人时，请手工选择对应人员。</p>`;
  }

  async function applyOnCallTemplate() {
    const organizationId = $('on-call-org').value;
    const templateId = $('on-call-template-select').value;
    if (!organizationId || !templateId) {
      showMessage('error', '请选择机构和模板');
      return;
    }
    const mappings = {};
    document.querySelectorAll('.template-mapping').forEach((select) => {
      if (select.value) mappings[select.dataset.role] = select.value;
    });
    try {
      const result = await api(
        `/admin/staff/organizations/${organizationId}/on-call/apply-template`,
        {
          method: 'POST',
          body: JSON.stringify({ templateId, mappings }),
        },
      );
      showMessage('success', `已套用 ${result.applied} 个班次。`);
      await loadOnCall();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function deleteOnCall(id) {
    const organizationId = $('on-call-org').value;
    if (!organizationId) return;
    try {
      await api(
        `/admin/staff/organizations/${organizationId}/on-call/${id}`,
        { method: 'DELETE' },
      );
      if (editingOnCallId === id) resetOnCallForm();
      showMessage('success', '值班配置已删除。');
      await loadOnCall();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function bindPatientOrganization() {
    const userId = $('patient-bind-user').value;
    if (!userId) {
      showMessage('error', '没有可调整的患者');
      return;
    }
    try {
      const result = await api(`/admin/patient-bindings/${userId}`, {
        method: 'PUT',
        body: JSON.stringify({
          organizationId: $('patient-bind-target').value || undefined,
        }),
      });
      showMessage(
        'success',
        result.organizationName
          ? `患者已转入：${result.organizationName}`
          : '患者已解除机构绑定',
      );
      await loadDirectory();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function organizationIndex(organizations) {
    return new Map((organizations ?? []).map((org) => [org.id, org]));
  }

  function districtNodeFor(org, index) {
    let current = org;
    const seen = new Set();
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      if (current.adminLevel === 'district_health') return current;
      current = current.adminParentId
        ? index.get(current.adminParentId)
        : null;
    }
    return null;
  }

  function districtLabelFor(org, index) {
    if (org.adminLevel === 'city_health') return '广州市';
    const district = districtNodeFor(org, index);
    if (district) {
      return district.name
        .replace(/^广州市/, '')
        .replace(/卫生健康局$/, '');
    }
    return org.regionCode ?? '未分区';
  }

  function parentNameFor(org, index) {
    return org.adminParentId
      ? index.get(org.adminParentId)?.name ?? org.adminParentId
      : '—';
  }

  function renderDistrictSummary(organizations) {
    const index = organizationIndex(organizations);
    const districts = (organizations ?? [])
      .filter((org) => org.adminLevel === 'district_health')
      .sort((a, b) =>
        String(a.regionCode ?? '').localeCompare(String(b.regionCode ?? '')),
      );
    const rows = districts.map((district) => {
      const members = (organizations ?? []).filter(
        (org) =>
          org.id !== district.id &&
          districtNodeFor(org, index)?.id === district.id,
      );
      const count = (level) =>
        members.filter((org) => org.adminLevel === level).length;
      return {
        district,
        tertiary: count('tertiary'),
        secondary: count('secondary'),
        primary: count('primary'),
        total: members.filter((org) =>
          ['hospital', 'primary_care'].includes(org.type),
        ).length,
      };
    });
    return `<div class="config-card">
      <div class="row-between">
        <h3>行政区划与医疗层级</h3>
        <span class="muted small">共 ${rows.length} 个区</span>
      </div>
      <p class="muted small">按机构地址所在行政区归集；一级机构按社区卫生服务中心统计。</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>行政区</th><th>三级</th><th>二级</th><th>一级</th><th>医疗机构合计</th></tr></thead>
          <tbody>${rows
            .map(
              (row) => `<tr>
                <td><strong>${escapeHtml(
                  row.district.name
                    .replace(/^广州市/, '')
                    .replace(/卫生健康局$/, ''),
                )}</strong></td>
                <td>${row.tertiary}</td>
                <td>${row.secondary}</td>
                <td>${row.primary}</td>
                <td>${row.total}</td>
              </tr>`,
            )
            .join('')}</tbody>
        </table>
      </div>
    </div>`;
  }

  function directoryOrgStatus(org) {
    if (org.verifiedAt) return { key: 'verified', label: '已核验' };
    if (!org.address) return { key: 'missing-address', label: '地址待补' };
    if (!org.phone || org.phoneStatus === 'needs_verification') {
      return { key: 'needs-verification', label: '电话待核实' };
    }
    if (org.source === 'managed') return { key: 'managed', label: '已建账' };
    return { key: 'complete', label: '信息完整' };
  }

  function directoryFilteredOrganizations() {
    const orgs = directory?.organizations ?? [];
    const index = organizationIndex(orgs);
    const term = directoryQuery.search.trim().toLowerCase();
    return orgs.filter((org) => {
      const district = districtLabelFor(org, index);
      if (directoryQuery.district && district !== directoryQuery.district) {
        return false;
      }
      if (directoryQuery.level) {
        if (directoryQuery.level === 'other') {
          if (['tertiary', 'secondary', 'primary'].includes(org.adminLevel)) {
            return false;
          }
        } else if (org.adminLevel !== directoryQuery.level) {
          return false;
        }
      }
      if (directoryFavoriteOnly && !directoryFavorites.has(org.id)) {
        return false;
      }
      if (directoryRecentOnly && !directoryRecent.includes(org.id)) {
        return false;
      }
      if (directoryQuery.status) {
        const complete = ['complete', 'managed', 'verified'].includes(
          directoryOrgStatus(org).key,
        );
        if (directoryQuery.status === 'complete' && !complete) return false;
        if (directoryQuery.status === 'incomplete' && complete) return false;
      }
      if (!term) return true;
      return [org.name, org.id, org.address, org.phone, district]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));
    });
  }

  function exportDirectoryCsv() {
    const orgs = directoryFilteredOrganizations();
    const index = organizationIndex(directory?.organizations ?? []);
    const rows = [
      ['机构名称', '机构ID', '行政区', '层级', '类型', '上级机构', '地址', '电话', '数据状态', '来源'],
      ...orgs.map((org) => [
        org.name,
        org.id,
        districtLabelFor(org, index),
        organizationLevelLabel(org.adminLevel) || '',
        organizationTypeLabel(org.type),
        parentNameFor(org, index),
        org.address ?? '',
        org.phone ?? '',
        directoryOrgStatus(org).label,
        org.source === 'managed' ? '已建账' : '目录配置',
      ]),
    ];
    const csv = rows
      .map((row) =>
        row
          .map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`)
          .join(','),
      )
      .join('\r\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `organization-directory-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  function renderProfileChanges() {
    if (!profileChanges.length) return '';
    const canReview = ['sys_admin', 'city_admin', 'district_admin'].includes(
      session?.user?.role,
    );
    const pendingCount = profileChanges.filter(
      (change) => change.status === 'pending',
    ).length;
    const visible =
      profileChangeFilter === 'all'
        ? profileChanges
        : profileChanges.filter(
            (change) => change.status === profileChangeFilter,
          );
    const statusBadge = (status) => {
      if (status === 'approved') return '<span class="dir-badge verified">已通过</span>';
      if (status === 'rejected') return '<span class="dir-badge missing-address">已驳回</span>';
      return '<span class="dir-badge needs-verification">待审核</span>';
    };
    const tabs = [
      ['pending', `待审核 ${pendingCount}`],
      ['approved', '已通过'],
      ['rejected', '已驳回'],
      ['all', '全部'],
    ];
    return `<div class="config-card profile-review-card">
      <div class="row-between">
        <div>
          <h3>机构资料变更审核</h3>
          <p class="muted small">提交后不立即生效；由市级或区县管理员复核通过后写入机构档案。提交人不能审核自己的变更。</p>
        </div>
        <span class="dir-badge needs-verification">${pendingCount} 项待处理</span>
      </div>
      <div class="profile-change-tabs">
        ${tabs.map(([key, label]) => `<button type="button" class="change-filter${profileChangeFilter === key ? ' active' : ''}" data-change-filter="${key}">${label}</button>`).join('')}
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>机构</th><th>申请变更</th><th>提交人 / 时间</th><th>审核状态</th><th>操作</th></tr></thead>
          <tbody>
            ${visible.length ? visible.map((change) => `<tr>
              <td><strong>${escapeHtml(change.organizationName ?? change.organizationId)}</strong><div class="patient-id">${escapeHtml(change.organizationId)}</div></td>
              <td class="profile-change-values">
                <div>${escapeHtml(change.payload.address || '地址清空')}</div>
                <div class="patient-id">${escapeHtml(change.payload.phone || '电话未填')} · ${change.payload.verified ? '申请核验' : '未申请核验'}</div>
                ${change.payload.directoryNote ? `<div class="patient-id">${escapeHtml(change.payload.directoryNote)}</div>` : ''}
              </td>
              <td>${escapeHtml(change.requestedBy)}<div class="patient-id">${escapeHtml(formatDate(change.requestedAt))}</div><div class="patient-id">${change.ageHours ?? 0} 小时 · ${change.sla === 'overdue' ? '已超时' : change.sla === 'warning' ? '待审偏久' : '时限正常'}</div></td>
              <td>${statusBadge(change.status)}
                ${change.status !== 'pending' ? `<div class="patient-id">${escapeHtml(change.reviewedBy ?? '')} ${change.reviewedAt ? escapeHtml(formatDate(change.reviewedAt)) : ''}</div>` : ''}
                ${change.reviewNote ? `<div class="patient-id">${escapeHtml(change.reviewNote)}</div>` : ''}
              </td>
              <td>
                ${change.status === 'pending'
                  ? `<button class="row-action" type="button" data-remind-change="${escapeHtml(change.id)}">催办</button>
                     ${canReview && change.requestedBy !== session?.user?.id
                       ? `<button class="row-action" type="button" data-review-change="${escapeHtml(change.id)}" data-decision="approved">通过</button>
                          <button class="row-action danger" type="button" data-review-change="${escapeHtml(change.id)}" data-decision="rejected">驳回</button>`
                       : '<span class="muted small">等待他人复核</span>'}`
                  : '—'}
              </td>
            </tr>`).join('') : `<tr><td colspan="5" class="muted small">当前筛选下没有记录</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>`;
  }

  function profileFormPayload() {
    const verified = Boolean($('org-profile-verified').checked);
    return {
      address: $('org-profile-address').value.trim(),
      phone: $('org-profile-phone').value.trim(),
      phoneStatus: verified ? 'verified' : $('org-profile-phone-status').value,
      directoryNote: $('org-profile-note').value.trim(),
      verified,
    };
  }

  function openOrganizationProfile(organizationId) {

    const org = (directory?.organizations ?? []).find(
      (item) => item.id === organizationId,
    );
    const dialog = $('org-profile-dialog');
    if (!org || !dialog) return;
    dialog.dataset.organizationId = organizationId;
    $('org-profile-title').textContent = `编辑机构 · ${org.name}`;
    $('org-profile-meta').textContent =
      `${org.id} · ${organizationLevelLabel(org.adminLevel) || '未定级'} · ${organizationTypeLabel(org.type)}`;
    $('org-profile-address').value = org.address ?? '';
    $('org-profile-phone').value = org.phone ?? '';
    $('org-profile-phone-status').value =
      org.phoneStatus || (org.phone ? 'from_2025_04_cdc' : 'needs_verification');
    $('org-profile-verified').checked = Boolean(org.verifiedAt);
    $('org-profile-note').value = org.directoryNote ?? '';
    dialog.showModal();
  }

  async function saveOrganizationProfile() {
    const dialog = $('org-profile-dialog');
    const organizationId = dialog?.dataset.organizationId;
    if (!organizationId) return;
    const verified = Boolean($('org-profile-verified').checked);
    const payload = {
      address: $('org-profile-address').value.trim(),
      phone: $('org-profile-phone').value.trim(),
      phoneStatus: verified ? 'verified' : $('org-profile-phone-status').value,
      directoryNote: $('org-profile-note').value.trim(),
      verified,
    };
    try {
      await api(
        `/admin/maintenance/organizations/${encodeURIComponent(organizationId)}/profile`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        },
      );
      dialog.close();
      showMessage('success', '机构信息已保存，并记录变更审计。');
      await loadDirectory();
    } catch (error) {
      showMessage(
        'error',
        `保存失败：${error instanceof Error ? error.message : '未知错误'}`,
      );
    }
  }

  async function submitOrganizationProfile() {
    const dialog = $('org-profile-dialog');
    const organizationId = dialog?.dataset.organizationId;
    if (!organizationId) return;
    try {
      await api(
        `/admin/maintenance/organizations/${encodeURIComponent(organizationId)}/profile-changes`,
        { method: 'POST', body: JSON.stringify(profileFormPayload()) },
      );
      dialog.close();
      showMessage('success', '机构变更已提交审核，审核通过后生效。');
      await loadDirectory();
    } catch (error) {
      showMessage(
        'error',
        `提交失败：${error instanceof Error ? error.message : '未知错误'}`,
      );
    }
  }

  async function reviewOrganizationProfileChange(changeId, decision) {
    const note = window.prompt(
      decision === 'approved' ? '复核意见（可留空）' : '驳回原因',
      '',
    );
    if (note === null) return;
    try {
      await api(
        `/admin/maintenance/organization-profile-changes/${encodeURIComponent(changeId)}/${decision}`,
        { method: 'POST', body: JSON.stringify({ note }) },
      );
      showMessage(
        'success',
        decision === 'approved' ? '变更已通过并写入机构档案。' : '变更已驳回。',
      );
      await loadDirectory();
    } catch (error) {
      showMessage(
        'error',
        `审核失败：${error instanceof Error ? error.message : '未知错误'}`,
      );
    }
  }

  async function remindOrganizationProfileChange(changeId) {
    try {
      await api(
        `/admin/maintenance/organization-profile-changes/${encodeURIComponent(changeId)}/remind`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      showMessage('success', '已向审核人发送催办通知。');
      await loadDirectory();
    } catch (error) {
      showMessage(
        'error',
        `催办失败：${error instanceof Error ? error.message : '未知错误'}`,
      );
    }
  }

  async function migrateLocalFavorites() {
    const pending = [...directoryLocalFavorites].filter(
      (id) => !directoryFavorites.has(id),
    );
    let migrated = 0;
    for (const id of pending) {
      try {
        await api(
          `/admin/maintenance/organizations/${encodeURIComponent(id)}/favorite`,
          { method: 'POST' },
        );
        directoryFavorites.add(id);
        migrated += 1;
      } catch {
        // Keep the remaining local favorites for a later retry.
      }
    }
    directoryLocalFavorites = new Set(
      [...directoryLocalFavorites].filter((id) => !directoryFavorites.has(id)),
    );
    localStorage.setItem(
      'cc.admin.directory.favorites',
      JSON.stringify([...directoryFavorites]),
    );
    showMessage('success', `已迁移 ${migrated} 个本地收藏。`);
    renderDirectory();
  }

  async function toggleDirectoryFavorite(organizationId, button) {
    const wasFavorite = directoryFavorites.has(organizationId);
    try {
      await api(
        `/admin/maintenance/organizations/${encodeURIComponent(organizationId)}/favorite`,
        { method: wasFavorite ? 'DELETE' : 'POST' },
      );
      if (wasFavorite) directoryFavorites.delete(organizationId);
      else directoryFavorites.add(organizationId);
      localStorage.setItem(
        'cc.admin.directory.favorites',
        JSON.stringify([...directoryFavorites]),
      );
      if (directoryFavoriteOnly) {
        renderDirectory();
      } else {
        button.classList.toggle('active', !wasFavorite);
        button.textContent = wasFavorite ? '☆' : '★';
        const chip = document.querySelector('[data-favorite-filter]');
        if (chip) chip.innerHTML = `常用 <span>${directoryFavorites.size}</span>`;
      }
    } catch (error) {
      showMessage(
        'error',
        `收藏失败：${error instanceof Error ? error.message : '未知错误'}`,
      );
    }
  }

  function bindDirectoryFilters() {



    const apply = () => {
      directoryQuery.search = ($('directory-search')?.value ?? '').trim();
      directoryQuery.district = $('directory-district')?.value ?? '';
      directoryQuery.level = $('directory-level')?.value ?? '';
      directoryQuery.status = $('directory-status')?.value ?? '';
      directoryQuery.page = 1;
      renderDirectory();
    };
    $('directory-search')?.addEventListener('change', apply);
    $('directory-search')?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') apply();
    });
    for (const id of ['directory-district', 'directory-level', 'directory-status']) {
      $(id)?.addEventListener('change', apply);
    }
    $('directory-search-btn')?.addEventListener('click', apply);
    $('directory-export')?.addEventListener('click', exportDirectoryCsv);
    for (const button of document.querySelectorAll('[data-edit-org]')) {
      button.onclick = () => openOrganizationProfile(button.dataset.editOrg);
    }
    $('org-profile-close').onclick = () => $('org-profile-dialog').close();
    $('org-profile-cancel').onclick = () => $('org-profile-dialog').close();
    $('org-profile-save').onclick = saveOrganizationProfile;
    $('org-profile-submit').onclick = submitOrganizationProfile;
    for (const button of document.querySelectorAll('[data-district-chip]')) {
      button.onclick = () => {
        directoryQuery.district = button.dataset.districtChip ?? '';
        directoryQuery.page = 1;
        renderDirectory();
      };
    }
    $('directory-sort')?.addEventListener('change', (event) => {
      directorySort = event.target.value === 'name' ? 'name' : 'default';
      localStorage.setItem('cc.admin.directory.sort', directorySort);
      renderDirectory();
    });
    for (const button of document.querySelectorAll('[data-remove-recent]')) {
      button.onclick = async () => {
        const id = button.dataset.removeRecent;
        if (!id) return;
        try {
          await api(
            `/admin/maintenance/organization-recent-visits/${encodeURIComponent(id)}`,
            { method: 'DELETE' },
          );
          directoryRecent = directoryRecent.filter((item) => item !== id);
          directoryRecentVisits.delete(id);
          localStorage.setItem(
            'cc.admin.directory.recent',
            JSON.stringify(directoryRecent),
          );
          renderDirectory();
        } catch (error) {
          showMessage('error', `移除失败：${error instanceof Error ? error.message : '未知错误'}`);
        }
      };
    }
    for (const button of document.querySelectorAll('[data-quick-org]')) {
      button.onclick = () => {
        const org = (directory?.organizations ?? []).find(
          (item) => item.id === button.dataset.quickOrg,
        );
        if (!org) return;
        directoryQuery.search = org.name;
        directoryQuery.district = '';
        directoryQuery.level = '';
        directoryQuery.status = '';
        directoryQuery.page = 1;
        directoryFavoriteOnly = false;
        directoryRecentOnly = false;
        renderDirectory();
      };
    }
    $('directory-clear-recent')?.addEventListener('click', async () => {
      try {
        await api('/admin/maintenance/organization-recent-visits', {
          method: 'DELETE',
        });
        directoryRecent = [];
        localStorage.setItem('cc.admin.directory.recent', '[]');
        renderDirectory();
      } catch (error) {
        showMessage('error', `清空失败：${error instanceof Error ? error.message : '未知错误'}`);
      }
    });
    for (const button of document.querySelectorAll('[data-recent-filter]')) {
      button.onclick = () => {
        directoryRecentOnly = !directoryRecentOnly;
        renderDirectory();
      };
    }
    $('directory-migrate-favorites')?.addEventListener('click', migrateLocalFavorites);
    $('directory-dismiss-migration')?.addEventListener('click', () => {
      directoryMigrationDismissed = true;
      renderDirectory();
    });
    for (const button of document.querySelectorAll('[data-favorite-filter]')) {
      button.onclick = () => {
        directoryFavoriteOnly = !directoryFavoriteOnly;
        renderDirectory();
      };
    }
    for (const button of document.querySelectorAll('[data-favorite-org]')) {
      button.onclick = () => {
        const id = button.dataset.favoriteOrg;
        if (id) void toggleDirectoryFavorite(id, button);
      };
    }
    for (const button of document.querySelectorAll('[data-level-chip]')) {
      button.onclick = () => {
        directoryQuery.level = button.dataset.levelChip ?? '';
        directoryQuery.page = 1;
        renderDirectory();
      };
    }
    for (const details of document.querySelectorAll('.directory-district-group')) {
      details.querySelector('summary')?.addEventListener('click', () => {
        setTimeout(() => {
          const label = details.dataset.district;
          if (!label) return;
          if (details.open) directoryExpanded.add(label);
          else directoryExpanded.delete(label);
          localStorage.setItem(
            'cc.admin.directory.expanded',
            JSON.stringify([...directoryExpanded]),
          );
        }, 0);
      });
    }
    for (const button of document.querySelectorAll('[data-change-filter]')) {
      button.onclick = () => {
        profileChangeFilter = button.dataset.changeFilter;
        renderDirectory();
      };
    }
    for (const button of document.querySelectorAll('[data-remind-change]')) {
      button.onclick = () => remindOrganizationProfileChange(button.dataset.remindChange);
    }
    for (const button of document.querySelectorAll('[data-review-change]')) {
      button.onclick = () =>
        reviewOrganizationProfileChange(
          button.dataset.reviewChange,
          button.dataset.decision,
        );
    }
    $('directory-page-prev')?.addEventListener('click', () => {
      if (directoryQuery.page > 1) {
        directoryQuery.page -= 1;
        renderDirectory();
      }
    });
    $('directory-page-next')?.addEventListener('click', () => {
      directoryQuery.page += 1;
      renderDirectory();
    });
  }

  function relativeVisitTime(value) {
    if (!value) return '';
    const elapsed = Date.now() - new Date(value).getTime();
    if (!Number.isFinite(elapsed) || elapsed < 0) return '';
    const minutes = Math.floor(elapsed / 60_000);
    if (minutes < 1) return '刚刚';
    if (minutes < 60) return `${minutes} 分钟前`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} 小时前`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days} 天前`;
    return formatDate(value);
  }

  function renderMyOrganizations(allOrganizations, index) {
    const favorites = allOrganizations.filter((org) =>
      directoryFavorites.has(org.id),
    );
    const recent = directoryRecent
      .map((id) => allOrganizations.find((org) => org.id === id))
      .filter(Boolean);
    if (!favorites.length && !recent.length) return '';
    const card = (org, kind, visitedAt) => `<div class="my-org-card">
      <button type="button" class="my-org-main" data-quick-org="${escapeHtml(org.id)}">
        <span class="my-org-kind">${kind}</span>
        <strong>${escapeHtml(org.name)}</strong>
        <small>${escapeHtml(districtLabelFor(org, index))} · ${escapeHtml(organizationLevelLabel(org.adminLevel) || '未定级')}${visitedAt ? ` · ${escapeHtml(relativeVisitTime(visitedAt))}` : ''}</small>
      </button>
      ${kind === '最近' ? `<button type="button" class="my-org-remove" title="移除最近访问" data-remove-recent="${escapeHtml(org.id)}">×</button>` : ''}
    </div>`;
    return `<div class="my-org-panel">
      <div class="my-org-head">
        <div>
          <h3>我的机构</h3>
          <p class="muted small">收藏和最近访问的机构，点击直接定位。</p>
        </div>
        <span class="muted small">${favorites.length} 收藏 · ${recent.length} 最近</span>
      </div>
      <div class="my-org-columns">
        <section>
          <h4>常用机构</h4>
          <div class="my-org-list">${favorites.length ? favorites.map((org) => card(org, '收藏')).join('') : '<span class="muted small">暂无收藏</span>'}</div>
        </section>
        <section>
          <h4>最近访问</h4>
          <div class="my-org-list">${recent.length ? recent.map((org) => card(org, '最近', directoryRecentVisits.get(org.id))).join('') : '<span class="muted small">暂无最近访问</span>'}</div>
        </section>
      </div>
    </div>`;
  }

  function renderDirectoryMigrationBanner() {
    if (directoryMigrationDismissed) return '';
    const pending = [...directoryLocalFavorites].filter(
      (id) => !directoryFavorites.has(id),
    );
    if (!pending.length) return '';
    return `<div class="directory-migration-banner">
      <div>检测到 ${pending.length} 个浏览器本地收藏，可迁移到当前账号，跨设备同步。</div>
      <button type="button" class="btn secondary" id="directory-migrate-favorites">迁移本地收藏</button>
      <button type="button" class="row-action" id="directory-dismiss-migration">暂不迁移</button>
    </div>`;
  }

  function renderDirectoryStructure(filtered, allOrganizations, index) {
    const levelDefs = [
      { key: 'tertiary', label: '三级医院', match: (org) => org.type === 'hospital' && org.adminLevel === 'tertiary' },
      { key: 'secondary', label: '二级医院', match: (org) => org.type === 'hospital' && org.adminLevel === 'secondary' },
      { key: 'primary', label: '一级 / 社区卫生服务中心', match: (org) => org.type === 'primary_care' },
      { key: 'health', label: '卫生行政', match: (org) => org.type === 'health_authority' },
      { key: 'network', label: '医疗集团', match: (org) => org.type === 'network' },
      { key: 'department', label: '医院科室', match: (org) => org.type === 'department' },
      { key: 'site', label: '社区卫生服务站', match: (org) => org.type === 'site' },
      { key: 'other', label: '其他机构' },
    ];
    const districtCounts = new Map();
    for (const org of allOrganizations) {
      const label = districtLabelFor(org, index) || '未归属';
      const existing = districtCounts.get(label);
      districtCounts.set(label, {
        count: (existing?.count ?? 0) + 1,
        code: existing?.code ?? String(org.regionCode ?? ''),
      });
    }
    const groups = new Map();
    for (const org of filtered) {
      const label = districtLabelFor(org, index) || '未归属';
      if (!groups.has(label)) groups.set(label, { label, organizations: [] });
      groups.get(label).organizations.push(org);
    }
    const orderedGroups = [...groups.values()].sort((a, b) => {
      const aCode = a.organizations[0]?.regionCode ?? '';
      const bCode = b.organizations[0]?.regionCode ?? '';
      return aCode.localeCompare(bCode) || a.label.localeCompare(b.label, 'zh-CN');
    });
    const chips = [...districtCounts.entries()]
      .sort(([a, left], [b, right]) =>
        left.code.localeCompare(right.code) || a.localeCompare(b, 'zh-CN'),
      )
      .map(([label, info]) => `<button type="button" class="district-chip${directoryQuery.district === label ? ' active' : ''}" data-district-chip="${escapeHtml(label)}">${escapeHtml(label)} <span>${info.count}</span></button>`)
      .join('');
    const levelCounts = {
      tertiary: allOrganizations.filter((org) => org.adminLevel === 'tertiary').length,
      secondary: allOrganizations.filter((org) => org.adminLevel === 'secondary').length,
      primary: allOrganizations.filter((org) => org.adminLevel === 'primary').length,
    };
    levelCounts.other =
      allOrganizations.length -
      levelCounts.tertiary -
      levelCounts.secondary -
      levelCounts.primary;
    const levelChips = [
      ['', '全部层级', allOrganizations.length],
      ['tertiary', '三级', levelCounts.tertiary],
      ['secondary', '二级', levelCounts.secondary],
      ['primary', '一级', levelCounts.primary],
      ['other', '其他', levelCounts.other],
    ]
      .map(([key, label, count]) => `<button type="button" class="level-chip${directoryQuery.level === key ? ' active' : ''}" data-level-chip="${key}">${label} <span>${count}</span></button>`)
      .join('');
    const sections = orderedGroups
      .map((group) => {
        const counts = {
          tertiary: group.organizations.filter((org) => org.adminLevel === 'tertiary').length,
          secondary: group.organizations.filter((org) => org.adminLevel === 'secondary').length,
          primary: group.organizations.filter((org) => org.adminLevel === 'primary').length,
          all: group.organizations.length,
        };
        const levelRows = levelDefs
          .map((definition) => {
            let members;
            if (definition.key === 'other') {
              members = group.organizations.filter(
                (org) =>
                  !levelDefs
                    .filter((item) => item.key !== 'other')
                    .some((item) => item.match?.(org)),
              );
            } else {
              members = group.organizations.filter((org) =>
                definition.match?.(org),
              );
            }
            if (!members.length) return '';
            if (directorySort === 'name') {
              members = [...members].sort((a, b) =>
                a.name.localeCompare(b.name, 'zh-CN'),
              );
            }
            return `<tr class="directory-level-row"><td colspan="5"><strong>${definition.label}</strong><span>${members.length} 家</span></td></tr>
              ${members.map((org) => {
                const status = directoryOrgStatus(org);
                return `<tr>
                  <td><strong>${escapeHtml(org.name)}</strong><div class="patient-id">${escapeHtml(org.id)}${org.directoryOnly ? ' · 目录' : ''}</div></td>
                  <td class="directory-address" title="${escapeHtml(org.address ?? '')}">${escapeHtml(org.address || '—')}</td>
                  <td>${escapeHtml(org.phone || '—')}</td>
                  <td><span class="dir-badge ${status.key}">${escapeHtml(status.label)}</span></td>
                  <td>
                    <button class="favorite-action${directoryFavorites.has(org.id) ? ' active' : ''}" type="button" title="收藏机构" data-favorite-org="${escapeHtml(org.id)}">${directoryFavorites.has(org.id) ? '★' : '☆'}</button>
                    <button class="row-action" type="button" data-edit-org="${escapeHtml(org.id)}">编辑</button>
                  </td>
                </tr>`;
              }).join('')}`;
          })
          .join('');
        const open = Boolean(directoryQuery.search) || Boolean(directoryQuery.district) || filtered.length <= 40 || directoryExpanded.has(group.label);
        return `<details class="directory-district-group" data-district="${escapeHtml(group.label)}"${open ? ' open' : ''}>
          <summary>
            <div><strong>${escapeHtml(group.label)}</strong><span class="muted small">三级 ${counts.tertiary} · 二级 ${counts.secondary} · 一级 ${counts.primary}</span></div>
            <span class="district-total">${counts.all} 家</span>
          </summary>
          <div class="table-wrap">
            <table>
              <thead><tr><th>机构</th><th>地址</th><th>电话</th><th>数据状态</th><th>操作</th></tr></thead>
              <tbody>${levelRows || '<tr><td colspan="5" class="muted small">当前筛选下没有机构</td></tr>'}</tbody>
            </table>
          </div>
        </details>`;
      })
      .join('');
    return `<div class="directory-quick-chips">
      <button type="button" class="district-chip${!directoryQuery.district && !directoryFavoriteOnly && !directoryRecentOnly ? ' active' : ''}" data-district-chip="">全部 <span>${allOrganizations.length}</span></button>
      <button type="button" class="district-chip favorite-chip${directoryFavoriteOnly ? ' active' : ''}" data-favorite-filter="1">常用 <span>${directoryFavorites.size}</span></button>
      <button type="button" class="district-chip recent-chip${directoryRecentOnly ? ' active' : ''}" data-recent-filter="1">最近 <span>${directoryRecent.length}</span></button>
      ${directoryRecent.length ? '<button type="button" class="row-action" id="directory-clear-recent">清空最近</button>' : ''}
      ${chips}
    </div>
    <div class="directory-level-chips">${levelChips}</div>
    ${orderedGroups.length ? sections : '<div class="config-card muted small">当前筛选下没有机构</div>'}`;
  }

  function renderDirectory() {

    if (!directory) return;
    renderOrganizationCreatePanel();
    renderPatientBindingPanel();
    renderPatientAffiliationPanel();
    renderOrganizationOnCallPanel();
    const allOrganizations = directory.organizations ?? [];
    const index = organizationIndex(allOrganizations);
    const districts = [...new Set(
      allOrganizations
        .map((org) => districtLabelFor(org, index))
        .filter((label) => label && label !== '—'),
    )].sort((a, b) => a.localeCompare(b, 'zh-CN'));
    const filtered = directoryFilteredOrganizations();
    const pageSize = 40;
    const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
    if (directoryQuery.page > pages) directoryQuery.page = pages;
    const currentPage = Math.max(1, directoryQuery.page);
    const pageRows = filtered.slice(
      (currentPage - 1) * pageSize,
      currentPage * pageSize,
    );
    const incomplete = allOrganizations.filter(
      (org) => !['complete', 'managed', 'verified'].includes(
        directoryOrgStatus(org).key,
      ),
    ).length;
    const completeRate = allOrganizations.length
      ? Math.round(
          ((allOrganizations.length - incomplete) / allOrganizations.length) * 100,
        )
      : 0;
    $('directory-counts').textContent =
      `${directory.counts.organizations} 机构 · ${directory.counts.users} 人`;
    $('directory-content').innerHTML = `
      <div class="config-grid">
        <div class="config-card">
          <h3>机构分布</h3>
          <dl>
            <dt>卫生行政</dt><dd>${directory.counts.organizations - directory.counts.hospitals - directory.counts.primaryCare} 个</dd>
            <dt>医院</dt><dd>${directory.counts.hospitals} 个</dd>
            <dt>社区卫生服务中心</dt><dd>${directory.counts.primaryCare} 个</dd>
          </dl>
        </div>
        <div class="config-card">
          <h3>数据质量</h3>
          <dl>
            <dt>信息完整率</dt><dd>${completeRate}%</dd>
            <dt>待补全</dt><dd>${incomplete} 家</dd>
            <dt>统计口径</dt><dd>地址、电话、核验状态</dd>
          </dl>
        </div>
      </div>
      <div style="margin-top:18px">${renderDistrictSummary(allOrganizations)}</div>
      <div style="margin-top:14px">${renderProfileChanges()}</div>
      ${renderDirectoryMigrationBanner()}
      ${renderMyOrganizations(allOrganizations, index)}
      <div class="directory-toolbar">
        <label class="filter-field directory-search-field">搜索
          <input id="directory-search" class="input" type="search" placeholder="机构名称 / ID / 地址" value="${escapeHtml(directoryQuery.search)}" />
        </label>
        <label class="filter-field">行政区
          <select id="directory-district" class="input">
            <option value="">全部行政区</option>
            ${districts.map((label) => `<option value="${escapeHtml(label)}"${label === directoryQuery.district ? ' selected' : ''}>${escapeHtml(label)}</option>`).join('')}
          </select>
        </label>
        <label class="filter-field">层级
          <select id="directory-level" class="input">
            <option value="">全部层级</option>
            ${['tertiary', 'secondary', 'primary', 'district_health', 'city_health', 'other'].map((level) => `<option value="${level}"${level === directoryQuery.level ? ' selected' : ''}>${level === 'other' ? '其他' : escapeHtml(organizationLevelLabel(level))}</option>`).join('')}
          </select>
        </label>
        <label class="filter-field">数据状态
          <select id="directory-status" class="input">
            <option value="">全部状态</option>
            <option value="complete"${directoryQuery.status === 'complete' ? ' selected' : ''}>信息完整</option>
            <option value="incomplete"${directoryQuery.status === 'incomplete' ? ' selected' : ''}>待补全</option>
          </select>
        </label>
        <label class="filter-field">排序
          <select id="directory-sort" class="input">
            <option value="default"${directorySort === 'default' ? ' selected' : ''}>默认顺序</option>
            <option value="name"${directorySort === 'name' ? ' selected' : ''}>名称 A-Z</option>
          </select>
        </label>
        <button id="directory-search-btn" class="btn secondary" type="button">查询</button>
        <button id="directory-export" class="btn secondary" type="button">导出当前结果</button>
      </div>
      <div class="directory-result-head">
        <div>
          <h3>医疗机构结构表</h3>
          <p class="muted small">按“行政区 → 医疗层级 → 机构”排列；点击行政区展开，使用上方筛选或快捷区名定位。</p>
        </div>
        <span class="muted small">当前 ${filtered.length} 家</span>
      </div>
      ${renderDirectoryStructure(filtered, allOrganizations, index)}
      <h3 style="margin-top:18px">人员</h3>
      <p class="muted small">先按所属机构分组，再按人员类别分层；同一人员只出现一次。</p>
      ${renderDirectoryGroups(directory.users)}
    `;
    bindDirectoryFilters();
  }

  const DIRECTORY_ROLE_GROUPS = [
    {
      label: '管理类',
      description: '平台超级管理员 / 机构管理员 / 区域管理员',
      roles: ['sys_admin', 'city_admin', 'district_admin', 'network_admin', 'org_admin', 'region_admin'],
    },
    {
      label: '医护类',
      description: '全科、专科、药师、康复、营养、心理、社工',
      roles: [
        'gp',
        'specialist',
        'pharmacist',
        'rehab',
        'dietitian',
        'psych',
        'social_worker',
      ],
    },
    {
      label: '健康管理与合作方',
      description: '健康管理师 / 合作方服务人员',
      roles: ['health_manager'],
    },
    {
      label: '患者',
      description: '全院患者账号（本租户）',
      roles: ['patient'],
    },
  ];

  function organizationTypeLabel(type) {
    return (
      {
        health_authority: '卫生行政',
        network: '医疗集团',
        hospital: '医院',
        primary_care: '社区卫生服务中心',
        department: '科室',
        site: '社区卫生服务站',
      }[type] || type || '机构'
    );
  }

  function organizationLevelLabel(level) {
    return (
      {
        city_health: '市级',
        district_health: '区级',
        tertiary: '三级',
        secondary: '二级',
        primary: '一级',
      }[level] || level || ''
    );
  }

  function renderOrganizationTree(organizations) {
    const children = new Map();
    const ids = new Set(organizations.map((org) => org.id));
    for (const org of organizations) {
      const parent = org.adminParentId;
      if (!parent || !ids.has(parent)) continue;
      const list = children.get(parent) ?? [];
      list.push(org);
      children.set(parent, list);
    }
    const levelLabel = {
      city_health: '市级',
      district_health: '区县级',
      street: '街道',
      community: '社区',
      tertiary: '三级',
      secondary: '二级',
      primary: '一级',
    };
    const rows = [];
    function walk(org, depth) {
      rows.push(`<div class="org-tree-row" style="--depth:${depth}">
        <div class="org-tree-main">
          <strong>${escapeHtml(org.name)}</strong>
          <span class="org-tree-meta">${escapeHtml(organizationTypeLabel(org.type))} · ${escapeHtml(organizationLevelLabel(org.adminLevel) || '未定级')} · ${escapeHtml(org.id)}</span>
        </div>
      </div>`);
      for (const child of (children.get(org.id) ?? []).sort((a, b) =>
        String(a.name).localeCompare(String(b.name), 'zh-CN'),
      )) {
        walk(child, depth + 1);
      }
    }
    const roots = organizations.filter(
      (org) => !org.adminParentId || !ids.has(org.adminParentId),
    );
    for (const root of roots.sort((a, b) =>
      String(a.name).localeCompare(String(b.name), 'zh-CN'),
    )) {
      walk(root, 0);
    }
    return rows.length
      ? rows.join('')
      : '<p class="muted">当前范围内没有机构。</p>';
  }

  function renderDirectoryRoleGroup(group) {
    return `<section class="directory-group">
      <div class="directory-group-head">
        <div>
          <h4>${escapeHtml(group.label)}</h4>
          <span>${escapeHtml(group.description)}</span>
        </div>
        <strong>${group.users.length} 人</strong>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>姓名</th><th>角色</th><th>手机号</th><th>账号 ID</th></tr></thead>
          <tbody>
            ${group.users
              .map(
                (user) => `<tr>
                  <td><strong>${escapeHtml(user.name)}</strong></td>
                  <td>${escapeHtml(roleLabel(user.role))}</td>
                  <td>${escapeHtml(user.phoneMasked)}</td>
                  <td class="patient-id">${escapeHtml(user.id)}</td>
                </tr>`,
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </section>`;
  }

  function renderDirectoryGroups(users) {
    const buckets = new Map();
    for (const user of users ?? []) {
      const key = user.organizationId ?? '__unbound';
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(user);
    }

    const organizations = directory.organizations ?? [];
    const knownOrgIds = new Set(organizations.map((org) => org.id));
    const sections = [];

    for (const org of organizations) {
      const orgUsers = buckets.get(org.id);
      if (!orgUsers?.length) continue;
      sections.push({ org, users: orgUsers });
    }
    for (const [key, orgUsers] of buckets) {
      if (key === '__unbound' || knownOrgIds.has(key)) continue;
      sections.push({
        org: {
          id: key,
          name: orgUsers[0]?.organizationName ?? key,
          type: 'other',
          adminLevel: null,
        },
        users: orgUsers,
      });
    }
    if (buckets.get('__unbound')?.length) {
      sections.push({ org: null, users: buckets.get('__unbound') });
    }

    const knownRoles = new Set(
      DIRECTORY_ROLE_GROUPS.flatMap((item) => item.roles),
    );
    return sections
      .map(({ org, users: orgUsers }) => {
        const roleGroups = DIRECTORY_ROLE_GROUPS.map((item) => ({
          ...item,
          users: orgUsers.filter((user) => item.roles.includes(user.role)),
        })).filter((item) => item.users.length);
        const others = orgUsers.filter((user) => !knownRoles.has(user.role));
        if (others.length) {
          roleGroups.push({
            label: '其它',
            description: '未归类角色',
            roles: [],
            users: others,
          });
        }
        const orgLabel = org?.name ?? '未绑定机构';
        const orgMeta = org
          ? `${organizationTypeLabel(org.type)}${
              org.adminLevel
                ? ` · ${organizationLevelLabel(org.adminLevel)}`
                : ''
            }`
          : '平台级 / 未分配机构';
        return `<section class="directory-org-group">
          <div class="directory-org-head">
            <div>
              <h4>${escapeHtml(orgLabel)}</h4>
              <span>${escapeHtml(orgMeta)}</span>
            </div>
            <strong>${orgUsers.length} 人</strong>
          </div>
          ${roleGroups.map(renderDirectoryRoleGroup).join('')}
        </section>`;
      })
      .join('');
  }

  async function loadExportApprovals() {
    const container = $('export-approval-list');
    if (!container) return;
    if (!['org_admin', 'region_admin', 'sys_admin'].includes(session?.user?.role)) {
      container.innerHTML =
        '<p class="muted small">当前角色只有审计查看权限，不能审批患者导出。</p>';
      return;
    }
    try {
      exportApprovals = await api('/admin/export-requests?status=pending');
      const badge = $('export-approval-count');
      if (badge) {
        badge.textContent = String(exportApprovals.length);
        badge.hidden = exportApprovals.length === 0;
      }
      if (!exportApprovals.length) {
        container.innerHTML =
          '<p class="muted small">暂无待审批的批量导出申请。</p>';
        return;
      }
      container.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>申请时间</th>
              <th>申请人</th>
              <th>患者数</th>
              <th>时间范围</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            ${exportApprovals
              .map(
                (item) => `
                  <tr>
                    <td>${formatDate(item.createdAt)}</td>
                    <td>${escapeHtml(item.requestedBy)}</td>
                    <td>${item.patientIds?.length ?? 0}</td>
                    <td>${escapeHtml(item.fromDate ?? '不限')} 至 ${escapeHtml(
                      item.toDate ?? '不限',
                    )}</td>
                    <td>
                      <button class="button primary small-button" type="button"
                        data-export-approve="${escapeHtml(item.id)}">批准</button>
                      <button class="button ghost small-button" type="button"
                        data-export-reject="${escapeHtml(item.id)}">拒绝</button>
                    </td>
                  </tr>`,
              )
              .join('')}
          </tbody>
        </table>`;
    } catch (error) {
      container.innerHTML = `<p class="alert error">${escapeHtml(error.message)}</p>`;
    }
  }

  async function reviewExportApproval(id, action) {
    const note =
      action === 'reject'
        ? window.prompt('拒绝原因（可选）') ?? ''
        : window.prompt('审批备注（可选）') ?? '';
    try {
      await api(`/admin/export-requests/${encodeURIComponent(id)}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ note }),
      });
      showMessage(
        'success',
        action === 'approve' ? '已批准导出申请。' : '已拒绝导出申请。',
      );
      await loadExportApprovals();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function auditQuery(page = auditPage, pageSize = auditPageSize) {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    });
    const q = $('audit-q').value.trim();
    if (q) params.set('q', q);
    if ($('audit-export-only').value) params.set('exportOnly', '1');
    if ($('audit-actor').value.trim()) params.set('actorId', $('audit-actor').value.trim());
    if ($('audit-patient').value.trim()) params.set('patientId', $('audit-patient').value.trim());
    if ($('audit-format').value) params.set('format', $('audit-format').value);
    if ($('audit-from').value) params.set('from', $('audit-from').value);
    if ($('audit-to').value) params.set('to', $('audit-to').value);
    return params;
  }

  function setNotificationOpen(open) {
    const panel = $('notification-panel');
    const toggle = $('notification-toggle');
    if (!panel || !toggle) return;
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      void loadNotifications();
      panel.querySelector('.notification-item, button')?.focus?.();
    }
  }

  async function loadNotifications() {
    if (!session?.token) return;
    const list = $('notification-list');
    try {
      const data = await api('/notifications');
      const notifications = Array.isArray(data) ? data : [];
      const unread = notifications.filter((item) => !item.readAt);
      const badge = $('notification-badge');
      badge.textContent = unread.length > 99 ? '99+' : String(unread.length);
      badge.hidden = unread.length === 0;
      list.innerHTML = notifications.length
        ? notifications
            .map(
              (item) => `<button type="button" class="notification-item ${item.readAt ? '' : 'unread'}" data-id="${escapeHtml(item.id)}" data-link="${escapeHtml(item.link ?? '')}"><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.body)}</span><time>${formatDate(item.createdAt)}</time></button>`,
            )
            .join('')
        : '<div class="notification-empty">暂无通知</div>';
      list.querySelectorAll('.notification-item').forEach((item) => {
        item.addEventListener('click', () =>
          openNotification(item.dataset.id, item.dataset.link),
        );
      });
    } catch (error) {
      list.innerHTML = `<div class="notification-empty">通知加载失败：${escapeHtml(
        error instanceof Error ? error.message : '请稍后重试',
      )}</div>`;
    }
  }

  async function openNotification(id, link) {
    try {
      await api(`/notifications/${id}/read`, { method: 'POST' });
    } catch {
      // Keep navigation working even if read marking fails.
    }
    setNotificationOpen(false);
    if (link === 'login-audit') switchTab('logins');
    await loadNotifications();
  }

  async function markAllNotifications() {
    try {
      await api('/notifications/read-all', { method: 'POST' });
      await loadNotifications();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function setLoginAuditExpanded(expanded) {
    const table = $('login-table');
    const button = $('login-audit-toggle');
    if (!table || !button) return;
    const count = table.querySelectorAll('tbody tr').length;
    table.hidden = !expanded;
    button.hidden = count === 0;
    button.setAttribute('aria-expanded', String(expanded));
    button.textContent = expanded
      ? '收起记录'
      : `展开全部记录（${count} 条）`;
  }

  async function loadLoginAudit() {
    const phone = $('login-phone').value.trim();
    const result = $('login-result').value;
    const days = $('login-days').value;
    const params = new URLSearchParams({ days });
    if (phone) params.set('phone', phone);
    if (result) params.set('result', result);
    try {
      const data = await api(`/admin/login-events?${params.toString()}`);
      const summary = data.summary ?? {};
      $('login-summary').innerHTML = [
        ['总记录', summary.total ?? 0],
        ['成功', summary.success ?? 0],
        ['失败', summary.failed ?? 0],
        ['限流', summary.blocked ?? 0],
        ['可疑手机号', summary.suspicious ?? 0],
      ]
        .map(
          ([label, value]) =>
            `<div class="metric"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`,
        )
        .join('');
      const items = data.items ?? [];
      $('login-table').innerHTML = items.length
        ? `<table><thead><tr><th>时间</th><th>手机号</th><th>角色</th><th>结果</th><th>原因</th><th>IP</th><th>客户端</th></tr></thead><tbody>${items
            .map(
              (event) => `<tr class="${event.suspicious ? 'row-warning' : ''}"><td>${formatDate(event.createdAt)}</td><td>${escapeHtml(event.phoneMask)}</td><td>${escapeHtml(event.role ? roleLabel(event.role) : '—')}</td><td>${loginResultLabel(event.result)}${event.suspicious ? ' <span class="badge warning">可疑</span>' : ''}</td><td>${escapeHtml(event.reason ?? '—')}</td><td>${escapeHtml(event.ip ?? '—')}</td><td class="truncate">${escapeHtml(event.userAgent ?? '—')}</td></tr>`,
            )
            .join('')}</tbody></table>`
        : '<div class="empty">当前范围内没有登录记录。</div>';
      setLoginAuditExpanded(false);
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function exportLoginCsv() {
    const params = new URLSearchParams({ days: $('login-days').value });
    const phone = $('login-phone').value.trim();
    const result = $('login-result').value;
    if (phone) params.set('phone', phone);
    if (result) params.set('result', result);
    try {
      const response = await fetch(
        `/v1/admin/login-events/export.csv?${params.toString()}`,
        {
          headers: session?.token
            ? { authorization: `Bearer ${session.token}` }
            : {},
        },
      );
      if (!response.ok) throw new Error(`导出失败（${response.status}）`);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'login-events.csv';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function loginResultLabel(result) {
    return (
      { success: '成功', failed: '失败', blocked: '限流' }[result] ?? result
    );
  }

  function serviceSummary(invite) {
    const service = invite?.service;
    if (!service || service.tier !== 'paid') {
      return '<span class="badge">免费</span>';
    }
    if (service.status === 'pending') {
      return `<span class="badge warning">付费 · 待激活</span><span class="muted tiny" style="display:block">${escapeHtml(service.packageName ?? '套餐')}</span>`;
    }
    const end = service.endAt ? formatDate(service.endAt) : '';
    return `<span class="badge success">付费</span><span class="muted tiny" style="display:block">${escapeHtml(service.packageName ?? '套餐')}${end ? ` · 至 ${escapeHtml(end)}` : ''}</span>`;
  }

  function familyMemberSummary(invite) {
    const family = invite?.family;
    if (!family?.members?.length) {
      return '<span class="muted tiny">未开通</span>';
    }
    const members = family.members
      .map(
        (member) =>
          `<button type="button" class="family-member${member.isSelf ? ' self' : ''}" ` +
          `data-family-patient="${escapeHtml(member.patientId)}">` +
          `${escapeHtml(member.name)}<small>${escapeHtml(member.relationship || '成员')}</small>` +
          `</button>`,
      )
      .join('');
    return (
      `<div class="family-cell">` +
      `<span class="family-count">家庭成员 ${family.memberCount} 人</span>` +
      `<div class="family-members">${members}</div>` +
      `</div>`
    );
  }

  let editingFamilyPatientId = '';

  function closeFamilyMemberDialog() {
    const dialog = $('family-member-dialog');
    if (dialog?.open) dialog.close();
    editingFamilyPatientId = '';
  }

  async function openFamilyMemberDialog(patientId) {
    const dialog = $('family-member-dialog');
    if (!dialog || !patientId) return;
    editingFamilyPatientId = patientId;
    $('family-member-error').hidden = true;
    $('family-member-name').value = '';
    $('family-member-relationship').value = '';
    $('family-member-sex').value = 'unknown';
    $('family-member-birth').value = '';
    try {
      const member = await api(
        `/admin/patient-invites/patients/${encodeURIComponent(patientId)}/family-member`,
      );
      $('family-member-name').value = member.name ?? '';
      $('family-member-relationship').value = member.relationship ?? '';
      $('family-member-relationship').disabled = Boolean(member.isOwner);
      $('family-member-relationship-hint').textContent = member.isOwner
        ? '家庭本人的关系不可修改。'
        : '可修改该成员与家庭本人的关系。';
      $('family-member-sex').value = member.sex || 'unknown';
      $('family-member-birth').value = member.birthDate || '';
      setAdminManagementCategories(
        'family-member',
        member.managementCategories ?? [],
      );
      $('family-member-phone').value = member.phone ?? '';
      populateServiceEditor('family-member', member);
      $('family-member-meta').textContent =
        `家庭成员 ${member.familyMemberCount} 人 · 所属家庭 ${String(member.familyId).slice(0, 8)}…`;
      dialog.showModal();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function saveFamilyMember(event) {
    event.preventDefault();
    if (!editingFamilyPatientId) return;
    const name = $('family-member-name').value.trim();
    if (name.length < 2) {
      $('family-member-error').textContent = '姓名至少 2 个字';
      $('family-member-error').hidden = false;
      return;
    }
    const relationshipInput = $('family-member-relationship');
    const payload = { name, sex: $('family-member-sex').value || 'unknown' };
    const birthDate = $('family-member-birth').value;
    if (birthDate) payload.birthDate = birthDate;
    if (!relationshipInput.disabled) {
      const relationship = relationshipInput.value.trim();
      if (!relationship) {
        $('family-member-error').textContent = '请填写与本人关系';
        $('family-member-error').hidden = false;
        return;
      }
      payload.relationship = relationship;
    }
    payload.managementCategories = getAdminManagementCategories('family-member');
    const phone = $('family-member-phone').value.trim();
    if (phone && !/^1\d{10}$/.test(phone)) {
      $('family-member-error').textContent = '联系电话需为 11 位手机号';
      $('family-member-error').hidden = false;
      return;
    }
    if (phone) payload.phone = phone;
    try {
      Object.assign(payload, readServiceEditor('family-member'));
    } catch (error) {
      $('family-member-error').textContent = error.message;
      $('family-member-error').hidden = false;
      return;
    }
    const button = $('family-member-save');
    button.disabled = true;
    button.textContent = '保存中…';
    try {
      await api(
        `/admin/patient-invites/patients/${encodeURIComponent(editingFamilyPatientId)}/family-member`,
        { method: 'PATCH', body: JSON.stringify(payload) },
      );
      closeFamilyMemberDialog();
      await loadInvites();
      showMessage('success', '家庭成员信息已更新');
    } catch (error) {
      $('family-member-error').textContent = error.message;
      $('family-member-error').hidden = false;
    } finally {
      button.disabled = false;
      button.textContent = '保存';
    }
  }

  function serviceBenefitLabel(code) {
    return serviceBenefitCatalog.find((item) => item.code === code)?.label ?? code;
  }

  function syncInviteServiceTier() {
    const paid = $('invite-service-paid')?.checked === true;
    const wrapper = $('invite-paid-package');
    if (wrapper) wrapper.hidden = !paid;
  }

  function populateInviteServicePackages() {
    const select = $('invite-service-package');
    if (!select) return;
    const active = servicePackages.filter((item) => item.status !== 'archived');
    select.innerHTML = active
      .map(
        (item) =>
          `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`,
      )
      .join('');
  }

  async function loadServicePackages() {
    try {
      const data = await api('/admin/service-packages');
      servicePackages = data.packages ?? [];
      serviceBenefitCatalog = data.benefits ?? [];
      populateInviteServicePackages();
      renderServicePackages();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function formatWeeks(value) {
    return String(Number(value) || 4);
  }

  function frequencyTitle(value) {
    return `每${Number(value) || 4}周一次`;
  }

  function renderServicePackages() {
    const target = $('service-package-list');
    if (!target) return;
    target.innerHTML = servicePackages.length
      ? `<table><thead><tr><th>套餐</th><th>时长</th><th>包含服务</th><th>状态</th><th>操作</th></tr></thead><tbody>${servicePackages
          .map(
            (item) => `<tr>
              <td><strong>${escapeHtml(item.name)}</strong><br /><span class="muted tiny">${escapeHtml(item.code)}</span></td>
              <td>${(item.durationOptions ?? [3, 6, 12]).join(' / ')} 个月</td>
              <td><div class="service-benefit-tags">${[
                ...(item.benefits ?? []).map(
                  (code) => `${serviceBenefitLabel(code)} · ${formatWeeks(item.benefitFrequencies?.[code] ?? 4)}`,
                ),
                ...(item.customLabel
                  ? [`${item.customLabel} · ${formatWeeks(item.benefitFrequencies?.custom ?? 4)}`]
                  : []),
              ]
                .map((label) => `<span>${escapeHtml(label)}</span>`)
                .join('') || '<span class="muted">未配置</span>'}</div></td>
              <td>${item.status === 'archived' ? '<span class="badge warning">已停用</span>' : '<span class="badge success">启用</span>'}</td>
              <td class="row-actions">
                <button class="button secondary small-button service-package-edit" data-id="${escapeHtml(item.id)}" type="button">编辑</button>
                ${item.status === 'archived' ? '' : `<button class="button ghost small-button service-package-archive" data-id="${escapeHtml(item.id)}" type="button">停用</button>`}
              </td>
            </tr>`,
          )
          .join('')}</tbody></table>`
      : '<div class="empty">还没有服务套餐。</div>';
    document.querySelectorAll('.service-package-edit').forEach((button) => {
      button.addEventListener('click', () => openServicePackageEditor(button.dataset.id));
    });
    document.querySelectorAll('.service-package-archive').forEach((button) => {
      button.addEventListener('click', () => archiveServicePackage(button.dataset.id));
    });
  }

  function openServicePackageEditor(id) {
    editingServicePackageId = id || '';
    const item = servicePackages.find((row) => row.id === id);
    $('service-package-editor').hidden = false;
    $('service-package-editor-title').textContent = item ? '编辑服务套餐' : '新增服务套餐';
    $('service-package-name').value = item?.name ?? '';
    $('service-package-duration').value = item?.durationMonths ?? 3;
    $('service-package-benefits').innerHTML = serviceBenefitCatalog
      .map((benefit) => {
        const checked = item?.benefits?.includes(benefit.code);
        const weeks = item?.benefitFrequencies?.[benefit.code] ?? 4;
        return (
          `<div class="service-benefit-row">` +
          `<label class="service-benefit-option"><input class="service-benefit-check" type="checkbox" value="${escapeHtml(benefit.code)}"${checked ? ' checked' : ''} /><span>${escapeHtml(benefit.label)}</span></label>` +
          `<select class="input service-benefit-frequency" data-code="${escapeHtml(benefit.code)}"${checked ? '' : ' hidden'}>` +
          [1, 2, 4, 8, 12]
            .map((value) => `<option value="${value}" title="${frequencyTitle(value)}"${Number(weeks) === value ? ' selected' : ''}>${formatWeeks(value)}</option>`)
            .join('') +
          `</select>` +
          `</div>`
        );
      })
      .join('');
    $('service-package-benefits').querySelectorAll('.service-benefit-check').forEach((check) => {
      check.addEventListener('change', () => {
        const select = check.closest('.service-benefit-row')?.querySelector('.service-benefit-frequency');
        if (select) select.hidden = !check.checked;
      });
    });
    $('service-package-custom-enabled').checked = Boolean(item?.customLabel);
    $('service-package-custom-label').value = item?.customLabel ?? '';
    $('service-package-custom-label').disabled = !item?.customLabel;
    $('service-package-custom-frequency').value = String(
      item?.benefitFrequencies?.custom ?? 4,
    );
    $('service-package-custom-frequency').disabled = !item?.customLabel;
    $('service-package-error').hidden = true;
  }

  function closeServicePackageEditor() {
    editingServicePackageId = '';
    $('service-package-editor').hidden = true;
  }

  async function saveServicePackage() {
    const name = $('service-package-name').value.trim();
    const durationMonths = 3;
    const benefits = [];
    const benefitFrequencies = {};
    document.querySelectorAll('#service-package-benefits .service-benefit-row').forEach((row) => {
      const check = row.querySelector('.service-benefit-check');
      const select = row.querySelector('.service-benefit-frequency');
      if (check?.checked) {
        benefits.push(check.value);
        benefitFrequencies[check.value] = Number(select?.value ?? 4);
      }
    });
    const customEnabled = $('service-package-custom-enabled').checked;
    const customLabel = $('service-package-custom-label').value.trim();
    if (customEnabled) {
      benefitFrequencies.custom = Number(
        $('service-package-custom-frequency').value || 4,
      );
    }
    if (name.length < 2) {
      $('service-package-error').textContent = '套餐名称至少 2 个字';
      $('service-package-error').hidden = false;
      return;
    }
    if (!benefits.length && !customEnabled) {
      $('service-package-error').textContent = '请至少勾选一项服务内容，或填写自定义服务';
      $('service-package-error').hidden = false;
      return;
    }
    if (customEnabled && customLabel.length < 2) {
      $('service-package-error').textContent = '请填写至少 2 个字的自定义服务内容';
      $('service-package-error').hidden = false;
      return;
    }
    try {
      await api(
        editingServicePackageId
          ? `/admin/service-packages/${encodeURIComponent(editingServicePackageId)}`
          : '/admin/service-packages',
        {
          method: editingServicePackageId ? 'PATCH' : 'POST',
          body: JSON.stringify({
            name,
            durationMonths,
            benefits,
            benefitFrequencies,
            customLabel: customEnabled ? customLabel : undefined,
          }),
        },
      );
      closeServicePackageEditor();
      await loadServicePackages();
      showMessage('success', '服务套餐已保存');
    } catch (error) {
      $('service-package-error').textContent = error.message;
      $('service-package-error').hidden = false;
    }
  }

  async function archiveServicePackage(id) {
    if (!confirm('停用该套餐？已选择该套餐的患者服务不受影响。')) return;
    try {
      await api(`/admin/service-packages/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      await loadServicePackages();
      showMessage('success', '服务套餐已停用');
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function loadInvites() {
    try {
      const [invites, orgs, packages, resetRequests] = await Promise.all([
        api('/admin/patient-invites'),
        api('/admin/patient-invites/organizations'),
        api('/admin/service-packages'),
        api('/admin/patient-invites/password-reset-requests'),
      ]);
      patientInvites = invites ?? [];
      inviteOrgs = orgs ?? [];
      servicePackages = packages?.packages ?? [];
      serviceBenefitCatalog = packages?.benefits ?? [];
      renderPasswordResetRequests(resetRequests ?? []);
      populateInviteServicePackages();
      const selected = $('invite-org').value;
      $('invite-org').innerHTML = inviteOrgs.length
        ? inviteOrgs
            .map(
              (org) =>
                `<option value="${escapeHtml(org.id)}">${escapeHtml(org.name)}</option>`,
            )
            .join('')
        : '<option value="">当前账号没有可开户机构，请先绑定机构或创建下级站点</option>';
      if (selected && inviteOrgs.some((org) => org.id === selected)) {
        $('invite-org').value = selected;
      }
      const inviteCount = $('invite-patient-count');
      if (inviteCount) inviteCount.textContent = String(patientInvites.length);
      $('invite-table').innerHTML = patientInvites.length
        ? `<table><thead><tr><th>患者</th><th>手机号</th><th>所属家庭</th><th>服务</th><th>机构</th><th>状态</th><th>有效期</th><th></th></tr></thead><tbody>${patientInvites
            .map(
              (invite) => `<tr><td>${escapeHtml(invite.name)}</td><td>${escapeHtml(invite.phone)}</td><td>${familyMemberSummary(invite)}</td><td>${serviceSummary(invite)}</td><td>${escapeHtml(invite.organizationName ?? invite.organizationId)}</td><td>${inviteStatusLabel(invite.status)}</td><td>${formatDate(invite.expiresAt)}</td><td class="row-actions">${invite.status === 'pending' ? `<button class="button secondary small-button invite-revoke" data-id="${escapeHtml(invite.id)}" type="button">撤销</button>` : ''}${invite.patientId ? `<button class="button secondary small-button patient-edit" data-patient="${escapeHtml(invite.patientId)}" type="button">编辑资料</button><button class="button secondary small-button invite-reset" data-patient="${escapeHtml(invite.patientId)}" type="button">重置密码</button>` : ''}</td></tr>`,
            )
            .join('')}</tbody></table>`
        : '<div class="empty">还没有开户记录。</div>';
      document.querySelectorAll('.invite-revoke').forEach((button) => {
        button.addEventListener('click', () => revokeInvite(button.dataset.id));
      });

      document.querySelectorAll('.patient-edit').forEach((button) => {
        button.addEventListener('click', () =>
          openPatientEditor(button.dataset.patient),
        );
      });
      document.querySelectorAll('.invite-reset').forEach((button) => {
        button.addEventListener('click', () =>
          resetPatientPassword(button.dataset.patient),
        );
      });
      document.querySelectorAll('.family-member[data-family-patient]').forEach((button) => {
        button.addEventListener('click', () =>
          openFamilyMemberDialog(button.dataset.familyPatient),
        );
      });
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function inviteStatusLabel(status) {
    return (
      { pending: '待开户', used: '已开户', revoked: '已撤销', expired: '已过期' }[
        status
      ] || status
    );
  }

  const INVITE_DISEASE_PRESETS = {
    metabolic: ['HTN', 'T2DM', 'dyslipidemia'],
    cardio: ['HTN', 'coronary_heart_disease', 'stroke'],
    respiratory: ['copd', 'asthma'],
  };
  const autoInviteCategories = new Set();
  const PATHWAY_DISEASE_LABELS = {
    HTN: '高血压',
    T2DM: '2 型糖尿病',
    dyslipidemia: '血脂异常',
    CKD: '慢性肾脏病',
    coronary_heart_disease: '冠心病',
    stroke: '脑卒中',
    copd: '慢性阻塞性肺疾病',
    heart_failure: '心力衰竭',
    atrial_fibrillation: '心房颤动',
    hyperuricemia: '高尿酸血症/痛风',
    osteoporosis: '骨质疏松症',
    fatty_liver: '脂肪性肝病',
    asthma: '支气管哮喘',
    thyroid_disease: '甲状腺疾病',
    cognitive_impairment: '认知障碍',
    depression: '抑郁障碍',
    rheumatoid_arthritis: '类风湿关节炎',
    obesity: '肥胖症',
    sleep_apnea: '睡眠呼吸暂停',
    peripheral_artery_disease: '外周动脉疾病',
  };

  const ADMIN_DISEASE_CATEGORY_DEFS = [
    { value: 'hypertension', label: '高血压' },
    { value: 'diabetes', label: '糖尿病' },
    { value: 'dyslipidemia', label: '高脂血症' },
    { value: 'hyperuricemia', label: '高尿酸血症 / 痛风' },
    { value: 'obesity', label: '肥胖症' },
    { value: 'coronary_heart_disease', label: '冠心病' },
    { value: 'stroke', label: '脑卒中' },
    { value: 'heart_failure', label: '心力衰竭' },
    { value: 'atrial_fibrillation', label: '心房颤动' },
    { value: 'peripheral_artery_disease', label: '外周动脉疾病' },
    { value: 'chronic_kidney_disease', label: '慢性肾脏病' },
    { value: 'osteoporosis', label: '骨质疏松症' },
    { value: 'fatty_liver', label: '脂肪性肝病' },
    { value: 'copd', label: '慢性阻塞性肺疾病' },
    { value: 'asthma', label: '支气管哮喘' },
    { value: 'sleep_apnea', label: '睡眠呼吸暂停' },
    { value: 'thyroid_disease', label: '甲状腺疾病' },
    { value: 'cognitive_impairment', label: '认知障碍' },
    { value: 'depression', label: '抑郁障碍' },
    { value: 'rheumatoid_arthritis', label: '类风湿关节炎' },
  ];
  const INVITE_DISEASE_TO_CATEGORY = {
    HTN: 'hypertension',
    T2DM: 'diabetes',
    CKD: 'chronic_kidney_disease',
    coronary_heart_disease: 'coronary_heart_disease',
    stroke: 'stroke',
    heart_failure: 'heart_failure',
    atrial_fibrillation: 'atrial_fibrillation',
    peripheral_artery_disease: 'peripheral_artery_disease',
    dyslipidemia: 'dyslipidemia',
    hyperuricemia: 'hyperuricemia',
    osteoporosis: 'osteoporosis',
    fatty_liver: 'fatty_liver',
    obesity: 'obesity',
    copd: 'copd',
    asthma: 'asthma',
    sleep_apnea: 'sleep_apnea',
    thyroid_disease: 'thyroid_disease',
    cognitive_impairment: 'cognitive_impairment',
    depression: 'depression',
    rheumatoid_arthritis: 'rheumatoid_arthritis',
  };
  const ADMIN_GENERAL_CATEGORY_VALUES = new Set([
    'suboptimal_health',
    'health_management',
  ]);

  function populateServiceEditor(prefix, profile) {
    const paid = profile?.serviceTier === 'paid';
    $(`${prefix}-service-paid`).checked = paid;
    $(`${prefix}-service-free`).checked = !paid;
    const select = $(`${prefix}-service-package`);
    const active = servicePackages.filter(
      (item) => item.status !== 'archived' || item.id === profile?.servicePackageId,
    );
    select.innerHTML = active
      .map(
        (item) =>
          `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`,
      )
      .join('');
    if (profile?.servicePackageId) select.value = profile.servicePackageId;
    $(`${prefix}-service-duration`).value = String(
      profile?.serviceDurationMonths ?? 3,
    );
    $(`${prefix}-paid-service`).hidden = !paid;
  }

  function bindServiceEditor(prefix) {
    ['free', 'paid'].forEach((tier) => {
      const radio = $(`${prefix}-service-${tier}`);
      if (!radio) return;
      radio.addEventListener('change', () => {
        if (radio.checked) $(`${prefix}-paid-service`).hidden = tier !== 'paid';
      });
    });
  }

  function readServiceEditor(prefix) {
    const paid = $(`${prefix}-service-paid`).checked;
    if (!paid) return { serviceTier: 'free' };
    const servicePackageId = $(`${prefix}-service-package`).value;
    const serviceDurationMonths = Number($(`${prefix}-service-duration`).value);
    if (!servicePackageId) throw new Error('请选择付费服务套餐');
    if (![3, 6, 12].includes(serviceDurationMonths)) {
      throw new Error('请选择服务周期');
    }
    return { serviceTier: 'paid', servicePackageId, serviceDurationMonths };
  }

  function setAdminManagementCategories(prefix, categories = []) {
    const container = $(`${prefix}-categories`);
    const generalSelect = $(`${prefix}-general-category`);
    if (!container || !generalSelect) return;
    const selected = new Set(categories);
    const general = categories.find((item) =>
      ADMIN_GENERAL_CATEGORY_VALUES.has(item),
    );
    if (general) {
      selected.clear();
    }
    container.innerHTML = ADMIN_DISEASE_CATEGORY_DEFS.map(
      (item) =>
        `<button type="button" class="category-chip${
          selected.has(item.value) ? ' active' : ''
        }" data-category-value="${escapeHtml(item.value)}">${escapeHtml(item.label)}</button>`,
    ).join('');
    container.querySelectorAll('button').forEach((button) => {
      button.addEventListener('click', () => {
        button.classList.toggle('active');
        if (button.classList.contains('active')) {
          generalSelect.value = '';
        }
      });
    });
    generalSelect.value = general ?? '';
  }

  function getAdminManagementCategories(prefix) {
    const container = $(`${prefix}-categories`);
    const generalSelect = $(`${prefix}-general-category`);
    const values = Array.from(
      container?.querySelectorAll('button.active') ?? [],
    ).map((button) => button.dataset.categoryValue);
    if (generalSelect?.value) values.push(generalSelect.value);
    return values;
  }

  function populateInviteCategoryOptions() {
    const select = $('invite-categories');
    if (!select) return;
    select.innerHTML = ADMIN_DISEASE_CATEGORY_DEFS.map(
      (item) =>
        `<option value="${escapeHtml(item.value)}">${escapeHtml(item.label)}</option>`,
    ).join('');
  }

  function selectedInviteManagementCategories() {
    const values = Array.from(
      $('invite-categories').selectedOptions,
    ).map((option) => option.value);
    const general = $('invite-general-category')?.value;
    if (general) values.push(general);
    return values;
  }

  function syncInviteCategoriesFromDiseases() {
    const selected = new Set(
      Array.from(document.querySelectorAll('#invite-diseases input:checked')).map(
        (input) => input.value,
      ),
    );
    const categories = $('invite-categories');
    if (!categories) return;
    const required = new Set();
    for (const disease of selected) {
      const category = INVITE_DISEASE_TO_CATEGORY[disease];
      if (category) required.add(category);
    }
    const optionFor = (value) =>
      Array.from(categories.options).find((item) => item.value === value);
    for (const value of [...autoInviteCategories]) {
      if (required.has(value)) continue;
      const option = optionFor(value);
      if (option?.selected) option.selected = false;
      autoInviteCategories.delete(value);
    }
    for (const value of required) {
      const option = optionFor(value);
      if (option && !option.selected) {
        option.selected = true;
        autoInviteCategories.add(value);
      }
    }
    if (
      (selected.size > 0 || categories.selectedOptions.length > 0) &&
      $('invite-general-category')?.value
    ) {
      $('invite-general-category').value = '';
    }
  }

  let pathwayPreviewTimer = null;

  function invitePathwayPayload() {
    const diseases = Array.from(
      document.querySelectorAll('#invite-diseases input:checked'),
    ).map((input) => input.value);
    const characteristics = Array.from(
      document.querySelectorAll('.characteristic-option.active'),
    )
      .map((button) => button.dataset.value)
      .filter(Boolean);
    const other = $('invite-characteristics-other').value.trim();
    if (other) characteristics.push(other);
    const birth = $('invite-birth')?.value;
    const age = birth
      ? Math.max(
          0,
          Math.floor((Date.now() - new Date(birth).getTime()) / (365.25 * 86400000)),
        )
      : undefined;
    return {
      diseases,
      characteristics,
      managementCategories: selectedInviteManagementCategories(),
      sex: $('invite-sex').value || undefined,
      age,
    };
  }

  function renderPathwayList(id, items) {
    const target = $(id);
    if (!target) return;
    target.innerHTML = (items ?? [])
      .map((item) => `<li>${escapeHtml(item)}</li>`)
      .join('');
  }

  function renderPathwayTags(id, items) {
    const target = $(id);
    if (!target) return;
    target.innerHTML = (items ?? [])
      .map((item) => `<span>${escapeHtml(item)}</span>`)
      .join('');
  }

  function renderInvitePathway(data) {
    const panel = $('invite-pathway');
    if (!panel) return;
    panel.hidden = false;
    const risk = $('pathway-risk');
    risk.textContent = `${data.riskLabel} · ${data.riskLevel === 'high' ? '高优先级' : data.riskLevel === 'medium' ? '中优先级' : '低优先级'}`;
    risk.className = `pathway-risk risk-${data.riskLevel}`;
    $('pathway-summary').textContent = data.summary;
    $('pathway-meta').textContent = `覆盖病种：${(data.diseases ?? []).map((code) => PATHWAY_DISEASE_LABELS[code] ?? code).join('、')} · 路径版本：${data.version ?? '—'} · 生成时间：${formatDate(data.generatedAt)}`;
    renderPathwayList('pathway-goals', data.goals);
    renderPathwayList('pathway-monitoring', data.monitoring);
    $('pathway-followup').textContent = data.followUp;
    renderPathwayTags('pathway-team', data.team);
    renderPathwayList('pathway-lifestyle', data.lifestyle);
    renderPathwayList('pathway-education', data.education);
    renderPathwayList('pathway-referrals', data.referrals);
    renderPathwayList('pathway-redflags', data.redFlags);
    renderPathwayTags('pathway-refs', data.guidelineRefs);
    $('pathway-disclaimer').textContent = data.disclaimer;
  }

  async function refreshInvitePathway() {
    const payload = invitePathwayPayload();
    const panel = $('invite-pathway');
    if (!panel) return;
    if (!payload.diseases.length) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    $('pathway-summary').textContent = '正在根据病种和危险因素生成建议管理路径…';
    try {
      const data = await api('/admin/patient-invites/pathway-preview', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      renderInvitePathway(data);
    } catch (error) {
      $('pathway-summary').textContent =
        `路径生成失败：${error instanceof Error ? error.message : '未知错误'}`;
    }
  }

  function scheduleInvitePathway() {
    if (pathwayPreviewTimer) clearTimeout(pathwayPreviewTimer);
    pathwayPreviewTimer = setTimeout(() => {
      pathwayPreviewTimer = null;
      void refreshInvitePathway();
    }, 300);
  }

  function normalizeIdInput(value) {
    return String(value ?? '')
      .trim()
      .replace(/[\s-]/g, '')
      .replace(/[０-９]/g, (char) =>
        String.fromCharCode(char.charCodeAt(0) - 0xfee0),
      )
      .replace(/[xXｘＸ]/g, 'X')
      .toUpperCase()
      .slice(0, 18);
  }

  function showInviteError(message) {
    const node = $('invite-error');
    node.textContent = message;
    node.hidden = false;
  }

  async function createInvite() {
    const organizationId = $('invite-org').value;
    const name = $('invite-name').value.trim();
    const phone = $('invite-phone').value.trim();
    const idNumber = normalizeIdInput($('invite-id').value);
    const diseases = Array.from(
      document.querySelectorAll('#invite-diseases input:checked'),
    ).map((input) => input.value);
    const characteristics = Array.from(
      document.querySelectorAll('.characteristic-option.active'),
    )
      .map((button) => button.dataset.value)
      .filter(Boolean)
      .slice(0, 30);
    const otherCharacteristic = $('invite-characteristics-other').value.trim();
    if (otherCharacteristic) characteristics.push(otherCharacteristic);
    const managementCategories = selectedInviteManagementCategories();
    const generalCategory = $('invite-general-category')?.value ?? '';
    const diseaseCategories = Array.from(
      $('invite-categories').selectedOptions,
    ).map((option) => option.value);
    $('invite-error').hidden = true;
    if (!organizationId || !name || !phone) {
      showInviteError('请选择机构并填写姓名、手机号');
      return;
    }
    if (idNumber && !/^\d{17}[\dX]$/.test(idNumber) && !/^\d{15}$/.test(idNumber)) {
      showInviteError('身份证号需为 18 位（末位可为 X）或 15 位');
      return;
    }
    if (
      !generalCategory &&
      diseases.length === 0 &&
      diseaseCategories.length === 0
    ) {
      showInviteError('请选择疾病管理分类或一般管理分类，任选其一即可');
      return;
    }
    const serviceTier = $('invite-service-paid')?.checked ? 'paid' : 'free';
    const servicePackageId = $('invite-service-package')?.value;
    const serviceDurationMonths = Number($('invite-service-duration')?.value ?? 3);
    if (serviceTier === 'paid' && !servicePackageId) {
      showInviteError('请选择付费服务套餐');
      return;
    }
    if (serviceTier === 'paid' && ![3, 6, 12].includes(serviceDurationMonths)) {
      showInviteError('请选择服务周期');
      return;
    }
    const button = $('invite-create');
    button.disabled = true;
    button.textContent = '保存中…';
    try {
      const result = await api('/admin/patient-invites', {
        method: 'POST',
        body: JSON.stringify({
          organizationId,
          name,
          phone,
          diseases,
          characteristics,
          managementCategories,
          serviceTier,
          servicePackageId: serviceTier === 'paid' ? servicePackageId : undefined,
          serviceDurationMonths: serviceTier === 'paid' ? serviceDurationMonths : undefined,
          sex: $('invite-sex').value || undefined,
          birthDate: $('invite-birth').value || undefined,
          idNumber: idNumber || undefined,
        }),
      });
      $('invite-name').value = '';
      $('invite-phone').value = '';
      $('invite-id').value = '';
      $('invite-characteristics-other').value = '';
      document
        .querySelectorAll('.characteristic-option.active')
        .forEach((button) => button.classList.remove('active'));
      Array.from($('invite-categories').options).forEach((option) => {
        option.selected = false;
      });
      if ($('invite-general-category')) $('invite-general-category').value = '';
      if ($('invite-service-free')) $('invite-service-free').checked = true;
      if ($('invite-service-duration')) $('invite-service-duration').value = '3';
      syncInviteServiceTier();
      autoInviteCategories.clear();
      document
        .querySelectorAll('#invite-diseases input')
        .forEach((input) => {
          input.checked = false;
        });
      $('invite-pathway').hidden = true;
      $('invite-error').hidden = true;
      const code = $('invite-code');
      code.textContent = `患者账号已保存。患者可使用手机号 + 默认密码 ${result.defaultPassword ?? '12345678'} 登录。`;
      code.hidden = false;
      await loadInvites();
    } catch (error) {
      showInviteError(error.message);
    } finally {
      button.disabled = false;
      button.textContent = '保存';
    }
  }

  async function importInvites() {
    const file = $('invite-file').files?.[0];
    const organizationId = $('invite-org').value;
    if (!file) {
      showMessage('error', '请选择 Excel/CSV 文件');
      return;
    }
    if (!organizationId) {
      showMessage('error', '请选择所属机构');
      return;
    }
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('organizationId', organizationId);
      const result = await api('/admin/patient-invites/import', {
        method: 'POST',
        body: form,
      });
      const lines = (result.rows ?? []).map(
        (row) => `${row.row}. ${row.name} ${row.phone}：默认密码 ${row.defaultPassword ?? '12345678'}`,
      );
      const errorLines = (result.errors ?? []).map(
        (row) => `第 ${row.row} 行：${row.message}`,
      );
      const code = $('invite-code');
      code.textContent = [
        `导入成功 ${result.imported} 条，失败 ${result.failed} 条。`,
        '已开户患者：',
        ...lines,
        ...(errorLines.length ? ['错误：', ...errorLines] : []),
      ].join('\n');
      code.hidden = false;
      $('invite-file').value = '';
      await loadInvites();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function downloadInviteTemplate() {
    const csv = [
      ['姓名', '手机号', '性别', '出生日期', '病种', '身份证号'],
      ['张三', '13800000009', '男', '1960-01-01', '高血压', '440101196001010011'],
    ]
      .map((row) =>
        row
          .map((cell) => `"${String(cell ?? '').replaceAll('"', '""')}"`)
          .join(','),
      )
      .join('\r\n');
    const blob = new Blob([`\uFEFF${csv}`], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'patient-invite-template.csv';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  async function lookupPatient() {
    const phone = $('patient-lookup-phone').value.trim();
    const result = $('patient-lookup-result');
    result.hidden = false;
    result.className = 'alert';
    if (!/^1\d{10}$/.test(phone)) {
      result.textContent = '请输入 11 位手机号';
      return;
    }
    result.textContent = '查找中…';
    try {
      const profile = await api(
        `/admin/patient-invites/patients/lookup?phone=${encodeURIComponent(phone)}`,
      );
      lookupPatientId = profile.patientId;
      result.className = 'alert success';
      result.innerHTML = `<strong>已找到患者：${escapeHtml(profile.name)}</strong>
        <span class="muted small" style="margin-left:8px">${escapeHtml(profile.phone)} · ${escapeHtml(profile.organizationName || '')}</span>
        <div class="row-actions" style="margin-top:8px">
          <button id="patient-lookup-edit" class="button secondary small-button" type="button">编辑资料</button>
          <button id="patient-lookup-reset" class="button secondary small-button" type="button">生成重置码</button>
        </div>`;
      $('patient-lookup-edit').addEventListener('click', () =>
        openPatientEditor(profile.patientId),
      );
      $('patient-lookup-reset').addEventListener('click', () =>
        resetPatientPassword(profile.patientId),
      );
    } catch (error) {
      lookupPatientId = '';
      result.className = 'alert error';
      result.textContent = `${error.message}。请确认该患者已完成预开户。`;
    }
  }

  async function openPatientEditor(patientId) {
    try {
      const profile = await api(
        `/admin/patient-invites/patients/${encodeURIComponent(patientId)}/profile`,
      );
      editingPatientId = patientId;
      $('patient-edit-error').hidden = true;
      $('patient-edit-name').value = profile.name ?? '';
      $('patient-edit-phone').value = profile.phone ?? '';
      $('patient-edit-id').value = '';
      $('patient-edit-id-count').textContent = '0/18 位';
      $('patient-edit-id').placeholder = profile.hasIdNumber
        ? '已录入（留空不修改）'
        : '未录入；填写后用于身份证号登录';
      $('patient-edit-id-hint').textContent = profile.hasIdNumber
        ? '已录入身份证号（仅保存哈希）；留空保持不变'
        : '仅保存哈希，不保存明文';
      $('patient-edit-sex').value = profile.sex ?? 'unknown';
      $('patient-edit-birth').value = profile.birthDate ?? '';
      setAdminManagementCategories(
        'patient-edit',
        profile.managementCategories ?? [],
      );
      populateServiceEditor('patient-edit', profile);
      $('patient-edit-org').innerHTML = inviteOrgs
        .map(
          (org) =>
            `<option value="${escapeHtml(org.id)}">${escapeHtml(org.name)}</option>`,
        )
        .join('');
      if (profile.organizationId) {
        $('patient-edit-org').value = profile.organizationId;
      }
      $('patient-edit-dialog').showModal();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function savePatientEdit(event) {
    event.preventDefault();
    if (!editingPatientId) return;
    const name = $('patient-edit-name').value.trim();
    const phone = $('patient-edit-phone').value.trim();
    if (name.length < 2) {
      $('patient-edit-error').textContent = '姓名至少 2 个字';
      $('patient-edit-error').hidden = false;
      return;
    }
    if (!/^1\d{10}$/.test(phone)) {
      $('patient-edit-error').textContent = '手机号格式不正确';
      $('patient-edit-error').hidden = false;
      return;
    }
    const idNumber = normalizeIdInput($('patient-edit-id').value);
    if (idNumber && !/^\d{17}[\dX]$/.test(idNumber) && !/^\d{15}$/.test(idNumber)) {
      $('patient-edit-error').textContent = '身份证号需为 18 位（末位可为 X）或 15 位';
      $('patient-edit-error').hidden = false;
      return;
    }
    const button = $('patient-edit-save');
    button.disabled = true;
    try {
      await api(
        `/admin/patient-invites/patients/${encodeURIComponent(editingPatientId)}/profile`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            name,
            phone,
            sex: $('patient-edit-sex').value,
            birthDate: $('patient-edit-birth').value || undefined,
            organizationId: $('patient-edit-org').value || undefined,
            idNumber: idNumber || undefined,
            managementCategories: getAdminManagementCategories('patient-edit'),
            ...readServiceEditor('patient-edit'),
          }),
        },
      );
      $('patient-edit-dialog').close();
      editingPatientId = '';
      showMessage('success', '患者基本信息已更新');
      await loadInvites();
    } catch (error) {
      $('patient-edit-error').textContent = error.message;
      $('patient-edit-error').hidden = false;
    } finally {
      button.disabled = false;
    }
  }

  async function resetPatientPassword(patientId) {
    if (!confirm('确认将该患者密码重置为 12345678？')) return;
    try {
      const result = await api(
        `/admin/patient-invites/patients/${patientId}/password-reset`,
        { method: 'POST' },
      );
      const code = $('invite-code');
      code.textContent = `密码已重置为 ${result.password ?? '12345678'}，请通知患者登录。`;
      code.hidden = false;
      await loadInvites();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function renderPasswordResetRequests(requests) {
    const panel = $('password-reset-panel');
    const target = $('password-reset-requests');
    if (!panel || !target) return;
    panel.hidden = !requests.length;
    target.innerHTML = requests.length
      ? `<table><thead><tr><th>患者</th><th>手机号</th><th>申请有效期</th><th></th></tr></thead><tbody>${requests
          .map(
            (item) => `<tr><td>${escapeHtml(item.name)}</td><td>${escapeHtml(item.phone)}</td><td>${formatDate(item.expiresAt)}</td><td class="row-actions"><button class="button primary small-button password-reset-approve" data-patient="${escapeHtml(item.patientId)}" type="button">确认重置</button></td></tr>`,
          )
          .join('')}</tbody></table>`
      : '';
    target.querySelectorAll('.password-reset-approve').forEach((button) => {
      button.addEventListener('click', () =>
        approvePasswordReset(button.dataset.patient),
      );
    });
  }

  async function approvePasswordReset(patientId) {
    if (!confirm('确认该患者的重置申请，并将密码重置为 12345678？')) return;
    try {
      const result = await api(
        `/admin/patient-invites/patients/${patientId}/password-reset-approve`,
        { method: 'POST' },
      );
      const code = $('invite-code');
      code.textContent = `已确认重置申请，患者密码为 ${result.password ?? '12345678'}。`;
      code.hidden = false;
      await loadInvites();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function revokeInvite(id) {
    if (!confirm('确认撤销该患者邀请码？')) return;
    try {
      await api(`/admin/patient-invites/${id}/revoke`, { method: 'POST' });
      showMessage('success', '邀请码已撤销。');
      await loadInvites();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function staffActionButtons(member) {
    if (
      member.role === 'org_admin' &&
      session?.user?.role !== 'sys_admin'
    ) {
      return '<span class="muted small">仅超级管理员可维护</span>';
    }
    return `${(session?.user?.role === 'sys_admin' || (session?.user?.role === 'org_admin' && member.role !== 'org_admin')) ? `<button class="button secondary small-button staff-edit" data-id="${escapeHtml(member.id)}" type="button">编辑资料</button>` : ''}<button class="button secondary small-button staff-password" data-id="${escapeHtml(member.id)}" type="button">设置登录密码</button><button class="button secondary small-button staff-reset-code" data-id="${escapeHtml(member.id)}" type="button">生成重置码</button>${!member.email ? `<button class="button secondary small-button staff-email" data-id="${escapeHtml(member.id)}" type="button">补邮箱</button>` : ''}${member.email ? `<button class="button secondary small-button staff-access-sync" data-id="${escapeHtml(member.id)}" data-action="${member.accessStatus === 'added' ? 'remove' : 'add'}" type="button">${member.accessStatus === 'added' ? '同步移出' : '同步加入'}</button>` : ''}${session?.user?.role === 'sys_admin' && member.mfaEnabled ? `<button class="button danger small-button staff-mfa-reset" data-id="${escapeHtml(member.id)}" type="button">重置MFA</button>` : ''}${member.status === 'disabled' ? `<button class="button secondary small-button staff-status" data-id="${escapeHtml(member.id)}" data-status="active" type="button">启用</button>` : `<button class="button danger small-button staff-status" data-id="${escapeHtml(member.id)}" data-status="disabled" type="button">停用</button>`}`;
  }

  async function loadStaff() {
    try {
      const [staff, orgs] = await Promise.all([
        api('/admin/staff'),
        api('/admin/staff/organizations'),
      ]);
      staffMembers = staff ?? [];
      staffOrgs = orgs ?? [];
      const selected = $('staff-org').value;
      $('staff-org').innerHTML = staffOrgs
        .map(
          (org) =>
            `<option value="${escapeHtml(org.id)}">${escapeHtml(org.name)}</option>`,
        )
        .join('');
      if (selected && staffOrgs.some((org) => org.id === selected)) {
        $('staff-org').value = selected;
      }
      syncStaffRoleOptions();
      $('staff-org').onchange = syncStaffRoleOptions;
      renderStaffBinding();
      $('staff-table').innerHTML = staffMembers.length
        ? `<table><thead><tr><th>姓名</th><th>手机号</th><th>邮箱</th><th>机构</th><th>角色</th><th>状态</th><th>访问状态</th><th>MFA</th><th></th></tr></thead><tbody>${staffMembers
            .map(
              (member) => `<tr><td>${escapeHtml(member.name)}</td><td>${escapeHtml(member.phone)}</td><td>${member.email ? escapeHtml(member.email) : '<span class="muted">未填写</span>'}</td><td>${escapeHtml(member.organizationName ?? '未绑定')}</td><td>${roleLabel(member.role)}</td><td>${member.status === 'disabled' ? '已停用' : '正常'}</td><td>${accessLabel(member.accessStatus)}</td><td>${member.mfaEnabled ? '<span class="badge">已启用</span>' : '<span class="badge warn">待配置</span>'}</td><td class="row-actions">${staffActionButtons(member)}</td></tr>`,
            )
            .join('')}</tbody></table>`
        : '<div class="empty">还没有机构人员账号。</div>';
      document.querySelectorAll('.staff-edit').forEach((button) => {
        button.addEventListener('click', () =>
          openStaffEditor(button.dataset.id),
        );
      });
      document.querySelectorAll('.staff-status').forEach((button) => {
        button.addEventListener('click', () =>
          setStaffStatus(button.dataset.id, button.dataset.status),
        );
      });
      document.querySelectorAll('.staff-mfa-reset').forEach((button) => {
        button.addEventListener('click', () =>
          resetStaffMfa(button.dataset.id),
        );
      });
      document.querySelectorAll('.staff-password').forEach((button) => {
        button.addEventListener('click', () =>
          setStaffPassword(button.dataset.id),
        );
      });
      document.querySelectorAll('.staff-reset-code').forEach((button) => {
        button.addEventListener('click', () =>
          generateStaffResetCode(button.dataset.id),
        );
      });
      document.querySelectorAll('.staff-email').forEach((button) => {
        button.addEventListener('click', () =>
          updateStaffEmail(button.dataset.id),
        );
      });
      document.querySelectorAll('.staff-access-sync').forEach((button) => {
        button.addEventListener('click', () =>
          syncStaffAccess(button.dataset.id, button.dataset.action),
        );
      });
      await loadSharingAgreements();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function renderStaffBinding() {
    $('staff-bind-user').innerHTML = staffMembers.length
      ? staffMembers
          .map(
            (member) =>
              `<option value="${escapeHtml(member.id)}">${escapeHtml(member.name)}（${escapeHtml(roleLabel(member.role))}）</option>`,
          )
          .join('')
      : '<option value="">暂无人员</option>';
    $('staff-bind-org').innerHTML =
      '<option value="">解除绑定</option>' +
      staffOrgs
        .map(
          (org) =>
            `<option value="${escapeHtml(org.id)}">${escapeHtml(org.name)}</option>`,
        )
        .join('');
    const selectStaff = () => {
      const member = staffMembers.find(
        (item) => item.id === $('staff-bind-user').value,
      );
      if (member?.organizationId) {
        $('staff-bind-org').value = member.organizationId;
      }
    };
    $('staff-bind-user').onchange = selectStaff;
    selectStaff();
  }

  async function bindStaffOrganization() {
    const id = $('staff-bind-user').value;
    if (!id) {
      showMessage('error', '没有可绑定的人员');
      return;
    }
    try {
      const result = await api(`/admin/staff/${id}/organization`, {
        method: 'PUT',
        body: JSON.stringify({
          organizationId: $('staff-bind-org').value || undefined,
        }),
      });
      showMessage(
        'success',
        result.organizationName
          ? `已绑定机构：${result.organizationName}`
          : '已解除机构绑定',
      );
      await loadStaff();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function accessLabel(status) {
    return (
      {
        pending: '待加入',
        added: '已加入',
        removed: '已移出',
      }[status] ?? '未配置'
    );
  }

  function partnerScopeLabel(scope) {
    return (
      {
        profile: '基础档案',
        contact: '联系方式',
        lifestyle: '生活方式',
        vitals: '体征',
        medications: '用药',
        follow_up: '随访',
        education: '健康教育',
        partner_service: '合作方服务',
        all: '全部',
      }[scope] || scope
    );
  }

  function partnerAssignmentStatusLabel(status) {
    return (
      { active: '服务中', paused: '已暂停', terminated: '已终止' }[status] ||
      status
    );
  }

  function roleLabel(role) {
    return (
      {
        gp: '全科医师',
        specialist: '专科医师',
        pharmacist: '临床药师',
        rehab: '康复治疗师',
        dietitian: '营养师',
        psych: '心理治疗师',
        social_worker: '社工',
        health_manager: '健康管理师',
        org_admin: '机构管理员',
        region_admin: '区域管理员',
        district_admin: '区县管理员',
        network_admin: '医疗集团管理员',
        city_admin: '市级管理员',
        sys_admin: '超级管理员',
        auditor: '质量审计员',
        dpo: '隐私官',
        patient: '患者',
        admin: '机构管理员',
        member: '健康管理师',
        developer: '开发者',
      }[role] || role
    );
  }

  function syncStaffRoleOptions() {
    const org = staffOrgs.find((item) => item.id === $('staff-org').value);
    const roleSelect = $('staff-role');
    const networkOption = roleSelect.querySelector(
      'option[value="network_admin"]',
    );
    if (!networkOption) return;
    const isNetwork = org?.type === 'network';
    networkOption.disabled = !isNetwork;
    networkOption.title = isNetwork
      ? '医疗集团管理员只能绑定医疗集团节点'
      : '当前机构不是医疗集团节点；请改选机构管理员，或先创建下级站点';
    const canCreateOversight = session?.user?.role === 'sys_admin';
    for (const value of ['auditor', 'dpo']) {
      const option = roleSelect.querySelector(`option[value="${value}"]`);
      if (option) {
        option.disabled = !canCreateOversight;
        option.title = canCreateOversight
          ? '由超级管理员创建，绑定机构范围'
          : '只有超级管理员可以创建质量审计员或隐私官';
      }
    }
    if (
      (!isNetwork && roleSelect.value === 'network_admin') ||
      (!canCreateOversight &&
        ['auditor', 'dpo'].includes(roleSelect.value))
    ) {
      roleSelect.value = 'gp';
    }
  }

  async function createStaff() {
    const organizationId = $('staff-org').value;
    const name = $('staff-name').value.trim();
    const phone = $('staff-phone').value.trim();
    const role = $('staff-role').value;
    const email = $('staff-email').value.trim() || undefined;
    const password = $('staff-password').value;
    if (!organizationId || !name || !phone) {
      showMessage('error', '请选择机构并填写姓名、手机号');
      return;
    }
    const organization = staffOrgs.find(
      (item) => item.id === organizationId,
    );
    if (role === 'network_admin' && organization?.type !== 'network') {
      showMessage(
        'error',
        `医疗集团管理员只能绑定医疗集团节点；当前机构「${organization?.name ?? organizationId}」不是集团节点。请改选机构管理员，或先创建下级站点。`,
      );
      return;
    }
    try {
      await api('/admin/staff', {
        method: 'POST',
        body: JSON.stringify({
          organizationId,
          name,
          phone,
          role,
          email,
          password,
        }),
      });
      $('staff-name').value = '';
      $('staff-phone').value = '';
      $('staff-email').value = '';
      $('staff-password').value = '';
      showMessage('success', '机构人员已创建，可使用手机号 + 验证码登录。');
      await loadStaff();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function syncStaffAccess(id, action) {
    if (
      !confirm(
        action === 'add'
          ? '确认将该邮箱加入 Cloudflare Clinician Access？'
          : '确认将该邮箱从 Cloudflare Clinician Access 移除？',
      )
    ) {
      return;
    }
    try {
      await api(`/admin/staff/${id}/access-sync`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      showMessage(
        'success',
        action === 'add' ? '已同步加入 Access。' : '已同步移出 Access。',
      );
      await loadStaff();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function setStaffAccess(id, status) {
    try {
      await api(`/admin/staff/${id}/access-status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      showMessage(
        'success',
        status === 'added' ? '已标记 Access 已加入。' : '已标记 Access 已移出。',
      );
      await loadStaff();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function openStaffEditor(id) {
    try {
      const profile = await api(`/admin/staff/${encodeURIComponent(id)}/profile`);
      editingStaffId = id;
      $('staff-edit-error').hidden = true;
      $('staff-edit-name').value = profile.name ?? '';
      $('staff-edit-phone').value = profile.phone ?? '';
      $('staff-edit-email').value = profile.email ?? '';
      $('staff-edit-role').value = roleLabel(profile.role);
      $('staff-edit-mfa-field').hidden = session?.user?.role !== 'sys_admin';
      $('staff-edit-mfa-hint').hidden = session?.user?.role !== 'sys_admin';
      $('staff-edit-mfa-required').checked = Boolean(profile.mfaRequired);
      editingStaffMfaRequired = Boolean(profile.mfaRequired);
      $('staff-edit-mfa-hint').textContent = profile.mfaEnabled
        ? '当前已绑定 MFA。关闭“要求”会清除其密钥、恢复码并撤销旧会话；超级管理员不能关闭 MFA。'
        : '当前未绑定 MFA。开启后本人下次登录需自行绑定 TOTP；关闭会清除其 MFA 配置并撤销旧会话。';
      $('staff-edit-org').innerHTML = staffOrgs
        .map(
          (org) =>
            `<option value="${escapeHtml(org.id)}">${escapeHtml(org.name)}</option>`,
        )
        .join('');
      if (profile.organizationId) {
        $('staff-edit-org').value = profile.organizationId;
      }
      $('staff-edit-dialog').showModal();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function saveStaffEdit(event) {
    event.preventDefault();
    if (!editingStaffId) return;
    const name = $('staff-edit-name').value.trim();
    const phone = $('staff-edit-phone').value.trim();
    if (name.length < 2) {
      $('staff-edit-error').textContent = '姓名至少 2 个字';
      $('staff-edit-error').hidden = false;
      return;
    }
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      $('staff-edit-error').textContent = '手机号格式不正确';
      $('staff-edit-error').hidden = false;
      return;
    }
    const button = $('staff-edit-save');
    button.disabled = true;
    const mfaToggleChanged =
      session?.user?.role === 'sys_admin' &&
      $('staff-edit-mfa-required').checked !== editingStaffMfaRequired;
    try {
      await api(`/admin/staff/${encodeURIComponent(editingStaffId)}/profile`, {
        method: 'PUT',
        body: JSON.stringify({
          name,
          phone,
          email: $('staff-edit-email').value.trim() || undefined,
          organizationId: $('staff-edit-org').value || undefined,
          mfaRequired: mfaToggleChanged
            ? $('staff-edit-mfa-required').checked
            : undefined,
        }),
      });
      $('staff-edit-dialog').close();
      editingStaffId = '';
      editingStaffMfaRequired = false;
      showMessage('success', '机构人员资料已更新');
      await loadStaff();
    } catch (error) {
      $('staff-edit-error').textContent = error.message;
      $('staff-edit-error').hidden = false;
    } finally {
      button.disabled = false;
    }
  }

  async function generateStaffResetCode(id) {
    const member = staffMembers.find((item) => item.id === id);
    if (!member) return;
    if (!confirm(`确认为 ${member.name} 生成 30 分钟有效的重置码？`)) return;
    try {
      const result = await api(`/admin/staff/${id}/password-reset-code`, {
        method: 'POST',
      });
      const box = $('staff-code');
      box.textContent = `${member.name} 的重置码：${result.code}（30 分钟内有效，只显示一次；请交给本人，不要发群）`;
      box.hidden = false;
      box.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function setStaffPassword(id) {
    const password = prompt('直接设置新的登录密码（至少 8 位）。这不是重置码；设置后请让医护用“密码登录”。', '');
    if (!password) return;
    if (password.length < 8) {
      showMessage('error', '密码至少 8 位');
      return;
    }
    try {
      await api(`/admin/staff/${id}/password`, {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      showMessage('success', '已设置新的登录密码；请让医护使用“密码登录”，不要把该密码填到重置码页面。');
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function updateStaffEmail(id) {
    const email = prompt('请输入该人员的邮箱（用于 Cloudflare Access）', '');
    if (!email?.trim()) return;
    try {
      await api(`/admin/staff/${id}/email`, {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      showMessage('success', '邮箱已保存。');
      await loadStaff();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function exportAccessList() {
    try {
      const rows = await api('/admin/staff/access-onboarding');
      const csv = [
        ['姓名', '邮箱', '角色', '机构', 'Access 状态', 'Access 应用'],
        ...rows.map((row) => [
          row.name,
          row.email,
          roleLabel(row.role),
          row.organizationName ?? '',
          accessLabel(row.accessStatus),
          row.target,
        ]),
      ]
        .map((row) =>
          row
            .map((cell) => `"${String(cell ?? '').replaceAll('"', '""')}"`)
            .join(','),
        )
        .join('\r\n');
      const blob = new Blob([`\uFEFF${csv}`], {
        type: 'text/csv;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'staff-access-onboarding.csv';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      showMessage('success', 'Access 入驻名单已导出。');
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function setStaffStatus(id, status) {
    const action = status === 'disabled' ? '停用' : '启用';
    if (!confirm(`确认${action}该人员？`)) return;
    try {
      await api(`/admin/staff/${id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      showMessage('success', `人员已${action}。`);
      await loadStaff();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function resetStaffMfa(id) {
    if (
      !confirm(
        '确认重置该账号的 MFA？将清除其动态码、恢复码并强制重新登录，操作会写入审计。',
      )
    ) {
      return;
    }
    try {
      await api(`/admin/staff/${id}/mfa-reset`, { method: 'POST' });
      showMessage('success', 'MFA 已重置，请通知本人重新绑定。');
      await loadStaff();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function loadSharingAgreements() {
    const panel = $('sharing-agreement-panel');
    if (!panel) return;
    if (session?.user?.role !== 'sys_admin') {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    try {
      const [agreements, orgs] = await Promise.all([
        api('/admin/sharing-agreements'),
        staffOrgs.length
          ? Promise.resolve(staffOrgs)
          : api('/admin/staff/organizations'),
      ]);
      const options = (selected) =>
        '<option value="">请选择机构</option>' +
        orgs
          .map(
            (org) =>
              `<option value="${escapeHtml(org.id)}"${org.id === selected ? ' selected' : ''}>${escapeHtml(org.name)}</option>`,
          )
          .join('');
      const from = $('agreement-from').value;
      const to = $('agreement-to').value;
      $('agreement-from').innerHTML = options(from);
      $('agreement-to').innerHTML = options(to);
      const typeLabels = {
        same_group: '同一医疗集团',
        medical_alliance: '医联体/专科联盟',
        cross_group: '跨集团',
      };
      $('agreement-list').innerHTML = agreements.length
        ? `<table><thead><tr><th>甲方</th><th>乙方</th><th>类型</th><th>有效期</th><th>状态</th><th></th></tr></thead><tbody>${agreements
            .map(
              (item) => `<tr>
                <td>${escapeHtml(item.fromOrgName ?? item.fromOrgId)}</td>
                <td>${escapeHtml(item.toOrgName ?? item.toOrgId)}</td>
                <td>${escapeHtml(typeLabels[item.agreementType] ?? item.agreementType)}</td>
                <td>${item.validTo ? formatDate(item.validTo) : '长期'}</td>
                <td>${item.active ? '生效中' : item.status === 'revoked' ? '已撤销' : '已过期'}</td>
                <td class="row-actions">${item.active ? `<button class="button secondary small-button agreement-revoke" data-id="${escapeHtml(item.id)}" type="button">撤销</button>` : '—'}</td>
              </tr>`,
            )
            .join('')}</tbody></table>`
        : '<p class="muted small">暂无机构共享协议。</p>';
      document.querySelectorAll('.agreement-revoke').forEach((button) => {
        button.addEventListener('click', () =>
          revokeSharingAgreement(button.dataset.id),
        );
      });
      await loadIntegrationKeys();
    } catch (error) {
      $('agreement-list').innerHTML = `<div class="alert error">${escapeHtml(error.message)}</div>`;
    }
  }

  async function createSharingAgreement() {
    const fromOrgId = $('agreement-from').value;
    const toOrgId = $('agreement-to').value;
    if (!fromOrgId || !toOrgId) {
      showMessage('error', '请选择协议双方机构');
      return;
    }
    if (fromOrgId === toOrgId) {
      showMessage('error', '协议双方不能是同一机构');
      return;
    }
    try {
      await api('/admin/sharing-agreements', {
        method: 'POST',
        body: JSON.stringify({
          fromOrgId,
          toOrgId,
          agreementType: $('agreement-type').value,
          validTo: $('agreement-valid-to').value || undefined,
          note: $('agreement-note').value.trim() || undefined,
        }),
      });
      $('agreement-note').value = '';
      $('agreement-valid-to').value = '';
      showMessage('success', '机构共享协议已新增。');
      await loadSharingAgreements();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function revokeSharingAgreement(id) {
    if (!confirm('确认撤销该机构共享协议？')) return;
    try {
      await api(`/admin/sharing-agreements/${encodeURIComponent(id)}/revoke`, {
        method: 'POST',
      });
      showMessage('success', '共享协议已撤销。');
      await loadSharingAgreements();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function loadIntegrationKeys() {
    const panel = $('integration-key-panel');
    if (!panel) return;
    if (session?.user?.role !== 'sys_admin') {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    try {
      const keys = await api('/admin/integration/keys');
      $('integration-key-list').innerHTML = keys.length
        ? `<table><thead><tr><th>名称</th><th>前缀</th><th>状态</th><th>创建时间</th><th>最近使用</th><th></th></tr></thead><tbody>${keys
            .map(
              (item) => `<tr>
                <td>${escapeHtml(item.name)}</td>
                <td><code>${escapeHtml(item.prefix)}…</code></td>
                <td>${item.status === 'active' ? '生效中' : '已撤销'}</td>
                <td>${formatDate(item.createdAt)}</td>
                <td>${item.lastUsedAt ? formatDate(item.lastUsedAt) : '未使用'}</td>
                <td class="row-actions">${item.status === 'active' ? `<button class="button secondary small-button integration-key-revoke" data-id="${escapeHtml(item.id)}" type="button">撤销</button>` : '—'}</td>
              </tr>`,
            )
            .join('')}</tbody></table>`
        : '<p class="muted small">暂无集成 API Key。</p>';
      document.querySelectorAll('.integration-key-revoke').forEach((button) => {
        button.addEventListener('click', () =>
          revokeIntegrationKey(button.dataset.id),
        );
      });
    } catch (error) {
      $('integration-key-list').innerHTML = `<div class="alert error">${escapeHtml(error.message)}</div>`;
    }
  }

  async function createIntegrationKey() {
    const name = $('integration-key-name').value.trim();
    if (!name) {
      showMessage('error', '请输入应用名称');
      return;
    }
    try {
      const result = await api('/admin/integration/keys', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      $('integration-key-created').textContent = `API Key（只显示一次）：${result.apiKey}`;
      $('integration-key-created').hidden = false;
      $('integration-key-name').value = '';
      showMessage('success', '集成 API Key 已创建，请立即保存。');
      await loadIntegrationKeys();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function revokeIntegrationKey(id) {
    if (!confirm('确认撤销该集成 API Key？')) return;
    try {
      await api(`/admin/integration/keys/${encodeURIComponent(id)}/revoke`, {
        method: 'POST',
      });
      showMessage('success', '集成 API Key 已撤销。');
      await loadIntegrationKeys();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function loadPartners() {
    try {
      const [orgs, assignments] = await Promise.all([
        api('/admin/partner/organizations'),
        api('/admin/partner/assignments'),
      ]);
      partnerOrgs = orgs ?? [];
      partnerAssignments = assignments ?? [];
      $('assignment-org').innerHTML = partnerOrgs
        .map(
          (org) =>
            `<option value="${escapeHtml(org.id)}">${escapeHtml(org.name)}</option>`,
        )
        .join('');
      const memberOrg = $('member-org');
      const selectedMemberOrg = memberOrg.value;
      memberOrg.innerHTML = partnerOrgs
        .map(
          (org) =>
            `<option value="${escapeHtml(org.id)}">${escapeHtml(org.name)}</option>`,
        )
        .join('');
      if (selectedMemberOrg && partnerOrgs.some((org) => org.id === selectedMemberOrg)) {
        memberOrg.value = selectedMemberOrg;
      }
      if (memberOrg.value) await loadMembers(memberOrg.value);
      $('partner-orgs').innerHTML = partnerOrgs.length
        ? `<table><thead><tr><th>机构</th><th>状态</th><th>创建时间</th><th></th></tr></thead><tbody>${partnerOrgs
            .map(
              (org) => `<tr><td><strong>${escapeHtml(org.name)}</strong><div class="patient-id">${escapeHtml(org.id)}</div></td><td>${org.status === 'active' ? '启用' : '已停用'}</td><td>${formatDate(org.createdAt)}</td><td class="row-actions"><button class="button secondary small-button rotate-partner" data-id="${escapeHtml(org.id)}" type="button">轮换 Key</button><button class="button ${org.status === 'active' ? 'danger' : 'secondary'} small-button toggle-partner" data-id="${escapeHtml(org.id)}" data-status="${org.status === 'active' ? 'disabled' : 'active'}" type="button">${org.status === 'active' ? '停用' : '启用'}</button></td></tr>`,
            )
            .join('')}</tbody></table>`
        : '<div class="empty">还没有合作方。</div>';
      document.querySelectorAll('.rotate-partner').forEach((button) => {
        button.addEventListener('click', () => rotatePartnerKey(button.dataset.id));
      });
      document.querySelectorAll('.toggle-partner').forEach((button) => {
        button.addEventListener('click', () =>
          setPartnerStatus(button.dataset.id, button.dataset.status),
        );
      });
      $('partner-assignments').innerHTML = partnerAssignments.length
        ? `<table><thead><tr><th>患者</th><th>合作方</th><th>范围</th><th>状态</th><th>授权</th><th>创建时间</th><th></th></tr></thead><tbody>${partnerAssignments
            .map(
              (item) => `<tr><td><strong>${escapeHtml(item.patientName ?? item.patientId)}</strong><div class="patient-id">${escapeHtml(item.patientId)}</div></td><td>${escapeHtml(item.partnerOrgName ?? item.partnerOrgId)}</td><td>${escapeHtml((item.scopes ?? []).map(partnerScopeLabel).join(' / '))}</td><td>${partnerAssignmentStatusLabel(item.status)}</td><td>${item.consentActive ? '已授权' : '未授权'}</td><td>${formatDate(item.createdAt)}</td><td class="row-actions">${item.status === 'active' ? `<button class="button secondary small-button set-assignment" data-id="${escapeHtml(item.id)}" data-status="paused" type="button">暂停</button>` : item.status === 'paused' ? `<button class="button secondary small-button set-assignment" data-id="${escapeHtml(item.id)}" data-status="active" type="button">恢复</button>` : ''}${item.status !== 'terminated' ? `<button class="button danger small-button terminate-partner" data-id="${escapeHtml(item.id)}" type="button">终止</button>` : ''}</td></tr>`,
            )
            .join('')}</tbody></table>`
        : '<div class="empty">还没有服务分配。</div>';
      document.querySelectorAll('.terminate-partner').forEach((button) => {
        button.addEventListener('click', () =>
          terminateAssignment(button.dataset.id),
        );
      });
      document.querySelectorAll('.set-assignment').forEach((button) => {
        button.addEventListener('click', () =>
          setAssignmentStatus(button.dataset.id, button.dataset.status),
        );
      });
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function exportPartnerReport() {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
    }).formatToParts(new Date());
    const year = parts.find((part) => part.type === 'year')?.value;
    const month = parts.find((part) => part.type === 'month')?.value;
    const selected = prompt('统计月份（YYYY-MM）', `${year}-${month}`);
    if (!selected) return;
    try {
      const response = await fetch(
        `/v1/admin/partner/report/monthly.csv?month=${encodeURIComponent(selected)}`,
        { headers: { authorization: `Bearer ${session.token}` } },
      );
      if (!response.ok) throw new Error(`导出失败（HTTP ${response.status}）`);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `partner-monthly-summary-${selected}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      showMessage('success', '合作方月报 CSV 已导出。');
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function loadMembers(orgId) {
    try {
      partnerMembers = await api(`/admin/partner/organizations/${orgId}/members`);
      const memberSelect = $('assignment-member');
      memberSelect.innerHTML =
        '<option value="">机构级（不指定人员）</option>' +
        partnerMembers
          .map(
            (member) =>
              `<option value="${escapeHtml(member.id)}">${escapeHtml(member.name)}</option>`,
          )
          .join('');
      $('partner-members').innerHTML = partnerMembers.length
        ? `<table><thead><tr><th>姓名</th><th>手机号</th><th>角色</th><th>状态</th><th></th></tr></thead><tbody>${partnerMembers
            .map(
              (member) => `<tr><td>${escapeHtml(member.name)}</td><td>${escapeHtml(member.phone)}</td><td>${member.role === 'admin' ? '机构管理员' : '健康管理师'}</td><td>${member.status === 'disabled' ? '已停用' : '正常'}</td><td class="row-actions"><button class="button secondary small-button member-password" data-id="${escapeHtml(member.id)}" type="button">生成重置码</button>${member.status === 'disabled' ? `<button class="button secondary small-button member-status" data-id="${escapeHtml(member.id)}" data-status="active" type="button">启用</button>` : `<button class="button danger small-button member-status" data-id="${escapeHtml(member.id)}" data-status="disabled" type="button">停用</button>`}</td></tr>`,
            )
            .join('')}</tbody></table>`
        : '<div class="empty">该机构还没有人员账号。</div>';
      document.querySelectorAll('.member-password').forEach((button) => {
        button.addEventListener('click', () =>
          setMemberPassword(
            $('member-org').value,
            button.dataset.id,
          ),
        );
      });
      document.querySelectorAll('.member-status').forEach((button) => {
        button.addEventListener('click', () =>
          setMemberStatus(
            $('member-org').value,
            button.dataset.id,
            button.dataset.status,
          ),
        );
      });
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function createMember() {
    const partnerOrgId = $('member-org').value;
    const name = $('member-name').value.trim();
    const phone = $('member-phone').value.trim();
    const partnerRole = $('member-role').value;
    const password = $('member-password').value;
    if (!partnerOrgId || !name || !phone) {
      showMessage('error', '请选择机构并填写姓名、手机号');
      return;
    }
    try {
      await api(`/admin/partner/organizations/${partnerOrgId}/members`, {
        method: 'POST',
        body: JSON.stringify({ name, phone, partnerRole, password }),
      });
      $('member-name').value = '';
      $('member-phone').value = '';
      $('member-password').value = '';
      showMessage('success', '合作方人员已创建，可使用手机号 + 密码登录。');
      await loadMembers(partnerOrgId);
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function setMemberPassword(orgId, memberId) {
    try {
      const result = await api(
        `/admin/partner/organizations/${orgId}/members/${memberId}/password-reset-code`,
        { method: 'POST' },
      );
      const key = $('partner-key');
      key.textContent = `合作方人员一次性重置码（30 分钟内有效，只显示一次）：${result.code}`;
      key.hidden = false;
      showMessage('success', '重置码已生成，请交给合作方人员。');
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function setMemberStatus(orgId, memberId, status) {
    const action = status === 'disabled' ? '停用' : '启用';
    if (!confirm(`确认${action}该人员？`)) return;
    try {
      await api(
        `/admin/partner/organizations/${orgId}/members/${memberId}/status`,
        {
          method: 'POST',
          body: JSON.stringify({ status }),
        },
      );
      showMessage('success', `人员已${action}。`);
      await loadMembers(orgId);
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function rotatePartnerKey(id) {
    if (!confirm('确认轮换 API Key？旧 Key 会立即失效，合作方需要重新登录。'))
      return;
    try {
      const result = await api(`/admin/partner/organizations/${id}/rotate-key`, {
        method: 'POST',
      });
      const key = $('partner-key');
      key.textContent = `新 API Key（只显示一次，请立即保存）：${result.apiKey}`;
      key.hidden = false;
      showMessage('success', 'API Key 已轮换，旧 Key 已失效。');
      await loadPartners();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function setPartnerStatus(id, status) {
    const action = status === 'disabled' ? '停用' : '启用';
    if (!confirm(`确认${action}该合作方？`)) return;
    try {
      await api(`/admin/partner/organizations/${id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      showMessage('success', `合作方已${action}。`);
      await loadPartners();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function setAssignmentStatus(id, status) {
    try {
      await api(`/admin/partner/assignments/${id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      showMessage('success', status === 'paused' ? '服务分配已暂停。' : '服务分配已恢复。');
      await loadPartners();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function terminateAssignment(id) {
    if (!confirm('确认终止这条服务分配？合作方将立即失去访问权限。')) return;
    try {
      await api(`/admin/partner/assignments/${id}/terminate`, {
        method: 'POST',
      });
      showMessage('success', '服务分配已终止。');
      await loadPartners();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function createPartner() {
    const name = $('partner-name').value.trim();
    if (!name) return;
    try {
      const result = await api('/admin/partner/organizations', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      $('partner-name').value = '';
      const key = $('partner-key');
      key.textContent = `API Key（只显示一次，请立即保存）：${result.apiKey}`;
      key.hidden = false;
      await loadPartners();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function createAssignment() {
    const patientId = $('assignment-patient').value.trim();
    const partnerOrgId = $('assignment-org').value;
    const memberId = $('assignment-member').value || undefined;
    const scopes = $('assignment-scope').value.split(',');
    if (!patientId || !partnerOrgId) {
      showMessage('error', '请填写患者 ID 并选择合作方');
      return;
    }
    try {
      await api('/admin/partner/assignments', {
        method: 'POST',
        body: JSON.stringify({ patientId, partnerOrgId, memberId, scopes }),
      });
      $('assignment-patient').value = '';
      showMessage('success', '服务分配已创建；等待患者授权 partner_service。');
      await loadPartners();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function ymd(date) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  }

  function formatNumber(value) {
    return new Intl.NumberFormat('zh-CN').format(Number(value ?? 0));
  }

  function rate(numerator, denominator) {
    if (!denominator) return null;
    return Math.round((Number(numerator) / Number(denominator)) * 1000) / 10;
  }

  function wilsonInterval(successes, total) {
    const n = Number(total);
    const x = Number(successes);
    if (!n || x < 0 || x > n) return null;
    const z = 1.96;
    const p = x / n;
    const denominator = 1 + (z * z) / n;
    const center = (p + (z * z) / (2 * n)) / denominator;
    const margin =
      (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) /
      denominator;
    return [
      Math.max(0, (center - margin) * 100),
      Math.min(100, (center + margin) * 100),
    ];
  }

  function buildDemoDashboard() {
    const now = new Date();
    const series = [268, 312, 286, 341, 305, 368, 326].map((count, index) => {
      const date = new Date(now.getTime() - (6 - index) * 86_400_000);
      return {
        date: ymd(date),
        label: ymd(date).slice(5),
        measurements: count,
        alerts: [4, 6, 3, 7, 5, 8, 4][index],
      };
    });
    const recent = [
      ['S0', 'HTN-BP-001', 0.4],
      ['S1', 'HTN-BP-002', 1.2],
      ['S2', 'DM-GLU-001', 2.4],
      ['S1', 'DM-GLU-003', 3.1],
      ['S3', 'DM-CARE-001', 4.2],
      ['S2', 'HTN-FU-001', 5.6],
    ].map(([severity, ruleId, hours], index) => ({
      id: `demo-${index}`,
      severity,
      ruleId,
      status: index < 2 ? 'open' : 'acknowledged',
      createdAt: new Date(now.getTime() - Number(hours) * 3_600_000).toISOString(),
    }));
    return {
      generatedAt: now.toISOString(),
      organizations: 13,
      patients: 1286,
      measurements: {
        total: 18642,
        today: 326,
        series,
      },
      alerts: {
        total: 84,
        open: 37,
        bySeverity: [
          { severity: 'S0', count: 2 },
          { severity: 'S1', count: 9 },
          { severity: 'S2', count: 26 },
          { severity: 'S3', count: 47 },
        ],
        recent,
      },
      followUps: { total: 1480, completed: 1237 },
      diseases: [
        { code: 'hypertension', count: 912 },
        { code: 'type_2_diabetes', count: 638 },
        { code: 'dyslipidemia', count: 486 },
        { code: 'chronic_kidney_disease', count: 214 },
      ],
      funnel: [
        { label: '在管患者', value: 1286 },
        { label: '有监测记录', value: 1104 },
        { label: '有随访记录', value: 862 },
        { label: '完成随访', value: 734 },
      ],
      reports: 318,
      boundary: '演示模式：全部为合成数据，仅用于展示，不代表任何真实患者或机构。',
    };
  }

  function demoMetrics() {
    return [
      {
        label: '血压达标率',
        value: 0.782,
        numerator: 712,
        denominator: 910,
        suppressed: false,
      },
      {
        label: '随访完成率',
        value: 0.836,
        numerator: 1237,
        denominator: 1480,
        suppressed: false,
      },
      {
        label: '预警及时响应率',
        value: 0.914,
        numerator: 76,
        denominator: 84,
        suppressed: false,
      },
      {
        label: '基础档案完整率',
        value: 0.946,
        numerator: 1216,
        denominator: 1286,
        suppressed: false,
      },
    ];
  }

  function applyDemoMode(enabled) {
    dashboardDemo = enabled;
    const dashboard = document.querySelector('.dashboard');
    dashboard?.classList.toggle('is-demo', enabled);
    $('dash-demo-badge').hidden = !enabled;
    $('dash-demo-toggle').textContent = enabled ? '返回实时数据' : '演示模式';
    $('dash-demo-toggle').classList.toggle('active', enabled);
    if (enabled) {
      renderDashboard(buildDemoDashboard(), demoMetrics());
    } else if (lastDashboard) {
      renderDashboard(lastDashboard, lastMetrics);
    }
    if (document.body.classList.contains('dashboard-fullscreen')) {
      window.requestAnimationFrame(fitDashboardToViewport);
    }
  }

  function alertRowMarkup(item) {
    return `<div class="dash-alert-row">
      <span class="dash-sev ${String(item.severity).toLowerCase()}">${escapeHtml(item.severity)}</span>
      <div><strong>${escapeHtml(item.severity)} 风险预警</strong><p>规则 ${escapeHtml(item.ruleId ?? '未记录')}</p></div>
      <time>${formatDate(item.createdAt)}</time>
    </div>`;
  }

  function layoutAlertLoop() {
    const list = $('dash-alerts');
    const track = list?.querySelector('.dash-alert-track');
    const firstSet = list?.querySelector('.dash-alert-set');
    if (!list || !track || !firstSet) return;
    list.style.height = 'auto';
    const setHeight = Math.ceil(firstSet.getBoundingClientRect().height);
    if (!setHeight) return;
    const maxHeight = Number.parseFloat(getComputedStyle(list).maxHeight);
    const available = Number.isFinite(maxHeight) && maxHeight > 0
      ? Math.min(setHeight, maxHeight)
      : setHeight;
    list.style.height = `${Math.max(1, available)}px`;
    const duration = Math.max(14, Math.min(48, setHeight / 12));
    track.style.setProperty('--dash-alert-duration', `${duration}s`);
  }

  function renderAlertStream(alerts) {
    const list = $('dash-alerts');
    if (!list) return;
    list.classList.remove('is-looping');
    list.style.height = '';
    if (!alerts.length) {
      list.innerHTML =
        '<div class="dash-empty"><div class="dash-empty-icon">✓</div><strong>系统运行平稳</strong><p>当前无待处理预警</p></div>';
      return;
    }
    const rows = alerts.map(alertRowMarkup).join('');
    const reducedMotion = window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;
    if (alerts.length < 2 || reducedMotion) {
      list.innerHTML = `<div class="dash-alert-set">${rows}</div>`;
      return;
    }
    list.innerHTML = `<div class="dash-alert-track is-looping">
      <div class="dash-alert-set">${rows}</div>
      <div class="dash-alert-set" aria-hidden="true">${rows}</div>
    </div>`;
    requestAnimationFrame(layoutAlertLoop);
  }

  function renderDashboard(dash, metrics) {
    if (!dash) return;
    if (dash.scope) {
      const tenantWide = Boolean(dash.scope.tenantWide);
      let dashboardTitle = String(dash.scope.title ?? '').trim();
      if (tenantWide) {
        dashboardTitle = '慢病管理系统平台';
      } else if (!dashboardTitle) {
        dashboardTitle = `${dash.scope.organizationName ?? '机构'}慢病管理系统平台`;
      }
      const titleMarker = '慢病管理系统';
      const titleIndex = dashboardTitle.indexOf(titleMarker);
      if (titleIndex > 0) {
        $('dash-title').innerHTML =
          `<span>${escapeHtml(dashboardTitle.slice(0, titleIndex).trim())}</span>` +
          `<span>${escapeHtml(dashboardTitle.slice(titleIndex).trim())}</span>`;
      } else {
        $('dash-title').textContent = dashboardTitle;
      }
      $('dash-kicker').textContent = tenantWide
        ? 'CHRONIC CARE · ALL INSTITUTIONS DATA VISUALIZATION'
        : dash.scope.kicker;
      $('dash-subtitle').textContent = dash.scope.subtitle;
      $('dash-patients-sub').textContent = tenantWide
        ? '全部机构'
        : dash.scope.organizationName ?? '当前机构';
    }
    $('dash-patients').textContent = formatNumber(dash.patients);
    $('dash-today').textContent = formatNumber(dash.measurements?.today);
    $('dash-measurements').textContent = formatNumber(dash.measurements?.total);
    $('dash-open-alerts').textContent = formatNumber(dash.alerts?.open);
    $('dash-followups').textContent = formatNumber(dash.followUps?.completed);
    $('dash-reports').textContent = formatNumber(dash.reports);
    $('dash-orgs').textContent = formatNumber(
      dash.networkOrganizations ?? dash.organizations,
    );
    $('dash-boundary').textContent = dash.boundary ?? '';

    const series = dash.measurements?.series ?? [];
    const max = Math.max(
      1,
      ...series.map((item) => Math.max(item.measurements, item.alerts)),
    );
    const width = 700;
    const height = 230;
    const left = 34;
    const right = 12;
    const top = 18;
    const bottom = 34;
    const plotW = width - left - right;
    const plotH = height - top - bottom;
    const x = (index) =>
      left + (series.length <= 1 ? plotW / 2 : (index * plotW) / (series.length - 1));
    const y = (value) => top + plotH - (value / max) * plotH;
    const linePoints = (key) =>
      series
        .map((item, index) => `${x(index)},${y(Number(item[key] ?? 0))}`)
        .join(' ');
    const grid = [0, 0.25, 0.5, 0.75, 1]
      .map((ratio) => {
        const gy = top + plotH * ratio;
        const value = Math.round(max * (1 - ratio));
        return `<line x1="${left}" y1="${gy}" x2="${width - right}" y2="${gy}" class="dash-grid-line"/><text x="4" y="${gy + 4}" class="dash-axis">${value}</text>`;
      })
      .join('');
    const labels = series
      .map(
        (item, index) =>
          `<text x="${x(index)}" y="${height - 10}" text-anchor="middle" class="dash-axis">${escapeHtml(item.label)}</text>`,
      )
      .join('');
    const chartTotal = series.reduce(
      (sum, item) => sum + Number(item.measurements ?? 0),
      0,
    );
    const chartAlerts = series.reduce(
      (sum, item) => sum + Number(item.alerts ?? 0),
      0,
    );
    const chartStats = `<div class="dash-chart-stats">
      <span>7 日记录 <strong>${formatNumber(chartTotal)}</strong></span>
      <span>预警 <strong>${formatNumber(chartAlerts)}</strong></span>
      <span>日均 <strong>${formatNumber(Math.round((chartTotal / 7) * 10) / 10)}</strong></span>
    </div>`;
    $('dash-series').innerHTML = series.length
      ? `${chartStats}<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="近 7 日健康记录与预警趋势">
          <defs>
            <linearGradient id="dashArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.36"/>
              <stop offset="100%" stop-color="#22d3ee" stop-opacity="0"/>
            </linearGradient>
          </defs>
          ${grid}
          <polyline points="${linePoints('measurements')}" fill="none" stroke="#22d3ee" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
          <polyline points="${linePoints('alerts')}" fill="none" stroke="#fbbf24" stroke-width="2" stroke-dasharray="5 5"/>
          ${series.map((item, index) => `<circle cx="${x(index)}" cy="${y(Number(item.measurements ?? 0))}" r="4" fill="#061826" stroke="#22d3ee" stroke-width="2"><title>${escapeHtml(item.date)}：${item.measurements} 条记录</title></circle>`).join('')}
          ${labels}
        </svg>`
      : '<div class="dash-empty">暂无趋势数据</div>';

    const risk = dash.alerts?.bySeverity ?? [];
    const riskTotal = risk.reduce((sum, item) => sum + Number(item.count ?? 0), 0);
    const riskColors = { S0: '#f87171', S1: '#fbbf24', S2: '#38bdf8', S3: '#94a3b8' };
    const radius = 52;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;
    const segments = risk
      .map((item) => {
        const length = riskTotal
          ? (Number(item.count ?? 0) / riskTotal) * circumference
          : 0;
        const segment = `<circle class="dash-donut-segment" cx="70" cy="70" r="${radius}" stroke="${riskColors[item.severity] ?? '#64748b'}" stroke-dasharray="${length} ${circumference}" stroke-dashoffset="${-offset}"/>`;
        offset += length;
        return segment;
      })
      .join('');
    $('dash-risk').innerHTML = `<div class="dash-risk-wrap">
      <div class="dash-donut">
        <svg viewBox="0 0 140 140" role="img" aria-label="风险分层环形图">
          <circle cx="70" cy="70" r="${radius}" class="dash-donut-track"/>
          <g transform="rotate(-90 70 70)">${segments}</g>
        </svg>
        <div class="dash-donut-center"><strong>${formatNumber(riskTotal)}</strong><span>预警总数</span></div>
      </div>
      <div class="dash-risk-legend">
        ${risk
          .map(
            (item) => `<div class="dash-risk-row ${String(item.severity).toLowerCase()}">
              <i style="background:${riskColors[item.severity] ?? '#64748b'}"></i>
              <span>${escapeHtml(item.severity)}</span>
              <strong>${formatNumber(item.count)}</strong>
              <small>${
                item.count === 0
                  ? '平稳'
                  : riskTotal > 0
                    ? `${Math.round((Number(item.count) / riskTotal) * 100)}%`
                    : '—'
              }</small>
            </div>`,
          )
          .join('')}
      </div>
    </div>`;

    const alerts = dash.alerts?.recent ?? [];
    renderAlertStream(alerts);

    const funnel = dash.funnel ?? [];
    $('dash-funnel').innerHTML = funnel.length
      ? funnel
          .map((item, index) => {
            const width = Math.max(42, 100 - index * 17);
            const previous = index > 0 ? Number(funnel[index - 1]?.value ?? 0) : null;
            const conversion =
              previous === null
                ? '基线'
                : previous > 0
                  ? `转化 ${Math.round((Number(item.value) / previous) * 100)}%`
                  : '—';
            return `<div class="dash-funnel-step" style="width:${width}%">
              <span>${escapeHtml(item.label)}</span>
              <strong>${formatNumber(item.value)}</strong>
              <small>人 · ${conversion}</small>
            </div>`;
          })
          .join('')
      : '<div class="dash-empty">暂无闭环数据</div>';

    const monitored = Number(funnel[1]?.value ?? 0);
    const monitoredRate = rate(monitored, dash.patients);
    const alertBurden = rate(dash.alerts?.open, dash.patients);
    const suppressedMetrics = (metrics ?? []).filter(
      (metric) => metric.suppressed,
    ).length;
    $('dash-insight').innerHTML = `
      <div class="dash-insight-item">
        <span>监测覆盖率</span>
        <strong>${monitoredRate === null ? '—' : `${monitoredRate}%`}</strong>
        <small>${formatNumber(monitored)}/${formatNumber(dash.patients)} 例有监测</small>
      </div>
      <div class="dash-insight-item">
        <span>预警负荷率</span>
        <strong>${alertBurden === null ? '—' : `${alertBurden}%`}</strong>
        <small>${formatNumber(dash.alerts?.open)} 条待处理 / ${formatNumber(dash.patients)} 例</small>
      </div>
      <div class="dash-insight-item">
        <span>质量指标可计算</span>
        <strong>${(metrics ?? []).length - suppressedMetrics}/${(metrics ?? []).length}</strong>
        <small>${suppressedMetrics} 项样本不足（n&lt;10）</small>
      </div>
      <div class="dash-insight-item">
        <span>统计口径</span>
        <strong>去标识聚合</strong>
        <small>患者级数据不进入大屏</small>
      </div>`;

    const diseaseLabels = {
      HTN: '高血压',
      T2DM: '2 型糖尿病',
      CKD: '慢性肾脏病',
      dyslipidemia: '血脂异常',
      CHD: '冠心病',
      stroke: '脑卒中',
      copd: '慢性阻塞性肺疾病',
      hf: '心力衰竭',
      hypertension: '高血压',
      type_2_diabetes: '2 型糖尿病',
      dyslipidemia: '血脂异常',
      chronic_kidney_disease: '慢性肾脏病',
      coronary_heart_disease: '冠心病',
      heart_failure: '心力衰竭',
      atrial_fibrillation: '心房颤动',
      hyperuricemia: '高尿酸血症 / 痛风',
      osteoporosis: '骨质疏松症',
      fatty_liver: '脂肪性肝病',
      asthma: '支气管哮喘',
      thyroid_disease: '甲状腺疾病',
      cognitive_impairment: '认知障碍',
      depression: '抑郁障碍',
      rheumatoid_arthritis: '类风湿关节炎',
      obesity: '肥胖症',
      sleep_apnea: '睡眠呼吸暂停',
      peripheral_artery_disease: '外周动脉疾病',
    };
    const diseases = dash.diseases ?? [];
    const diseaseMax = Math.max(1, ...diseases.map((item) => item.count));
    $('dash-diseases').innerHTML = diseases.length
      ? diseases
          .slice(0, 7)
          .map(
            (item) => `<div class="dash-disease-row">
              <div><span>${escapeHtml(diseaseLabels[item.code] ?? item.code)}</span><strong>${formatNumber(item.count)}<em>${dash.patients ? Math.round((Number(item.count) / dash.patients) * 100) : 0}%</em></strong></div>
              <div class="dash-disease-bar"><i style="width:${Math.max(4, (item.count / diseaseMax) * 100)}%"></i></div>
            </div>`,
          )
          .join('')
      : '<div class="dash-empty">暂无病种数据</div>';

    const gaugeColors = ['#2dd4bf', '#38bdf8', '#94a3b8', '#fbbf24'];
    $('dash-quality').innerHTML = (metrics ?? [])
      .map((metric, index) => {
        const percent = metric.suppressed
          ? 0
          : Math.max(0, Math.min(100, Math.round((metric.value ?? 0) * 1000) / 10));
        const value = metric.suppressed ? '样本不足' : `${percent}%`;
        const interval = metric.suppressed
          ? null
          : wilsonInterval(metric.numerator, metric.denominator);
        const note = metric.suppressed
          ? `n=${metric.denominator ?? 0}`
          : `${metric.numerator}/${metric.denominator}`;
        const ci = metric.suppressed
          ? '样本不足 · n<10'
          : interval
            ? `95%CI ${interval[0].toFixed(1)}–${interval[1].toFixed(1)}%`
            : '';
        return `<div class="dash-quality-item${metric.suppressed ? ' is-suppressed' : ''}">
          <div class="dash-gauge" style="--p:${percent * 3.6}deg;--g:${gaugeColors[index % gaugeColors.length]}">
            <div><strong>${value}</strong><small>${note}</small></div>
          </div>
          <span>${escapeHtml(metric.label)}</span>
          <small class="dash-ci">${ci}</small>
        </div>`;
      })
      .join('');
  }

  function startDashboardClock() {
    const tick = () => {
      const el = $('dash-clock');
      if (el) el.textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    };
    tick();
    window.setInterval(tick, 1000);
  }

  async function loadOverview() {
    const now = new Date();
    if (!$('overview-to').value) $('overview-to').value = ymd(now);
    if (!$('overview-from').value) {
      $('overview-from').value = ymd(new Date(now.getTime() - 29 * 86400000));
    }
    // Rebuild the institution filter from the signed-in account's directory
    // scope every time. Keeping the <select> from an earlier sys_admin session
    // was what exposed out-of-scope institutions to an org administrator.
    const directory = await api('/admin/maintenance/directory');
    const medicalTypes = new Set([
      'hospital',
      'primary_care',
      'site',
      'clinic',
    ]);
    const orgSelect = $('overview-org');
    const previousOrg = orgSelect.value;
    orgSelect.innerHTML = '<option value="">全部机构</option>';
    for (const org of directory.organizations ?? []) {
      if (!medicalTypes.has(org.type)) continue;
      const option = document.createElement('option');
      option.value = org.id;
      option.textContent = org.name;
      orgSelect.appendChild(option);
    }
    if (
      previousOrg &&
      [...orgSelect.options].some((option) => option.value === previousOrg)
    ) {
      orgSelect.value = previousOrg;
    }
    const params = new URLSearchParams({
      from: $('overview-from').value,
      to: $('overview-to').value,
    });
    if ($('overview-org').value) params.set('orgId', $('overview-org').value);
    if ($('overview-disease').value) {
      params.set('disease', $('overview-disease').value);
    }
    const orgText = $('overview-org').selectedOptions?.[0]?.textContent ?? '全部机构';
    const diseaseText =
      $('overview-disease').selectedOptions?.[0]?.textContent ?? '全部病种';
    const summary = $('overview-filter-summary');
    if (summary) {
      summary.textContent =
        `统计范围：${$('overview-from').value} 至 ${$('overview-to').value}` +
        ` · ${orgText} · ${diseaseText}；以下指标均按当前机构范围统计。`;
    }
    const scopeQuery = $('overview-org').value
      ? `?orgId=${encodeURIComponent($('overview-org').value)}`
      : '';
    try {
      const [data, dash, retest, referrals] = await Promise.all([
        api(`/admin/analytics/overview?${params.toString()}`),
        api(`/admin/analytics/dashboard?${params.toString()}`),
        api(`/admin/analytics/waist-retest${scopeQuery}`),
        api(`/admin/analytics/referrals${scopeQuery}`),
      ]);
      $('dash-waist-retest').textContent =
        retest.summary.completionRate === null
          ? '—'
          : `${retest.summary.completionRate}%`;
      $('dash-waist-retest-sub').textContent =
        `${retest.summary.completed}/${retest.summary.total} 已完成 · ${retest.summary.open} 待办`;
      $('dash-referral-rate').textContent =
        referrals.summary.completionRate === null
          ? '—'
          : `${referrals.summary.completionRate}%`;
      $('dash-referral-sub').textContent =
        `上转 ${referrals.summary.up} · 下转 ${referrals.summary.down} · 爽约 ${referrals.summary.noShow}`;
      $('dash-login-fail').textContent = dash.security?.logins
        ? formatNumber(dash.security.logins.failed7d)
        : '—';
      $('dash-login-fail-sub').textContent = dash.security?.logins
        ? `成功 ${formatNumber(dash.security.logins.success7d)} · 限流 ${formatNumber(dash.security.logins.blocked7d)}`
        : '安全审计';
      renderWaistQuality(retest);
      lastDashboard = dash;
      lastMetrics = data.metrics;
      if (dashboardDemo) {
        renderDashboard(buildDemoDashboard(), demoMetrics());
      } else {
        renderDashboard(dash, data.metrics);
      }
      if (document.body.classList.contains('dashboard-fullscreen')) {
        window.requestAnimationFrame(fitDashboardToViewport);
      }
    } catch (error) {
      showMessage('error', `系统平台加载失败：${error.message}`);
    }
  }

  function renderWaistQuality(data) {
    const target = $('waist-quality-body');
    if (!target) return;
    const trend = data.trend ?? [];
    const orgs = (data.byOrganization ?? [])
      .filter((item) => item.total > 0)
      .sort((a, b) => b.total - a.total)
      .slice(0, 10);
    const maxTotal = Math.max(1, ...trend.map((item) => item.total));
    target.innerHTML = `
      <div class="dash-quality" style="grid-template-columns: repeat(4, 1fr); margin-bottom: 10px;">
        <div class="dash-quality-item"><strong>${data.summary.total}</strong><span>复测任务</span></div>
        <div class="dash-quality-item"><strong>${data.summary.completed}</strong><span>已完成</span></div>
        <div class="dash-quality-item"><strong>${data.summary.open}</strong><span>待办</span></div>
        <div class="dash-quality-item"><strong>${data.summary.completionRate === null ? '—' : `${data.summary.completionRate}%`}</strong><span>完成率</span></div>
      </div>
      <div class="row-actions" style="align-items: flex-end; min-height: 74px; gap: 8px;">
        ${trend
          .map(
            (item) => `<div style="flex:1; text-align:center;">
              <div title="${item.week} · ${item.completed}/${item.total}" style="height:${Math.max(4, Math.round((item.total / maxTotal) * 48))}px; background:${item.completionRate !== null && item.completionRate >= 80 ? '#22d3ee' : '#fbbf24'}; opacity:${item.total ? 1 : 0.15}; border-radius:2px 2px 0 0;"></div>
              <div class="dash-muted" style="font-size:8px; margin-top:3px;">${item.week.slice(5)}</div>
              <div class="dash-muted" style="font-size:8px;">${item.completionRate === null ? '—' : `${item.completionRate}%`}</div>
            </div>`,
          )
          .join('')}
      </div>
      ${orgs.length
        ? `<table style="width:100%; margin-top:8px; font-size:10px; color:#cbd5e1;"><thead><tr><th style="text-align:left;">机构</th><th>任务</th><th>完成</th><th>完成率</th></tr></thead><tbody>${orgs
            .map(
              (item) => `<tr><td>${escapeHtml(item.organizationName)}</td><td style="text-align:center;">${item.total}</td><td style="text-align:center;">${item.completed}</td><td style="text-align:center;">${item.completionRate === null ? '—' : `${item.completionRate}%`}</td></tr>`,
            )
            .join('')}</tbody></table>`
        : '<p class="dash-empty">当前范围内没有腰围复测任务。</p>'}`;
  }

  async function exportOverview() {
    if (dashboardDemo) {
      showMessage('error', '演示模式不导出数据，请先返回实时数据。');
      return;
    }
    const reason = prompt('请输入导出理由（至少 5 个字，将写入审计）：', '');
    if (!reason || reason.trim().length < 5) {
      alert('导出理由至少 5 个字');
      return;
    }
    const params = new URLSearchParams({
      from: $('overview-from').value,
      to: $('overview-to').value,
      reason: reason.trim(),
    });
    if ($('overview-org').value) params.set('orgId', $('overview-org').value);
    if ($('overview-disease').value) {
      params.set('disease', $('overview-disease').value);
    }
    try {
      const response = await fetch(
        `/v1/admin/analytics/overview.csv?${params.toString()}`,
        { headers: { authorization: `Bearer ${session.token}` } },
      );
      if (response.status === 401) {
        logout();
        return;
      }
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.message || `导出失败（${response.status}）`);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `chronic-overview-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      alert(error.message);
    }
  }

  async function loadAudit(page = 1) {
    try {
      auditPage = Math.max(page, 1);
      const result = await api(
        `/admin/audit-logs/page?${auditQuery(auditPage).toString()}`,
      );
      audit = result.items ?? [];
      auditTotal = result.total ?? audit.length;
      renderAudit();
      const pages = Math.max(1, Math.ceil(auditTotal / auditPageSize));
      $('audit-summary').textContent =
        `共 ${auditTotal} 条 · 第 ${auditPage}/${pages} 页`;
      $('audit-prev').disabled = auditPage <= 1;
      $('audit-next').disabled = auditPage >= pages;
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function setAuditExpanded(expanded) {
    const table = $('audit-table');
    const button = $('audit-toggle');
    if (!table || !button) return;
    const count = table.querySelectorAll('tbody tr').length;
    table.hidden = !expanded;
    button.hidden = count === 0;
    button.setAttribute('aria-expanded', String(expanded));
    button.textContent = expanded
      ? '收起记录'
      : `展开本页记录（${count} 条）`;
  }

  function renderAudit() {
    const container = $('audit-table');
    if (!audit.length) {
      container.innerHTML = '<div class="empty">暂无审计记录。</div>';
      container.hidden = false;
      const toggle = $('audit-toggle');
      if (toggle) toggle.hidden = true;
      return;
    }
    container.innerHTML = `
      <table>
        <thead><tr><th>时间</th><th>动作</th><th>资源类型</th><th>操作者</th><th>结果</th></tr></thead>
        <tbody>
          ${audit
            .map(
              (item) => `
              <tr>
                <td>${formatDate(item.occurredAt)}</td>
                <td>${escapeHtml(item.action)}</td>
                <td>${escapeHtml(item.resourceType)}</td>
                <td>${escapeHtml(item.actorId)}</td>
                <td>${escapeHtml(item.result)}</td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table>`;
  }

  async function loadBreakGlassAudit() {
    const params = new URLSearchParams();
    if ($('breakglass-risk').value) params.set('risk', $('breakglass-risk').value);
    if ($('breakglass-status').value) params.set('status', $('breakglass-status').value);
    if ($('breakglass-q').value.trim()) params.set('q', $('breakglass-q').value.trim());
    try {
      const data = await api(`/admin/break-glass?${params.toString()}`);
      const riskLabels = { high: '高风险', medium: '关注', low: '一般' };
      const statusLabels = {
        active: '生效中',
        expired: '已过期',
        revoked: '已撤销',
      };
      const badgeClass = (risk) =>
        risk === 'high' ? 'badge danger' : risk === 'medium' ? 'badge warning' : 'badge';
      $('breakglass-summary').innerHTML = `
        <p class="muted small">生成时间 ${formatDate(data.generatedAt)} · ${escapeHtml(data.boundary)}</p>
        <div class="row-actions">
          <span class="badge">总数 ${data.summary.total}</span>
          <span class="badge success">生效中 ${data.summary.active}</span>
          <span class="badge warning">24h ${data.summary.last24h}</span>
          <span class="badge danger">高风险 ${data.summary.highRisk}</span>
          <span class="badge">非工作时间 ${data.summary.offHours}</span>
          <span class="badge">跨机构 ${data.summary.crossOrg}</span>
        </div>`;
      $('breakglass-escalate').hidden = session?.user?.role !== 'sys_admin';
      await loadBreakGlassIncidents();
      $('breakglass-table').innerHTML = data.items.length
        ? `<table><thead><tr><th>时间</th><th>患者</th><th>医护</th><th>原因</th><th>状态</th><th>风险/标记</th><th>到期</th></tr></thead><tbody>${data.items
            .map(
              (item) => `<tr><td>${formatDate(item.createdAt)}</td><td>${escapeHtml(item.patientName ?? item.patientId)}</td><td>${escapeHtml(item.clinicianName ?? item.userId)}</td><td class="truncate" title="${escapeHtml(item.reason)}">${escapeHtml(item.reason)}</td><td>${escapeHtml(statusLabels[item.status] ?? item.status)}</td><td><span class="${badgeClass(item.risk)}">${escapeHtml(riskLabels[item.risk] ?? item.risk)}</span>${item.flags.length ? `<div class="patient-id">${escapeHtml(item.flags.join('、'))}</div>` : ''}</td><td>${formatDate(item.expiresAt)}</td></tr>`,
            )
            .join('')}</tbody></table>`
        : '<div class="empty">当前范围内没有紧急调阅记录。</div>';
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function loadBreakGlassIncidents() {
    try {
      const data = await api('/admin/break-glass/incidents');
      const statusLabels = {
        open: '待处置',
        acknowledged: '已确认',
        resolved: '已解决',
      };
      $('breakglass-incidents').innerHTML = data.items.length
        ? `<table><thead><tr><th>时间</th><th>患者</th><th>医护</th><th>风险</th><th>标记</th><th>状态</th><th>处置</th></tr></thead><tbody>${data.items
            .map(
              (item) => `<tr><td>${formatDate(item.createdAt)}</td><td>${escapeHtml(item.patientName ?? item.patientId)}</td><td>${escapeHtml(item.clinicianName ?? item.userId)}</td><td><span class="badge ${item.riskLevel === 'high' ? 'danger' : 'warning'}">${item.riskLevel === 'high' ? '高风险' : '关注'}</span></td><td>${escapeHtml((item.flags ?? []).join('、') || '—')}${item.overdue ? '<div class="patient-id">超时未处置</div>' : ''}${item.escalatedAt ? '<div class="patient-id">已自动升级</div>' : ''}</td><td>${escapeHtml(statusLabels[item.status] ?? item.status)}</td><td class="row-actions">${item.status === 'open' ? `<button class="button secondary small-button incident-ack" data-id="${escapeHtml(item.id)}" type="button">确认</button>` : ''}${item.status !== 'resolved' ? `<button class="button primary small-button incident-resolve" data-id="${escapeHtml(item.id)}" type="button">解决</button>` : `<span class="muted tiny">${escapeHtml(item.resolutionNote ?? '')}</span>`}</td></tr>`,
            )
            .join('')}</tbody></table>`
        : '<div class="empty">当前没有需要处置的安全事件。</div>';
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function acknowledgeIncident(id) {
    try {
      await api(`/admin/break-glass/incidents/${id}/acknowledge`, {
        method: 'POST',
      });
      showMessage('success', '安全事件已确认。');
      await loadBreakGlassAudit();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function resolveIncident(id) {
    const note = window.prompt('请输入处置结论（至少 5 个字）', '');
    if (!note?.trim()) return;
    try {
      await api(`/admin/break-glass/incidents/${id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ note: note.trim() }),
      });
      showMessage('success', '安全事件已解决。');
      await loadBreakGlassAudit();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function exportAudit() {
    try {
      const all = [];
      let page = 1;
      let total = 0;
      do {
        const result = await api(
          `/admin/audit-logs/page?${auditQuery(page, 200).toString()}`,
        );
        total = result.total ?? 0;
        all.push(...(result.items ?? []));
        page += 1;
        if (all.length >= 5000) break;
      } while (all.length < total);

      const header = ['时间', '动作', '资源类型', '操作者', '结果'];
      const rows = all.map((item) => [
        formatDate(item.occurredAt),
        item.action,
        item.resourceType,
        item.actorId,
        item.result,
      ]);
      const csv = [header, ...rows]
        .map((row) =>
          row
            .map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`)
            .join(','),
        )
        .join('\r\n');
      const blob = new Blob([`\uFEFF${csv}`], {
        type: 'text/csv;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `audit-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function loadSecurityReminder() {
    try {
      if (sessionStorage.getItem('cc.admin.securityReminderDismissed') === '1') {
        return;
      }
      const profile = await api('/account/profile');
      const missing = Array.isArray(profile.profileMissing)
        ? profile.profileMissing
        : [];
      const required = Boolean(profile.mfaRequired);
      if (!required && missing.length === 0) {
        $('security-reminder').hidden = true;
        return;
      }
      if (profile.mfaEnabled && missing.length === 0) {
        $('security-reminder').hidden = true;
        return;
      }
      const deadline = profile.mfaDeadline
        ? profile.mfaDeadline
        : '安全升级截止日';
      let text;
      if (profile.mfaEnabled) {
        text = `MFA 已启用。请在 ${deadline} 前补充：${missing.join('、')}。`;
      } else if (required && profile.mfaGraceExpired) {
        text =
          '超级管理员 MFA 认证已超过首次登录后的 30 天期限，请立即在账号安全完成绑定。';
      } else if (required && profile.mfaDeadline) {
        text = `超级管理员必须在 ${deadline} 前完成 MFA 认证。`;
      } else if (required) {
        text = '管理员已要求启用 MFA，请在账号安全完成绑定。';
      } else {
        text = `请补充管理员资料：${missing.join('、')}。`;
      }
      if (missing.length && !text.includes(missing.join('、'))) {
        text += ` 待补充：${missing.join('、')}。`;
      }
      $('security-reminder-text').textContent = text;
      $('security-reminder').hidden = false;
    } catch {
      $('security-reminder').hidden = true;
    }
  }

  async function saveAccountEmail() {
    const email = $('account-email').value.trim();
    const password = $('account-email-password').value;
    if (!email) {
      showMessage('error', '请输入联系邮箱');
      return;
    }
    if (!password) {
      showMessage('error', '请输入当前密码后再保存邮箱');
      return;
    }
    try {
      await api('/account/email', {
        method: 'POST',
        body: JSON.stringify({ email, currentPassword: password }),
      });
      $('account-email-password').value = '';
      showMessage('success', '联系邮箱已保存。');
      await loadAccountProfile();
      await loadSecurityReminder();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function changeAccountPhone() {
    const phone = $('account-phone-new').value.trim();
    const password = $('account-phone-password').value;
    const code = $('account-phone-code').value.trim();
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      showMessage('error', '请输入有效的 11 位手机号');
      return;
    }
    if (!password) {
      showMessage('error', '请输入当前密码');
      return;
    }
    if ($('account-phone-code').required && !code) {
      showMessage('error', '请输入当前 MFA 动态码或恢复码');
      return;
    }
    try {
      const result = await api('/account/phone', {
        method: 'POST',
        body: JSON.stringify({
          phone,
          currentPassword: password,
          code: code || undefined,
        }),
      });
      if (result.accessToken && result.user) {
        saveSession({ token: result.accessToken, user: result.user });
      }
      $('account-phone-new').value = '';
      $('account-phone-password').value = '';
      $('account-phone-code').value = '';
      showMessage('success', '手机号已修改，MFA 保持不变。');
      await loadAccountProfile();
      await loadSecurityReminder();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function loadAccountProfile() {
    try {
      const profile = await api('/account/profile');
      const organization = profile.organization;
      const partner = profile.partnerOrganization;
      const rows = [
        ['姓名', profile.name],
        ['角色', roleLabel(profile.role)],
        ['手机号', profile.phone],
        ['邮箱', profile.email || '未填写'],
        ['MFA 状态', profile.mfaEnabled ? '已启用' : '待配置（提醒阶段）'],
        ['安全资料期限', profile.mfaDeadline || '—'],
        ['待补充资料', (profile.profileMissing ?? []).join('、') || '无'],
        ['所属机构', organization?.name ?? (partner?.name ?? '未绑定')],
        ['机构类型', organization
          ? organizationTypeLabel(organization.type)
          : partner
            ? '合作方机构'
            : '—'],
        ['机构等级', organization
          ? organizationLevelLabel(organization.level ?? organization.adminLevel) || '—'
          : '—'],
        ['机构地址', organization?.address ?? '—'],
        ['机构电话', organization?.phone ?? '—'],
        ['最近登录', profile.lastLoginAt ? formatDate(profile.lastLoginAt) : '—'],
        ['近 30 天登录', `${profile.recentLoginCount ?? 0} 次`],
      ];
      $('account-profile-summary').innerHTML = `
        <div class="account-profile-head">
          <div>
            <span class="dash-eyebrow">账号信息</span>
            <h3>当前登录账号</h3>
          </div>
          <span class="badge">${escapeHtml(roleLabel(profile.role))}</span>
        </div>
        <dl>${rows
          .map(
            ([label, value]) =>
              `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(String(value ?? '—'))}</dd></div>`,
          )
          .join('')}</dl>`;
      $('account-profile-summary').hidden = false;
      $('account-email').value = profile.email ?? '';
      $('account-phone-current').textContent = profile.phone ?? '—';
      $('account-phone-code').required = Boolean(profile.mfaEnabled);
      renderMfaStatus(profile);
    } catch {
      $('account-profile-summary').hidden = true;
    }
  }

  function renderMfaStatus(profile) {
    const enabled = Boolean(profile.mfaEnabled);
    const status = $('mfa-status');
    status.textContent = enabled ? '已启用' : '未启用';
    status.classList.toggle('warn', !enabled);
    $('mfa-start-button').hidden = enabled;
    $('mfa-setup-box').hidden = true;
    $('mfa-enabled-box').hidden = !enabled;
    if (enabled) {
      $('mfa-recovery-remaining').textContent = String(
        profile.mfaRecoveryCodesRemaining ?? 0,
      );
      $('mfa-description').textContent =
        'MFA 已启用。登录时需要输入认证器动态码；请妥善保存恢复码。';
    } else {
      $('mfa-description').textContent =
        '建议启用 MFA。绑定后登录需要输入认证器中的 6 位动态码，不需要短信。';
    }
  }

  async function startMfaSetup() {
    const password = $('account-current').value;
    if (!password) {
      showMessage('error', '请先在“当前密码”中输入登录密码');
      return;
    }
    try {
      const data = await api('/account/mfa/setup', {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      $('mfa-setup-box').hidden = false;
      $('mfa-enabled-box').hidden = true;
      $('mfa-start-button').hidden = true;
      $('mfa-secret').textContent = data.secret;
      $('mfa-enable-code').value = '';
      if (typeof qrcode !== 'function') {
        $('mfa-qr').innerHTML =
          '<p class="muted small">二维码组件未加载，请使用下方密钥手动添加。</p>';
      } else {
        const qr = qrcode(0, 'M');
        qr.addData(data.otpauthUri);
        qr.make();
        $('mfa-qr').innerHTML = qr.createSvgTag(5, 2);
      }
      $('mfa-enable-code').focus();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function enableMfa() {
    const code = $('mfa-enable-code').value.trim();
    if (!/^\d{6}$/.test(code)) {
      showMessage('error', '请输入认证器中的 6 位动态码');
      return;
    }
    try {
      const data = await api('/account/mfa/enable', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      $('mfa-setup-box').hidden = true;
      $('mfa-recovery-codes').textContent = (data.recoveryCodes ?? []).join('\n');
      $('mfa-recovery-box').hidden = false;
      if (mfaSetupMode) $('mfa-gate-continue').hidden = false;
      showMessage('success', 'MFA 已启用，请立即保存恢复码。');
      await loadAccountProfile();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function continueAfterMfaSetup() {
    if (!mfaSetupMode) return;
    mfaSetupMode = false;
    $('mfa-gate-continue').hidden = true;
    $('security-reminder').hidden = true;
    await enterApp();
  }

  async function disableMfa() {
    if (!window.confirm('确定关闭 MFA？关闭后登录将只使用密码。')) return;
    const password = $('mfa-current-password').value;
    const code = $('mfa-current-code').value.trim();
    if (!password || !code) {
      showMessage('error', '请输入当前密码和动态码/恢复码');
      return;
    }
    try {
      await api('/account/mfa/disable', {
        method: 'POST',
        body: JSON.stringify({ password, code }),
      });
      $('mfa-recovery-box').hidden = true;
      showMessage('success', 'MFA 已关闭。');
      await loadAccountProfile();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  async function regenerateRecoveryCodes() {
    if (!window.confirm('重新生成会作废旧恢复码，确定继续？')) return;
    const password = $('mfa-current-password').value;
    const code = $('mfa-current-code').value.trim();
    if (!password || !code) {
      showMessage('error', '请输入当前密码和动态码/恢复码');
      return;
    }
    try {
      const data = await api('/account/mfa/recovery-codes', {
        method: 'POST',
        body: JSON.stringify({ password, code }),
      });
      $('mfa-recovery-codes').textContent = (data.recoveryCodes ?? []).join('\n');
      $('mfa-recovery-box').hidden = false;
      showMessage('success', '恢复码已重新生成，请立即保存。');
      await loadAccountProfile();
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  let familyStatus = 'pending';

  async function loadFamilyRequests() {
    const container = $('family-requests');
    if (!container) return;
    document.querySelectorAll('[data-family-status]').forEach((button) => {
      const active = button.dataset.familyStatus === familyStatus;
      button.classList.toggle('primary', active);
      button.classList.toggle('secondary', !active);
    });
    container.innerHTML = '<p class="muted small">加载中…</p>';
    try {
      const rows = await api(`/admin/family-applications?status=${familyStatus}`);
      if (!rows.length) {
        container.innerHTML = `<div class="empty">${familyStatus === 'pending' ? '暂无待审核的家庭健康管理申请。' : '暂无相关申请记录。'}</div>`;
        return;
      }
      container.innerHTML = rows
        .map((item) => {
          const statusLabel = item.status === 'approved' ? '已通过' : item.status === 'rejected' ? '已拒绝' : '待审核';
          const statusClass = item.status === 'approved' ? 'badge badge-success' : item.status === 'rejected' ? 'badge badge-danger' : 'badge badge-warning';
          const actions = item.status === 'pending'
            ? `<div class="row-actions">
                <button class="button primary small" data-family-approve="${item.id}">同意</button>
                <button class="button secondary small" data-family-reject="${item.id}">拒绝</button>
              </div>`
            : `<p class="muted small">审核时间：${formatDate(item.reviewedAt)}${item.rejectReason ? ` · 原因：${escapeHtml(item.rejectReason)}` : ''}</p>`;
          return `<div class="card" style="padding:12px">
            <div class="row-between">
              <strong>${escapeHtml(item.patientName || item.patientId)}</strong>
              <span class="${statusClass}">${statusLabel}</span>
            </div>
            <p class="muted small">申请时间：${formatDate(item.createdAt)}</p>
            <p class="small">申请开通家庭健康管理，审核通过后可添加家庭成员并共享健康信息。</p>
            ${actions}
          </div>`;
        })
        .join('');
      container.querySelectorAll('[data-family-approve]').forEach((button) => {
        button.addEventListener('click', () => reviewFamily(button.dataset.familyApprove, true));
      });
      container.querySelectorAll('[data-family-reject]').forEach((button) => {
        button.addEventListener('click', () => reviewFamily(button.dataset.familyReject, false));
      });
    } catch (error) {
      container.innerHTML = `<div class="alert error">${escapeHtml(error.message)}</div>`;
    }
  }

  async function reviewFamily(id, approve) {
    let reason = '';
    if (!approve) {
      reason = window.prompt('请填写拒绝原因', '') ?? '';
      if (!reason.trim()) return;
    }
    if (!window.confirm(approve ? '确认同意该家庭健康管理申请？' : '确认拒绝该申请？')) return;
    try {
      await api(`/admin/family-applications/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ approve, reason }),
      });
      await loadFamilyRequests();
      showMessage('success', approve ? '已同意家庭健康管理申请，患者端已开通。' : '已拒绝该家庭健康管理申请。');
    } catch (error) {
      showMessage('error', error.message);
    }
  }

  function switchTab(tab) {
    if (!canAdminTab(tab)) tab = 'overview';
    currentTab = tab;
    $('tab-overview').classList.toggle('active', tab === 'overview');
    $('tab-maintenance').classList.toggle('active', tab === 'maintenance');
    $('tab-audit').classList.toggle('active', tab === 'audit');
    $('tab-breakglass').classList.toggle('active', tab === 'breakglass');
    $('tab-config').classList.toggle('active', tab === 'config');
    $('tab-directory').classList.toggle('active', tab === 'directory');
    $('tab-staff').classList.toggle('active', tab === 'staff');
    $('tab-invites').classList.toggle('active', tab === 'invites');
    $('tab-family').classList.toggle('active', tab === 'family');
    $('tab-logins').classList.toggle('active', tab === 'logins');
    $('tab-account').classList.toggle('active', tab === 'account');
    $('tab-partner').classList.toggle('active', tab === 'partner');
    $('tab-service-packages').classList.toggle('active', tab === 'service-packages');
    $('overview-panel').hidden = tab !== 'overview';
    $('maintenance-panel').hidden = tab !== 'maintenance';
    $('audit-panel').hidden = tab !== 'audit';
    $('breakglass-panel').hidden = tab !== 'breakglass';
    $('config-panel').hidden = tab !== 'config';
    $('directory-panel').hidden = tab !== 'directory';
    $('staff-panel').hidden = tab !== 'staff';
    $('invites-panel').hidden = tab !== 'invites';
    $('family-panel').hidden = tab !== 'family';
    $('logins-panel').hidden = tab !== 'logins';
    $('account-panel').hidden = tab !== 'account';
    $('partner-panel').hidden = tab !== 'partner';
    $('service-packages-panel').hidden = tab !== 'service-packages';
    if (tab === 'maintenance') void loadBackupStatus();
    if (tab === 'overview') void loadOverview();
    if (tab === 'audit') {
      void loadAudit();
      void loadExportApprovals();
    }
    if (tab === 'breakglass') void loadBreakGlassAudit();
    if (tab === 'config') void loadConfiguration();
    if (tab === 'directory') void loadDirectory();
    if (tab === 'staff') void loadStaff();
    if (tab === 'invites') void loadInvites();
    if (tab === 'family') void loadFamilyRequests();
    if (tab === 'logins') void loadLoginAudit();
    if (tab === 'account') {
      void loadAccountProfile();
      }
    if (tab === 'partner') void loadPartners();
    if (tab === 'service-packages') void loadServicePackages();
  }

  // Events
  $('login-form').addEventListener('submit', login);
  $('mfa-login-form').addEventListener('submit', verifyMfaLogin);
  $('mfa-login-cancel').addEventListener('click', cancelMfaLogin);
  $('mfa-start-button').addEventListener('click', startMfaSetup);
  $('mfa-enable-button').addEventListener('click', enableMfa);
  $('mfa-disable-button').addEventListener('click', disableMfa);
  $('mfa-gate-continue').addEventListener('click', continueAfterMfaSetup);
  $('mfa-regenerate-button').addEventListener('click', regenerateRecoveryCodes);
  $('account-email-save').addEventListener('click', saveAccountEmail);
  $('account-phone-save').addEventListener('click', changeAccountPhone);
  $('security-reminder-action').addEventListener('click', () => {
    switchTab('account');
  });
  $('security-reminder-dismiss').addEventListener('click', () => {
    sessionStorage.setItem('cc.admin.securityReminderDismissed', '1');
    $('security-reminder').hidden = true;
  });
  $('setup-form').addEventListener('submit', setupAdmin);
  $('setup-toggle').addEventListener('click', () => {
    $('login-form').hidden = true;
    $('setup-form').hidden = false;
    $('login-error').hidden = true;
  });
  $('setup-cancel').addEventListener('click', () => {
    $('setup-form').hidden = true;
    $('login-form').hidden = false;
  });
  $('account-save').addEventListener('click', changeAdminPassword);
  $('account-logout-all').addEventListener('click', logoutAllAdminSessions);
  $('logout').addEventListener('click', logout);
  $('mode').addEventListener('change', () => {
    $('days').disabled = $('mode').value === 'test';
    void loadPreview();
  });
  $('preview').addEventListener('click', loadPreview);
  $('backup-refresh').addEventListener('click', loadBackupStatus);
  $('confirm').addEventListener('change', updateApply);
  $('apply').addEventListener('click', applyArchive);
  $('restore-selected').addEventListener('click', restoreSelected);
  $('tab-overview').addEventListener('click', () => switchTab('overview'));
  $('overview-refresh').addEventListener('click', loadOverview);
  $('overview-export').addEventListener('click', exportOverview);
  $('dash-demo-toggle').addEventListener('click', () => {
    applyDemoMode(!dashboardDemo);
  });
  let dashboardFitTimer = null;
  function resetDashboardFit() {
    const dashboard = document.querySelector('.dashboard');
    if (!dashboard) return;
    dashboard.style.transform = '';
    dashboard.style.width = '';
    dashboard.style.left = '';
    dashboard.style.top = '';
    dashboard.style.transformOrigin = '';
  }

  function fitDashboardToViewport() {
    if (!document.body.classList.contains('dashboard-fullscreen')) {
      resetDashboardFit();
      return;
    }
    const dashboard = document.querySelector('.dashboard');
    if (!dashboard) return;
    window.clearTimeout(dashboardFitTimer);
    dashboardFitTimer = window.setTimeout(() => {
      dashboard.style.transform = 'none';
      dashboard.style.width = '1560px';
      // Force a layout read before measuring.
      void dashboard.offsetWidth;
      const rect = dashboard.getBoundingClientRect();
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      const scale = Math.min(
        window.innerWidth / width,
        window.innerHeight / height,
        1.25,
      );
      dashboard.style.left = '50%';
      dashboard.style.top = '0';
      dashboard.style.transformOrigin = 'top center';
      dashboard.style.transform = `translateX(-50%) scale(${scale})`;
    }, 30);
  }

  function setDashboardFullscreen(active) {
    document.body.classList.toggle('dashboard-fullscreen', active);
    const toggle = $('dash-fullscreen');
    if (toggle) toggle.textContent = active ? '退出全屏' : '全屏展示';
    if (active) {
      window.requestAnimationFrame(fitDashboardToViewport);
    } else {
      resetDashboardFit();
    }
  }

  $('dash-fullscreen').addEventListener('click', async () => {
    const next = !document.fullscreenElement;
    try {
      if (next) await document.documentElement.requestFullscreen?.();
      else await document.exitFullscreen?.();
    } catch {
      // Some embedded browsers block the Fullscreen API; the CSS fallback still applies.
    }
    setDashboardFullscreen(next);
  });

  document.addEventListener('fullscreenchange', () => {
    setDashboardFullscreen(Boolean(document.fullscreenElement));
  });
  $('overview-apply').addEventListener('click', loadOverview);
  $('tab-maintenance').addEventListener('click', () => switchTab('maintenance'));
  $('tab-audit').addEventListener('click', () => switchTab('audit'));
  $('export-approval-refresh')?.addEventListener('click', loadExportApprovals);
  $('export-approval-list')?.addEventListener('click', (event) => {
    const approve = event.target.closest('[data-export-approve]');
    if (approve) {
      void reviewExportApproval(approve.dataset.exportApprove, 'approve');
      return;
    }
    const reject = event.target.closest('[data-export-reject]');
    if (reject) {
      void reviewExportApproval(reject.dataset.exportReject, 'reject');
    }
  });
  $('tab-breakglass').addEventListener('click', () => switchTab('breakglass'));
  $('breakglass-refresh').addEventListener('click', loadBreakGlassAudit);
  $('breakglass-escalate').addEventListener('click', async () => {
    try {
      const result = await api('/admin/break-glass/incidents/escalate-overdue', {
        method: 'POST',
      });
      showMessage(
        'success',
        `已升级 ${result.escalated} 条超时事件，外部告警 ${result.webhookDelivered} 条。`,
      );
      await loadBreakGlassAudit();
    } catch (error) {
      showMessage('error', error.message);
    }
  });
  $('breakglass-filter').addEventListener('click', loadBreakGlassAudit);
  $('breakglass-incidents').addEventListener('click', (event) => {
    const ack = event.target.closest('.incident-ack');
    if (ack) {
      void acknowledgeIncident(ack.dataset.id);
      return;
    }
    const resolve = event.target.closest('.incident-resolve');
    if (resolve) void resolveIncident(resolve.dataset.id);
  });
  $('tab-config').addEventListener('click', () => switchTab('config'));
  $('tab-directory').addEventListener('click', () => switchTab('directory'));
  $('tab-staff').addEventListener('click', () => switchTab('staff'));
  $('tab-invites').addEventListener('click', () => switchTab('invites'));
  $('tab-family').addEventListener('click', () => switchTab('family'));
  $('family-refresh').addEventListener('click', loadFamilyRequests);
  document.querySelectorAll('[data-family-status]').forEach((button) => {
    button.addEventListener('click', () => {
      familyStatus = button.dataset.familyStatus;
      void loadFamilyRequests();
    });
  });
  $('tab-logins').addEventListener('click', () => switchTab('logins'));
  $('tab-account').addEventListener('click', () => switchTab('account'));
  $('notification-toggle').addEventListener('click', () => {
    setNotificationOpen($('notification-panel').hidden);
  });
  $('notification-read-all').addEventListener('click', markAllNotifications);
  document.addEventListener('click', (event) => {
    const panel = $('notification-panel');
    if (!panel || panel.hidden) return;
    if (event.target.closest('#notification-panel, .notification-wrap')) return;
    setNotificationOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setNotificationOpen(false);
  });
  $('login-refresh').addEventListener('click', loadLoginAudit);
  $('login-audit-toggle').addEventListener('click', () => {
    setLoginAuditExpanded($('login-table').hidden);
  });
  $('audit-toggle').addEventListener('click', () => {
    setAuditExpanded($('audit-table').hidden);
  });
  $('login-export').addEventListener('click', exportLoginCsv);
  $('staff-create').addEventListener('click', createStaff);
  $('agreement-create').addEventListener('click', createSharingAgreement);
  $('integration-key-create').addEventListener('click', createIntegrationKey);
  $('staff-bind').addEventListener('click', bindStaffOrganization);
  $('staff-edit-form').addEventListener('submit', saveStaffEdit);
  $('staff-edit-cancel').addEventListener('click', () => {
    editingStaffId = '';
    $('staff-edit-dialog').close();
  });
  $('org-create').addEventListener('click', createOrganization);
  $('org-rename').addEventListener('click', renameOrganization);
  $('patient-bind-apply').addEventListener('click', bindPatientOrganization);
  $('staff-access-export').addEventListener('click', exportAccessList);
  $('invite-create').addEventListener('click', createInvite);
  document.querySelectorAll('input[name="invite-service-tier"]').forEach((input) => {
    input.addEventListener('change', syncInviteServiceTier);
  });
  $('service-package-new').addEventListener('click', () => openServicePackageEditor(''));
  $('service-package-cancel').addEventListener('click', closeServicePackageEditor);
  $('service-package-save').addEventListener('click', saveServicePackage);
  $('service-package-custom-enabled').addEventListener('change', (event) => {
    $('service-package-custom-label').disabled = !event.target.checked;
    $('service-package-custom-frequency').disabled = !event.target.checked;
    if (event.target.checked) $('service-package-custom-label').focus();
  });
  $('patient-lookup').addEventListener('click', lookupPatient);
  $('patient-lookup-phone').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void lookupPatient();
    }
  });
  [
    ['invite-id', 'invite-id-count', 'invite-error'],
    ['patient-edit-id', 'patient-edit-id-count', 'patient-edit-error'],
  ].forEach(([inputId, countId, errorId]) => {
    const input = $(inputId);
    const count = $(countId);
    const error = $(errorId);
    input.addEventListener('input', () => {
      const formatted = normalizeIdInput(input.value);
      if (input.value !== formatted) input.value = formatted;
      count.textContent = `${formatted.length}/18 位`;
      if (error && !error.hidden) error.hidden = true;
    });
  });
  $('patient-edit-form').addEventListener('submit', savePatientEdit);
  $('patient-edit-cancel').addEventListener('click', () => {
    editingPatientId = '';
    $('patient-edit-id').value = '';
    $('patient-edit-dialog').close();
  });
  ['patient-edit', 'family-member'].forEach((prefix) => {
    const select = $(`${prefix}-general-category`);
    if (!select) return;
    select.addEventListener('change', () => {
      if (select.value) {
        document
          .querySelectorAll(`#${prefix}-categories button.active`)
          .forEach((button) => button.classList.remove('active'));
      }
    });
  });
  bindServiceEditor('patient-edit');
  bindServiceEditor('family-member');
  const familyDialog = $('family-member-dialog');
  if (familyDialog) {
    $('family-member-close').addEventListener('click', closeFamilyMemberDialog);
    $('family-member-cancel').addEventListener('click', closeFamilyMemberDialog);
    $('family-member-form').addEventListener('submit', saveFamilyMember);
    familyDialog.addEventListener('click', (event) => {
      if (event.target === familyDialog) closeFamilyMemberDialog();
    });
    familyDialog.addEventListener('close', () => {
      editingFamilyPatientId = '';
    });
  }
  $('invite-characteristics').addEventListener('click', (event) => {
    const button = event.target.closest('.characteristic-option');
    if (!button) return;
    button.classList.toggle('active');
    scheduleInvitePathway();
  });
  $('invite-diseases-clear').addEventListener('click', () => {
    document
      .querySelectorAll('#invite-diseases input')
      .forEach((input) => {
        input.checked = false;
      });
    syncInviteCategoriesFromDiseases();
    scheduleInvitePathway();
  });
  $('invite-diseases').addEventListener('change', () => {
    syncInviteCategoriesFromDiseases();
    scheduleInvitePathway();
  });
  document.querySelectorAll('[data-disease-preset]').forEach((button) => {
    button.addEventListener('click', () => {
      const values = INVITE_DISEASE_PRESETS[button.dataset.diseasePreset] ?? [];
      document.querySelectorAll('#invite-diseases input').forEach((input) => {
        if (values.includes(input.value)) input.checked = true;
      });
      syncInviteCategoriesFromDiseases();
      scheduleInvitePathway();
    });
  });
  populateInviteCategoryOptions();
  $('invite-categories').addEventListener('change', () => {    // A manual category change takes ownership away from automatic linkage.
    autoInviteCategories.clear();
    if (
      $('invite-categories').selectedOptions.length > 0 &&
      $('invite-general-category')?.value
    ) {
      $('invite-general-category').value = '';
    }
    scheduleInvitePathway();
  });
  $('invite-general-category').addEventListener('change', () => {
    autoInviteCategories.clear();
    if ($('invite-general-category').value) {
      document
        .querySelectorAll('#invite-diseases input')
        .forEach((input) => {
          input.checked = false;
        });
      Array.from($('invite-categories').options).forEach((option) => {
        option.selected = false;
      });
    }
    scheduleInvitePathway();
  });
  $('invite-sex').addEventListener('change', () => {
    scheduleInvitePathway();
  });
  $('invite-characteristics-other').addEventListener('change', () => {
    scheduleInvitePathway();
  });
  $('invite-import').addEventListener('click', importInvites);
  $('invite-template').addEventListener('click', downloadInviteTemplate);
  $('tab-partner').addEventListener('click', () => switchTab('partner'));
  $('tab-service-packages').addEventListener('click', () =>
    switchTab('service-packages'),
  );
  $('partner-create').addEventListener('click', createPartner);
  $('assignment-create').addEventListener('click', createAssignment);
  $('member-create').addEventListener('click', createMember);
  $('partner-report-export').addEventListener('click', exportPartnerReport);
  $('member-org').addEventListener('change', () => loadMembers($('member-org').value));
  $('assignment-org').addEventListener('change', () => {
    $('member-org').value = $('assignment-org').value;
    loadMembers($('assignment-org').value);
  });
  $('export-audit').addEventListener('click', exportAudit);
  $('export-audit-2').addEventListener('click', exportAudit);
  $('audit-search').addEventListener('click', () => loadAudit(1));
  $('audit-export-only').addEventListener('change', () => loadAudit(1));
  $('audit-format').addEventListener('change', () => loadAudit(1));
  for (const id of ['audit-actor', 'audit-patient']) {
    $(id).addEventListener('keydown', (event) => {
      if (event.key === 'Enter') loadAudit(1);
    });
  }
  $('audit-prev').addEventListener('click', () => loadAudit(auditPage - 1));
  $('audit-next').addEventListener('click', () => loadAudit(auditPage + 1));
  $('audit-q').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') loadAudit(1);
  });

  let alertResizeTimer = null;
  window.addEventListener('resize', () => {
    window.clearTimeout(alertResizeTimer);
    alertResizeTimer = window.setTimeout(layoutAlertLoop, 160);
    if (document.body.classList.contains('dashboard-fullscreen')) {
      fitDashboardToViewport();
    }
  });

  if (session?.token) {
    enterApp().catch(() => {
      logout();
    });
  } else {
    $('login-view').hidden = false;
    $('app-view').hidden = true;
    $('phone').value = loadLastAccount();
  }
})();






