import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

export const APP_VERSION = '5.4.6';

let registration: ServiceWorkerRegistration | null = null;
let updateSW: ((reloadPage?: boolean) => Promise<void>) | null = null;
let updateReady = false;
let reloadingForUpdate = false;
let hadServiceWorkerController = false;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function registerPwa(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  hadServiceWorkerController = Boolean(navigator.serviceWorker.controller);
  updateSW = registerSW({
    immediate: true,
    onRegisteredSW(_url, nextRegistration) {
      registration = nextRegistration ?? null;
      void registration?.update().catch(() => undefined);
      window.setInterval(() => {
        void registration?.update().catch(() => undefined);
      }, 5 * 60 * 1000);
    },
    onNeedRefresh() {
      updateReady = true;
      window.dispatchEvent(new Event('cc:pwa-update-ready'));
      // This build contains a consent-scope fix. Apply it automatically so
      // users do not keep submitting the old invalid payload from a cached
      // bundle. The reload only happens after the new worker is waiting.
      window.setTimeout(() => {
        void updateSW?.(true).catch(() => undefined);
      }, 1200);
    },
    onOfflineReady() {
      window.dispatchEvent(new Event('cc:pwa-offline-ready'));
    },
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // The first install also fires controllerchange. Do not reload the page
    // in that case: it can wipe a login form the patient is already filling.
    if (!hadServiceWorkerController) {
      hadServiceWorkerController = true;
      return;
    }
    if (reloadingForUpdate) return;
    reloadingForUpdate = true;
    window.location.reload();
  });
}

export async function checkForAppUpdate(): Promise<
  'unsupported' | 'latest' | 'ready'
> {
  if (!registration) return 'unsupported';
  try {
    await registration.update();
  } catch {
    return 'latest';
  }
  await new Promise((resolve) => setTimeout(resolve, 1200));
  return registration.waiting || updateReady ? 'ready' : 'latest';
}

export async function applyAppUpdate(): Promise<void> {
  if (updateSW) {
    await updateSW(true);
    return;
  }
  window.location.reload();
}

export function useInstallPrompt() {
  const [event, setEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const onBeforeInstall = (raw: Event) => {
      raw.preventDefault();
      setEvent(raw as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setEvent(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  async function install(): Promise<boolean> {
    if (!event) return false;
    await event.prompt();
    const choice = await event.userChoice;
    if (choice.outcome === 'accepted') setEvent(null);
    return choice.outcome === 'accepted';
  }

  return { available: Boolean(event), installed, install };
}

