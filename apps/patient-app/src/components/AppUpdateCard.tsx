import { useEffect, useState } from 'react';
import { App as NativeApp } from '@capacitor/app';
import { registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import {
  APP_VERSION,
  applyAppUpdate,
  checkForAppUpdate,
} from '../pwa';
import { isNativeApp } from '../core/fileDelivery';
import { apiBaseUrl } from '../api/client';

interface ReleaseInfo {
  versionCode: number;
  versionName: string;
  apkUrl: string;
  sha256?: string;
  notes?: string;
}

interface AppInstallerPlugin {
  install(options: { path: string }): Promise<{ opened: boolean }>;
}

const AppInstaller = registerPlugin<AppInstallerPlugin>('AppInstaller');
const RELEASE_URL = `${apiBaseUrl()}/app/patient-version`;

function NativeAppUpdateCard() {
  const [status, setStatus] = useState<
    'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'installing'
  >('idle');
  const [release, setRelease] = useState<ReleaseInfo | null>(null);
  const [error, setError] = useState('');
  const [currentVersion, setCurrentVersion] = useState(APP_VERSION);

  useEffect(() => {
    void NativeApp.getInfo()
      .then((info) => {
        setCurrentVersion(info.version ? `${info.version}（${info.build}）` : APP_VERSION);
      })
      .catch(() => undefined);
  }, []);

  async function check() {
    setStatus('checking');
    setError('');
    setRelease(null);
    try {
      const info = await NativeApp.getInfo();
      const currentCode = Number(info.build ?? 0);
      const response = await fetch(`${RELEASE_URL}?t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(`版本信息获取失败（${response.status}）`);
      const contentType = response.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) {
        throw new Error('版本服务地址异常，请安装最新安装包后重试');
      }
      const data = (await response.json()) as ReleaseInfo;
      if (!data?.versionCode || !data?.apkUrl) {
        throw new Error('版本信息不完整');
      }
      if (Number(data.versionCode) <= currentCode) {
        setStatus('latest');
        return;
      }
      setRelease(data);
      setStatus('available');
    } catch (err) {
      setError(err instanceof Error ? err.message : '检查更新失败');
      setStatus('idle');
    }
  }

  async function install() {
    if (!release) return;
    setError('');
    setStatus('downloading');
    const fileName = `patient-${release.versionCode}.apk`;
    const filePath = `updates/${fileName}`;
    try {
      await Filesystem.mkdir({
        path: 'updates',
        directory: Directory.Cache,
        recursive: true,
      }).catch(() => undefined);
      await Filesystem.downloadFile({
        url: release.apkUrl,
        path: filePath,
        directory: Directory.Cache,
      });
      const local = await Filesystem.getUri({
        path: filePath,
        directory: Directory.Cache,
      });
      setStatus('installing');
      await AppInstaller.install({ path: local.uri });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : '安装失败。请允许本应用安装未知应用后重试。',
      );
      setStatus('available');
    }
  }

  return (
    <section className="card">
      <div className="row-between">
        <div>
          <h2 className="card-title">安卓客户端</h2>
          <p className="muted small" style={{ margin: '4px 0 0' }}>
            当前版本 {currentVersion}
          </p>
        </div>
        {status === 'available' ? (
          <button type="button" className="btn btn-primary" onClick={() => void install()}>
            下载并安装
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void check()}
            disabled={status === 'checking' || status === 'downloading' || status === 'installing'}
          >
            {status === 'checking'
              ? '检查中…'
              : status === 'downloading'
                ? '下载中…'
                : status === 'installing'
                  ? '安装中…'
                  : '检查更新'}
          </button>
        )}
      </div>

      {status === 'latest' ? (
        <p className="muted small" style={{ margin: '8px 0 0' }}>
          已是最新版本。
        </p>
      ) : null}
      {status === 'available' && release ? (
        <p className="muted small" style={{ margin: '8px 0 0' }}>
          发现新版本 {release.versionName}。升级会保留健康记录和登录状态。
        </p>
      ) : null}
      {status === 'downloading' ? (
        <p className="muted small" style={{ margin: '8px 0 0' }}>
          正在下载最新安装包，请保持网络连接。
        </p>
      ) : null}
      {status === 'installing' ? (
        <p className="muted small" style={{ margin: '8px 0 0' }}>
          正在打开系统安装器。如提示“未知来源”，请允许本应用安装未知应用后重试。
        </p>
      ) : null}
      {error ? (
        <p className="small" style={{ margin: '8px 0 0', color: '#b91c1c' }}>
          {error}
        </p>
      ) : null}
    </section>
  );
}

export function AppUpdateCard() {
  const [status, setStatus] = useState<
    'idle' | 'checking' | 'latest' | 'ready' | 'unsupported'
  >('idle');

  useEffect(() => {
    const onReady = () => setStatus('ready');
    window.addEventListener('cc:pwa-update-ready', onReady);
    return () => window.removeEventListener('cc:pwa-update-ready', onReady);
  }, []);

  if (isNativeApp()) {
    return <NativeAppUpdateCard />;
  }

  async function check() {
    setStatus('checking');
    setStatus(await checkForAppUpdate());
  }

  return (
    <section className="card">
      <div className="row-between">
        <div>
          <h2 className="card-title">版本更新</h2>
          <p className="muted small" style={{ margin: '4px 0 0' }}>
            当前版本 {APP_VERSION}
          </p>
        </div>
        {status === 'ready' ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void applyAppUpdate()}
          >
            立即更新
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void check()}
            disabled={status === 'checking'}
          >
            {status === 'checking' ? '检查中…' : '检查更新'}
          </button>
        )}
      </div>
      {status === 'latest' ? (
        <p className="muted small" style={{ margin: '8px 0 0' }}>
          已是最新版本。
        </p>
      ) : status === 'unsupported' ? (
        <p className="muted small" style={{ margin: '8px 0 0' }}>
          当前浏览器不支持自动更新，请刷新页面。
        </p>
      ) : status === 'ready' ? (
        <p className="muted small" style={{ margin: '8px 0 0' }}>
          新版本已下载，点击“立即更新”后生效。
        </p>
      ) : null}
    </section>
  );
}
