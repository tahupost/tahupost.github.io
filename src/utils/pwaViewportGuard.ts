/**
 * Guards installed PWAs (standalone / fullscreen / minimal-ui / TWA) against
 * browser "Desktop site" ("Situs desktop") viewport overrides on mobile devices.
 *
 * When a user enables "Desktop site" in Chrome/Edge on Android, Chromium often
 * applies that override to the installed PWA on the same origin as well,
 * forcing a 980px–1280px virtual desktop layout viewport onto a ~360–430px phone.
 *
 * This guard:
 * 1. ONLY runs when the app is launched as an installed PWA on a touch device
 *    (never alters normal browser tabs or real desktop/laptop PWAs).
 * 2. First attempts to restore the real device CSS width via explicit viewport meta.
 * 3. If the browser still forces an inflated desktop layout viewport
 *    (layoutWidth > actualScreenWidth * 1.12), compensates with exact root CSS zoom
 *    and marks `data-pwa-desktop-override="true"` so the mobile shell, typography,
 *    dropdowns, and touch targets remain 1:1 native mobile.
 */

const BASE_VIEWPORT = 'width=device-width, initial-scale=1.0, viewport-fit=cover';
const OVERRIDE_RATIO_THRESHOLD = 1.12;
const MAX_SAFE_ZOOM = 3.5;

let initialized = false;
let currentZoom = 1;
let isSyncing = false;

export function isRunningInPwaMode(): boolean {
  if (typeof window === 'undefined') return false;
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
  return matchesDisplayMode || iosStandalone || androidTwa;
}

function isTouchCapableDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.matchMedia?.('(pointer: coarse)')?.matches ||
      window.matchMedia?.('(any-pointer: coarse)')?.matches ||
      (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0),
  );
}

function getActualCssScreenWidth(layoutW: number, layoutH: number): number {
  const sw = window.screen?.width || 0;
  const sh = window.screen?.height || 0;
  if (sw <= 0 || sh <= 0) return sw;
  const minDim = Math.min(sw, sh);
  const maxDim = Math.max(sw, sh);
  const isLandscape = layoutW > layoutH;
  return isLandscape ? maxDim : minDim;
}

function setViewportMetaContent(content: string): void {
  if (typeof document === 'undefined') return;
  let meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'viewport';
    document.head.appendChild(meta);
  }
  if (meta.getAttribute('content') !== content) {
    meta.setAttribute('content', content);
  }
}

function clearOverride(restoreViewportMeta = false): void {
  const root = document.documentElement;
  currentZoom = 1;
  root.style.zoom = '';
  root.style.removeProperty('--pwa-desktop-zoom');
  root.style.removeProperty('--pwa-viewport-w');
  root.style.removeProperty('--pwa-viewport-h');
  delete root.dataset.pwaDesktopOverride;
  delete root.dataset.pwaRealMobile;
  if (restoreViewportMeta && !root.dataset.viewportLocked) {
    setViewportMetaContent(BASE_VIEWPORT);
  }
}

export function syncPwaDesktopSiteGuard(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || isSyncing) return;
  isSyncing = true;
  try {
    const root = document.documentElement;
    if (!isRunningInPwaMode() || !isTouchCapableDevice()) {
      if (root.dataset.pwaDesktopOverride === 'true') {
        clearOverride(false);
      }
      return;
    }

    // Temporarily clear zoom synchronously before measuring so repeated resize events never compound
    const prevZoom = root.style.zoom;
    if (prevZoom) {
      root.style.zoom = '';
    }

    const rawLayoutW = window.innerWidth || root.clientWidth || 0;
    const rawLayoutH = window.innerHeight || root.clientHeight || 0;
    const actualScreenW = getActualCssScreenWidth(rawLayoutW, rawLayoutH);

    // Only activate when screen is mobile/compact tablet (< 1024 CSS px) AND browser inflated viewport
    const isInflatedDesktopViewport =
      actualScreenW > 0 &&
      actualScreenW < 1024 &&
      rawLayoutW > actualScreenW * OVERRIDE_RATIO_THRESHOLD;

    if (!isInflatedDesktopViewport) {
      clearOverride(false);
      return;
    }

    // Step 1: Attempt explicit device-pixel-matched viewport meta (restores native mobile on browsers that honor it)
    const targetW = Math.round(actualScreenW);
    setViewportMetaContent(
      `width=${targetW}, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, viewport-fit=cover`,
    );

    // Re-read after viewport update
    const afterLayoutW = window.innerWidth || root.clientWidth || rawLayoutW;
    const afterLayoutH = window.innerHeight || root.clientHeight || rawLayoutH;
    if (afterLayoutW <= actualScreenW * OVERRIDE_RATIO_THRESHOLD) {
      clearOverride(false);
      return;
    }

    // Step 2: Browser is strictly enforcing Desktop Site viewport (e.g., 980px/1024px) — compensate mathematically
    const zoomFactor = Math.min(
      MAX_SAFE_ZOOM,
      Math.max(OVERRIDE_RATIO_THRESHOLD, afterLayoutW / actualScreenW),
    );
    currentZoom = zoomFactor;
    const zoomStr = zoomFactor.toFixed(4);
    root.dataset.pwaDesktopOverride = 'true';
    root.dataset.pwaRealMobile = actualScreenW < 1024 ? 'true' : 'false';
    root.style.zoom = zoomStr;
    root.style.setProperty('--pwa-desktop-zoom', zoomStr);
    root.style.setProperty('--pwa-viewport-w', `${targetW}px`);
    root.style.setProperty('--pwa-viewport-h', `${Math.round(afterLayoutH / zoomFactor)}px`);
  } finally {
    isSyncing = false;
  }
}

export function getRootCssZoom(): number {
  if (typeof document === 'undefined') return 1;
  if (document.documentElement.dataset.pwaDesktopOverride !== 'true') return 1;
  const parsed = Number.parseFloat(document.documentElement.style.zoom || '');
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return currentZoom > 0 ? currentZoom : 1;
}

export function getEffectiveViewportWidth(): number {
  if (typeof window === 'undefined') return 1024;
  const zoom = getRootCssZoom();
  const rawW = window.innerWidth || document.documentElement.clientWidth || 1024;
  return zoom > 1 ? Math.round(rawW / zoom) : rawW;
}

export function initPwaViewportGuard(): void {
  if (typeof window === 'undefined' || initialized) return;
  initialized = true;

  syncPwaDesktopSiteGuard();
  window.requestAnimationFrame(() => {
    syncPwaDesktopSiteGuard();
  });

  let resizeRaf: number | null = null;
  const scheduleSync = () => {
    if (resizeRaf !== null) window.cancelAnimationFrame(resizeRaf);
    resizeRaf = window.requestAnimationFrame(() => {
      resizeRaf = null;
      syncPwaDesktopSiteGuard();
    });
  };

  window.addEventListener('resize', scheduleSync, { passive: true });
  window.addEventListener('orientationchange', () => {
    window.setTimeout(scheduleSync, 80);
  });
  window.addEventListener('pageshow', scheduleSync);

  const mq = window.matchMedia?.('(display-mode: standalone)');
  mq?.addEventListener?.('change', scheduleSync);
}
