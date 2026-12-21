(function () {
  'use strict';

  // Keep the partner session on the device, like the other three clients.
  // Browser/sessionStorage only survives the current tab and breaks auto-login.
  const appStorage = window.localStorage;
  const LAST_ACCOUNT_KEY = 'partnerLastAccount';

  const DISEASE_LABELS = {
    HTN: '高血压',
    htn: '高血压',
    hypertension: '高血压',
    T2DM: '2 型糖尿病',
    t2dm: '2 型糖尿病',
    type_2_diabetes: '2 型糖尿病',
    type_1_diabetes: '1 型糖尿病',
    diabetes: '糖尿病',
    dyslipidemia: '血脂异常',
    CKD: '慢性肾脏病',
    ckd: '慢性肾脏病',
    chronic_kidney_disease: '慢性肾脏病',
    'chronic-kidney-disease': '慢性肾脏病',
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
  const MANAGEMENT_CATEGORY_LABELS = {
    hypertension: '高血压',
    diabetes: '糖尿病',
    dyslipidemia: '高脂血症',
    hyperuricemia: '高尿酸血症',
    obesity: '肥胖症',
    type_2_diabetes: '2 型糖尿病',
    suboptimal_health: '亚健康状态',
    health_management: '健康管理',
  };
  const LIFESTYLE_GOAL_LABELS = {
    reduce_salt: '减盐',
    lose_weight: '减重',
    walk_more: '多运动',
    quit_smoking: '戒烟',
    limit_alcohol: '限酒',
    sleep_better: '改善睡眠',
  };

  const state = {
    key: appStorage.getItem('partnerApiKey') || '',
    mode: appStorage.getItem('partnerMode') || 'member',
    token: appStorage.getItem('partnerToken') || '',
    memberName: appStorage.getItem('partnerMemberName') || '',
    partnerOrgName: appStorage.getItem('partnerOrgName') || '',
    partnerRole: appStorage.getItem('partnerRole') || '',
    assignments: [],
    engagements: [],
    escalations: [],
    selectedId: null,
    lifestyle: null,
    patientProfile: null,
    healthTrends: null,
    partnerMessages: [],
    partnerSuggestions: [],
    followUpTasks: [],
    followUpGuide: null,
    patientActions: null,
    cgmStatus: null,
    cgmReport: null,
    cgmMeta: null,
    workbench: null,
    quality: null,
    report: null,
    serviceCategory: 'all',
    workbenchFilter: 'all',
    escalationTaskId: null,
    lifestyleDraftPatientId: null,
    loading: false,
  };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function formatDateTime(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }

  function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  }

  function toast(message, isError = false) {
    const element = $('toast');
    element.textContent = message;
    element.className = `toast${isError ? ' error' : ''}`;
    element.hidden = false;
    window.clearTimeout(toast.timer);
    toast.timer = window.setTimeout(() => {
      element.hidden = true;
    }, 4200);
  }

  class ApiError extends Error {
    constructor(message, status) {
      super(message);
      this.status = status;
    }
  }

  let refreshPromise = null;

  async function refreshSession() {
    if (refreshPromise) return refreshPromise;
    refreshPromise = (async () => {
      if (!state.token) throw new ApiError('请先登录合作方人员账号', 401);
      const response = await fetch('/v1/auth/refresh', {
        method: 'POST',
        headers: { Authorization: `Bearer ${state.token}` },
      });
      if (!response.ok) throw new ApiError('登录已过期，请重新登录', 401);
      const body = await response.json();
      state.token = body.accessToken;
      state.memberName = body.user?.name || state.memberName;
      state.partnerRole = body.user?.partnerRole || state.partnerRole;
      state.partnerOrgName = body.user?.partnerOrgName || state.partnerOrgName;
      appStorage.setItem('partnerToken', state.token);
      return body.accessToken;
    })().finally(() => {
      refreshPromise = null;
    });
    return refreshPromise;
  }

  async function api(path, options = {}, retried = false) {
    if (state.mode === 'member' && !state.token) {
      throw new ApiError('请先登录合作方人员账号', 401);
    }
    if (state.mode === 'org' && !state.key) {
      throw new ApiError('请先输入合作方 API Key', 401);
    }
    let endpoint = path;
    if (
      state.mode === 'member' &&
      path.startsWith('/partner') &&
      !path.startsWith('/partner/org')
    ) {
      endpoint = `/partner/me${path.slice('/partner'.length)}`;
    }
    const headers = { Accept: 'application/json' };
    if (state.mode === 'member') {
      headers.Authorization = `Bearer ${state.token}`;
    } else {
      headers['x-partner-key'] = state.key;
    }
    if (options.body) headers['Content-Type'] = 'application/json';
    const response = await fetch(`/v1${endpoint}`, {
      ...options,
      headers: { ...headers, ...(options.headers || {}) },
    });
    const text = await response.text();
    let body = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    if (
      response.status === 401 &&
      state.mode === 'member' &&
      state.token &&
      !retried
    ) {
      try {
        await refreshSession();
        return api(path, options, true);
      } catch {
        // Fall through to logout.
      }
    }
    if (!response.ok) {
      if (response.status === 401) logout(true);
      const message =
        (body && (body.message || body.error)) ||
        `请求失败（HTTP ${response.status}）`;
      throw new ApiError(
        Array.isArray(message) ? message.join('；') : String(message),
        response.status,
      );
    }
    return body;
  }

  function loadLastAccount() {
    try {
      return appStorage.getItem(LAST_ACCOUNT_KEY) || '';
    } catch {
      return '';
    }
  }

  function saveLastAccount(phone) {
    try {
      appStorage.setItem(LAST_ACCOUNT_KEY, String(phone || '').trim());
    } catch {
      // Remembering the account is a convenience, never a login requirement.
    }
  }

  function showLogin() {
    document.body.classList.remove('partner-logged-in');
    $('login-view').hidden = false;
    $('app-view').hidden = true;
    $('logout').hidden = true;
    $('session-label').hidden = true;
    $('account-toggle').hidden = true;
    $('account-panel').hidden = true;
    $('mobile-nav').hidden = true;
    $('member-phone').value = loadLastAccount();
    $('member-password').value = '';
    showLoginPane('login');
  }

  function showLoginPane(pane) {
    $('mode-login').classList.toggle('active', pane === 'login');
    $('mode-reset').classList.toggle('active', pane === 'reset');
    $('member-login-form').hidden = pane !== 'login';
    $('reset-form').hidden = pane !== 'reset';
    $('login-error').hidden = true;
    $('reset-error').hidden = true;
    $('reset-success').hidden = true;
  }

  function showApp() {
    document.body.classList.add('partner-logged-in');
    $('login-view').hidden = true;
    $('app-view').hidden = false;
    $('logout').hidden = false;
    const label = $('session-label');
    label.textContent = `健康管理师 ${state.memberName || ''}${
      state.partnerOrgName ? ` · ${state.partnerOrgName}` : ''
    }`.trim();
    label.hidden = false;
    $('org-admin-panel').hidden = state.partnerRole !== 'admin';
    $('member-requests-panel').hidden = state.partnerRole === 'admin';
    const roleBadge = $('partner-role-badge');
    if (roleBadge) roleBadge.textContent = state.partnerRole === 'admin' ? '机构管理员' : '健康管理师';
    const orgNav = $('partner-nav-org');
    if (orgNav) orgNav.hidden = state.partnerRole !== 'admin';
    const requestNav = $('partner-nav-requests');
    if (requestNav) requestNav.hidden = state.partnerRole === 'admin';
    $('notification-panel').hidden = false;
    setNotificationExpanded(false);
    $('account-toggle').hidden = false;
    $('account-panel').hidden = true;
    $('mobile-nav').hidden = false;
  }

  function logout(silent = false) {
    state.key = '';
    state.token = '';
    state.memberName = '';
    state.partnerRole = '';
    state.assignments = [];
    state.engagements = [];
    state.escalations = [];
    state.selectedId = null;
    state.lifestyle = null;
    appStorage.removeItem('partnerApiKey');
    appStorage.removeItem('partnerToken');
    appStorage.removeItem('partnerMemberName');
    appStorage.removeItem('partnerRole');
    appStorage.removeItem('partnerOrgName');
    appStorage.removeItem('partnerMode');
    state.mode = 'member';
    state.key = '';
    showLogin();
    if (!silent) toast('已退出合作方工作台');
  }

  async function loginMember(event) {
    event.preventDefault();
    const phone = $('member-phone').value.trim();
    const password = $('member-password').value;
    const error = $('login-error');
    error.hidden = true;
    error.className = 'error';
    if (!phone || !password) return;
    try {
      const response = await fetch('/v1/auth/password/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, password }),
      });
      const body = await response.json();
      if (!response.ok) {
        throw new ApiError(body.message || '登录失败', response.status);
      }
      if (body.user?.role !== 'health_manager') {
        throw new ApiError('该账号不是合作方健康管理师账号', 403);
      }
      state.mode = 'member';
      state.token = body.accessToken;
      state.memberName = body.user.name;
      state.partnerRole = body.user.partnerRole || '';
      state.partnerOrgName = body.user.partnerOrgName || '';
      saveLastAccount(phone);
      appStorage.setItem('partnerMode', 'member');
      appStorage.setItem('partnerToken', state.token);
      appStorage.setItem('partnerMemberName', state.memberName);
      appStorage.setItem('partnerRole', state.partnerRole);
      appStorage.setItem('partnerOrgName', state.partnerOrgName);
      $('member-password').value = '';
      showApp();
      await refreshAll();
    } catch (err) {
      error.textContent =
        err.status === 401
          ? '手机号或密码不正确。'
          : err.message;
      error.hidden = false;
    }
  }

  async function changeMemberPassword(event) {
    event.preventDefault();
    const currentPassword = $('account-current').value;
    const newPassword = $('account-new').value;
    const error = $('account-error');
    error.hidden = true;
    if (newPassword.length < 8) {
      error.textContent = '新密码至少 8 位';
      error.hidden = false;
      return;
    }
    if (newPassword !== $('account-confirm').value) {
      error.textContent = '两次输入的新密码不一致';
      error.hidden = false;
      return;
    }
    try {
      await api('/account/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      toast('密码已修改，请重新登录');
      logout(true);
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    }
  }

  async function resetMemberPassword(event) {
    event.preventDefault();
    const phone = $('reset-phone').value.trim();
    const code = $('reset-code').value.trim();
    const newPassword = $('reset-password').value;
    const error = $('reset-error');
    const success = $('reset-success');
    error.hidden = true;
    success.hidden = true;
    if (code.length !== 8) {
      error.textContent = '请输入 8 位重置码';
      error.hidden = false;
      return;
    }
    if (newPassword.length < 8) {
      error.textContent = '新密码至少 8 位';
      error.hidden = false;
      return;
    }
    if (newPassword !== $('reset-confirm').value) {
      error.textContent = '两次输入的新密码不一致';
      error.hidden = false;
      return;
    }
    try {
      const response = await fetch('/v1/auth/partner/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, code, newPassword }),
      });
      const body = await response.json();
      if (!response.ok) {
        throw new ApiError(body.message || '重置失败', response.status);
      }
      success.textContent = '密码已重置，请使用新密码登录。';
      success.hidden = false;
      $('member-phone').value = phone;
      $('member-password').value = '';
      $('reset-code').value = '';
      $('reset-password').value = '';
      $('reset-confirm').value = '';
      showLoginPane('login');
      $('login-error').textContent = '密码已重置，请使用新密码登录。';
      $('login-error').className = 'error success-text';
      $('login-error').hidden = false;
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    }
  }

  function currentMonth() {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
    }).formatToParts(new Date());
    const year = parts.find((part) => part.type === 'year')?.value;
    const month = parts.find((part) => part.type === 'month')?.value;
    return `${year}-${month}`;
  }

  async function exportReport() {
    try {
      const month = $('report-month').value || currentMonth();
      let endpoint = `/partner/report/monthly.csv?month=${encodeURIComponent(month)}`;
      if (state.mode === 'member') {
        endpoint = `/partner/me${endpoint.slice('/partner'.length)}`;
      }
      const headers = { Accept: 'text/csv' };
      if (state.mode === 'member') {
        headers.Authorization = `Bearer ${state.token}`;
      } else {
        headers['x-partner-key'] = state.key;
      }
      const response = await fetch(`/v1${endpoint}`, { headers });
      if (!response.ok) {
        const body = await response.text();
        throw new Error(body || `导出失败（HTTP ${response.status}）`);
      }
      const blob = await response.blob();
      const filename = `partner-report-${month}.csv`;
      if (window.__partnerSaveBlob) {
        await window.__partnerSaveBlob(blob, filename);
      } else {
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
      }
      toast('月报 CSV 已导出');
    } catch (err) {
      if (err.status !== 401) toast(err.message, true);
    }
  }

  async function loadReport() {
    try {
      const month = $('report-month').value || currentMonth();
      $('report-month').value = month;
      state.report = await api(
        `/partner/report/monthly?month=${encodeURIComponent(month)}`,
      );
      renderReport(state.report);
    } catch (err) {
      if (err.status !== 401) {
        $('report-metrics').innerHTML =
          `<p class="muted small">${escapeHtml(err.message)}</p>`;
      }
    }
  }

  function renderReport(report) {
    if (!report) return;
    const engagements = report.engagements || {};
    const escalations = report.escalations || {};
    const resolutions = escalations.resolutions || {};
    $('report-metrics').innerHTML = `
      <div class="report-metric"><span>服务患者</span><strong>${report.servicePatients ?? 0}</strong><small>在服务期内 ${report.assignedPatients ?? 0} 人</small></div>
      <div class="report-metric"><span>服务记录</span><strong>${engagements.total ?? 0}</strong><small>电话 ${engagements.call ?? 0} · 消息 ${engagements.message ?? 0} · 教育 ${engagements.education ?? 0}</small></div>
      <div class="report-metric"><span>升级医护</span><strong>${escalations.total ?? 0}</strong><small>待处理 ${escalations.open ?? 0} · 已处理 ${escalations.closed ?? 0}</small></div>
      <div class="report-metric"><span>生活方式打卡</span><strong>${report.lifestyleCheckins ?? 0}</strong><small>覆盖 ${report.lifestylePatients ?? 0} 位患者</small></div>`;
    $('report-detail').textContent =
      `完成 ${engagements.completed ?? 0} · 拒绝 ${engagements.declined ?? 0} · 无法联系 ${engagements.unableToContact ?? 0} · 下次跟进 ${engagements.nextFollowUps ?? 0} 条` +
      `　|　医护处理：已联系 ${resolutions.contacted ?? 0} · 转随访 ${resolutions.follow_up ?? 0} · 无需处理 ${resolutions.no_action ?? 0}` +
      `　|　加急升级 ${escalations.urgent ?? 0} 条` +
      (report.unattributedEngagements
        ? `　|　未归属人员 ${report.unattributedEngagements} 条`
        : '');
    $('report-members').innerHTML = (report.members || [])
      .map(
        (member) =>
          `<span class="report-member">${escapeHtml(member.name)} · 服务 ${member.engagements} 次 · 患者 ${member.servicePatients} 人</span>`,
      )
      .join('');
  }

  function setNotificationExpanded(expanded) {
    const body = $('notification-body');
    const toggle = $('notification-toggle');
    const label = $('notification-toggle-label');
    if (!body || !toggle || !label) return;
    body.hidden = !expanded;
    toggle.setAttribute('aria-expanded', String(expanded));
    label.textContent = expanded ? '收起' : '展开';
  }

  async function loadNotifications() {
    if (state.mode !== 'member') return;
    try {
      const items = (await api('/notifications')).filter(
        (item) => item.title !== '健康管理师消息（已发送）',
      );
      const unread = items?.filter((item) => !item.readAt).length ?? 0;
      const count = $('notification-count');
      count.textContent = String(unread);
      count.hidden = unread === 0;
      const summary = $('notification-summary');
      if (summary) {
        summary.textContent = unread
          ? `有 ${unread} 条未读，点击展开`
          : items?.length
            ? '暂无未读，点击查看'
            : '暂无通知';
      }
      const mobileUnread = $('mobile-unread');
      if (mobileUnread) mobileUnread.hidden = unread === 0;
      $('notification-list').innerHTML = items?.length
        ? items
            .map(
              (item) => `<button type="button" class="notification-row${item.readAt ? '' : ' unread'}" data-notification="${escapeHtml(item.id)}" data-link="${escapeHtml(item.link || '')}" data-title="${escapeHtml(item.title)}"><div><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.body)}</p><span class="muted tiny">${formatDateTime(item.createdAt)}</span></div>${item.readAt ? '' : '<span class="unread-dot"></span>'}</button>`,
            )
            .join('')
        : '<p class="muted small">当前没有待办通知。</p>';
      document.querySelectorAll('[data-notification]').forEach((button) => {
        button.addEventListener('click', () =>
          openNotification(
            button.dataset.notification,
            button.dataset.link,
            button.dataset.title,
          ),
        );
      });
    } catch (err) {
      if (err.status !== 401) {
        $('notification-list').innerHTML =
          `<p class="muted small">${escapeHtml(err.message)}</p>`;
      }
    }
  }

  async function readAllNotifications() {
    try {
      await api('/notifications/read-all', { method: 'POST' });
      toast('通知已全部标记已读');
      await loadNotifications();
    } catch (err) {
      if (err.status !== 401) toast(err.message, true);
    }
  }

  async function openNotification(id, link, title = '') {
    try {
      await api(`/notifications/${id}/read`, { method: 'POST' });
      await loadNotifications();
    } catch (err) {
      if (err.status !== 401) toast(err.message, true);
    }
    if (link === '/requests' || title.includes('新的合作方服务申请')) {
      const target =
        state.partnerRole === 'admin'
          ? $('org-requests')
          : $('member-requests');
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (link && link.startsWith('/patients/')) {
      const patientId = link.split('/').pop();
      const assignment = state.assignments.find(
        (item) => item.patientId === patientId,
      );
      if (assignment) await selectPatient(patientId, true);
    }
  }

  async function loadMemberRequests() {
    if (state.mode !== 'member' || state.partnerRole === 'admin') return;
    try {
      const requests = (await api('/partner/org/requests')) || [];
      const pending = requests.filter((item) => item.status === 'pending');
      $('member-requests').innerHTML = pending.length
        ? pending
            .map(
              (request) => `<div class="history-item"><div class="history-item-head"><strong>${escapeHtml(request.patientName ?? request.patientId)}</strong><span class="status-pill ${escapeHtml(request.status)}">${escapeHtml(requestStatusLabel(request.status))}</span></div><p>${escapeHtml(request.note)}</p><p>${escapeHtml(scopeList(request.scopes))} · ${formatDateTime(request.createdAt)}</p><div class="row-actions" style="margin-top:8px"><button type="button" class="button primary small" data-member-request="${escapeHtml(request.id)}">接单并分配给我</button><button type="button" class="button danger small" data-member-reject="${escapeHtml(request.id)}">拒绝</button></div></div>`,
            )
            .join('')
        : '<p class="muted small">当前没有待处理的服务申请。</p>';
      document.querySelectorAll('[data-member-request]').forEach((button) => {
        button.addEventListener('click', () =>
          acceptMemberRequest(button.dataset.memberRequest),
        );
      });
      document.querySelectorAll('[data-member-reject]').forEach((button) => {
        button.addEventListener('click', () =>
          rejectMemberRequest(button.dataset.memberReject),
        );
      });
    } catch (err) {
      if (err.status !== 401) toast(err.message, true);
    }
  }

  let acceptingRequestId = '';

  async function acceptMemberRequest(requestId) {
    if (acceptingRequestId) return;
    acceptingRequestId = requestId;
    document
      .querySelectorAll(`[data-member-request="${requestId}"]`)
      .forEach((button) => {
        button.disabled = true;
        button.textContent = '接单中…';
      });
    try {
      await api(`/partner/org/requests/${requestId}/accept`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      toast('已接单，患者已进入我的服务对象');
      await refreshAll();
    } catch (err) {
      if (err.status !== 401) {
        toast(err.message, true);
        await refreshAll();
      }
    } finally {
      acceptingRequestId = '';
    }
  }

  async function rejectMemberRequest(requestId) {
    const reason = window.prompt('拒绝原因', '');
    if (!reason?.trim()) return;
    try {
      await api(`/partner/org/requests/${requestId}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: reason.trim() }),
      });
      toast('服务申请已拒绝');
      await refreshAll();
    } catch (err) {
      if (err.status !== 401) toast(err.message, true);
    }
  }

  async function loadOrgAdmin() {
    if (state.mode !== 'member' || state.partnerRole !== 'admin') return;
    try {
      const [members, assignments, requests] = await Promise.all([
        api('/partner/org/members'),
        api('/partner/org/assignments'),
        api('/partner/org/requests'),
      ]);
      $('org-member').innerHTML = (members || [])
        .map(
          (member) =>
            `<option value="${escapeHtml(member.id)}">${escapeHtml(member.name)}</option>`,
        )
        .join('');
      $('org-members').innerHTML = (members || [])
        .map(
          (member) =>
            `<span class="report-member">${escapeHtml(member.name)} · ${escapeHtml(member.phone)}</span>`,
        )
        .join('');
      $('org-assignments').innerHTML = assignments?.length
        ? assignments
            .map(
              (item) => `<div class="history-item"><div class="history-item-head"><strong>${escapeHtml(item.patientName ?? item.patientId)}</strong><span class="status-pill ${escapeHtml(item.status)}">${escapeHtml(assignmentStatusLabel(item.status))}</span></div><p>${escapeHtml(item.memberName ?? '未指定人员')} · ${escapeHtml(scopeList(item.scopes))}</p><div class="row-actions" style="margin-top:8px">${item.status === 'active' ? `<button type="button" class="button secondary small" data-assignment="${escapeHtml(item.id)}" data-status="paused">暂停</button>` : item.status === 'paused' ? `<button type="button" class="button secondary small" data-assignment="${escapeHtml(item.id)}" data-status="active">恢复</button>` : ''}${item.status !== 'terminated' ? `<button type="button" class="button danger small" data-assignment="${escapeHtml(item.id)}" data-status="terminated">终止</button>` : ''}</div></div>`,
            )
            .join('')
        : '<p class="muted small">还没有服务分配。</p>';
      document.querySelectorAll('[data-assignment]').forEach((button) => {
        button.addEventListener('click', () =>
          setOrgAssignmentStatus(
            button.dataset.assignment,
            button.dataset.status,
          ),
        );
      });
      $('org-requests').innerHTML = requests?.length
        ? requests
            .map(
              (request) => `<div class="history-item"><div class="history-item-head"><strong>${escapeHtml(request.patientName ?? request.patientId)}</strong><span class="status-pill ${escapeHtml(request.status)}">${escapeHtml(requestStatusLabel(request.status))}</span></div><p>${escapeHtml(request.note)}</p><p>${escapeHtml(scopeList(request.scopes))} · ${formatDateTime(request.createdAt)}</p>${request.rejectReason ? `<p>拒绝原因：${escapeHtml(request.rejectReason)}</p>` : ''}${request.cancelReason ? `<p>医护撤回原因：${escapeHtml(request.cancelReason)}</p>` : ''}${request.status === 'pending' ? `<div class="row-actions" style="margin-top:8px"><button type="button" class="button primary small" data-request="${escapeHtml(request.id)}">接单并分配</button><button type="button" class="button danger small" data-reject="${escapeHtml(request.id)}">拒绝</button></div>` : ''}</div>`,
            )
            .join('')
        : '<p class="muted small">当前没有医护服务申请。</p>';
      document.querySelectorAll('[data-request]').forEach((button) => {
        button.addEventListener('click', () =>
          acceptOrgRequest(button.dataset.request),
        );
      });
      document.querySelectorAll('[data-reject]').forEach((button) => {
        button.addEventListener('click', () =>
          rejectOrgRequest(button.dataset.reject),
        );
      });
    } catch (err) {
      if (err.status !== 401) toast(err.message, true);
    }
  }

  async function createOrgAssignment(event) {
    event.preventDefault();
    const patientId = $('org-patient').value.trim();
    const memberId = $('org-member').value;
    const scopes = $('org-scope').value.split(',');
    if (!patientId || !memberId) return;
    try {
      await api('/partner/org/assignments', {
        method: 'POST',
        body: JSON.stringify({ patientId, memberId, scopes }),
      });
      $('org-patient').value = '';
      toast('患者已分配给该健康管理师');
      await refreshAll();
    } catch (err) {
      if (err.status !== 401) toast(err.message, true);
    }
  }

  function requestStatusLabel(status) {
    return (
      {
        pending: '待接单',
        accepted: '已接单',
        acknowledged: '医护已确认',
        rejected: '已拒绝',
        cancelled: '医护已撤回',
        completed: '已完成',
      }[status] || status
    );
  }

  function scopeLabel(scope) {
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

  function scopeList(scopes) {
    const list = (scopes || []).map(scopeLabel);
    return list.length ? list.join(' / ') : '—';
  }

  function assignmentStatusLabel(status) {
    return (
      { active: '服务中', paused: '已暂停', terminated: '已终止' }[status] ||
      status
    );
  }

  async function rejectOrgRequest(requestId) {
    const reason = window.prompt('拒绝原因', '');
    if (!reason?.trim()) return;
    try {
      await api(`/partner/org/requests/${requestId}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: reason.trim() }),
      });
      toast('服务申请已拒绝');
      await refreshAll();
    } catch (err) {
      if (err.status !== 401) toast(err.message, true);
    }
  }

  async function acceptOrgRequest(requestId) {
    const memberId = $('org-member').value;
    if (!memberId) {
      toast('请先选择负责人员', true);
      return;
    }
    try {
      await api(`/partner/org/requests/${requestId}/accept`, {
        method: 'POST',
        body: JSON.stringify({ memberId }),
      });
      toast('已接单并生成服务分配');
      await refreshAll();
    } catch (err) {
      if (err.status !== 401) toast(err.message, true);
    }
  }

  async function setOrgAssignmentStatus(id, status) {
    if (status === 'terminated' && !confirm('确认终止该服务分配？')) return;
    try {
      await api(`/partner/org/assignments/${id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      toast(status === 'paused' ? '分配已暂停' : status === 'active' ? '分配已恢复' : '分配已终止');
      await refreshAll();
    } catch (err) {
      if (err.status !== 401) toast(err.message, true);
    }
  }

  async function scheduleContact(patientId) {
    if (!patientId) {
      toast('请先选择服务对象', true);
      return;
    }
    const tomorrow = new Date(Date.now() + 86_400_000);
    const pad = (value) => String(value).padStart(2, '0');
    const fallback = `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())} 09:00`;
    const channel = (window.prompt('联系渠道：phone=电话 / message=消息 / visit=上门 / video=视频', 'phone') || 'phone').trim();
    if (!['phone', 'message', 'visit', 'video'].includes(channel)) {
      toast('联系渠道不正确', true);
      return;
    }
    const value = window.prompt('安排下次联系时间（格式：YYYY-MM-DD HH:mm）', fallback);
    if (!value) return;
    const dueAt = new Date(value.trim().replace(' ', 'T') + ':00+08:00');
    if (!Number.isFinite(dueAt.getTime())) {
      toast('时间格式不正确，请使用 YYYY-MM-DD HH:mm', true);
      return;
    }
    try {
      await api(`/partner/patients/${encodeURIComponent(patientId)}/follow-up-tasks`, {
        method: 'POST',
        body: JSON.stringify({
          title: '联系患者，了解近况',
          note: '合作方从工作台安排的联系任务。',
          channel,
          dueAt: dueAt.toISOString(),
        }),
      });
      toast('已加入未来工作安排');
      await loadWorkbench();
      await loadFollowUpTasks();
    } catch (err) {
      toast(err.message, true);
    }
  }

  function workbenchDateLabel(value) {
    if (!value) return '';
    const date = new Date(`${value}T00:00:00+08:00`);
    return `${date.getMonth() + 1}月${date.getDate()}日 周${'日一二三四五六'[date.getDay()]}`;
  }

  function bindWorkbenchPatients() {
    document.querySelectorAll('[data-workbench-patient]').forEach((button) => {
      button.addEventListener('click', async () => {
        focusAssignments();
        await selectPatient(button.dataset.workbenchPatient, true);
        focusAssignments();
        focusFollowUpTask(button.dataset.workbenchTaskId);
      });
    });
    document.querySelectorAll('[data-workbench-schedule]').forEach((button) => {
      button.addEventListener('click', () => scheduleContact(button.dataset.workbenchSchedule));
    });
    document.querySelectorAll('[data-workbench-suggestion]').forEach((button) => {
      button.addEventListener('click', async () => {
        await selectPatient(button.dataset.workbenchSuggestion, true);
        $('partner-suggestions-panel')?.scrollIntoView({ behavior: 'smooth' });
      });
    });
  }


  const SERVICE_CATEGORY_META = {
    follow_up: {
      label: '随访工作',
      description: '联系、复测、改约、完成跟进',
    },
    education: {
      label: '教育工作',
      description: '健康教育、生活方式建议、审核后发送',
    },
    psych: {
      label: '心理关怀',
      description: '情绪、睡眠、压力、陪伴与转介',
    },
    care: {
      label: '关怀联系',
      description: '超过 7 天未联系的服务对象',
    },
  };

  function serviceCategoryFor(text) {
    const value = String(text || '');
    if (/心理|情绪|焦虑|抑郁|压力|睡眠|关怀|陪伴|精神|PHQ|GAD|自伤|孤独/i.test(value)) return 'psych';
    if (/教育|宣教|知识|饮食|营养|运动|用药|生活方式|戒烟|限盐/i.test(value)) return 'education';
    return 'follow_up';
  }

  function categoryItemsFromWorkbench(data) {
    if (data?.categories) return data.categories;
    const buckets = {
      follow_up: { count: 0, items: [] },
      education: { count: 0, items: [] },
      psych: { count: 0, items: [] },
      care: { count: 0, items: [] },
    };
    for (const task of [...(data?.overdueTasks || []), ...(data?.todayTasks || []), ...(data?.upcomingTasks || [])]) {
      const category = task.serviceCategory || serviceCategoryFor(`${task.title || ''} ${task.note || ''}`);
      buckets[category].count += 1;
      if (buckets[category].items.length < 8) buckets[category].items.push({ ...task, serviceCategory: category });
    }
    for (const item of data?.actionSuggestions || []) {
      const category = item.serviceCategory || serviceCategoryFor(`${item.title || ''} ${JSON.stringify(item.content || {})}`);
      buckets[category].count += 1;
      if (buckets[category].items.length < 8) buckets[category].items.push({ ...item, serviceCategory: category });
    }
    for (const item of data?.routine || []) {
      buckets.care.count += 1;
      if (buckets.care.items.length < 8) buckets.care.items.push({ ...item, serviceCategory: 'care' });
    }
    return buckets;
  }

  function categoryItemsForPatient(patientId) {
    const categories = categoryItemsFromWorkbench(state.workbench);
    return Object.entries(categories)
      .filter(([, bucket]) => (bucket.items || []).some((item) => item.patientId === patientId))
      .map(([key]) => key);
  }

  function setServiceCategory(category) {
    state.serviceCategory = category;
    renderWorkbench(state.workbench);
    renderAssignments();
    if (category === 'care') {
      $('workbench-routine')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      $('workbench-today')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  function renderDailyCategories(data) {
    const target = $('daily-categories');
    if (!target) return;
    const categories = categoryItemsFromWorkbench(data);
    const current = state.serviceCategory || 'all';
    target.innerHTML = Object.entries(SERVICE_CATEGORY_META)
      .map(([key, meta]) => {
        const bucket = categories[key] || { count: 0, items: [] };
        const first = bucket.items?.[0];
        const hint = first
          ? `${first.patientName || first.patientId || '患者'} · ${first.title || '待处理'}`
          : '今天暂无';
        return `<button type="button" class="daily-category-card ${key}${current === key ? ' active' : ''}" data-service-category="${key}">
          <span>${meta.label}</span>
          <strong>${bucket.count || 0}</strong>
          <small>${meta.description}</small>
          <small>${escapeHtml(hint)}</small>
        </button>`;
      })
      .join('');
    target.querySelectorAll('[data-service-category]').forEach((button) => {
      button.addEventListener('click', () => setServiceCategory(button.dataset.serviceCategory));
    });
    const reset = $('daily-category-reset');
    if (reset) reset.hidden = current === 'all';
  }

  function filterByServiceCategory(items) {
    if (!state.serviceCategory || state.serviceCategory === 'all') return items;
    return items.filter((item) => (item.serviceCategory || 'follow_up') === state.serviceCategory);
  }

  function setWorkbenchFilter(filter) {
    state.workbenchFilter = filter || 'all';
    if (!state.workbench) return;
    renderWorkbench(state.workbench);
    requestAnimationFrame(() => {
      $('workbench-today')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function focusAssignments() {
    document
      .querySelectorAll('.partner-nav-item')
      .forEach((item) => item.classList.remove('active'));
    document
      .querySelector('.partner-nav-item[href="#assignments-panel"]')
      ?.classList.add('active');
    $('assignments-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function focusFollowUpTask(taskId) {
    if (!taskId) return;
    const panel = $('follow-up-task-panel');
    const cards = panel
      ? [...panel.querySelectorAll('[data-follow-up-task-id]')]
      : [];
    const card = cards.find(
      (item) => item.dataset.followUpTaskId === taskId,
    );
    cards.forEach((item) => item.classList.remove('follow-up-task-focus'));
    if (card) {
      card.classList.add('follow-up-task-focus');
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      panel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  async function focusEscalation(patientId, title, taskId) {
    await selectPatient(patientId, true);
    state.escalationTaskId = taskId || null;
    const form = $('escalation-form');
    const reason = $('escalation-reason');
    if (reason) reason.value = `逾期任务：${title || '合作方任务'}`;
    form?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    $('escalation-note')?.focus();
    toast('已带入逾期任务，请选择紧急程度并补充说明');
  }

  function bindWorkbenchEscalations() {
    document.querySelectorAll('[data-workbench-complete]').forEach((button) => {
      button.addEventListener('click', () =>
        completeFollowUpTask(button.dataset.workbenchComplete),
      );
    });
    document.querySelectorAll('[data-workbench-escalate]').forEach((button) => {
      button.addEventListener('click', () =>
        focusEscalation(
          button.dataset.workbenchEscalate,
          button.dataset.workbenchEscalateTitle,
          button.dataset.workbenchEscalateTask,
        ),
      );
    });
  }

  function bindWorkbenchMetrics() {
    document.querySelectorAll('[data-workbench-metric]').forEach((button) => {
      button.addEventListener('click', () => {
        const target = button.dataset.workbenchMetric;
        if (target === 'patients') {
          focusAssignments();
          return;
        }
        if (target === 'routine') {
          state.serviceCategory = 'all';
          setWorkbenchFilter('all');
          requestAnimationFrame(() => {
            $('workbench-routine')?.scrollIntoView({
              behavior: 'smooth',
              block: 'start',
            });
          });
          return;
        }
        setWorkbenchFilter(
          target === 'today'
            ? 'today'
            : target === 'overdue'
              ? 'overdue'
              : target === 'suggestions'
                ? 'suggestions'
                : 'all',
        );
      });
    });
  }

  function renderWorkbench(data) {
    if (!data) return;
    renderDailyCategories(data);
    $('workbench-date').textContent = workbenchDateLabel(data.date);
    $('workbench-title').textContent = `${workbenchDateLabel(data.date)}工作安排`;
    const counts = data.counts || {};
    const filter = state.workbenchFilter || 'all';
    const metrics = [
      ['patients', '服务对象', counts.patients ?? 0, ''],
      ['today', '今日任务', counts.todayTasks ?? 0, ''],
      ['overdue', '已逾期', counts.overdueTasks ?? 0, 'danger'],
      ['suggestions', '待修改建议', counts.actionSuggestions ?? 0, 'warn'],
      ['routine', '需常规联系', counts.routineContacts ?? 0, 'warn'],
    ];
    $('workbench-metrics').innerHTML = metrics
      .map(
        ([key, label, value, tone]) =>
          `<button type="button" class="workbench-metric ${tone}${filter === key ? ' active' : ''}" data-workbench-metric="${key}" aria-label="${label}：${value}，点击查看"><span>${label}</span><strong>${value}</strong><small>点击查看</small></button>`,
      )
      .join('');
    bindWorkbenchMetrics();
    const overdueItems = filterByServiceCategory(
      (data.overdueTasks || []).map((task) => ({
        ...task,
        overdue: true,
        overdueDays: task.dueAt
          ? Math.max(
              0,
              Math.floor(
                (Date.now() - new Date(task.dueAt).getTime()) / 86_400_000,
              ),
            )
          : 0,
        serviceCategory:
          task.serviceCategory ||
          serviceCategoryFor(`${task.title || ''} ${task.note || ''}`),
      })),
    );
    const todayOnlyItems = filterByServiceCategory(
      (data.todayTasks || []).map((task) => ({
        ...task,
        overdue: false,
        overdueDays: 0,
        serviceCategory:
          task.serviceCategory ||
          serviceCategoryFor(`${task.title || ''} ${task.note || ''}`),
      })),
    );
    const suggestionItems = filterByServiceCategory(
      (data.actionSuggestions || []).map((item) => ({
        id: item.id,
        patientId: item.patientId,
        patientName: item.patientName,
        title: item.title,
        serviceCategory:
          item.serviceCategory ||
          serviceCategoryFor(
            `${item.title || ''} ${JSON.stringify(item.content || {})}`,
          ),
      })),
    );
    const allTaskItems = [...overdueItems, ...todayOnlyItems];
    const taskItems =
      filter === 'overdue'
        ? overdueItems
        : filter === 'today'
          ? todayOnlyItems
          : filter === 'suggestions'
            ? []
            : allTaskItems;
    const visibleSuggestions =
      filter === 'all' || filter === 'suggestions' ? suggestionItems : [];
    const visibleCount =
      filter === 'overdue'
        ? overdueItems.length
        : filter === 'today'
          ? todayOnlyItems.length
          : filter === 'suggestions'
            ? suggestionItems.length
            : allTaskItems.length;
    const titles = {
      all: '今天必须完成',
      today: '今日任务',
      overdue: '已逾期任务',
      suggestions: '待修改建议',
    };
    $('workbench-today-title').textContent = titles[filter] || titles.all;
    $('workbench-today-count').textContent = String(visibleCount);
    const filterReset = $('workbench-filter-reset');
    if (filterReset) {
      filterReset.hidden = filter === 'all';
      if (!filterReset.dataset.bound) {
        filterReset.dataset.bound = '1';
        filterReset.addEventListener('click', () => setWorkbenchFilter('all'));
      }
    }
    const emptyText =
      filter === 'overdue'
        ? '没有逾期任务。'
        : filter === 'today'
          ? '今天没有临时任务。'
          : filter === 'suggestions'
            ? '没有待修改建议。'
            : state.serviceCategory === 'all'
              ? '今天没有紧急任务，可按未来安排提前联系。'
              : '该分类今天没有任务，可切换到其他分类。';
    const loopHint =
      filter === 'overdue'
        ? `<div class="workbench-loop-hint">闭环处理：查看患者 → 联系 → 记录结果 → 完成；联系不上先改约或升级医护。</div>`
        : '';
    const taskHtml = taskItems.length
      ? taskItems
          .map(
            (item) => `<div class="workbench-task">
              <div>
                <strong>${escapeHtml(item.patientName || item.patientId)}</strong>
                <p><span class="mini-tag">${escapeHtml(SERVICE_CATEGORY_META[item.serviceCategory]?.label || '随访工作')}</span> ${escapeHtml(item.title)}${item.overdue ? ` · 已逾期 ${item.overdueDays} 天` : ''}</p>
              </div>
              <div class="row-actions">
                <button type="button" class="button secondary small" data-workbench-patient="${escapeHtml(item.patientId)}" data-workbench-task-id="${escapeHtml(item.id)}">查看</button>
                ${item.overdue ? `<button type="button" class="button primary small" data-workbench-complete="${escapeHtml(item.id)}">完成</button><button type="button" class="button ghost small" data-workbench-escalate="${escapeHtml(item.patientId)}" data-workbench-escalate-title="${escapeHtml(item.title)}" data-workbench-escalate-task="${escapeHtml(item.id)}">升级</button>` : ''}
              </div>
            </div>`,
          )
          .join('')
      : filter === 'suggestions' && visibleSuggestions.length
        ? ''
        : `<p class="muted small">${emptyText}</p>`;
    const suggestionHtml = visibleSuggestions.length
      ? `<div class="workbench-subhead"><span>待完善建议</span><span class="badge badge-warning">${visibleSuggestions.length} 条</span></div>${visibleSuggestions
          .map(
            (item) => `<div class="workbench-task suggestion">
              <div>
                <strong>${escapeHtml(item.patientName || item.patientId)}</strong>
                <p><span class="mini-tag ${item.serviceCategory || 'education'}">${escapeHtml(SERVICE_CATEGORY_META[item.serviceCategory]?.label || '教育工作')}</span> ${escapeHtml(item.title)} · 需修改后重新提交</p>
              </div>
              <button type="button" class="button secondary small" data-workbench-suggestion="${escapeHtml(item.patientId)}">去处理</button>
            </div>`,
          )
          .join('')}`
      : '';
    $('workbench-today').innerHTML = loopHint + taskHtml + suggestionHtml;
    $('workbench-timeline').innerHTML = (data.timeline || [])
      .map((row) => {
        const total = (row.tasks || 0) + (row.engagements || 0);
        return `<div class="timeline-row ${total ? 'busy' : ''}">
          <span class="timeline-date">${escapeHtml(workbenchDateLabel(row.date).replace(/^\d+月\d+日 /, ''))} ${escapeHtml(row.date.slice(5))}</span>
          <span class="timeline-detail">${total ? `${row.tasks} 个任务 · ${row.engagements} 个联系` : '暂无安排'}</span>
        </div>`;
      })
      .join('');
    $('workbench-routine-count').textContent = String((data.routine || []).length);
    const routineItems = state.serviceCategory === 'all' || state.serviceCategory === 'care'
      ? (data.routine || [])
      : [];
    $('workbench-routine').innerHTML = routineItems.length
      ? routineItems
          .map(
            (item) => `<div class="workbench-task">
              <div>
                <strong>${escapeHtml(item.patientName || item.patientId)}</strong>
                <p>${item.daysSinceContact === null ? '还没有服务联系记录' : `${item.daysSinceContact} 天未联系`}</p>
              </div>
              <div class="row-actions">
                <button type="button" class="button ghost small" data-workbench-patient="${escapeHtml(item.patientId)}">查看</button>
                <button type="button" class="button secondary small" data-workbench-schedule="${escapeHtml(item.patientId)}">安排联系</button>
              </div>
            </div>`,
          )
          .join('')
      : '<p class="muted small">所有服务对象近 7 天都有联系记录。</p>';
    bindWorkbenchPatients();
    bindWorkbenchEscalations();
    const reset = $('daily-category-reset');
    if (reset && !reset.dataset.bound) {
      reset.dataset.bound = '1';
      reset.addEventListener('click', () => setServiceCategory('all'));
    }
  }

  async function loadQuality() {
    try {
      const data = await api('/partner/service-quality');
      state.quality = data;
      const metrics = data.metrics || {};
      $('quality-metrics').innerHTML = [
        ['已安排', metrics.scheduled ?? 0, ''],
        ['确认率', `${metrics.confirmationRate ?? 0}%`, ''],
        ['完成率', `${metrics.completionRate ?? 0}%`, ''],
        ['平均评分', metrics.rated ? `${metrics.averageRating} 星` : '暂无', metrics.lowRatings ? 'warn' : ''],
        ['低评分', metrics.lowRatings ?? 0, metrics.lowRatings ? 'danger' : ''],
      ]
        .map(
          ([label, value, tone]) =>
            `<div class="workbench-metric ${tone}"><span>${label}</span><strong>${value}</strong></div>`,
        )
        .join('');
      $('quality-feedback').innerHTML = (data.recentFeedback || []).length
        ? data.recentFeedback
            .map(
              (item) => `<div class="history-item">
                <div class="history-item-head"><strong>${escapeHtml(item.patientName || '患者')}</strong><span>${'★'.repeat(item.rating || 0)}</span></div>
                <p>${escapeHtml(item.title || '')}</p>
                ${item.feedback ? `<p class="muted small">${escapeHtml(item.feedback)}</p>` : ''}
              </div>`,
            )
            .join('')
        : '<p class="muted small">还没有患者评价。</p>';
    } catch (err) {
      $('quality-metrics').innerHTML = `<p class="muted small">服务质效加载失败：${escapeHtml(err.message)}</p>`;
    }
  }

  async function runHealthActionReminders() {
    if (!window.confirm('检查服务对象本周健康行动完成情况，为完成率低于 50% 的患者生成随访任务？')) return;
    try {
      const result = await api('/partner/health-action-reminders/run', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      toast(
        result.created
          ? `已生成 ${result.created} 条行动随访任务`
          : `暂无可生成任务（跳过 ${result.skipped ?? 0} 位）`,
      );
      await loadWorkbench();
      await loadFollowUpTasks();
    } catch (err) {
      toast(err.message, true);
    }
  }

  async function loadWorkbench() {
    try {
      state.workbench = await api('/partner/workbench');
      renderWorkbench(state.workbench);
      renderAssignments();
    } catch (err) {
      $('workbench-metrics').innerHTML =
        `<p class="muted small">工作台加载失败：${escapeHtml(err.message)}</p>`;
    }
  }

  async function refreshAll() {
    if (state.loading) return;
    state.loading = true;
    $('refresh').disabled = true;
    try {
      await loadWorkbench();
      await loadQuality();
      await loadReport();
      await loadNotifications();
      if (state.mode === 'member' && state.partnerRole === 'admin') {
        await loadOrgAdmin();
      } else if (state.mode === 'member') {
        await loadMemberRequests();
      }
      state.assignments = (await api('/partner/assignments')) || [];
      renderAssignments();
      if (state.selectedId) {
        const exists = state.assignments.some(
          (item) => item.patientId === state.selectedId,
        );
        if (!exists) state.selectedId = null;
      }
      if (!state.selectedId && state.assignments.length) {
        const first =
          state.assignments.find((item) => item.consentActive) ||
          state.assignments[0];
        state.selectedId = first.patientId;
      }
      if (state.selectedId) await selectPatient(state.selectedId, false);
      else renderEmpty();
    } catch (err) {
      if (err.status !== 401) toast(err.message, true);
    } finally {
      state.loading = false;
      $('refresh').disabled = false;
    }
  }

  function renderEmpty() {
    $('empty-state').hidden = false;
    $('patient-view').hidden = true;
    $('assignment-summary').textContent = state.assignments.length
      ? `共 ${state.assignments.length} 位服务对象`
      : '暂无分配患者';
  }

  function renderAssignments() {
    const categories = categoryItemsFromWorkbench(state.workbench);
    const selectedCategory = state.serviceCategory || 'all';
    const visibleAssignments = state.assignments.filter((item) => {
      if (selectedCategory === 'all') return true;
      return (categories[selectedCategory]?.items || []).some(
        (row) => row.patientId === item.patientId,
      );
    });
    $('assignment-summary').textContent = visibleAssignments.length
      ? `${selectedCategory === 'all' ? '共' : `${SERVICE_CATEGORY_META[selectedCategory]?.label || ''}：`} ${visibleAssignments.length} 位服务对象`
      : selectedCategory === 'all'
        ? '暂无分配患者'
        : '该分类当前没有服务对象';
    $('patient-list').innerHTML = visibleAssignments
      .map((item) => {
        const active = item.patientId === state.selectedId;
        const name = item.patientName || item.patientId;
        const tags = categoryItemsForPatient(item.patientId)
          .map(
            (key) =>
              `<span class="mini-tag ${key}">${escapeHtml(SERVICE_CATEGORY_META[key]?.label || key)}</span>`,
          )
          .join('');
        return `<button type="button" class="patient-item${active ? ' active' : ''}" data-patient="${escapeHtml(item.patientId)}">
          <strong>${escapeHtml(name)}</strong>
          <span>${escapeHtml(scopeList(item.scopes) || '—')}</span>
          <span class="${item.consentActive ? '' : 'no-consent'}">${item.consentActive ? '已授权' : '待患者授权'}</span>
          ${tags ? `<span class="patient-needs">${tags}</span>` : ''}
        </button>`;
      })
      .join('');
    document.querySelectorAll('.patient-item').forEach((button) => {
      button.addEventListener('click', () =>
        selectPatient(button.dataset.patient, true),
      );
    });
  }

  function suggestionStatusLabel(status) {
    return (
      {
        draft: '草稿',
        submitted: '待医护审核',
        changes_requested: '需修改',
        signed: '医护已确认',
        rejected: '已拒绝',
      }[status] || status
    );
  }

  let editingSuggestionId = null;
  let editingPrescriptionId = null;

  function renderPartnerSuggestions(items) {
    const target = $('partner-suggestion-list');
    if (!target) return;
    if (!items.length) {
      target.innerHTML = '<p class="muted small">还没有提交过建议。</p>';
      return;
    }
    target.innerHTML = items
      .map(
        (item) => `<div class="history-item">
          <div class="history-item-head">
            <strong>${escapeHtml(item.title)}</strong>
            <span class="status-pill ${escapeHtml(item.status)}">${escapeHtml(suggestionStatusLabel(item.status))}</span>
          </div>
          <p>${escapeHtml(item.type === 'education' ? '健康教育建议' : '生活方式建议')} · 版本 ${item.version}</p>
          <p class="muted small">${escapeHtml(item.content?.advice ?? '')}</p>
          ${item.reviewNote ? `<p class="muted tiny">医护说明：${escapeHtml(item.reviewNote)}</p>` : ''}
          ${item.highRisk ? `<p class="muted tiny" style="color:#b45309">高风险患者，医护将重点审核</p>` : ''}
          ${item.riskFlags?.length ? `<p class="muted tiny" style="color:#b45309">风险标记：${escapeHtml(item.riskFlags.join('、'))}</p>` : ''}
          ${['draft', 'changes_requested'].includes(item.status) ? `<div class="row-actions" style="margin-top:8px"><button type="button" class="button secondary small" data-suggestion-edit="${escapeHtml(item.id)}">编辑并重新提交</button>${item.content?.domains ? `<button type="button" class="button ghost small" data-prescription-edit="${escapeHtml(item.id)}">编辑四领域</button>` : ''}</div>` : ''}
        </div>`,
      )
      .join('');
    target.querySelectorAll('[data-suggestion-edit]').forEach((button) => {
      button.addEventListener('click', () => {
        const item = items.find((row) => row.id === button.dataset.suggestionEdit);
        if (item) showSuggestionForm(true, item);
      });
    });
    target.querySelectorAll('[data-prescription-edit]').forEach((button) => {
      button.addEventListener('click', () => {
        const item = items.find((row) => row.id === button.dataset.prescriptionEdit);
        if (item) editLifestylePrescription(item);
      });
    });
  }

  async function loadPartnerSuggestions(patientId) {
    const target = $('partner-suggestion-list');
    if (!target) return;
    target.innerHTML = '<p class="muted small">加载中…</p>';
    try {
      state.partnerSuggestions = (await api(
        `/partner/patients/${encodeURIComponent(patientId)}/partner-suggestions`,
      )) || [];
      renderPartnerSuggestions(state.partnerSuggestions);
    } catch (err) {
      target.innerHTML = `<p class="muted small">${escapeHtml(err.message)}</p>`;
    }
  }

  function showSuggestionForm(show, item) {
    const form = $('partner-suggestion-form');
    if (!form) return;
    form.hidden = !show;
    editingSuggestionId = show && item ? item.id : null;
    if (show) {
      $('partner-suggestion-type').value = item?.type || 'lifestyle';
      $('partner-suggestion-title').value = item?.title || '';
      $('partner-suggestion-goal').value = item?.content?.goal || '';
      $('partner-suggestion-advice').value = item?.content?.advice || '';
      $('partner-suggestion-precautions').value = item?.content?.precautions || '';
      $('partner-suggestion-title').focus();
    }
  }

  async function createPartnerSuggestion(event) {
    event.preventDefault();
    if (!state.selectedId) return;
    const title = $('partner-suggestion-title').value.trim();
    const advice = $('partner-suggestion-advice').value.trim();
    if (!title || !advice) {
      toast('请填写标题和建议内容', true);
      return;
    }
    try {
      const payload = {
        type: $('partner-suggestion-type').value,
        title,
        goal: $('partner-suggestion-goal').value.trim() || undefined,
        advice,
        precautions: $('partner-suggestion-precautions').value.trim() || undefined,
      };
      let targetId = editingSuggestionId;
      if (targetId) {
        await api(`/partner/partner-suggestions/${encodeURIComponent(targetId)}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        const created = await api(
          `/partner/patients/${encodeURIComponent(state.selectedId)}/partner-suggestions`,
          {
            method: 'POST',
            body: JSON.stringify(payload),
          },
        );
        targetId = created.id;
      }
      await api(`/partner/partner-suggestions/${encodeURIComponent(targetId)}/submit`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      showSuggestionForm(false);
      toast('建议已提交医护审核');
      await loadPartnerSuggestions(state.selectedId);
      await loadWorkbench();
    } catch (err) {
      toast(err.message, true);
    }
  }

  const LIFESTYLE_DOMAIN_IDS = {
    diet: ['domain-diet-goal', 'domain-diet-actions'],
    exercise: [
      'domain-exercise-goal',
      'domain-exercise-frequency',
      'domain-exercise-duration',
      'domain-exercise-actions',
      'domain-exercise-stop',
    ],
    sleep: ['domain-sleep-goal', 'domain-sleep-actions'],
    psych: ['domain-psych-goal', 'domain-psych-actions'],
  };

  function lifestyleDraftHasContent() {
    return Object.values(LIFESTYLE_DOMAIN_IDS)
      .flat()
      .some((id) => String($(id)?.value || '').trim());
  }

  function clearLifestyleDraft() {
    Object.values(LIFESTYLE_DOMAIN_IDS)
      .flat()
      .forEach((id) => {
        if ($(id)) $(id).value = '';
      });
    if ($('domain-exercise-intensity')) {
      $('domain-exercise-intensity').value = 'low';
    }
    const status = $('lifestyle-prefill-status');
    if (status) status.hidden = true;
  }

  function lifestyleReviewDate(days) {
    const date = new Date();
    date.setDate(date.getDate() + (Number(days) || 14));
    const pad = (value) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function uniqueText(items) {
    return [...new Set(items.map((item) => String(item || '').trim()).filter(Boolean))];
  }

  function pickGuideItems(items, used, pattern) {
    const picked = items.filter(
      (item) =>
        !used.has(item) &&
        pattern.test(`${item.domain || ''} ${item.action || ''} ${item.target || ''}`),
    );
    picked.forEach((item) => used.add(item));
    return picked;
  }

  function prefillLifestyleFromGuide(patientId, force = false) {
    const guide = state.followUpGuide;
    if (!guide) {
      if (force) toast('知识库建议尚未加载，请稍后重试', true);
      return;
    }
    if (state.lifestyleDraftPatientId !== patientId) {
      clearLifestyleDraft();
      state.lifestyleDraftPatientId = patientId;
    }
    if (!force && lifestyleDraftHasContent()) return;
    const items = Array.isArray(guide.lifestyle) ? guide.lifestyle : [];
    const used = new Set();
    const sleepItems = pickGuideItems(items, used, /睡眠|作息|夜间|失眠/);
    const psychItems = pickGuideItems(items, used, /心理|情绪|压力|社交|行为激活|抑郁|焦虑/);
    const exerciseItems = pickGuideItems(items, used, /活动|运动|久坐|有氧|抗阻|平衡|呼吸训练|足部/);
    const dietItems = pickGuideItems(
      items,
      used,
      /饮食|盐|DASH|餐盘|纤维|脂肪|能量|体重|糖|主食|蔬菜|水果|蛋白|饮水|酒精/,
    );
    const education = Array.isArray(guide.education) ? guide.education : [];
    const caution = Array.isArray(guide.exercise?.caution)
      ? guide.exercise.caution
      : Array.isArray(guide.caution)
        ? guide.caution
        : [];
    const redFlags = Array.isArray(guide.redFlags) ? guide.redFlags : [];
    const goals = (picked, fallback) =>
      uniqueText(picked.map((item) => item.target)).slice(0, 2).join('；') || fallback;
    const actions = (picked, extra, fallback) =>
      uniqueText([
        ...picked.map((item) => item.action),
        ...extra,
      ]).slice(0, 3).join('；') || fallback;
    const exerciseText = [
      guide.exercise?.aerobic,
      guide.exercise?.resistance,
      ...exerciseItems.map((item) => item.action),
    ]
      .filter(Boolean)
      .join(' ');
    const frequencyMatch = exerciseText.match(/每周\s*([0-9一二三四五六七]+)\s*天/);
    const frequencyValue = frequencyMatch?.[1];
    const frequencyMap = {
      '1': '每周1天', '2': '每周2天', '3': '每周3天', '4': '每周4天',
      '5': '每周5天', '6': '每周6天', '7': '每周7天',
      '一': '每周1天', '二': '每周2天', '三': '每周3天', '四': '每周4天',
      '五': '每周5天', '六': '每周6天', '七': '每周7天',
    };
    const durationMatch = exerciseText.match(/(\d+)\s*(?:[-–—~至]\s*\d+\s*)?分钟/);
    const intensity =
      /低强度|从\s*10|COPD|慢性肾脏|关节|老年/.test(exerciseText)
        ? 'low'
        : /中等|快走|有氧/.test(exerciseText)
          ? 'moderate'
          : 'low';
    const stopSigns =
      uniqueText([...caution, ...redFlags]).slice(0, 3).join('；') ||
      '胸痛、明显气短、头晕或心悸时立即停止并联系医护';
    const diet = {
      goal: goals(dietItems, '少盐少油，均衡饮食'),
      actions: actions(
        dietItems,
        [
          ...education.filter((item) => /饮食|盐|主食|蔬菜|糖|油|蛋白/.test(item)),
          ...(guide.bmiNote ? [guide.bmiNote] : []),
        ],
        '先吃菜，再吃主食；每日盐不超过 5g',
      ),
    };
    const exercise = {
      goal: goals(exerciseItems, '每周至少 150 分钟中等强度活动'),
      actions: actions(
        exerciseItems,
        [guide.exercise?.aerobic, guide.exercise?.resistance].filter(Boolean),
        '从快走 10 分钟开始，逐步增加',
      ),
      frequency: frequencyValue ? frequencyMap[frequencyValue] || '每周5天' : '每周5天',
      intensity,
      duration: durationMatch ? `${durationMatch[1]}分钟` : '20分钟',
      stopSigns,
    };
    const sleep = {
      goal: goals(sleepItems, '固定作息，成人 7–9 小时'),
      actions: actions(
        sleepItems,
        education.filter((item) => /睡眠|作息|屏幕|午睡/.test(item)),
        '固定起床时间；睡前 1 小时减少屏幕',
      ),
    };
    const psych = {
      goal: goals(psychItems, '每周与家人/朋友交流 1–2 次'),
      actions: actions(
        psychItems,
        [
          ...education.filter((item) => /情绪|压力|心情|家人|朋友|交流|放松/.test(item)),
          ...(redFlags.some((item) => /自伤|自杀/.test(item))
            ? ['如有自伤/自杀想法，立即联系医护或急救']
            : []),
        ],
        '呼吸放松；有情绪时联系健康管理师',
      ),
    };
    for (const [key, value] of Object.entries({ diet, sleep, psych })) {
      $(`domain-${key}-goal`).value = value.goal;
      $(`domain-${key}-actions`).value = value.actions;
    }
    $('domain-exercise-goal').value = exercise.goal;
    $('domain-exercise-actions').value = exercise.actions;
    $('domain-exercise-frequency').value = exercise.frequency;
    $('domain-exercise-intensity').value = exercise.intensity;
    $('domain-exercise-duration').value = exercise.duration;
    $('domain-exercise-stop').value = exercise.stopSigns;
    if (!$('lifestyle-review-at').value) {
      $('lifestyle-review-at').value = lifestyleReviewDate(guide.followUpDays);
    }
    const status = $('lifestyle-prefill-status');
    if (status) {
      const sources = uniqueText(guide.sources || []).slice(0, 2).join('、');
      status.textContent = `已根据知识库与患者数据预生成${sources ? `（${sources}）` : ''}。请核对后提交医护审核。`;
      status.hidden = false;
    }
  }

  function editLifestylePrescription(item) {
    editingPrescriptionId = item.id;
    const prefillStatus = $('lifestyle-prefill-status');
    if (prefillStatus) prefillStatus.hidden = true;
    const domains = item.content?.domains || {};
    for (const key of ['diet', 'exercise', 'sleep', 'psych']) {
      const domain = domains[key] || {};
      $(`domain-${key}-goal`).value = domain.goal || '';
      $(`domain-${key}-actions`).value = domain.actions || '';
    }
    $('domain-exercise-frequency').value = domains.exercise?.frequency || '';
    $('domain-exercise-intensity').value = domains.exercise?.intensity || 'low';
    $('domain-exercise-duration').value = domains.exercise?.duration || '';
    $('domain-exercise-stop').value = domains.exercise?.stopSigns || '';
    $('lifestyle-review-at').value = item.content?.reviewAt || '';
    $('lifestyle-prescription-panel')?.scrollIntoView({ behavior: 'smooth' });
    toast('已载入处方，修改后重新提交');
  }

  async function submitLifestylePrescription(event) {
    event.preventDefault();
    if (!state.selectedId) return;
    const value = (id) => $(id)?.value?.trim() || '';
    const domains = {
      diet: { goal: value('domain-diet-goal'), actions: value('domain-diet-actions') },
      exercise: {
        goal: value('domain-exercise-goal'),
        actions: value('domain-exercise-actions'),
        frequency: value('domain-exercise-frequency'),
        intensity: $('domain-exercise-intensity')?.value || 'low',
        duration: value('domain-exercise-duration'),
        stopSigns: value('domain-exercise-stop'),
      },
      sleep: { goal: value('domain-sleep-goal'), actions: value('domain-sleep-actions') },
      psych: { goal: value('domain-psych-goal'), actions: value('domain-psych-actions') },
    };
    const filled = Object.values(domains).some(
      (item) => item.goal || item.actions,
    );
    if (!filled) {
      toast('请至少填写一个领域的目标或具体做法', true);
      return;
    }
    const reviewAt = value('lifestyle-review-at');
    if (!reviewAt) {
      toast('请选择复评日期', true);
      return;
    }
    const advice = Object.entries(domains)
      .filter(([, item]) => item.goal || item.actions)
      .map(([key, item]) => {
        const label = { diet: '饮食', exercise: '运动', sleep: '睡眠', psych: '心理' }[key];
        return `${label}：${[item.goal, item.actions].filter(Boolean).join('；')}`;
      })
      .join('\n');
    try {
      const payload = {
        type: 'lifestyle',
        title: '生活方式处方（饮食/运动/睡眠/心理）',
        goal: '四领域统一生活方式处方',
        advice,
        precautions: '运动、睡眠、心理问题由医护评估后执行。',
        domains,
        reviewAt,
      };
      let targetId = editingPrescriptionId;
      if (targetId) {
        await api(`/partner/partner-suggestions/${encodeURIComponent(targetId)}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        const created = await api(
          `/partner/patients/${encodeURIComponent(state.selectedId)}/partner-suggestions`,
          { method: 'POST', body: JSON.stringify(payload) },
        );
        targetId = created.id;
      }
      await api(`/partner/partner-suggestions/${encodeURIComponent(targetId)}/submit`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      editingPrescriptionId = null;
      event.target.reset();
      $('lifestyle-prefill-status').hidden = true;
      toast('生活方式处方已提交医护审核');
      await loadPartnerSuggestions(state.selectedId);
    } catch (err) {
      toast(err.message, true);
    }
  }

  async function loadCgmStatus() {
    const badge = $('cgm-agent-status');
    try {
      state.cgmStatus = await api('/partner/cgm/status');
      if (badge) {
        badge.textContent = `服务可用 · v${state.cgmStatus.version || ''}`;
        badge.className = 'badge ok';
      }
      const hint = $('cgm-agent-hint');
      if (hint) hint.textContent = '报告将进入医护审核；S0 级报告必须医护填写处置意见后才能发送患者。';
    } catch (err) {
      state.cgmStatus = null;
      if (badge) {
        badge.textContent = '服务不可用';
        badge.className = 'badge warn';
      }
      const hint = $('cgm-agent-hint');
      if (hint) hint.textContent = err.message || '请确认本机 CGM Agent 已启动';
    }
  }

  function renderCgmReport() {
    const target = $('cgm-agent-result');
    if (!target) return;
    const meta = state.cgmMeta;
    const report = state.cgmReport;
    if (!report) {
      target.innerHTML = '<p class="muted small">尚未生成报告。</p>';
      return;
    }
    const summary = report.summary || {};
    const numbers = (summary.key_numbers || [])
      .slice(0, 5)
      .map(
        (item) => `<div class="guide-action">
          <strong>${escapeHtml(item.label)}</strong>
          <p>${escapeHtml(String(item.value))}${escapeHtml(item.unit || '')} <span class="muted">目标 ${escapeHtml(item.comparator || '')}${escapeHtml(String(item.target ?? ''))}</span></p>
        </div>`,
      )
      .join('');
    const findings = (report.findings || [])
      .slice(0, 4)
      .map(
        (item) => `<div class="history-item">
          <div class="history-item-head">
            <strong>${escapeHtml(item.severity || '')} · ${escapeHtml(item.title || '')}</strong>
            <span class="status-pill">${escapeHtml(item.severity_label || '')}</span>
          </div>
          <p>${escapeHtml(item.patient_message || item.detail || '')}</p>
        </div>`,
      )
      .join('');
    const lifestyle = (report.lifestyle?.sections || [])
      .flatMap((section) => (section.items || []).slice(0, 2))
      .slice(0, 5)
      .map(
        (item) => `<li><strong>${escapeHtml(item.title || '')}</strong>：${escapeHtml(item.action || '')}</li>`,
      )
      .join('');
    const patientBrief = report.texts?.patient_brief || '';
    const problems = meta?.problems?.length
      ? `<div class="alert error">${meta.problems.map((item) => escapeHtml(item)).join('；')}</div>`
      : '';
    target.innerHTML = `
      <div class="card" style="padding:12px;margin-top:10px">
        <div class="row-between">
          <strong>${escapeHtml(summary.headline || 'CGM 解读草稿')}</strong>
          <span class="badge">${escapeHtml(report.status || meta?.status || 'draft')}</span>
        </div>
        <p class="muted small">报告号：${escapeHtml(report.report_no || meta?.report_id || '')} · 达标 ${summary.targets_met ?? '-'}/${summary.targets_total ?? '-'} · 最高风险 ${escapeHtml(summary.max_severity || '-')}</p>
        ${problems}
        <div class="guide-grid">
          <section class="guide-block"><h4>核心指标</h4>${numbers || '<p class="muted small">暂无</p>'}</section>
          <section class="guide-block"><h4>主要发现</h4>${findings || '<p class="muted small">暂无</p>'}</section>
          <section class="guide-block"><h4>生活方式建议</h4>${lifestyle ? `<ul class="guide-list">${lifestyle}</ul>` : '<p class="muted small">暂无</p>'}</section>
          <section class="guide-block"><h4>给患者的话</h4><div class="cgm-patient-brief">${escapeHtml(patientBrief)}</div></section>
        </div>
        <p class="muted tiny">本报告由 CGM Agent 生成草稿，必须经医护审核后才能发送患者；不构成诊断、处方或调药建议。</p>
        <div class="row-actions">
          ${['draft', 'returned'].includes(report.status || meta?.status) ? `<button id="cgm-agent-submit" class="button primary" type="button">提交医护审核</button>` : ''}
          <button id="cgm-agent-reload" class="button ghost" type="button">重新读取状态</button>
        </div>
      </div>`;
    $('cgm-agent-submit')?.addEventListener('click', submitCgmReport);
    $('cgm-agent-reload')?.addEventListener('click', () => {
      if (state.cgmMeta?.report_id) void loadCgmReport(state.cgmMeta.report_id);
    });
  }

  async function generateCgmDraft() {
    if (!state.selectedId) {
      toast('请先选择患者', true);
      return;
    }
    const fileInput = $('cgm-agent-file');
    const file = fileInput?.files?.[0];
    if (!file) {
      toast('请选择 CGM 报告文件', true);
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      toast('文件超过 25MB', true);
      return;
    }
    const button = $('cgm-agent-generate');
    if (button) button.disabled = true;
    try {
      const contentBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
        reader.onerror = () => reject(new Error('文件读取失败'));
        reader.readAsDataURL(file);
      });
      const result = await api(
        `/partner/patients/${encodeURIComponent(state.selectedId)}/cgm/drafts`,
        {
          method: 'POST',
          body: JSON.stringify({
            filename: file.name,
            contentBase64,
          }),
        },
      );
      state.cgmMeta = result;
      state.cgmReport = result.report;
      renderCgmReport();
      toast('CGM 解读草稿已生成');
    } catch (err) {
      toast(err.message, true);
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function loadCgmReport(reportId) {
    try {
      const result = await api(`/partner/cgm/reports/${encodeURIComponent(reportId)}`);
      state.cgmReport = result.report;
      state.cgmMeta = { ...(state.cgmMeta || {}), report_id: reportId };
      renderCgmReport();
    } catch (err) {
      toast(err.message, true);
    }
  }

  async function submitCgmReport() {
    const reportId = state.cgmMeta?.report_id || state.cgmReport?.report_no;
    if (!reportId) return;
    const comment = window.prompt('提交备注（已核对患者身份、报告日期等）', '已核对患者身份与 CGM 报告日期');
    if (comment === null) return;
    try {
      const result = await api(
        `/partner/cgm/reports/${encodeURIComponent(reportId)}/submit`,
        { method: 'POST', body: JSON.stringify({ comment }) },
      );
      state.cgmReport = result.report || state.cgmReport;
      state.cgmMeta = { ...(state.cgmMeta || {}), status: result.status };
      renderCgmReport();
      toast('已提交医护审核');
    } catch (err) {
      toast(err.message, true);
    }
  }

  function renderFollowUpGuide() {
    const target = $('follow-up-guide');
    if (!target) return;
    const guide = state.followUpGuide;
    if (!guide) {
      target.innerHTML = '<p class="muted small">选择服务对象后生成随访建议。</p>';
      return;
    }
    const focus = (guide.focus || [])
      .map((item) => `<span class="guide-chip">${escapeHtml(item)}</span>`)
      .join('');
    const assess = (guide.assess || [])
      .map((item) => `<li>${escapeHtml(item)}</li>`)
      .join('');
    const lifestyle = (guide.lifestyle || [])
      .map(
        (item) => `<div class="guide-action">
          <strong>${escapeHtml(item.domain)}</strong>
          <p>${escapeHtml(item.action)}</p>
          <small>目标：${escapeHtml(item.target)}</small>
        </div>`,
      )
      .join('');
    const education = (guide.education || [])
      .map((item) => `<li>${escapeHtml(item)}</li>`)
      .join('');
    const redFlags = (guide.redFlags || [])
      .map((item) => `<li>${escapeHtml(item)}</li>`)
      .join('');
    const caution = (guide.exercise?.caution || [])
      .map((item) => `<li>${escapeHtml(item)}</li>`)
      .join('');
    target.innerHTML = `
      <div class="guide-head">
        <div>
          <h3>${escapeHtml(guide.headline)}</h3>
          <p class="muted small">建议 ${guide.followUpDays} 天后随访；${guide.bmiNote ? escapeHtml(guide.bmiNote) : '结合患者本次反馈调整重点。'}</p>
        </div>
        <button id="guide-create-task" class="button primary small" type="button">按建议安排随访</button>
      </div>
      <div id="guide-patient-actions" class="guide-progress"></div>
      <div class="guide-chips">${focus}</div>
      <div class="guide-grid">
        <section class="guide-block">
          <h4>本次先问这些</h4>
          <ol class="guide-list">${assess}</ol>
        </section>
        <section class="guide-block">
          <h4>生活方式动作</h4>
          <div class="guide-actions">${lifestyle}</div>
        </section>
        <section class="guide-block">
          <h4>运动建议（FITT-VP 摘要）</h4>
          <p><strong>有氧：</strong>${escapeHtml(guide.exercise?.aerobic || '')}</p>
          <p><strong>抗阻：</strong>${escapeHtml(guide.exercise?.resistance || '')}</p>
          <p><strong>平衡：</strong>${escapeHtml(guide.exercise?.balance || '')}</p>
          ${caution ? `<ul class="guide-list">${caution}</ul>` : ''}
        </section>
        <section class="guide-block">
          <h4>患者教育话术</h4>
          <ul class="guide-list">${education}</ul>
          <button id="guide-copy-education" class="button ghost small" type="button">复制教育要点</button>
        </section>
      </div>
      <div class="guide-alert">
        <strong>需要立即联系医护 / 急诊的红旗信号</strong>
        <ul>${redFlags}</ul>
      </div>
      <p class="muted tiny">知识来源：${(guide.sources || []).map((item) => escapeHtml(item)).join('；')}</p>
      <p class="muted tiny">${escapeHtml(guide.boundary || '')}</p>`;
    $('guide-create-task')?.addEventListener('click', createTaskFromGuide);
    $('guide-copy-education')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText((guide.education || []).join('\n'));
        toast('患者教育要点已复制');
      } catch {
        toast('复制失败，请手动选择文本', true);
      }
    });
  }

  function renderPatientActions() {
    const target = $('guide-patient-actions');
    if (!target) return;
    const data = state.patientActions;
    if (!data) {
      target.innerHTML = '';
      return;
    }
    const percent = data.total
      ? Math.round((data.completedCount / data.total) * 100)
      : 0;
    target.innerHTML = `
      <div class="row-between">
        <strong>患者本周行动完成 ${data.completedCount}/${data.total} 项</strong>
        <span class="muted tiny">${percent}%${data.updatedAt ? ` · 更新 ${formatDateTime(data.updatedAt)}` : ''}</span>
      </div>
      <div class="guide-progress-track"><span style="width:${percent}%"></span></div>
      <div class="guide-action-check">
        ${(data.items || [])
          .map(
            (item) => `<span class="${item.completed ? 'done' : ''}">${item.completed ? '✓' : '○'} ${escapeHtml(item.domain)}</span>`,
          )
          .join('')}
      </div>`;
  }

  async function loadPatientHealthActions(patientId) {
    state.patientActions = null;
    renderPatientActions();
    try {
      state.patientActions = await api(
        `/partner/patients/${encodeURIComponent(patientId)}/health-actions`,
      );
    } catch {
      state.patientActions = null;
    }
    renderPatientActions();
  }

  async function loadFollowUpGuide(patientId) {
    state.followUpGuide = null;
    state.patientActions = null;
    renderFollowUpGuide();
    try {
      state.followUpGuide = await api(
        `/partner/patients/${encodeURIComponent(patientId)}/follow-up-guide`,
      );
    } catch (err) {
      state.followUpGuide = null;
      const target = $('follow-up-guide');
      if (target) {
        target.innerHTML = `<p class="muted small">${escapeHtml(err.message || '随访建议暂不可用')}</p>`;
      }
      return;
    }
    renderFollowUpGuide();
    prefillLifestyleFromGuide(patientId);
    await loadPatientHealthActions(patientId);
  }

  async function createTaskFromGuide() {
    const guide = state.followUpGuide;
    if (!guide || !state.selectedId) return;
    const days = Number(guide.followUpDays) || 14;
    const dueAt = new Date(Date.now() + days * 86400000);
    dueAt.setHours(10, 0, 0, 0);
    const summary = [
      `本次重点：${(guide.focus || []).join('；')}`,
      `评估提问：${(guide.assess || []).slice(0, 3).join('；')}`,
      `生活方式：${(guide.lifestyle || []).slice(0, 4).map((item) => item.action).join('；')}`,
      `运动：${guide.exercise?.aerobic || ''}`,
      `患者教育：${(guide.education || []).slice(0, 2).join('；')}`,
      `边界：${guide.boundary || ''}`,
    ].join('\n');
    if (!window.confirm(`将安排在 ${formatDateTime(dueAt.toISOString())} 电话随访，并写入以上建议，是否继续？`)) return;
    try {
      await api(`/partner/patients/${encodeURIComponent(state.selectedId)}/follow-up-tasks`, {
        method: 'POST',
        body: JSON.stringify({
          title: `随访：${guide.headline}`,
          note: summary,
          channel: 'phone',
          dueAt: dueAt.toISOString(),
        }),
      });
      toast('已按知识库建议生成随访任务');
      await loadFollowUpTasks();
      await loadWorkbench();
    } catch (err) {
      toast(err.message, true);
    }
  }

  function followUpStatusLabel(status) {
    return { pending: '待开始', in_progress: '跟进中', completed: '已完成', cancelled: '已取消' }[status] || status;
  }

  function renderFollowUpTasks() {
    const target = $('follow-up-task-list');
    if (!target) return;
    const tasks = state.followUpTasks.filter((task) => task.patientId === state.selectedId);
    if (!tasks.length) {
      target.innerHTML = '<p class="muted small">当前患者没有合作方跟进任务。</p>';
      return;
    }
    target.innerHTML = tasks
      .map(
        (task) => `<div class="history-item" data-follow-up-task-id="${escapeHtml(task.id)}">
          <div class="history-item-head">
            <strong>${escapeHtml(task.title)}</strong>
            <span class="status-pill">${escapeHtml(followUpStatusLabel(task.status))}</span>
          </div>
          <p>${escapeHtml(task.note)}</p>
          <p class="muted tiny">${task.channel === 'message' ? '消息' : task.channel === 'visit' ? '上门' : task.channel === 'video' ? '视频' : '电话'} · 截止 ${formatDateTime(task.dueAt)}${task.patientResponse ? ` · 患者回复：${{ confirmed: '已确认', reschedule: '申请改约', declined: '暂不方便' }[task.patientResponse] || task.patientResponse}` : ''}${task.patientPreferredAt ? `（希望改到 ${formatDateTime(task.patientPreferredAt)}）` : ''}${task.completionNote ? ` · ${escapeHtml(task.completionNote)}` : ''}${task.patientRating ? ` · 患者评价：${task.patientRating} 星` : ''}</p>
          <div class="row-actions" style="margin-top:8px">
            ${task.status === 'pending' ? `<button type="button" class="button secondary small" data-task-start="${escapeHtml(task.id)}">开始跟进</button>` : ''}
            ${task.patientResponse === 'reschedule' && task.patientPreferredAt ? `<button type="button" class="button secondary small" data-task-accept="${escapeHtml(task.id)}">采纳改约</button>` : ''}
            ${['pending', 'in_progress'].includes(task.status) ? `<button type="button" class="button primary small" data-task-complete="${escapeHtml(task.id)}">完成跟进</button>` : ''}
          </div>
        </div>`,
      )
      .join('');
    target.querySelectorAll('[data-task-start]').forEach((button) => {
      button.addEventListener('click', () => startFollowUpTask(button.dataset.taskStart));
    });
    target.querySelectorAll('[data-task-complete]').forEach((button) => {
      button.addEventListener('click', () => completeFollowUpTask(button.dataset.taskComplete));
    });
    target.querySelectorAll('[data-task-accept]').forEach((button) => {
      button.addEventListener('click', () => acceptReschedule(button.dataset.taskAccept));
    });
  }

  async function loadFollowUpTasks() {
    try {
      state.followUpTasks = (await api('/partner/follow-up-tasks')) || [];
    } catch (err) {
      state.followUpTasks = [];
    state.workbench = null;
    }
    renderFollowUpTasks();
  }

  async function acceptReschedule(id) {
    try {
      await api(`/partner/follow-up-tasks/${encodeURIComponent(id)}/accept-reschedule`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      toast('已采纳患者改约时间');
      await loadFollowUpTasks();
      await loadWorkbench();
    } catch (err) {
      toast(err.message, true);
    }
  }

  async function startFollowUpTask(id) {
    try {
      await api(`/partner/follow-up-tasks/${encodeURIComponent(id)}/start`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      toast('任务已开始');
      await loadFollowUpTasks();
      await loadWorkbench();
    } catch (err) {
      toast(err.message, true);
    }
  }

  async function completeFollowUpTask(id) {
    const outcomeInput = window.prompt(
      '处理结果：1=已完成，2=患者拒绝，3=无法联系',
      '1',
    );
    if (outcomeInput === null) return;
    const outcome =
      outcomeInput.trim() === '2'
        ? 'declined'
        : outcomeInput.trim() === '3'
          ? 'unable_to_contact'
          : 'completed';
    const note = window.prompt(
      '请填写服务小结（患者已补记录/承诺执行/无法联系等）',
      outcome === 'unable_to_contact'
        ? '多次联系未接通，建议改约或升级医护'
        : '已电话联系，患者承诺补记录',
    );
    if (note === null) return;
    const next = window.prompt('下次联系时间（可选，格式 YYYY-MM-DD HH:mm）', '');
    let nextContactAt;
    if (next) {
      const parsed = new Date(next.trim().replace(' ', 'T') + ':00+08:00');
      if (Number.isFinite(parsed.getTime())) nextContactAt = parsed.toISOString();
    }
    try {
      await api(`/partner/follow-up-tasks/${encodeURIComponent(id)}/complete`, {
        method: 'POST',
        body: JSON.stringify({
          outcome,
          note: note || '已完成跟进',
          serviceSummary: note || '已完成跟进',
          nextContactAt,
        }),
      });
      toast(
        outcome === 'unable_to_contact'
          ? '已记录无法联系，任务已闭环'
          : outcome === 'declined'
            ? '已记录患者拒绝，任务已闭环'
            : '跟进任务已完成',
      );
      await loadFollowUpTasks();
      await loadWorkbench();
    } catch (err) {
      toast(err.message, true);
    }
  }

  async function selectPatient(patientId, withHistory = true) {
    state.escalationTaskId = null;
    state.selectedId = patientId;
    state.partnerMessages = [];
    $('partner-message-thread').innerHTML =
      '<p class="muted small">正在加载该患者的消息…</p>';
    state.lifestyle = null;
    renderAssignments();
    const assignment = state.assignments.find(
      (item) => item.patientId === patientId,
    );
    if (!assignment) {
      renderEmpty();
      return;
    }
    $('empty-state').hidden = true;
    $('patient-view').hidden = false;
    $('patient-name').textContent =
      assignment.patientName || assignment.patientId;
    $('patient-meta').textContent = `服务范围：${scopeList(assignment.scopes) || '—'}`;
    await loadPatientProfile(patientId, assignment.profileConsentActive);
    await loadPatientHealthTrends(patientId);
    const badge = $('consent-badge');
    badge.textContent = assignment.consentActive ? '已授权' : '患者未授权';
    badge.className = `badge ${assignment.consentActive ? 'ok' : 'warn'}`;

    const canLifestyle =
      assignment.consentActive &&
      (assignment.scopes || []).includes('lifestyle');
    const canEngage =
      assignment.consentActive &&
      ((assignment.scopes || []).includes('follow_up') ||
        (assignment.scopes || []).includes('education'));
    // Escalation is a safety channel: any active, consenting service
    // assignment may raise a concern to clinical staff.
    const canEscalate = Boolean(assignment.consentActive);

    $('engagement-form').querySelectorAll('input,textarea,select,button').forEach(
      (element) => {
        element.disabled = !canEngage;
      },
    );
    $('escalation-form')
      .querySelectorAll('input,textarea,select,button')
      .forEach((element) => {
        element.disabled = !canEscalate;
      });
    const canMessage = Boolean(
      assignment.consentActive && assignment.profileConsentActive,
    );
    $('partner-message-form')
      .querySelectorAll('textarea,button')
      .forEach((element) => {
        element.disabled = !canMessage;
      });

    $('lifestyle-prescription-form')
      ?.querySelectorAll('input,textarea,button')
      .forEach((element) => {
        element.disabled = !canLifestyle;
      });
    if (!canLifestyle) {
      $('lifestyle').innerHTML = `<div class="empty" style="grid-column:1/-1;padding:24px"><p>${assignment.consentActive ? '该服务未包含生活方式范围。' : '患者尚未授权第三方健康管理服务，暂不能查看生活方式摘要。'}</p></div>`;
      $('lifestyle-date').textContent = '';
    } else {
      try {
        const result = await api(
          `/partner/patients/${encodeURIComponent(patientId)}/lifestyle`,
        );
        state.lifestyle = result.latest;
        renderLifestyle(result.latest);
      } catch (err) {
        if (err.status !== 401) {
          $('lifestyle').innerHTML = `<div class="empty" style="grid-column:1/-1;padding:24px"><p>${escapeHtml(err.message)}</p></div>`;
        }
      }
    }

    if (canMessage) await loadPartnerMessages(patientId);
    else {
      state.partnerMessages = [];
      $('partner-message-thread').innerHTML =
        '<p class="muted small">患者尚未授权共享姓名、性别、年龄、联系方式等基础信息，暂不能发送消息。请患者先在“我的 → 第三方健康管理服务”中补充授权。</p>';
    }
    const canSuggest = Boolean(
      assignment.consentActive &&
        ((assignment.scopes || []).includes('lifestyle') ||
          (assignment.scopes || []).includes('education')),
    );
    $('partner-suggestion-new').disabled = !canSuggest;
    if (canSuggest) {
      await loadPartnerSuggestions(patientId);
      await loadFollowUpTasks();
      await loadFollowUpGuide(patientId);
    } else {
      state.partnerSuggestions = [];
      state.followUpTasks = [];
      $('partner-suggestion-list').innerHTML =
        '<p class="muted small">该服务未包含生活方式或教育范围，暂不能提交建议。</p>';
    }
    if (withHistory) await loadHistory(patientId);
  }

  function label(value, map) {
    return map[value] || value || '未记录';
  }

  async function loadPatientProfile(patientId, profileConsentActive) {
    const target = $('patient-profile-grid');
    state.patientProfile = null;
    if (!profileConsentActive) {
      target.innerHTML =
        '<p class="muted small">患者尚未授权共享姓名、性别、年龄、联系方式等基础信息。请先由患者在“我的 → 第三方健康管理服务”中授权。</p>';
      return;
    }
    try {
      const profile = await api(
        `/partner/patients/${encodeURIComponent(patientId)}/profile`,
      );
      state.patientProfile = profile;
      target.innerHTML = [
        ['姓名', profile.name],
        ['性别', profile.sex === 'male' ? '男' : profile.sex === 'female' ? '女' : '未填写'],
        ['年龄', profile.age ? `${profile.age} 岁` : '未填写'],
        ['联系方式', profile.contactPhone || '未填写'],
        ['现住址', profile.currentAddress || '未填写'],
        ['身高', profile.heightCm ? `${profile.heightCm} cm` : '未填写'],
        ['体重', profile.weightKg ? `${profile.weightKg} kg` : '未填写'],
        ['BMI', profile.bmi ?? '未填写'],
        ['腰围', profile.waistCm ? `${profile.waistCm} cm` : '未填写'],
        ['吸烟', profile.smokingStatus === 'never' ? '从不' : profile.smokingStatus === 'current' ? '目前吸烟' : profile.smokingStatus === 'former' ? '已戒烟' : '未填写'],
        ['饮酒', profile.alcoholUse === 'none' ? '不饮' : profile.alcoholUse === 'occasional' ? '偶尔' : profile.alcoholUse === 'regular' ? '经常' : '未填写'],
        ['过敏史', (profile.allergies || []).join('、') || '无'],
        ['家族史', (profile.familyHistory || []).join('、') || '无'],
        ['疾病', (profile.diseases || []).map((item) => DISEASE_LABELS[item] || item).join('、') || '未填写'],
        ['管理分类', (profile.managementCategories || []).map((item) => MANAGEMENT_CATEGORY_LABELS[item] || item).join('、') || '未填写'],
      ]
        .map(
          ([label, value]) =>
            `<div class="patient-profile-item"><span>${escapeHtml(label)}</span><strong>${escapeHtml(String(value ?? '—'))}</strong></div>`,
        )
        .join('');
    } catch (err) {
      if (err.status !== 401) {
        target.innerHTML = `<p class="muted small">${escapeHtml(err.message)}</p>`;
      }
    }
  }

  function trendScale(values) {
    const numeric = values.map(Number).filter(Number.isFinite);
    const min = Math.min(...numeric);
    const max = Math.max(...numeric);
    const span = max - min || 1;
    return (value) => Math.round(12 + ((Number(value) - min) / span) * 88);
  }

  function glucoseBarColor(timing) {
    return {
      fasting: '#0f766e',
      pre_meal: '#1d4ed8',
      post_meal_2h: '#b45309',
      random: '#7c3aed',
      bedtime: '#64748b',
      nocturnal: '#475569',
      ogtt_2h: '#0891b2',
    }[timing] || '#94a3b8';
  }

  function glucoseBarLabel(timing) {
    return {
      fasting: '空腹',
      pre_meal: '餐前',
      post_meal_2h: '餐后 2 小时',
      random: '随机',
      bedtime: '睡前',
      nocturnal: '夜间',
      ogtt_2h: 'OGTT 2 小时',
    }[timing] || '时点未记录';
  }

  function trendBars(series, unit, color, label) {
    if (!series || series.length < 2) {
      return `<p class="muted small">${escapeHtml(label)}至少需要 2 次记录才能生成趋势。</p>`;
    }
    const points = series.slice(-7);
    const heightFor = trendScale(points.map((item) => item.value));
    return `
      <div style="margin-top:12px">
        <div class="row-between" style="gap:8px;align-items:center">
          <strong class="small">${escapeHtml(label)}</strong>
          <span class="muted tiny">单位：${escapeHtml(unit)} · 近 90 天</span>
        </div>
        <div style="display:flex;gap:8px;align-items:flex-end;height:150px;margin-top:10px;padding:0 2px" role="img" aria-label="${escapeHtml(label)}趋势">
          ${points.map((item) => {
            const value = Number(item.value);
            return `<div title="${escapeHtml(item.at.slice(0, 10))} · ${escapeHtml(String(value))} ${escapeHtml(unit)}" style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%;gap:4px">
              <div style="width:100%;max-width:28px;height:${heightFor(value)}%;background:${color};border-radius:6px 6px 2px 2px"></div>
              <span style="font-size:9px;color:#64748b;white-space:nowrap;text-align:center"><strong>${escapeHtml(String(value))}</strong><br>${escapeHtml(item.at.slice(5, 10))}</span>
            </div>`;
          }).join('')}
        </div>
      </div>`;
  }

  function bpTrendBars(series) {
    if (!series || series.length < 2) {
      return '<p class="muted small">血压至少需要 2 次记录才能生成趋势。</p>';
    }
    const points = series.slice(-7);
    const heightFor = trendScale(
      points.flatMap((item) => [item.systolic, item.diastolic]),
    );
    return `
      <div style="margin-top:12px">
        <div class="row-between" style="gap:8px;align-items:center">
          <strong class="small">血压</strong>
          <span class="muted tiny">单位：mmHg · 近 90 天</span>
        </div>
        <div style="display:flex;gap:8px;align-items:flex-end;height:150px;margin-top:10px;padding:0 2px" role="img" aria-label="血压趋势柱状图，收缩压和舒张压">
          ${points.map((item) => `<div title="${escapeHtml(item.at.slice(0, 10))} · ${escapeHtml(String(item.systolic))}/${escapeHtml(String(item.diastolic))} mmHg" style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%;gap:4px">
            <div style="display:flex;align-items:flex-end;justify-content:center;gap:3px;width:100%;height:100%">
              <div style="width:42%;max-width:18px;height:${heightFor(item.systolic)}%;background:#0f766e;border-radius:5px 5px 2px 2px"></div>
              <div style="width:42%;max-width:18px;height:${heightFor(item.diastolic)}%;background:#1d4ed8;border-radius:5px 5px 2px 2px"></div>
            </div>
            <span style="font-size:9px;color:#64748b;white-space:nowrap;text-align:center"><strong>${escapeHtml(String(item.systolic))}/${escapeHtml(String(item.diastolic))}</strong><br>${escapeHtml(item.at.slice(5, 10))}</span>
          </div>`).join('')}
        </div>
        <div class="row-actions" style="gap:12px;flex-wrap:wrap">
          <span class="muted tiny"><span style="display:inline-block;width:8px;height:8px;border-radius:4px;background:#0f766e;margin-right:4px"></span>收缩压</span>
          <span class="muted tiny"><span style="display:inline-block;width:8px;height:8px;border-radius:4px;background:#1d4ed8;margin-right:4px"></span>舒张压</span>
        </div>
      </div>`;
  }

  function glucoseTrendBars(series) {
    if (!series || series.length < 2) {
      return '<p class="muted small">血糖至少需要 2 次记录才能生成趋势。</p>';
    }
    const points = series.slice(-7);
    const heightFor = trendScale(points.map((item) => item.value));
    return `
      <div style="margin-top:12px">
        <div class="row-between" style="gap:8px;align-items:center">
          <strong class="small">血糖</strong>
          <span class="muted tiny">单位：mmol/L · 近 90 天</span>
        </div>
        <div style="display:flex;gap:8px;align-items:flex-end;height:150px;margin-top:10px;padding:0 2px" role="img" aria-label="血糖趋势柱状图，按空腹、餐前、餐后2小时区分颜色">
          ${points.map((item) => `<div title="${escapeHtml(item.at.slice(0, 10))} · ${escapeHtml(glucoseBarLabel(item.timing))} · ${escapeHtml(String(item.value))} mmol/L" style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%;gap:4px">
            <div style="width:100%;max-width:28px;height:${heightFor(item.value)}%;background:${glucoseBarColor(item.timing)};border-radius:6px 6px 2px 2px"></div>
            <span style="font-size:9px;color:#64748b;white-space:nowrap;text-align:center"><strong>${escapeHtml(Number(item.value).toFixed(1))}</strong><br>${escapeHtml(item.at.slice(5, 10))}</span>
          </div>`).join('')}
        </div>
        <div class="row-actions" style="gap:12px;flex-wrap:wrap">
          <span class="muted tiny"><span style="display:inline-block;width:8px;height:8px;border-radius:4px;background:#0f766e;margin-right:4px"></span>空腹</span>
          <span class="muted tiny"><span style="display:inline-block;width:8px;height:8px;border-radius:4px;background:#b45309;margin-right:4px"></span>餐后 2 小时</span>
          <span class="muted tiny"><span style="display:inline-block;width:8px;height:8px;border-radius:4px;background:#1d4ed8;margin-right:4px"></span>餐前</span>
        </div>
      </div>`;
  }

  function renderPatientHealthTrends(data) {
    const panel = $('patient-health-trends-panel');
    const target = $('patient-health-trends');
    const badge = $('patient-health-trends-badge');
    panel.hidden = false;
    if (!data.consent) {
      badge.textContent = '未授权';
      badge.className = 'badge warn';
      target.innerHTML =
        '<p class="muted small">患者尚未授权共享健康数据趋势。请患者在本应用“我的 → 第三方健康管理服务”中勾选“健康数据趋势”后，再查看血压、血糖、体重变化。</p>';
      return;
    }
    badge.textContent = '已授权';
    badge.className = 'badge ok';
    const latestBp = data.bloodPressure?.at(-1);
    const latestGlucose = data.glucose?.at(-1);
    const latestWeight = data.weight?.at(-1);
    const bpSeries = (data.bloodPressure || []).map((item) => ({
      at: item.at,
      systolic: item.systolic,
      diastolic: item.diastolic,
    }));
    const glucoseSeries = (data.glucose || []).map((item) => ({
      at: item.at,
      value: item.value,
      timing: item.timing,
    }));
    const weightSeries = (data.weight || []).map((item) => ({
      at: item.at,
      value: item.weightKg,
    }));
    target.innerHTML = `
      <div class="patient-profile-grid">
        <div class="patient-profile-item"><span>最新血压</span><strong>${latestBp ? `${escapeHtml(String(latestBp.systolic))}/${escapeHtml(String(latestBp.diastolic))} mmHg` : '—'}</strong></div>
        <div class="patient-profile-item"><span>最新血糖</span><strong>${latestGlucose ? `${escapeHtml(String(latestGlucose.value))} mmol/L` : '—'}</strong></div>
        <div class="patient-profile-item"><span>最新体重 / BMI</span><strong>${latestWeight ? `${escapeHtml(String(latestWeight.weightKg))} kg${latestWeight.bmi ? ` · BMI ${escapeHtml(String(latestWeight.bmi))}` : ''}` : '—'}</strong></div>
        <div class="patient-profile-item"><span>记录次数</span><strong>血压 ${bpSeries.length} · 血糖 ${glucoseSeries.length} · 体重 ${weightSeries.length}</strong></div>
      </div>
      ${bpTrendBars(bpSeries)}
      ${glucoseTrendBars(glucoseSeries)}
      ${trendBars(weightSeries, 'kg', '#7c3aed', '体重')}
      <p class="muted tiny" style="margin-top:10px">数据来自患者家庭自测，时间窗 90 天；异常值需结合症状、用药和复测判断。</p>`;
  }

  async function loadPatientHealthTrends(patientId) {
    const panel = $('patient-health-trends-panel');
    const target = $('patient-health-trends');
    state.healthTrends = null;
    panel.hidden = false;
    target.innerHTML = '<p class="muted small">正在加载患者健康趋势…</p>';
    try {
      const data = await api(
        `/partner/patients/${encodeURIComponent(patientId)}/health-trends`,
      );
      if (state.selectedId !== patientId) return;
      state.healthTrends = data;
      renderPatientHealthTrends(data);
    } catch (err) {
      if (state.selectedId !== patientId) return;
      $('patient-health-trends-badge').textContent = '不可用';
      $('patient-health-trends-badge').className = 'badge warn';
      target.innerHTML = `<p class="muted small">${escapeHtml(err.message)}</p>`;
    }
  }

  async function loadPartnerMessages(patientId) {
    const requestedPatientId = patientId;
    try {
      const result = await api(
        `/partner/patients/${encodeURIComponent(patientId)}/messages`,
      );
      if (state.selectedId !== requestedPatientId) return;
      state.partnerMessages = result.messages || [];
      renderPartnerMessages(result);
    } catch (err) {
      if (state.selectedId !== requestedPatientId) return;
      state.partnerMessages = [];
      if (err.status !== 401) {
        $('partner-message-thread').innerHTML =
          `<p class="muted small">${escapeHtml(err.message)}</p>`;
      }
    }
  }

  function renderPartnerMessages(result) {
    const target = $('partner-message-thread');
    if (!state.partnerMessages.length) {
      target.innerHTML =
        '<p class="muted small">还没有消息。可以先发送一条生活方式建议或关怀提醒。</p>';
      return;
    }
    target.innerHTML = state.partnerMessages
      .map(
        (item) =>
          `<div class="message-bubble ${item.direction === 'outbound' ? 'outbound' : ''}${item.kind === 'receipt' ? ' receipt' : ''}">${escapeHtml(item.body)}<span class="message-meta">${item.kind === 'receipt' ? '患者已读回执' : item.direction === 'outbound' ? '我发送' : '患者回复'} · ${formatDateTime(item.createdAt)}</span></div>`,
      )
      .join('');
    target.scrollTop = target.scrollHeight;
  }

  async function sendPartnerMessage(event) {
    event.preventDefault();
    if (!state.selectedId) return;
    const input = $('partner-message-input');
    const body = input.value.trim();
    if (!body) return;
    const button = event.submitter;
    if (button) button.disabled = true;
    try {
      await api(
        `/partner/patients/${encodeURIComponent(state.selectedId)}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({ body }),
        },
      );
      input.value = '';
      toast('建议已发送给患者');
      await loadPartnerMessages(state.selectedId);
      await loadNotifications();
    } catch (err) {
      if (err.status !== 401) toast(err.message, true);
    } finally {
      if (button) button.disabled = false;
    }
  }

  function renderLifestyle(record) {
    if (!record) {
      $('lifestyle').innerHTML =
        '<div class="empty" style="grid-column:1/-1;padding:24px"><p>患者尚未提交健康生活方式打卡。</p></div>';
      $('lifestyle-date').textContent = '';
      const psych = $('psych-care-summary');
      if (psych) psych.innerHTML = '<p class="muted small">患者尚未提交睡眠/压力记录；可以先进行关怀沟通，不直接做诊断。</p>';
      return;
    }
    const data = record.data || {};
    const diet = data.diet || {};
    const activity = data.activity || {};
    const sleep = data.sleep || {};
    const stress = data.stress || {};
    const smoking = data.smoking || {};
    const alcohol = data.alcohol || {};
    $('lifestyle-date').textContent = `打卡：${formatDateTime(record.recordedAt)}`;
    const cards = [
      {
        title: '饮食',
        value: `盐：${label(diet.saltLevel, { low: '清淡', medium: '一般', high: '偏咸', unknown: '未记录' })}`,
        sub: `蔬果 ${diet.vegetablesServings ?? '—'} 份/天 · 含糖饮料 ${diet.sugaryDrinksPerWeek ?? '—'} 杯/周`,
      },
      {
        title: '运动',
        value: `${activity.daysPerWeek ?? '—'} 天/周 · ${activity.minutesPerDay ?? '—'} 分钟`,
        sub: `步数 ${activity.stepsPerDay ?? '—'} · 久坐 ${activity.sedentaryHours ?? '—'} 小时/天`,
      },
      {
        title: '吸烟 / 饮酒',
        value: `吸烟：${label(smoking.status, { never: '从不', former: '已戒', current: '目前吸烟', unknown: '未记录' })}`,
        sub: `饮酒：${label(alcohol.frequency, { none: '不饮', occasional: '偶尔', regular: '经常', unknown: '未记录' })}`,
      },
      {
        title: '睡眠 / 压力',
        value: `${sleep.hours ?? '—'} 小时 · ${label(sleep.quality, { good: '好', fair: '一般', poor: '差', unknown: '未记录' })}`,
        sub: `压力自评 ${stress.score ?? '—'}/10`,
      },
    ];
    const psychSummary = $('psych-care-summary');
    if (psychSummary) {
      const sleepLabel = label(sleep.quality, { good: '好', fair: '一般', poor: '差', unknown: '未记录' });
      const stressScore = Number(stress.score);
      const stressText = Number.isFinite(stressScore) ? `${stressScore}/10` : '未记录';
      const needsAttention = sleep.quality === 'poor' || (Number.isFinite(stressScore) && stressScore >= 7);
      psychSummary.innerHTML = `
        <p><strong>最近睡眠：</strong>${escapeHtml(sleep.hours ?? '—')} 小时 · ${sleepLabel}</p>
        <p><strong>压力自评：</strong>${stressText}</p>
        <p class="muted small">${needsAttention ? '睡眠或压力提示需要关注，建议先倾听和询问，必要时升级医护；不要自行诊断。' : '可以围绕睡眠、情绪和家庭支持进行日常关怀。'}</p>
      `;
    }
    $('lifestyle').innerHTML =
      cards
        .map(
          (card) => `<div class="lifestyle-card"><span>${escapeHtml(card.title)}</span><strong>${escapeHtml(card.value)}</strong><small>${escapeHtml(card.sub)}</small></div>`,
        )
        .join('') +
      `<div class="lifestyle-card" style="grid-column:1/-1"><span>患者目标</span><strong>${escapeHtml((data.goals || []).map((item) => LIFESTYLE_GOAL_LABELS[item] || item).join('、') || '未设置')}</strong></div>`;
  }

  async function loadHistory(patientId) {
    try {
      const [engagements, escalations] = await Promise.all([
        api('/partner/engagements'),
        api('/partner/escalations'),
      ]);
      state.engagements = (engagements || []).filter(
        (item) => item.patientId === patientId,
      );
      state.escalations = (escalations || []).filter(
        (item) => item.patientId === patientId,
      );
      renderHistory();
    } catch (err) {
      if (err.status !== 401) toast(err.message, true);
    }
  }

  function renderHistory() {
    $('engagement-list').innerHTML = state.engagements.length
      ? state.engagements
          .map(
            (item) => `<div class="history-item"><div class="history-item-head"><strong>${escapeHtml(label(item.type, { call: '电话', message: '消息', education: '健康教育', psych: '心理关怀' }))}</strong><span class="muted tiny">${formatDateTime(item.createdAt)}</span></div><p>${escapeHtml(item.note)}</p><p>结果：${escapeHtml(label(item.outcome, { completed: '已完成', declined: '拒绝', unable_to_contact: '无法联系' }))}${item.nextAt ? ` · 下次跟进 ${formatDateTime(item.nextAt)}` : ''}</p></div>`,
          )
          .join('')
      : '<p class="muted small">还没有服务记录。</p>';

    $('escalation-list').innerHTML = state.escalations.length
      ? state.escalations
          .map(
            (item) => `<div class="history-item"><div class="history-item-head"><strong>${escapeHtml(item.reason)}</strong><span class="status-pill ${escapeHtml(item.status)}">${item.status === 'open' ? '待医护处理' : '医护已处理'}</span></div><p>${escapeHtml(item.note)}</p><p>${item.urgency === 'urgent' ? '加急' : '常规'} · ${formatDateTime(item.createdAt)}${item.resolution ? ` · 处理：${escapeHtml(label(item.resolution, { contacted: '已联系', follow_up: '转随访', no_action: '无需处理' }))}` : ''}</p>${item.resolutionNote ? `<p>医护备注：${escapeHtml(item.resolutionNote)}</p>` : ''}</div>`,
          )
          .join('')
      : '<p class="muted small">还没有升级记录。</p>';
  }

  async function submitEngagement(event) {
    event.preventDefault();
    if (!state.selectedId) return;
    const type = $('engagement-type').value;
    const outcome = $('engagement-outcome').value;
    const note = $('engagement-note').value.trim();
    const next = $('engagement-next').value;
    if (!note) return;
    const button = event.submitter;
    if (button) button.disabled = true;
    try {
      await api('/partner/engagements', {
        method: 'POST',
        body: JSON.stringify({
          patientId: state.selectedId,
          type,
          outcome,
          note,
          ...(next ? { nextAt: new Date(next).toISOString() } : {}),
        }),
      });
      $('engagement-note').value = '';
      $('engagement-next').value = '';
      toast('服务记录已保存');
      await loadHistory(state.selectedId);
    } catch (err) {
      if (err.status !== 401) toast(err.message, true);
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function submitEscalation(event) {
    event.preventDefault();
    if (!state.selectedId) return;
    const reason = $('escalation-reason').value.trim();
    const note = $('escalation-note').value.trim();
    const urgency = $('escalation-urgency').value;
    if (!reason || !note) return;
    const button = event.submitter;
    if (button) button.disabled = true;
    const linkedTaskId = state.escalationTaskId;
    try {
      await api('/partner/escalations', {
        method: 'POST',
        body: JSON.stringify({
          patientId: state.selectedId,
          reason,
          urgency,
          note,
        }),
      });
      $('escalation-reason').value = '';
      $('escalation-note').value = '';
      if (linkedTaskId) {
        try {
          await api(
            `/partner/follow-up-tasks/${encodeURIComponent(linkedTaskId)}/complete`,
            {
              method: 'POST',
              body: JSON.stringify({
                outcome: 'unable_to_contact',
                note: `已升级医护：${reason}`,
                serviceSummary: '已升级医护，等待处理',
              }),
            },
          );
        } catch {
          // The escalation itself succeeded; keep the task visible if closing fails.
        }
        state.escalationTaskId = null;
        await loadFollowUpTasks();
        await loadWorkbench();
      }
      toast('已升级给医护，请等待处理');
      await loadHistory(state.selectedId);
    } catch (err) {
      if (err.status !== 401) toast(err.message, true);
    } finally {
      if (button) button.disabled = false;
    }
  }

  function initMobileNav() {
    document.querySelectorAll('[data-mobile-target]').forEach((button) => {
      button.addEventListener('click', () => {
        const target = button.dataset.mobileTarget;
        document
          .querySelectorAll('[data-mobile-target]')
          .forEach((item) => item.classList.toggle('active', item === button));
        let id = 'notification-panel';
        if (target === 'notifications') setNotificationExpanded(true);
        if (target === 'requests') {
          id =
            state.partnerRole === 'admin'
              ? 'org-admin-panel'
              : 'member-requests-panel';
        } else if (target === 'assignments') {
          id = 'assignments-panel';
        } else if (target === 'report') {
          id = 'report-panel';
        } else if (target === 'account') {
          id = 'account-panel';
          if ($('account-panel').hidden) $('account-toggle').click();
        }
        const element = $(id);
        if (element && !element.hidden) {
          element.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });
  }

  $('go-service-requests')?.addEventListener('click', () => {
    const target =
      state.partnerRole === 'admin' ? $('org-requests') : $('member-requests');
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  $('report-month').value = currentMonth();
  $('report-month').addEventListener('change', () => loadReport());
  $('report-export').addEventListener('click', exportReport);
  $('mode-login').addEventListener('click', () => showLoginPane('login'));
  $('mode-reset').addEventListener('click', () => showLoginPane('reset'));
  $('forgot-password').addEventListener('click', () => showLoginPane('reset'));
  $('back-to-login').addEventListener('click', () => showLoginPane('login'));
  $('member-login-form').addEventListener('submit', loginMember);
  $('reset-form').addEventListener('submit', resetMemberPassword);
  async function loadPartnerAccountProfile() {
    if (state.mode !== 'member' || !state.token) return;
    try {
      const profile = await api('/account/profile');
      const organization =
        profile.partnerOrganization?.name ??
        profile.organization?.name ??
        state.partnerOrgName ??
        '未绑定';
      const rows = [
        ['姓名', profile.name],
        ['合作方机构', organization],
        ['角色', state.partnerRole === 'admin' ? '机构管理员' : '健康管理师'],
        ['手机号', profile.phone],
        ['最近登录', profile.lastLoginAt ? formatDate(profile.lastLoginAt) : '—'],
        ['近 30 天登录', `${profile.recentLoginCount ?? 0} 次`],
      ];
      $('partner-profile-summary').innerHTML = `
        <div class="account-profile-head">
          <strong>当前登录账号</strong>
          <span class="badge">${escapeHtml(
            state.partnerRole === 'admin' ? '机构管理员' : '健康管理师',
          )}</span>
        </div>
        <dl>${rows
          .map(
            ([label, value]) =>
              `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(String(value ?? '—'))}</dd></div>`,
          )
          .join('')}</dl>`;
      $('partner-profile-summary').hidden = false;
    } catch {
      $('partner-profile-summary').hidden = true;
    }
  }

  $('account-toggle').addEventListener('click', () => {
    $('account-panel').hidden = !$('account-panel').hidden;
    if (!$('account-panel').hidden) void loadPartnerAccountProfile();
  });
  $('account-password-form').addEventListener('submit', changeMemberPassword);
  $('org-assignment-form').addEventListener('submit', createOrgAssignment);
  $('notification-toggle').addEventListener('click', () => {
    setNotificationExpanded($('notification-body').hidden);
  });
  $('notification-read-all').addEventListener('click', readAllNotifications);
  window.setInterval(() => {
    if (state.mode === 'member' && state.token) void loadNotifications();
  }, 30000);
  window.setInterval(() => {
    if (state.mode === 'member' && state.token && state.selectedId && !document.hidden) {
      void loadPartnerMessages(state.selectedId);
    }
  }, 15000);
  $('logout').addEventListener('click', () => logout(false));
  $('refresh').addEventListener('click', () => refreshAll());
  $('engagement-form').addEventListener('submit', submitEngagement);
  $('partner-message-form').addEventListener('submit', sendPartnerMessage);
  $('escalation-form').addEventListener('submit', submitEscalation);

  $('partner-suggestion-new')?.addEventListener('click', () => showSuggestionForm(true));
  $('partner-suggestion-cancel')?.addEventListener('click', () => showSuggestionForm(false));
  $('partner-suggestion-form')?.addEventListener('submit', createPartnerSuggestion);
  $('lifestyle-prescription-form')?.addEventListener('submit', submitLifestylePrescription);
  $('lifestyle-prefill')?.addEventListener('click', () => {
    if (
      lifestyleDraftHasContent() &&
      !window.confirm('将用知识库建议覆盖当前四个领域内容，是否继续？')
    ) {
      return;
    }
    prefillLifestyleFromGuide(state.selectedId, true);
    $('lifestyle-prescription-panel')?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  });
  $('schedule-contact')?.addEventListener('click', () => scheduleContact(state.selectedId));

  document.querySelectorAll('[data-service-target]').forEach((button) => {
    button.addEventListener('click', () => {
      const target = document.getElementById(button.dataset.serviceTarget || '');
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
  document.querySelectorAll('[data-psych-engage]').forEach((button) => {
    button.addEventListener('click', () => {
      const select = $('engagement-type');
      if (select) select.value = 'psych';
      $('engagement-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      $('engagement-note')?.focus();
    });
  });

  document.querySelectorAll('.partner-nav-item').forEach((link) => {
    link.addEventListener('click', () => {
      document.querySelectorAll('.partner-nav-item').forEach((item) => item.classList.remove('active'));
      link.classList.add('active');
      if (link.getAttribute('href') === '#account-panel') {
        const panel = $('account-panel');
        if (panel) panel.hidden = false;
      }
    });
  });

  initMobileNav();

  if (state.mode === 'member' && state.token) {
    showApp();
    refreshAll();
  } else {
    state.mode = 'member';
    showLogin();
  }
})();
