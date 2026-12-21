import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('root element not found');
createRoot(root).render(<App />);
if (
  import.meta.env.PROD &&
  !Capacitor.isNativePlatform() &&
  import.meta.env.BASE_URL === '/m/' &&
  'serviceWorker' in navigator
) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/m/sw-mobile.js');
  });
}

if (Capacitor.isNativePlatform()) {
  document.documentElement.classList.add('native-app');
  void (async () => {
    try {
      await StatusBar.setOverlaysWebView({ overlay: false });
      await StatusBar.setBackgroundColor({ color: '#0f766e' });
      await StatusBar.setStyle({ style: Style.Dark });
    } catch {
      // Best effort across Android WebView/status-bar combinations.
    }
    try {
      await SplashScreen.hide();
    } catch {
      // Splash auto-hides even when the plugin is unavailable.
    }
  })();
}
