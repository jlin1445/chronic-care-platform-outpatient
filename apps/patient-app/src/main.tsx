import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { registerPwa } from './pwa';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('root element not found');

createRoot(root).render(<App />);

if (import.meta.env.PROD && !Capacitor.isNativePlatform()) {
  registerPwa();
}

if (Capacitor.isNativePlatform()) {
  document.documentElement.classList.add('native-app');
  void (async () => {
    try {
      await StatusBar.setOverlaysWebView({ overlay: false });
      await StatusBar.setBackgroundColor({ color: '#0f766e' });
      await StatusBar.setStyle({ style: Style.Dark });
    } catch {
      // Status bar APIs are best-effort across Android versions.
    }
    try {
      await SplashScreen.hide();
    } catch {
      // The splash plugin may be unavailable in older WebView shells.
    }
  })();
}

