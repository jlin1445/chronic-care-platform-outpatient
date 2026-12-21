(function () {
  'use strict';

  var storage = window.localStorage;
  var LAST_ACCOUNT_KEY = 'partnerLastAccount';
  var form = document.getElementById('wx-login-form');
  var phoneInput = document.getElementById('wx-phone');
  var passwordInput = document.getElementById('wx-password');
  var errorBox = document.getElementById('wx-error');
  var submitButton = document.getElementById('wx-submit');
  var notice = document.getElementById('wx-notice');

  try {
    phoneInput.value = storage.getItem(LAST_ACCOUNT_KEY) || '';
  } catch (_) {
    // Ignore storage restrictions in private mode.
  }
  if (storage.getItem('partnerToken')) {
    window.location.replace('./');
  }

  if (/MicroMessenger/i.test(navigator.userAgent)) {
    notice.textContent = '已检测到微信环境，可以直接登录。';
    notice.className = 'wx-notice';
  }

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function hideError() {
    errorBox.hidden = true;
    errorBox.textContent = '';
  }

  async function readJson(response) {
    try {
      return await response.json();
    } catch (_) {
      return {};
    }
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    hideError();

    var phone = phoneInput.value.trim();
    var password = passwordInput.value;
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      showError('请输入 11 位合作方人员手机号');
      phoneInput.focus();
      return;
    }
    if (password.length < 8) {
      showError('密码至少 8 位');
      passwordInput.focus();
      return;
    }

    submitButton.disabled = true;
    submitButton.textContent = '登录中…';
    try {
      var response = await fetch('/v1/auth/password/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: phone, password: password }),
        cache: 'no-store',
      });
      var body = await readJson(response);
      if (!response.ok) {
        if (response.status === 401) {
          throw new Error('手机号或密码不正确。');
        }
        if (response.status === 429) {
          throw new Error('登录尝试过于频繁，请稍后再试。');
        }
        throw new Error(body.message || '登录失败，请稍后重试。');
      }
      if (!body.user || body.user.role !== 'health_manager') {
        throw new Error('该账号不是合作方健康管理师账号，请使用合作方人员账号登录。');
      }

      storage.setItem(LAST_ACCOUNT_KEY, phone);
      storage.setItem('partnerMode', 'member');
      storage.setItem('partnerToken', body.accessToken || '');
      storage.setItem('partnerMemberName', body.user.name || '');
      storage.setItem('partnerRole', body.user.partnerRole || '');
      storage.setItem('partnerOrgName', body.user.partnerOrgName || '');
      passwordInput.value = '';
      window.location.replace('./');
    } catch (error) {
      showError(error instanceof Error ? error.message : '登录失败，请稍后重试。');
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = '微信 H5 登录';
    }
  });
})();
