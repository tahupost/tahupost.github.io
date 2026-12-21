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
 *    (layoutWidth > actualScreenWidth * 1.12):
 *    - Compensates visually with exact root CSS `zoom` (= layoutWidth / actualScreenWidth)
 *      and disables Blink Text Autosizer (`text-size-adjust: none`) so headings/subtitles
 *      outside boxes are never font-boosted.
 *    - Rescales all same-origin CSSOM `@media` width breakpoints (`sm:`, `md:`, `lg:`,
 *      `xl:`, `2xl:`, `min-width`, `max-width`) by `zoom` so EVERY responsive layout
 *      across the entire app evaluates against the true physical mobile screen width!
 */

const BASE_VIEWPORT = 'width=device-width, initial-scale=1.0, viewport-fit=cover';
const OVERRIDE_RATIO_THRESHOLD = 1.12;
const MAX_SAFE_ZOOM = 3.5;
export const PWA_VIEWPORT_SYNC_EVENT = 'siakad-pwa-viewport-sync';

const originalMediaTextMap = new WeakMap<CSSMediaRule, string>();
const observedLinks = new WeakSet<HTMLLinkElement>();

let initialized = false;
let currentZoom = 1;
let isSyncing = false;
let headObserver: MutationObserver | null = null;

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

function scaleWidthMediaText(mediaText: string, factor: number): string {
  if (!mediaText || factor <= 1.001) return mediaText;
  let changed = false;

  // 1. Legacy (`min-width: 640px`, `max-width: 1023px`, `width: 40rem`) and
  //    right-hand range syntax (`width >= 40rem`, `width <= 1023px`, `width > 640px`)
  let next = mediaText.replace(
    /(\b(?:min-|max-)?width\s*:\s*|\bwidth\s*(?:>=|<=|>|<|=)\s*)(\d*\.?\d+)(px|rem|em)\b/gi,
    (match, prefix: string, numStr: string, unit: string) => {
      const val = Number.parseFloat(numStr);
      if (!Number.isFinite(val) || val <= 0) return match;
      changed = true;
      const scaled = (val * factor).toFixed(2).replace(/\.?0+$/, '');
      return `${prefix}${scaled}${unit}`;
    },
  );

  // 2. Left-hand range syntax (`40rem <= width`, `640px < width`)
  next = next.replace(
    /(\d*\.?\d+)(px|rem|em)(\s*(?:>=|<=|>|<|=)\s*width\b)/gi,
    (match, numStr: string, unit: string, suffix: string) => {
      const val = Number.parseFloat(numStr);
      if (!Number.isFinite(val) || val <= 0) return match;
      changed = true;
      const scaled = (val * factor).toFixed(2).replace(/\.?0+$/, '');
      return `${scaled}${unit}${suffix}`;
    },
  );

  return changed ? next : mediaText;
}

function walkAndSyncRuleList(rules: CSSRuleList, factor: number): void {
  for (let i = 0; i < rules.length; i += 1) {
    const rule = rules[i];
    if (!rule) continue;

    if (typeof CSSMediaRule !== 'undefined' && rule instanceof CSSMediaRule) {
      let original = originalMediaTextMap.get(rule);
      if (original === undefined) {
        original = rule.media.mediaText;
        originalMediaTextMap.set(rule, original);
      }
      if (/\bwidth\b/i.test(original)) {
        const targetText = factor > 1.001 ? scaleWidthMediaText(original, factor) : original;
        if (rule.media.mediaText !== targetText) {
          rule.media.mediaText = targetText;
        }
      }
    }

    // Recursively inspect @layer, @supports, @media, and nested CSS rules
    if ('cssRules' in rule) {
      const childRules = (rule as CSSGroupingRule).cssRules;
      if (childRules && childRules.length > 0) {
        walkAndSyncRuleList(childRules, factor);
      }
    }
  }
}

function syncStylesheetMediaBreakpoints(factor: number): void {
  if (typeof document === 'undefined' || !document.styleSheets) return;
  for (let i = 0; i < document.styleSheets.length; i += 1) {
    const sheet = document.styleSheets[i];
    if (!sheet) continue;
    try {
      const rules = sheet.cssRules;
      if (rules && rules.length > 0) {
        walkAndSyncRuleList(rules, factor);
      }
    } catch {
      // Skip cross-origin stylesheets (e.g. Google Fonts) safely
    }
  }
}

function dispatchSyncEvent(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(PWA_VIEWPORT_SYNC_EVENT));
  } catch {
    // ignore
  }
}

function clearOverride(restoreViewportMeta = false): void {
  const root = document.documentElement;
  const wasActive = root.dataset.pwaDesktopOverride === 'true' || currentZoom !== 1;
  currentZoom = 1;
  root.style.zoom = '';
  root.style.removeProperty('--pwa-desktop-zoom');
  root.style.removeProperty('--pwa-viewport-w');
  root.style.removeProperty('--pwa-viewport-h');
  root.style.removeProperty('-webkit-text-size-adjust');
  root.style.removeProperty('text-size-adjust');
  delete root.dataset.pwaDesktopOverride;
  delete root.dataset.pwaRealMobile;
  if (wasActive) {
    syncStylesheetMediaBreakpoints(1);
    dispatchSyncEvent();
  }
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

    // Step 1: Probe explicit device-width viewport meta (some browsers snap back immediately)
    const targetW = Math.round(actualScreenW);
    if (!root.dataset.viewportLocked) {
      setViewportMetaContent(
        `width=${targetW}, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, viewport-fit=cover`,
      );
    }

    const afterLayoutW = window.innerWidth || root.clientWidth || rawLayoutW;
    const afterLayoutH = window.innerHeight || root.clientHeight || rawLayoutH;
    if (afterLayoutW <= actualScreenW * OVERRIDE_RATIO_THRESHOLD) {
      clearOverride(false);
      return;
    }

    // Browser ignored viewport meta override (strict Desktop Site mode): restore clean base viewport
    if (!root.dataset.viewportLocked) {
      setViewportMetaContent(BASE_VIEWPORT);
    }

    // Step 2: Compensate mathematically with exact root CSS zoom + CSSOM @media breakpoint scaling
    const zoomFactor = Math.min(
      MAX_SAFE_ZOOM,
      Math.max(OVERRIDE_RATIO_THRESHOLD, afterLayoutW / actualScreenW),
    );
    const prevActiveZoom = currentZoom;
    currentZoom = zoomFactor;
    const zoomStr = zoomFactor.toFixed(4);
    root.dataset.pwaDesktopOverride = 'true';
    root.dataset.pwaRealMobile = actualScreenW < 1024 ? 'true' : 'false';
    root.style.zoom = zoomStr;
    root.style.setProperty('-webkit-text-size-adjust', 'none');
    root.style.setProperty('text-size-adjust', 'none');
    root.style.setProperty('--pwa-desktop-zoom', zoomStr);
    root.style.setProperty('--pwa-viewport-w', `${targetW}px`);
    root.style.setProperty('--pwa-viewport-h', `${Math.round(afterLayoutH / zoomFactor)}px`);

    syncStylesheetMediaBreakpoints(zoomFactor);
    if (Math.abs(prevActiveZoom - zoomFactor) > 0.005) {
      dispatchSyncEvent();
    }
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
  window.addEventListener('load', scheduleSync);

  const mq = window.matchMedia?.('(display-mode: standalone)');
  mq?.addEventListener?.('change', scheduleSync);

  // Watch for any stylesheets injected or loaded after startup (Vite chunks, lazy CSS)
  if (typeof document !== 'undefined' && document.head && typeof MutationObserver !== 'undefined') {
    const attachLinkLoad = (linkEl: HTMLLinkElement) => {
      if (observedLinks.has(linkEl)) return;
      observedLinks.add(linkEl);
      linkEl.addEventListener('load', scheduleSync, { once: true });
    };

    document.head
      .querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')
      .forEach(attachLinkLoad);

    headObserver = new MutationObserver((mutations) => {
      let hasStyleChange = false;
      for (const m of mutations) {
        m.addedNodes.forEach((node) => {
          if (node instanceof HTMLStyleElement) {
            hasStyleChange = true;
          } else if (
            node instanceof HTMLLinkElement &&
            node.rel.toLowerCase() === 'stylesheet'
          ) {
            attachLinkLoad(node);
            hasStyleChange = true;
          }
        });
      }
      if (hasStyleChange && currentZoom > 1.001) {
        scheduleSync();
      }
    });
    headObserver.observe(document.head, { childList: true });
  }
}
