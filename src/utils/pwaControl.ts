import { registerSW } from 'virtual:pwa-register';

/**
 * Manages browser PWA installability & Workbox Service Worker registration.
 *
 * PWA manifest, metadata, and Service Worker are enabled on the main application
 * route (`/` — both login gate and authorized workspace) so PWABuilder.com and
 * browsers can validate and install the app reliably.
 * Shared student report links (`/?id=...` or `/xxxxxxxxxxxx`) and Not Found
 * routes keep PWA installability suppressed.
 */

let swRegistered = false;
let suppressListenerAttached = false;

const suppressBeforeInstallPrompt = (e: Event) => {
  e.preventDefault();
};

function attachPromptSuppression() {
  if (typeof window === 'undefined' || suppressListenerAttached) return;
  window.addEventListener('beforeinstallprompt', suppressBeforeInstallPrompt);
  suppressListenerAttached = true;
}

function detachPromptSuppression() {
  if (typeof window === 'undefined' || !suppressListenerAttached) return;
  window.removeEventListener('beforeinstallprompt', suppressBeforeInstallPrompt);
  suppressListenerAttached = false;
}

export function registerAppServiceWorker(): void {
  if (typeof window === 'undefined' || swRegistered) return;
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;

  swRegistered = true;
  try {
    registerSW({
      immediate: true,
      onRegisterError: () => {
        swRegistered = false;
      },
    });
  } catch {
    swRegistered = false;
  }
}

export function setPwaInstallabilityEnabled(enabled: boolean) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  window.__SIAKAD_ENABLE_PWA__ = enabled;

  const head = document.head;

  if (!enabled) {
    window.__SIAKAD_DEFERRED_INSTALL_PROMPT__ = null;
    attachPromptSuppression();

    // Remove manifest link and PWA capability metas on shared/not-found routes
    head.querySelectorAll('link[rel="manifest"]').forEach((el) => el.remove());
    head
      .querySelectorAll(
        'meta[name="mobile-web-app-capable"], meta[name="apple-mobile-web-app-capable"], meta[name="apple-mobile-web-app-title"]',
      )
      .forEach((el) => el.remove());
    return;
  }

  detachPromptSuppression();

  if (!head.querySelector('link[rel="manifest"]')) {
    const manifestLink = document.createElement('link');
    manifestLink.rel = 'manifest';
    manifestLink.href = `${import.meta.env.BASE_URL}manifest.webmanifest`;
    head.appendChild(manifestLink);
  }

  const isDark = document.documentElement.classList.contains('dark');
  const desiredMetas: [string, string][] = [
    ['mobile-web-app-capable', 'yes'],
    ['apple-mobile-web-app-capable', 'yes'],
    ['apple-mobile-web-app-status-bar-style', isDark ? 'black-translucent' : 'default'],
    ['apple-mobile-web-app-title', 'SIAKAD'],
  ];

  for (const [name, content] of desiredMetas) {
    let meta = head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = name;
      head.appendChild(meta);
    }
    meta.content = content;
  }

  registerAppServiceWorker();
}
