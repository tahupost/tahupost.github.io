/**
 * Dynamic Android Chrome PWA Status Bar & Notch Color Synchronization.
 *
 * Reads the actual computed background color of the currently visible application header
 * (supporting modern CSS Color 4 formats like Tailwind v4 `oklch()` / `color-mix()` and
 * semi-transparent `bg-white/95` layers via 1x1 canvas compositing), converts it to an
 * opaque `#rrggbb` value, and updates `<meta name="theme-color">` live without reloading.
 */

let samplingCanvas: HTMLCanvasElement | null = null;
let samplingCtx: CanvasRenderingContext2D | null = null;
let lastAppliedHex: string | null = null;

function getSamplingContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!samplingCanvas) {
    samplingCanvas = document.createElement('canvas');
    samplingCanvas.width = 1;
    samplingCanvas.height = 1;
    samplingCtx = samplingCanvas.getContext('2d', { willReadFrequently: true });
  }
  return samplingCtx;
}

function isTransparentColor(color: string | null | undefined): boolean {
  if (!color) return true;
  const trimmed = color.trim().toLowerCase();
  if (!trimmed || trimmed === 'transparent' || trimmed === 'none') return true;
  if (trimmed === 'rgba(0, 0, 0, 0)') return true;
  // Match rgb/rgba/oklch/oklab with explicit zero alpha
  const slashZero = /\/\s*0(?:\.0+)?\s*\)$/;
  if (slashZero.test(trimmed)) return true;
  return false;
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function computeRelativeLuminance(r: number, g: number, b: number): number {
  const linearize = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

/**
 * Composites an ordered bottom-to-top list of CSS colors (including `oklch()`, `color-mix()`,
 * and translucent `rgba()` layers) into the exact opaque RGB/HEX color painted on screen.
 */
function compositeCssColorsToOpaque(layers: string[], fallbackBaseHex: string): {
  hex: string;
  r: number;
  g: number;
  b: number;
} {
  const ctx = getSamplingContext();
  if (!ctx) {
    const isDark = document.documentElement.classList.contains('dark');
    return isDark
      ? { hex: '#0f172a', r: 15, g: 23, b: 42 }
      : { hex: '#ffffff', r: 255, g: 255, b: 255 };
  }

  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = fallbackBaseHex;
  ctx.fillRect(0, 0, 1, 1);

  for (const color of layers) {
    if (isTransparentColor(color)) continue;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
  }

  const data = ctx.getImageData(0, 0, 1, 1).data;
  const r = data[0];
  const g = data[1];
  const b = data[2];
  return { hex: rgbToHex(r, g, b), r, g, b };
}

function isElementVisible(el: Element): boolean {
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function findActiveHeaderElement(): HTMLElement | null {
  // 1. Prefer explicitly tagged active app header
  const taggedHeaders = Array.from(document.querySelectorAll<HTMLElement>('[data-app-header="true"]'));
  for (const el of taggedHeaders) {
    if (isElementVisible(el)) return el;
  }

  // 2. Fallback to any visible <header> element
  const headers = Array.from(document.querySelectorAll<HTMLElement>('header'));
  for (const el of headers) {
    if (isElementVisible(el)) return el;
  }

  // 3. Fallback to visible top-level view container inside #root (e.g., Login or Loading view)
  const rootFirstChild = document.getElementById('root')?.firstElementChild;
  if (rootFirstChild instanceof HTMLElement && isElementVisible(rootFirstChild)) {
    return rootFirstChild;
  }

  return document.body;
}

function collectBackgroundLayers(target: HTMLElement): string[] {
  // Collect ancestors from root -> target so translucent header layers composite accurately
  // over their actual underlying containers (e.g. bg-white/95 over bg-slate-50).
  const chain: HTMLElement[] = [];
  let curr: HTMLElement | null = target;
  while (curr && curr !== document.documentElement) {
    chain.push(curr);
    curr = curr.parentElement;
  }
  chain.reverse();

  const layers: string[] = [];
  for (const node of chain) {
    const bg = window.getComputedStyle(node).backgroundColor;
    if (!isTransparentColor(bg)) {
      layers.push(bg);
    }
  }
  return layers;
}

function ensureSingleThemeColorMeta(): HTMLMetaElement {
  const metas = Array.from(document.head.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'));
  let primary = metas.find((m) => !m.hasAttribute('media')) || metas[0];

  if (!primary) {
    primary = document.createElement('meta');
    primary.setAttribute('name', 'theme-color');
    document.head.appendChild(primary);
  } else {
    primary.removeAttribute('media');
  }

  // Remove any conflicting/duplicate theme-color meta tags so Chrome Android always honors one live value
  for (const meta of metas) {
    if (meta !== primary) {
      meta.remove();
    }
  }

  return primary;
}

/**
 * Samples the currently rendered header (or top surface) background color and updates
 * `<meta name="theme-color">`, `color-scheme`, and safe-area fallback styles live.
 */
export function syncStatusBarWithHeader(): string | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  const isDarkClass = document.documentElement.classList.contains('dark');
  const fallbackBase = isDarkClass ? '#0f172a' : '#ffffff';

  const activeTarget = findActiveHeaderElement();
  const layers = activeTarget ? collectBackgroundLayers(activeTarget) : [];
  const { hex, r, g, b } = compositeCssColorsToOpaque(layers, fallbackBase);

  const luminance = computeRelativeLuminance(r, g, b);
  const isDarkSurface = luminance < 0.4;

  // Update <meta name="theme-color"> cleanly without reloading
  const themeMeta = ensureSingleThemeColorMeta();
  if (themeMeta.getAttribute('content') !== hex || lastAppliedHex !== hex) {
    themeMeta.setAttribute('content', hex);
    lastAppliedHex = hex;
  }

  // Keep native color-scheme aligned with the actual header luminance so Android Chrome
  // chooses high-contrast status bar icons (dark icons on light header, white icons on dark header)
  const expectedScheme = isDarkSurface ? 'dark' : 'light';
  if (document.documentElement.style.colorScheme !== expectedScheme) {
    document.documentElement.style.colorScheme = expectedScheme;
  }

  // Sync CSS custom property used for html/notch canvas fallback so overscroll/cutout never flashes
  if (document.documentElement.style.getPropertyValue('--status-bar-bg') !== hex) {
    document.documentElement.style.setProperty('--status-bar-bg', hex);
  }

  // Keep iOS standalone status bar style coherent as well
  const appleMeta = document.head.querySelector<HTMLMetaElement>(
    'meta[name="apple-mobile-web-app-status-bar-style"]',
  );
  if (appleMeta) {
    const desiredAppleStyle = isDarkSurface ? 'black-translucent' : 'default';
    if (appleMeta.getAttribute('content') !== desiredAppleStyle) {
      appleMeta.setAttribute('content', desiredAppleStyle);
    }
  }

  return hex;
}

let initialized = false;

/**
 * Starts automatic observers so Android Chrome PWA status bar color stays synchronized
 * with the actual rendered header background across Light/Dark toggles, route/view switches,
 * fullscreen transitions, and viewport/orientation changes.
 */
export function initStatusBarThemeSync(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }
  if (initialized) {
    syncStatusBarWithHeader();
    return () => {};
  }
  initialized = true;

  let rafId: number | null = null;
  let settleTimerId: number | null = null;

  const scheduleSync = (withTransitionSettle = false) => {
    if (rafId !== null) window.cancelAnimationFrame(rafId);
    rafId = window.requestAnimationFrame(() => {
      rafId = null;
      syncStatusBarWithHeader();
    });

    if (withTransitionSettle) {
      if (settleTimerId !== null) window.clearTimeout(settleTimerId);
      settleTimerId = window.setTimeout(() => {
        settleTimerId = null;
        syncStatusBarWithHeader();
      }, 180);
    }
  };

  // Run immediately on boot
  syncStatusBarWithHeader();
  scheduleSync(true);

  // 1. Observe <html class="dark"> / style changes from the existing theme system
  const htmlObserver = new MutationObserver(() => {
    scheduleSync(true);
  });
  htmlObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-theme'],
  });

  // 2. Observe DOM mounts/unmounts and header class/style changes inside #root
  const rootEl = document.getElementById('root') || document.body;
  const rootObserver = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === 'childList') {
        scheduleSync(false);
        return;
      }
      if (m.type === 'attributes' && m.target instanceof Element) {
        if (
          m.target.matches('header, [data-app-header="true"]') ||
          m.target.closest('header, [data-app-header="true"]')
        ) {
          scheduleSync(true);
          return;
        }
      }
    }
  });
  rootObserver.observe(rootEl, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style', 'data-app-header', 'data-fullscreen'],
  });

  const handleViewportChange = () => scheduleSync(false);
  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      scheduleSync(false);
    }
  };

  window.addEventListener('resize', handleViewportChange, { passive: true });
  window.addEventListener('orientationchange', handleViewportChange, { passive: true });
  window.addEventListener('pageshow', handleViewportChange, { passive: true });
  document.addEventListener('visibilitychange', handleVisibilityChange);
  document.addEventListener('fullscreenchange', handleViewportChange);

  const colorSchemeMedia = window.matchMedia?.('(prefers-color-scheme: dark)');
  colorSchemeMedia?.addEventListener?.('change', handleViewportChange);

  return () => {
    initialized = false;
    if (rafId !== null) window.cancelAnimationFrame(rafId);
    if (settleTimerId !== null) window.clearTimeout(settleTimerId);
    htmlObserver.disconnect();
    rootObserver.disconnect();
    window.removeEventListener('resize', handleViewportChange);
    window.removeEventListener('orientationchange', handleViewportChange);
    window.removeEventListener('pageshow', handleViewportChange);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    document.removeEventListener('fullscreenchange', handleViewportChange);
    colorSchemeMedia?.removeEventListener?.('change', handleViewportChange);
  };
}
