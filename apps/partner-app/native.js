/* Capacitor bridge and native-only UX for the static partner workbench. */
(function () {
  'use strict';

  const native = Boolean(
    window.Capacitor && window.Capacitor.isNativePlatform
      ? window.Capacitor.isNativePlatform()
      : false,
  );
  window.__PARTNER_NATIVE__ = native;
  if (!native) return;

  const API_BASE = 'https://care.jlin10254.ccwu.cc/v1';
  window.__PARTNER_API_BASE__ = API_BASE;

  // The static app uses absolute /v1 URLs. In a Capacitor WebView those would
  // target https://localhost; rewrite only API paths to the production origin.
  const nativeFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    if (typeof input === 'string' && input.startsWith('/v1')) {
      input = API_BASE + input.slice(3);
    }
    return nativeFetch(input, init);
  };

  const cap = window.Capacitor;
  const plugin = (name) => cap.registerPlugin(name);
  const App = plugin('App');
  const StatusBar = plugin('StatusBar');
  const SplashScreen = plugin('SplashScreen');
  const Filesystem = plugin('Filesystem');
  const Share = plugin('Share');
  const AppInstaller = plugin('AppInstaller');

  function setupPartnerAppUpdate() {
    const card = document.getElementById('partner-app-update');
    const current = document.getElementById('partner-app-current');
    const message = document.getElementById('partner-app-message');
    const button = document.getElementById('partner-app-update-button');
    if (!card || !current || !message || !button) return;
    card.hidden = false;

    let release = null;
    let currentCode = 0;
    let busy = false;

    function setMessage(text, isError) {
      message.textContent = text || '';
      message.style.color = isError ? '#b91c1c' : '';
    }

    function setButton(label, disabled) {
      button.textContent = label;
      button.disabled = Boolean(disabled);
    }

    async function loadCurrent() {
      try {
        const info = await App.getInfo();
        currentCode = Number(info.build || 0);
        current.textContent = `当前版本 ${info.version || '—'}（${info.build || '—'}）`;
      } catch (_) {
        current.textContent = '当前版本未知';
      }
    }

    async function check() {
      if (busy) return;
      busy = true;
      setMessage('');
      setButton('检查中…', true);
      try {
        await loadCurrent();
        const response = await fetch(`${API_BASE}/app/partner-version?t=${Date.now()}`, {
          cache: 'no-store',
        });
        if (!response.ok) throw new Error(`版本信息获取失败（${response.status}）`);
        const contentType = response.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          throw new Error('版本服务地址异常，请稍后重试');
        }
        const data = await response.json();
        if (!data || !data.versionCode || !data.apkUrl) {
          throw new Error('版本信息不完整');
        }
        if (Number(data.versionCode) <= currentCode) {
          release = null;
          setMessage('已是最新版本。');
          setButton('检查更新', false);
          return;
        }
        release = data;
        setMessage(`发现新版本 ${data.versionName}。升级会保留登录状态和服务记录。`);
        setButton('下载并安装', false);
      } catch (err) {
        setMessage(err && err.message ? err.message : '检查更新失败', true);
        setButton('检查更新', false);
      } finally {
        busy = false;
      }
    }

    async function install() {
      if (!release || busy) return;
      busy = true;
      setMessage('正在下载最新安装包，请保持网络连接。');
      setButton('下载中…', true);
      const filePath = `updates/partner-${release.versionCode}.apk`;
      try {
        await Filesystem.mkdir({
          path: 'updates',
          directory: 'CACHE',
          recursive: true,
        }).catch(function () {});
        let downloaded = false;
        let lastError = null;
        for (let attempt = 1; attempt <= 3; attempt += 1) {
          try {
            if (attempt > 1) {
              setMessage(`第 ${attempt} 次尝试下载，请保持网络连接。`);
              await Filesystem.deleteFile({
                path: filePath,
                directory: 'CACHE',
              }).catch(function () {});
            }
            await Filesystem.downloadFile({
              url: release.apkUrl,
              path: filePath,
              directory: 'CACHE',
            });
            downloaded = true;
            break;
          } catch (err) {
            lastError = err;
            if (attempt < 3) {
              await new Promise(function (resolve) {
                window.setTimeout(resolve, 800 * attempt);
              });
            }
          }
        }
        if (!downloaded) throw lastError || new Error('安装包下载失败');
        const local = await Filesystem.getUri({
          path: filePath,
          directory: 'CACHE',
        });
        setMessage('正在打开系统安装器。如提示“未知来源”，请允许本应用安装未知应用后重试。');
        setButton('安装中…', true);
        await AppInstaller.install({ path: local.uri });
      } catch (err) {
        setMessage(
          err && err.message
            ? `${err.message}。请重试；仍失败可用手机浏览器打开下载地址。`
            : '下载或安装失败，请重试。',
          true,
        );
        setButton('下载并安装', false);
      } finally {
        busy = false;
      }
    }

    button.addEventListener('click', function () {
      if (release) void install();
      else void check();
    });
    void loadCurrent();
  }

  function base64FromBlob(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        resolve(result.includes(',') ? result.split(',')[1] : result);
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  window.__partnerSaveBlob = async function (blob, filename) {
    const safeName = String(filename || 'partner-file').replace(
      /[\\/:*?"<>|]/g,
      '-',
    );
    const written = await Filesystem.writeFile({
      path: `downloads/${safeName}`,
      data: await base64FromBlob(blob),
      directory: 'CACHE',
      recursive: true,
    });
    await Share.share({
      title: safeName,
      text: '顺心健康合作方导出文件',
      url: written.uri,
      dialogTitle: '保存或分享文件',
    });
    return true;
  };

  void (async function initNativeShell() {
    try {
      await StatusBar.setOverlaysWebView({ overlay: false });
      await StatusBar.setBackgroundColor({ color: '#0f766e' });
      await StatusBar.setStyle({ style: 'DARK' });
    } catch (_) {}
    try {
      await SplashScreen.hide();
    } catch (_) {}
    try {
      await App.addListener('backButton', function (event) {
        if (event.canGoBack) window.history.back();
        else void App.exitApp();
      });
    } catch (_) {}
    setupPartnerAppUpdate();
  })();

  function el(tag, style, text) {
    const node = document.createElement(tag);
    if (style) node.setAttribute('style', style);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function openDeveloperGate() {
    const tokenKey = 'cc.partner.developer.token.v1';
    let token = '';
    try {
      token = sessionStorage.getItem(tokenKey) || '';
    } catch (_) {}

    const overlay = el(
      'div',
      'position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:16px',
    );
    const panel = el(
      'div',
      'width:100%;max-width:440px;max-height:90vh;overflow:auto;background:#fff;border-radius:18px;padding:20px;box-shadow:0 24px 80px rgba(0,0,0,.25);font:14px/1.5 system-ui,-apple-system,"Microsoft YaHei",sans-serif;color:#0f172a',
    );
    overlay.appendChild(panel);

    function close() {
      overlay.remove();
    }

    function header(title) {
      const row = el(
        'div',
        'display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px',
      );
      row.appendChild(el('h2', 'margin:0;font-size:20px', title));
      const button = el(
        'button',
        'border:0;background:#f1f5f9;border-radius:10px;padding:8px 12px;font:inherit;color:#334155',
        '关闭',
      );
      button.addEventListener('click', close);
      row.appendChild(button);
      panel.appendChild(row);
      return row;
    }

    function message(text, color) {
      const box = el(
        'p',
        `margin:10px 0;padding:10px 12px;border-radius:10px;background:${color || '#f1f5f9'};color:#0f172a;font-size:13px`,
        text,
      );
      panel.appendChild(box);
      return box;
    }

    function renderDiagnostics(diag) {
      panel.innerHTML = '';
      header('开发者诊断');
      message('开发者身份已验证', '#dcfce7');
      const rows = [
        ['APP 版本', '2026.11.15'],
        ['运行平台', 'Android 原生'],
        ['API', API_BASE],
        ['合作方会话', localStorage.getItem('partnerToken') ? '已登录（仅状态）' : '未登录'],
        ['环境', diag.server.environment],
        ['API 版本', diag.server.version],
        ['Node', diag.server.node],
        ['租户', diag.server.tenantId],
        ['机构 / 中心', `${diag.server.organizations} / ${diag.server.centers}`],
        ['持久化', diag.server.persistence],
        ['运行时长', `${diag.server.uptimeSeconds} 秒`],
        ['令牌到期', new Date(diag.expiresAt).toLocaleString('zh-CN')],
      ];
      rows.forEach(function ([label, value]) {
        const row = el(
          'div',
          'display:flex;justify-content:space-between;gap:12px;padding:6px 0;border-bottom:1px solid #f1f5f9;font-size:13px',
        );
        row.appendChild(el('span', 'color:#64748b', label));
        row.appendChild(el('strong', 'text-align:right;word-break:break-all', String(value)));
        panel.appendChild(row);
      });
      const note = el(
        'p',
        'color:#64748b;font-size:12px;margin:14px 0 0',
        '此面板不调用患者数据、管理后台或合作方业务接口；不会绕过合作方权限。',
      );
      panel.appendChild(note);
    }

    async function loadDiagnostics(nextToken) {
      const response = await fetch(`${API_BASE}/developer/diagnostics`, {
        headers: { Authorization: `Bearer ${nextToken}` },
        cache: 'no-store',
      });
      if (!response.ok) {
        if (response.status === 401) {
          try {
            sessionStorage.removeItem(tokenKey);
          } catch (_) {}
        }
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message || `诊断失败（${response.status}）`);
      }
      renderDiagnostics(await response.json());
    }

    function renderVerify() {
      panel.innerHTML = '';
      header('开发者身份验证');
      message(
        '此入口仅用于构建、接口和环境诊断。访问密钥由后端验证，不会写入 APK；令牌只保存在本次应用会话中。',
        '#f8fafc',
      );
      const field = el('label', 'display:block;margin:12px 0');
      field.appendChild(el('span', 'display:block;font-size:12px;color:#64748b;margin-bottom:6px', '开发者访问密钥'));
      const input = el(
        'input',
        'box-sizing:border-box;width:100%;border:1px solid #cbd5e1;border-radius:10px;padding:11px 12px;font:inherit',
      );
      input.type = 'password';
      input.placeholder = '由系统管理员配置';
      input.autocomplete = 'off';
      field.appendChild(input);
      panel.appendChild(field);
      const button = el(
        'button',
        'width:100%;border:0;border-radius:10px;padding:11px;background:#0f766e;color:#fff;font:inherit;font-weight:600',
        '验证开发者身份',
      );
      const error = el(
        'p',
        'display:none;margin:10px 0;padding:10px 12px;border-radius:10px;background:#fef2f2;color:#b91c1c;font-size:13px',
      );
      panel.appendChild(button);
      panel.appendChild(error);
      panel.appendChild(
        el(
          'p',
          'color:#64748b;font-size:12px;margin:12px 0 0',
          '连续点击合作方工作台品牌图标 7 次可再次打开此入口。',
        ),
      );

      button.addEventListener('click', async function () {
        const accessKey = input.value.trim();
        if (accessKey.length < 16) {
          error.textContent = '开发者访问密钥至少 16 位';
          error.style.display = 'block';
          return;
        }
        button.disabled = true;
        button.textContent = '验证中…';
        error.style.display = 'none';
        try {
          const response = await fetch(`${API_BASE}/developer/verify`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              accessKey,
              appVersion: '2026.11.15',
              deviceLabel: navigator.userAgent.slice(0, 120),
            }),
          });
          const body = await response.json().catch(() => ({}));
          if (!response.ok || !body.token) {
            throw new Error(body.message || `验证失败（${response.status}）`);
          }
          token = body.token;
          try {
            sessionStorage.setItem(tokenKey, token);
          } catch (_) {}
          await loadDiagnostics(token);
        } catch (err) {
          error.textContent = err.message || '开发者身份验证失败';
          error.style.display = 'block';
          button.disabled = false;
          button.textContent = '验证开发者身份';
        }
      });
    }

    document.body.appendChild(overlay);
    if (token) {
      loadDiagnostics(token).catch(function (err) {
        renderVerify();
        setTimeout(function () {
          const box = panel.querySelector('p');
          if (box) box.textContent = err.message || box.textContent;
        }, 0);
      });
    } else {
      renderVerify();
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    const brand = document.querySelector('.brand-mark') || document.querySelector('.brand');
    if (!brand) return;
    let taps = 0;
    let timer;
    brand.addEventListener('click', function () {
      taps += 1;
      clearTimeout(timer);
      timer = setTimeout(function () {
        taps = 0;
      }, 3000);
      if (taps >= 7) {
        taps = 0;
        clearTimeout(timer);
        openDeveloperGate();
      }
    });
  });
})();
