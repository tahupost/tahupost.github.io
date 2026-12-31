import { useCallback, useEffect, useState } from 'react';
import { isElectronDesktop } from '../utils/desktopBridge';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

function checkIsStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  if (isElectronDesktop()) return true;
  const matchesDisplayMode = [
    'standalone',
    'fullscreen',
    'minimal-ui',
    'window-controls-overlay',
  ].some((mode) => window.matchMedia?.(`(display-mode: ${mode})`)?.matches);
  const iosStandalone =
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  const androidTwa =
    typeof document !== 'undefined' && document.referrer.startsWith('android-app://');
  return Boolean(matchesDisplayMode || iosStandalone || androidTwa);
}

function checkIsIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isClassicIOS = /iphone|ipad|ipod/i.test(ua);
  const isIpadOS =
    navigator.platform === 'MacIntel' &&
    typeof navigator.maxTouchPoints === 'number' &&
    navigator.maxTouchPoints > 1;
  return isClassicIOS || isIpadOS;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() =>
    typeof window !== 'undefined' ? window.__SIAKAD_DEFERRED_INSTALL_PROMPT__ ?? null : null,
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => checkIsStandalonePwa());
  const [isIOS] = useState<boolean>(() => checkIsIOSDevice());

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const syncFromWindow = () => {
      if (window.__SIAKAD_ENABLE_PWA__ === false) {
        setDeferredPrompt(null);
        return;
      }
      setDeferredPrompt(window.__SIAKAD_DEFERRED_INSTALL_PROMPT__ ?? null);
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      if (window.__SIAKAD_ENABLE_PWA__ === false) {
        window.__SIAKAD_DEFERRED_INSTALL_PROMPT__ = null;
        setDeferredPrompt(null);
        return;
      }
      const promptEvent = e as BeforeInstallPromptEvent;
      window.__SIAKAD_DEFERRED_INSTALL_PROMPT__ = promptEvent;
      setDeferredPrompt(promptEvent);
    };

    const handleAppInstalled = () => {
      window.__SIAKAD_DEFERRED_INSTALL_PROMPT__ = null;
      setDeferredPrompt(null);
      setIsInstalled(true);
    };

    const standaloneQuery = window.matchMedia?.('(display-mode: standalone)');
    const handleDisplayModeChange = () => {
      setIsInstalled(checkIsStandalonePwa());
    };

    syncFromWindow();
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('siakad-pwa-install-ready', syncFromWindow);
    window.addEventListener('appinstalled', handleAppInstalled);
    standaloneQuery?.addEventListener?.('change', handleDisplayModeChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('siakad-pwa-install-ready', syncFromWindow);
      window.removeEventListener('appinstalled', handleAppInstalled);
      standaloneQuery?.removeEventListener?.('change', handleDisplayModeChange);
    };
  }, []);

  const install = useCallback(async (): Promise<boolean> => {
    const activePrompt =
      deferredPrompt ||
      (typeof window !== 'undefined' ? window.__SIAKAD_DEFERRED_INSTALL_PROMPT__ ?? null : null);
    if (!activePrompt) return false;

    try {
      await activePrompt.prompt();
      const { outcome } = await activePrompt.userChoice;
      if (outcome === 'accepted') {
        if (typeof window !== 'undefined') {
          window.__SIAKAD_DEFERRED_INSTALL_PROMPT__ = null;
        }
        setDeferredPrompt(null);
        return true;
      }
    } catch (err) {
      console.warn('PWA install prompt canceled or failed:', err);
    }
    return false;
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt) && !isInstalled,
    isInstalled,
    isIOS: isIOS && !isInstalled,
    install,
  };
}
