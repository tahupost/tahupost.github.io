/**
 * Dynamically enables or disables browser PWA installability (manifest link, web-app meta tags,
 * service worker registration, and `beforeinstallprompt` suppression).
 *
 * PWA installability is ONLY enabled when an authorized user is inside the main application.
 * It stays disabled on the login/unauthenticated landing page, shared student report links,
 * and Not Found screens.
 */

let pwaEnabled = false;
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

export function setPwaInstallabilityEnabled(enabled: boolean) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  pwaEnabled = enabled;
  window.__SIAKAD_ENABLE_PWA__ = enabled;

  const head = document.head;

  if (!enabled) {
    attachPromptSuppression();

    // Remove manifest link and PWA capability metas so browsers do not offer PWA install
    head.querySelectorAll('link[rel="manifest"]').forEach((el) => el.remove());
    head
      .querySelectorAll(
        'meta[name="mobile-web-app-capable"], meta[name="apple-mobile-web-app-capable"], meta[name="apple-mobile-web-app-title"]',
      )
      .forEach((el) => el.remove());
    return;
  }

  // Enable PWA installability for authorized main-app session
  detachPromptSuppression();

  if (!head.querySelector('link[rel="manifest"]')) {
    const manifestLink = document.createElement('link');
    manifestLink.rel = 'manifest';
    manifestLink.href = '/manifest.webmanifest';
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

  if (!swRegistered && 'serviceWorker' in navigator && window.isSecureContext) {
    swRegistered = true;
    const register = () => {
      if (!pwaEnabled) return;
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
        swRegistered = false;
      });
    };
    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register, { once: true });
    }
  }
}
