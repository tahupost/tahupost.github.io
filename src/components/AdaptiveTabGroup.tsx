import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  animate,
  motion,
  useMotionValue,
  type AnimationPlaybackControls,
} from 'motion/react';

/**
 * Silky spring physics matching SIAKAD's signature INDICATOR_SPRING feel.
 * - PILL_SPRING: high-responsiveness spring for sliding the white pill directly
 *   via MotionValues so rapid consecutive tab clicks preserve live velocity and
 *   glide seamlessly mid-flight.
 * - EXPAND_SPRING: critically damped spring (zeta ~ 1.01) for synchronized
 *   adaptive tab expansion + pill glide with zero rubbery bounce or negative width.
 * Both are protected by a hard watchdog timer so heavy page loads can NEVER
 * leave a pill stuck mid-way.
 */
const PILL_SPRING = {
  type: 'spring' as const,
  stiffness: 450,
  damping: 35,
  mass: 0.72,
  restDelta: 0.25,
  restSpeed: 0.5,
};

const EXPAND_SPRING = {
  type: 'spring' as const,
  stiffness: 340,
  damping: 34,
  mass: 0.82,
  restDelta: 0.001,
  restSpeed: 0.001,
};

const WATCHDOG_MAX_MS = 620;

export type AdaptiveTabTone =
  | 'teal'
  | 'emerald'
  | 'sky'
  | 'blue'
  | 'indigo'
  | 'violet'
  | 'amber'
  | 'orange'
  | 'rose'
  | 'slate';

interface ToneStyleConfig {
  activeText: string;
  activeIcon: string;
  inactiveIcon: string;
  /** Subtle, supportive semantic wash for the active pill so icon & label stay the clear focal center */
  activePillSurface: string;
}

const TONE_STYLES: Record<AdaptiveTabTone, ToneStyleConfig> = {
  teal: {
    activeText: 'text-teal-800 dark:text-teal-200',
    activeIcon: 'text-teal-600 dark:text-teal-300',
    inactiveIcon:
      'text-teal-600/80 dark:text-teal-400/75 group-hover/tab:text-teal-700 dark:group-hover/tab:text-teal-300',
    activePillSurface: 'bg-[#dff7f1] dark:bg-teal-400/16 shadow-xs',
  },
  emerald: {
    activeText: 'text-emerald-800 dark:text-emerald-200',
    activeIcon: 'text-emerald-600 dark:text-emerald-300',
    inactiveIcon:
      'text-emerald-600/80 dark:text-emerald-400/75 group-hover/tab:text-emerald-700 dark:group-hover/tab:text-emerald-300',
    activePillSurface: 'bg-[#dff7ea] dark:bg-emerald-400/16 shadow-xs',
  },
  sky: {
    activeText: 'text-sky-800 dark:text-sky-200',
    activeIcon: 'text-sky-600 dark:text-sky-300',
    inactiveIcon:
      'text-sky-600/80 dark:text-sky-400/75 group-hover/tab:text-sky-700 dark:group-hover/tab:text-sky-300',
    activePillSurface: 'bg-[#ddf1fe] dark:bg-sky-400/16 shadow-xs',
  },
  blue: {
    activeText: 'text-blue-800 dark:text-blue-200',
    activeIcon: 'text-blue-600 dark:text-blue-300',
    inactiveIcon:
      'text-blue-600/80 dark:text-blue-400/75 group-hover/tab:text-blue-700 dark:group-hover/tab:text-blue-300',
    activePillSurface: 'bg-[#dfecff] dark:bg-blue-400/16 shadow-xs',
  },
  // Safety-mapped to clean crisp blue so legacy/future indigo tones never blend into neutral gray
  indigo: {
    activeText: 'text-blue-800 dark:text-blue-200',
    activeIcon: 'text-blue-600 dark:text-blue-300',
    inactiveIcon:
      'text-blue-600/80 dark:text-blue-400/75 group-hover/tab:text-blue-700 dark:group-hover/tab:text-blue-300',
    activePillSurface: 'bg-[#dfecff] dark:bg-blue-400/16 shadow-xs',
  },
  // Safety-mapped to warm soft peach-orange so purple/violet tones never blend into neutral gray
  violet: {
    activeText: 'text-orange-800 dark:text-orange-200',
    activeIcon: 'text-orange-600 dark:text-orange-300',
    inactiveIcon:
      'text-orange-600/80 dark:text-orange-400/75 group-hover/tab:text-orange-700 dark:group-hover/tab:text-orange-300',
    activePillSurface: 'bg-[#ffefe0] dark:bg-orange-400/16 shadow-xs',
  },
  amber: {
    activeText: 'text-amber-800 dark:text-amber-200',
    activeIcon: 'text-amber-600 dark:text-amber-300',
    inactiveIcon:
      'text-amber-600/80 dark:text-amber-400/75 group-hover/tab:text-amber-700 dark:group-hover/tab:text-amber-300',
    activePillSurface: 'bg-[#fef5d6] dark:bg-amber-400/16 shadow-xs',
  },
  orange: {
    activeText: 'text-orange-800 dark:text-orange-200',
    activeIcon: 'text-orange-600 dark:text-orange-300',
    inactiveIcon:
      'text-orange-600/80 dark:text-orange-400/75 group-hover/tab:text-orange-700 dark:group-hover/tab:text-orange-300',
    activePillSurface: 'bg-[#ffefe0] dark:bg-orange-400/16 shadow-xs',
  },
  rose: {
    activeText: 'text-rose-800 dark:text-rose-200',
    activeIcon: 'text-rose-600 dark:text-rose-300',
    inactiveIcon:
      'text-rose-600/80 dark:text-rose-400/75 group-hover/tab:text-rose-700 dark:group-hover/tab:text-rose-300',
    activePillSurface: 'bg-[#ffe9ec] dark:bg-rose-400/16 shadow-xs',
  },
  slate: {
    activeText: 'text-slate-900 dark:text-slate-100',
    activeIcon: 'text-slate-700 dark:text-slate-300',
    inactiveIcon:
      'text-slate-500 dark:text-slate-400 group-hover/tab:text-slate-700 dark:group-hover/tab:text-slate-200',
    activePillSurface: 'bg-white dark:bg-slate-900 shadow-xs',
  },
};

// Shared concentric design tokens (4px uniform gap on straight edges AND curved corners):
// Track outer radius = 13px with 1px border => inner radius = 12px; padding = 4px (p-1)
// Active pill radius = 8px (12px - 4px = 8px); pill height = strict 34px (total track = 44px)
const TRACK_SURFACE_CLASS =
  'bg-slate-100/95 dark:bg-slate-800/85 border border-slate-200/90 dark:border-slate-700/80 rounded-[13px] p-1';
const PILL_RADIUS_CLASS = 'rounded-[8px]';

export interface AdaptiveTabItem<T extends string = string> {
  id: T;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Semantic color tone applied to the icon and active label on the unified white pill */
  tone?: AdaptiveTabTone;
  badge?: React.ReactNode;
  /** Optional explicit active text color override */
  activeTextClass?: string;
  /** Deprecated: all SIAKAD switch/tab groups now use the unified white pill */
  activePillClass?: string;
  title?: string;
}

export type AdaptiveTabVariant = 'surface' | 'accent' | 'accent-card';
export type AdaptiveExpandMode = 'responsive' | 'always' | 'never';

interface AdaptiveTabGroupProps<T extends string = string> {
  items: readonly AdaptiveTabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  /** Retained for backwards compatibility; all variants now render the unified white pill */
  variant?: AdaptiveTabVariant;
  /**
   * Controls Adaptive Expand behavior for 4+ tabs:
   * - 'responsive' (default): icon-only inactive tabs on mobile & tablet (< 1024px) that smoothly expand on click
   *   with a snug label-fitting pill; all labels remain visible side-by-side on desktop (>= 1024px).
   * - 'always': icon-only inactive tabs across all viewports (ideal for narrow desktop sidebars).
   * - 'never': always shows labels side-by-side in one row.
   * Note: Groups of 2–3 tabs always show all labels in a single row.
   */
  expandMode?: AdaptiveExpandMode;
  /** Deprecated: all tab groups now stay strictly on one single row */
  singleRowForFourAt?: 'sm' | 'md' | 'lg' | 'never';
  /** Deprecated: all tab groups now stay strictly on one single row */
  singleRowAt?: 'sm' | 'md' | 'lg' | 'never';
  /** Deprecated: retained for backwards compatibility */
  animateLayout?: boolean;
  /** Keep container w-full instead of shrinking to w-fit on wide viewports */
  fullWidth?: boolean;
  /** Always hug content width (w-fit) on ALL viewports including mobile — ideal for compact header switches */
  fitContent?: boolean;
  /** Slightly tighter horizontal button padding for space-constrained headers */
  compact?: boolean;
  /** Retained for backwards compatibility; pill height is strictly uniform (34px) across SIAKAD */
  size?: 'sm' | 'md';
  /** Retained for backwards compatibility; all tracks use a consistent hairline border for uniform 4px concentric inset */
  bordered?: boolean;
  /** When true, hide tab count/status badges on collapsed summary tabs during adaptive expanding and show only on the expanded tab */
  badgeOnlyWhenExpanded?: boolean;
  className?: string;
  layoutGroupId?: string;
}

interface PillGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

const MIN_INACTIVE_LABEL_SLOT_PX = 48;
const LABEL_SLOT_HYSTERESIS_PX = 4;

let textMeasureCtx: CanvasRenderingContext2D | null | undefined;

function measureLabelTextPx(label: string): number {
  if (typeof document === 'undefined') {
    return label.length * 6.8;
  }
  if (textMeasureCtx === undefined) {
    try {
      const canvas = document.createElement('canvas');
      textMeasureCtx = canvas.getContext('2d');
    } catch {
      textMeasureCtx = null;
    }
  }
  if (textMeasureCtx) {
    textMeasureCtx.font = '600 12px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
    return textMeasureCtx.measureText(label).width;
  }
  return label.length * 6.8;
}

/**
 * Estimates the horizontal width needed for a tab item when active (icon + gap +
 * horizontal padding + full label + optional badge).
 */
function estimateActiveTabWidth<T extends string>(item: AdaptiveTabItem<T>): number {
  const textW = measureLabelTextPx(item.label);
  const badgeW = item.badge !== undefined && item.badge !== null ? 26 : 0;
  // icon (14) + mobile gap (4) + mobile horizontal padding (16) + 2px safety
  return Math.ceil(36 + textW + badgeW);
}

/**
 * Computes the minimum host container width at which a 4+ tab group can render
 * 3-tab-style adaptive expanding (active tab at full label, every inactive tab
 * showing icon + readable label >= MIN_INACTIVE_LABEL_SLOT_PX) on one row.
 */
function computeMinHostWidthForInlineLabels<T extends string>(
  items: readonly AdaptiveTabItem<T>[],
): number {
  if (items.length < 4) return 0;
  const maxActiveW = items.reduce(
    (max, item) => Math.max(max, estimateActiveTabWidth(item)),
    0,
  );
  const gapsW = (items.length - 1) * 4;
  const inactiveMinTotalW = (items.length - 1) * MIN_INACTIVE_LABEL_SLOT_PX;
  // 10px track chrome (4px*2 padding + 1px*2 border)
  return Math.ceil(10 + gapsW + maxActiveW + inactiveMinTotalW);
}

/**
 * Computes the host width required for ALL tabs to render at full natural width
 * (icon + untruncated label + badge) simultaneously with zero summary compression.
 */
function computeFullNaturalWidth<T extends string>(
  items: readonly AdaptiveTabItem<T>[],
): number {
  if (items.length === 0) return 0;
  const sumTabs = items.reduce(
    (acc, item) => acc + estimateActiveTabWidth(item) + 10,
    0,
  );
  const gapsW = (items.length - 1) * 4;
  return Math.ceil(10 + gapsW + sumTabs);
}

/**
 * Estimates how many leading characters of `label` fit visibly inside a button
 * of width `buttonWidth` (accounting for icon, gap, padding, and truncation ellipsis).
 */
function estimateVisibleCharCount(
  label: string,
  buttonWidth: number,
  chromePx: number,
): number {
  const chars = Array.from(label);
  const avail = Math.max(0, buttonWidth - chromePx);
  if (avail <= 2) return 0;
  if (measureLabelTextPx(label) <= avail) return chars.length;
  let count = 0;
  for (let i = 1; i <= chars.length; i += 1) {
    if (measureLabelTextPx(chars.slice(0, i).join('')) + 8 <= avail) {
      count = i;
    } else {
      break;
    }
  }
  return count;
}

/**
 * Measures the available horizontal inner width of the nearest block/flex
 * host container above `trackEl`, ignoring shrink-wrapped inline wrappers.
 */
function measureAvailableHostWidth(trackEl: HTMLElement): number {
  let node: HTMLElement | null = trackEl.parentElement;
  while (node && node !== document.body) {
    const style = window.getComputedStyle(node);
    const isInline = style.display === 'inline' || style.display === 'inline-flex';
    if (!isInline && node.clientWidth > 0) {
      const padL = parseFloat(style.paddingLeft) || 0;
      const padR = parseFloat(style.paddingRight) || 0;
      return Math.max(0, node.clientWidth - padL - padR);
    }
    node = node.parentElement;
  }
  return typeof window !== 'undefined' ? Math.max(0, window.innerWidth - 32) : 1024;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Measures a tab button's geometry in the local padding-box coordinate space
 * of `trackEl` using offsetLeft/offsetTop/offsetWidth/offsetHeight.
 * Immune to ancestor CSS transforms (e.g. modal scale animations), CSS zoom,
 * and viewport scrolling.
 */
function measureButtonLocalRect(
  trackEl: HTMLElement,
  btnEl: HTMLElement,
): PillGeometry | null {
  const width = btnEl.offsetWidth;
  const height = btnEl.offsetHeight;
  if (width <= 0 || height <= 0) return null;

  let x = 0;
  let y = 0;
  let node: HTMLElement | null = btnEl;
  while (node && node !== trackEl) {
    x += node.offsetLeft;
    y += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }

  if (node !== trackEl) {
    const trackRect = trackEl.getBoundingClientRect();
    const btnRect = btnEl.getBoundingClientRect();
    const scaleX = trackEl.offsetWidth > 0 ? trackRect.width / trackEl.offsetWidth : 1;
    const scaleY = trackEl.offsetHeight > 0 ? trackRect.height / trackEl.offsetHeight : 1;
    return {
      x: (btnRect.left - trackRect.left) / (scaleX || 1) - trackEl.clientLeft,
      y: (btnRect.top - trackRect.top) / (scaleY || 1) - trackEl.clientTop,
      width: btnRect.width / (scaleX || 1),
      height: btnRect.height / (scaleY || 1),
    };
  }

  return { x, y, width, height };
}

/**
 * Retained export for backwards compatibility: all switch/tab groups across
 * SIAKAD now remain strictly on one single horizontal row.
 */
export function partitionAdaptiveTabRows<T>(
  items: readonly T[],
  _allowSingleRowForFour?: boolean,
  _forceSingleRow?: boolean,
): T[][] {
  if (items.length === 0) return [];
  return [Array.from(items)];
}

function inferToneFromActiveTextClass(activeTextClass?: string): AdaptiveTabTone {
  if (!activeTextClass) return 'teal';
  if (activeTextClass.includes('rose') || activeTextClass.includes('red')) return 'rose';
  if (activeTextClass.includes('amber')) return 'amber';
  if (activeTextClass.includes('orange')) return 'orange';
  if (activeTextClass.includes('emerald') || activeTextClass.includes('green')) return 'emerald';
  if (activeTextClass.includes('sky')) return 'sky';
  if (activeTextClass.includes('blue')) return 'blue';
  if (activeTextClass.includes('indigo')) return 'indigo';
  if (activeTextClass.includes('violet') || activeTextClass.includes('purple')) return 'violet';
  if (activeTextClass.includes('slate-900') || activeTextClass.includes('slate-800')) return 'slate';
  return 'teal';
}

export function AdaptiveTabGroup<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  expandMode = 'responsive',
  fullWidth = false,
  fitContent = false,
  compact = false,
  badgeOnlyWhenExpanded = false,
  className = '',
}: AdaptiveTabGroupProps<T>) {
  const isMultiTabResponsive = items.length >= 4 && expandMode === 'responsive';

  const itemsSignature = useMemo(
    () => items.map((item) => `${item.id}:${item.label}`).join('|'),
    [items],
  );

  // Threshold for 4+ tab groups to show all labels side-by-side using 3-tab-style adaptive
  // expanding (filling full width on mobile, active expands to full label, inactive shares space).
  // Only when inactive slots would shrink below 48px (e.g. 6 tabs on narrow mobile) do inactive
  // tabs switch to centered icons while STILL filling 100% of mobile width.
  const minHostWidthForInlineLabels = useMemo(() => {
    if (!isMultiTabResponsive) return 0;
    return computeMinHostWidthForInlineLabels(items);
  }, [isMultiTabResponsive, itemsSignature]);

  const fullNaturalWidth = useMemo(
    () => computeFullNaturalWidth(items),
    [itemsSignature, items.length],
  );

  const [inlineLabelsFit, setInlineLabelsFit] = useState<boolean>(() => {
    if (!isMultiTabResponsive) return true;
    if (typeof window === 'undefined') return true;
    return window.innerWidth - 48 >= minHostWidthForInlineLabels;
  });

  const [allTabsFitFull, setAllTabsFitFull] = useState<boolean>(() => {
    if (fitContent || items.length < 2) return true;
    if (typeof window === 'undefined') return true;
    return window.innerWidth - 48 >= fullNaturalWidth;
  });

  // Hide inactive labels ONLY when explicitly forced ('always') OR when a 4+ tab group's host
  // container is genuinely too narrow to give inactive tabs readable label slots (< 48px each).
  const isCompactExpand =
    items.length >= 4 &&
    (expandMode === 'always' || (isMultiTabResponsive && !inlineLabelsFit));

  // True whenever tabs are actively compressed into summary form (icon-only or truncated labels)
  const isAdaptiveExpanding =
    !fitContent && (isCompactExpand || (items.length >= 2 && !allTabsFitFull));

  const trackRef = useRef<HTMLDivElement | null>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const prevValueRef = useRef<T>(value);
  const prevCompactExpandRef = useRef<boolean>(isCompactExpand);
  const activeControlsRef = useRef<AnimationPlaybackControls[]>([]);
  const animTokenRef = useRef<number>(0);
  const watchdogTimerRef = useRef<number | null>(null);
  const startAnimRafRef = useRef<number | null>(null);
  const activeTargetRef = useRef<PillGeometry | null>(null);
  const isAnimatingRef = useRef<boolean>(false);
  const isWidthAnimatingRef = useRef<boolean>(false);
  const lastWidthsRef = useRef<Record<string, number>>({});
  const hasPillRef = useRef<boolean>(false);

  const pillX = useMotionValue(0);
  const pillY = useMotionValue(0);
  const pillW = useMotionValue(0);
  const pillH = useMotionValue(0);

  const [hasPill, setHasPill] = useState(false);

  const itemsRef = useRef(items);
  itemsRef.current = items;

  const valueRef = useRef(value);
  valueRef.current = value;

  // Dynamically measure parent container width so we accurately detect both:
  // 1) whether all tabs fit at full natural width vs adaptive-expanding summary mode
  // 2) whether 4+ tab groups can show truncated inline summary labels vs icon-only
  useLayoutEffect(() => {
    if (fitContent || items.length < 2) return;
    const trackEl = trackRef.current;
    if (!trackEl) return;

    const hysteresisPx = (items.length - 1) * LABEL_SLOT_HYSTERESIS_PX;

    const evaluateFit = () => {
      const available = measureAvailableHostWidth(trackEl);
      setAllTabsFitFull((prev) => {
        if (prev) {
          return available >= fullNaturalWidth - 8;
        }
        return available >= fullNaturalWidth + 8;
      });
      if (isMultiTabResponsive) {
        setInlineLabelsFit((prev) => {
          if (prev) {
            return available >= minHostWidthForInlineLabels - hysteresisPx;
          }
          return available >= minHostWidthForInlineLabels + hysteresisPx;
        });
      }
    };

    evaluateFit();

    let ro: ResizeObserver | null = null;
    const hostEl = trackEl.parentElement;
    if (hostEl && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(evaluateFit);
      ro.observe(hostEl);
    }
    window.addEventListener('resize', evaluateFit);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', evaluateFit);
    };
  }, [fitContent, isMultiTabResponsive, items.length, fullNaturalWidth, minHostWidthForInlineLabels]);

  const clearWatchdog = useCallback(() => {
    if (watchdogTimerRef.current !== null) {
      window.clearTimeout(watchdogTimerRef.current);
      watchdogTimerRef.current = null;
    }
  }, []);

  const clearButtonWidthLocks = useCallback(() => {
    Object.values(buttonRefs.current).forEach((btn) => {
      if (!btn) return;
      btn.style.flex = '';
      btn.style.width = '';
      btn.style.minWidth = '';
      btn.style.maxWidth = '';
      const charEls = btn.querySelectorAll<HTMLElement>('[data-char-idx]');
      charEls.forEach((el) => {
        el.style.opacity = '';
      });
      const badgeEl = btn.querySelector<HTMLElement>('[data-tab-badge="true"]');
      if (badgeEl) {
        badgeEl.style.opacity = '';
        badgeEl.style.maxWidth = '';
        badgeEl.style.overflow = '';
        badgeEl.style.transform = '';
      }
    });
    trackRef.current?.removeAttribute('data-expanding');
  }, []);

  const snapshotButtonWidths = useCallback((): Record<string, number> => {
    const widths: Record<string, number> = {};
    for (const item of itemsRef.current) {
      const btn = buttonRefs.current[item.id];
      if (!btn) continue;
      const w = btn.offsetWidth;
      if (w > 0) widths[item.id] = w;
    }
    return widths;
  }, []);

  const measureActiveButtonRect = useCallback((): PillGeometry | null => {
    const trackEl = trackRef.current;
    const btnEl = buttonRefs.current[valueRef.current];
    if (!trackEl || !btnEl) return null;
    return measureButtonLocalRect(trackEl, btnEl);
  }, []);

  const setPillInstant = useCallback(
    (rect: PillGeometry) => {
      pillX.jump(rect.x);
      pillY.jump(rect.y);
      pillW.jump(rect.width);
      pillH.jump(rect.height);
      if (!hasPillRef.current) {
        hasPillRef.current = true;
        setHasPill(true);
      }
    },
    [pillX, pillY, pillW, pillH],
  );

  const stopActiveAnimations = useCallback(() => {
    clearWatchdog();
    if (startAnimRafRef.current !== null) {
      window.cancelAnimationFrame(startAnimRafRef.current);
      startAnimRafRef.current = null;
    }
    activeTargetRef.current = null;
    animTokenRef.current += 1;
    if (activeControlsRef.current.length > 0) {
      for (const ctrl of activeControlsRef.current) {
        ctrl.stop();
      }
      activeControlsRef.current = [];
    }
    isAnimatingRef.current = false;
    isWidthAnimatingRef.current = false;
  }, [clearWatchdog]);

  const settleNow = useCallback(() => {
    stopActiveAnimations();
    clearButtonWidthLocks();
    const settled = measureActiveButtonRect();
    if (settled) {
      setPillInstant(settled);
    } else if (hasPillRef.current) {
      hasPillRef.current = false;
      setHasPill(false);
    }
    lastWidthsRef.current = snapshotButtonWidths();
  }, [
    clearButtonWidthLocks,
    measureActiveButtonRect,
    setPillInstant,
    snapshotButtonWidths,
    stopActiveAnimations,
  ]);

  const syncPillIfDrifted = useCallback(() => {
    if (isAnimatingRef.current) return;

    const targetPill = measureActiveButtonRect();
    if (!targetPill) {
      if (hasPillRef.current) {
        hasPillRef.current = false;
        setHasPill(false);
      }
      return;
    }

    const needsSnap =
      !hasPillRef.current ||
      Math.abs(pillX.get() - targetPill.x) > 0.4 ||
      Math.abs(pillY.get() - targetPill.y) > 0.4 ||
      Math.abs(pillW.get() - targetPill.width) > 0.4 ||
      Math.abs(pillH.get() - targetPill.height) > 0.4;

    if (needsSnap) {
      setPillInstant(targetPill);
    }
    lastWidthsRef.current = snapshotButtonWidths();
  }, [measureActiveButtonRect, pillH, pillW, pillX, pillY, setPillInstant, snapshotButtonWidths]);

  // Stop any running animation & timers on unmount
  useEffect(() => {
    return () => {
      clearWatchdog();
      if (startAnimRafRef.current !== null) {
        window.cancelAnimationFrame(startAnimRafRef.current);
        startAnimRafRef.current = null;
      }
      activeTargetRef.current = null;
      for (const ctrl of activeControlsRef.current) {
        ctrl.stop();
      }
      activeControlsRef.current = [];
      isAnimatingRef.current = false;
      isWidthAnimatingRef.current = false;
    };
  }, [clearWatchdog]);

  useLayoutEffect(() => {
    const trackEl = trackRef.current;
    const prevValue = prevValueRef.current;
    const prevCompactExpand = prevCompactExpandRef.current;
    const valueChanged = prevValue !== value;
    const expandModeChanged = prevCompactExpand !== isCompactExpand;
    prevValueRef.current = value;
    prevCompactExpandRef.current = isCompactExpand;

    // 1) Snapshot live pre-transition geometry BEFORE releasing any width locks
    const startPill: PillGeometry | null = hasPillRef.current
      ? {
          x: pillX.get(),
          y: pillY.get(),
          width: pillW.get(),
          height: pillH.get(),
        }
      : null;

    const startWidths: Record<string, number> = isWidthAnimatingRef.current
      ? snapshotButtonWidths()
      : { ...lastWidthsRef.current };

    // 2) Stop any in-flight width locks so DOM measures true target layout synchronously before paint
    const wasAnimating = isAnimatingRef.current;
    const wasSlidingDirect = wasAnimating && !isWidthAnimatingRef.current;
    if (!wasSlidingDirect) {
      stopActiveAnimations();
    } else {
      // For direct MotionValue spring slides, keep MotionValue velocity intact until we launch
      // the new target springs below; cancel pending start rAF, clear watchdog, and bump token.
      clearWatchdog();
      if (startAnimRafRef.current !== null) {
        window.cancelAnimationFrame(startAnimRafRef.current);
        startAnimRafRef.current = null;
      }
      animTokenRef.current += 1;
    }
    clearButtonWidthLocks();

    // 3) Measure true natural target layout
    const targetWidths = snapshotButtonWidths();
    const targetPill = measureActiveButtonRect();

    if (!targetPill) {
      stopActiveAnimations();
      if (hasPillRef.current) {
        hasPillRef.current = false;
        setHasPill(false);
      }
      lastWidthsRef.current = targetWidths;
      return;
    }

    const reducedMotion = prefersReducedMotion();
    const shouldAnimateSlide =
      !reducedMotion && startPill !== null && (valueChanged || wasAnimating);

    if (!shouldAnimateSlide || !startPill) {
      stopActiveAnimations();
      setPillInstant(targetPill);
      lastWidthsRef.current = targetWidths;
      return;
    }

    const pillDelta =
      Math.abs(targetPill.x - startPill.x) +
      Math.abs(targetPill.y - startPill.y) +
      Math.abs(targetPill.width - startPill.width) +
      Math.abs(targetPill.height - startPill.height);

    const currentItems = itemsRef.current;
    const hasAllWidths =
      currentItems.length > 0 &&
      currentItems.every(
        (item) => (startWidths[item.id] ?? 0) > 0 && (targetWidths[item.id] ?? 0) > 0,
      );
    const hasMeaningfulWidthDelta =
      !expandModeChanged &&
      hasAllWidths &&
      currentItems.some(
        (item) => Math.abs((targetWidths[item.id] ?? 0) - (startWidths[item.id] ?? 0)) > 1.5,
      );

    if (pillDelta < 0.5 && !hasMeaningfulWidthDelta) {
      stopActiveAnimations();
      setPillInstant(targetPill);
      lastWidthsRef.current = targetWidths;
      return;
    }

    if (!hasPillRef.current) {
      hasPillRef.current = true;
      setHasPill(true);
    }

    const shouldAnimateWidths = Boolean(trackEl) && hasMeaningfulWidthDelta;
    const token = animTokenRef.current;
    isAnimatingRef.current = true;

    if (shouldAnimateWidths && trackEl) {
      // Path B: Synchronized adaptive tab expand/collapse + pill spring glide + smooth character-by-character reveal
      if (wasSlidingDirect) {
        for (const ctrl of activeControlsRef.current) ctrl.stop();
        activeControlsRef.current = [];
      }
      activeTargetRef.current = targetPill;
      trackEl.setAttribute('data-expanding', 'true');

      const inactiveChromePx = currentItems.length >= 4 || compact ? 36 : 40;

      interface CharRevealPlan {
        charEls: HTMLElement[];
        startVis: number;
        totalChars: number;
        badgeEl: HTMLElement | null;
        animateBadgeIn: boolean;
      }
      interface CharCollapsePlan {
        charEls: HTMLElement[];
        targetVis: number;
        totalChars: number;
      }

      const expandPlans: CharRevealPlan[] = [];
      const collapsePlans: CharCollapsePlan[] = [];

      for (const item of currentItems) {
        const btn = buttonRefs.current[item.id];
        const sw = startWidths[item.id];
        const tw = targetWidths[item.id];
        if (!btn || !(sw > 0)) continue;
        btn.style.flex = '0 0 auto';
        btn.style.minWidth = '0px';
        btn.style.width = `${sw}px`;
        btn.style.maxWidth = `${sw}px`;

        const charEls = Array.from(btn.querySelectorAll<HTMLElement>('[data-char-idx]'));
        if (charEls.length > 0 && tw > sw + 1.5 && item.id === value) {
          const badgeEl = btn.querySelector<HTMLElement>('[data-tab-badge="true"]');
          const startVis = prevCompactExpand
            ? 0
            : estimateVisibleCharCount(
                item.label,
                sw,
                inactiveChromePx + (!badgeOnlyWhenExpanded && item.badge ? 26 : 0),
              );
          const clampedStartVis = Math.min(charEls.length, Math.max(0, startVis));
          for (let i = clampedStartVis; i < charEls.length; i += 1) {
            charEls[i].style.opacity = '0';
          }
          const animateBadgeIn = Boolean(badgeEl && (prevCompactExpand || badgeOnlyWhenExpanded));
          if (animateBadgeIn && badgeEl) {
            badgeEl.style.opacity = '0';
            badgeEl.style.maxWidth = '0px';
            badgeEl.style.overflow = 'hidden';
            badgeEl.style.transform = 'scale(0.85)';
          }
          expandPlans.push({
            charEls,
            startVis: clampedStartVis,
            totalChars: charEls.length,
            badgeEl,
            animateBadgeIn,
          });
        } else if (charEls.length > 0 && sw > tw + 1.5 && item.id === prevValue && !isCompactExpand) {
          const targetVis = estimateVisibleCharCount(
            item.label,
            tw,
            inactiveChromePx + (!badgeOnlyWhenExpanded && item.badge ? 26 : 0),
          );
          const clampedTargetVis = Math.min(charEls.length, Math.max(0, targetVis));
          if (clampedTargetVis < charEls.length) {
            collapsePlans.push({
              charEls,
              targetVis: clampedTargetVis,
              totalChars: charEls.length,
            });
          }
        }
      }
      isWidthAnimatingRef.current = true;

      startAnimRafRef.current = window.requestAnimationFrame(() => {
        startAnimRafRef.current = null;
        if (animTokenRef.current !== token) return;

        const ctrl = animate(0, 1, {
          ...EXPAND_SPRING,
          onUpdate: (p) => {
            if (animTokenRef.current !== token) return;
            const clamped = Math.min(1, Math.max(0, p));
            for (const item of currentItems) {
              const btn = buttonRefs.current[item.id];
              if (!btn) continue;
              const sw = startWidths[item.id];
              const tw = targetWidths[item.id];
              if (!(sw > 0) || !(tw > 0)) continue;
              const curW = sw + (tw - sw) * clamped;
              btn.style.width = `${curW}px`;
              btn.style.maxWidth = `${curW}px`;
            }

            for (const plan of expandPlans) {
              const hiddenCount = plan.totalChars - plan.startVis;
              if (hiddenCount > 0) {
                const revealEndMax = 0.9;
                const windowLen = Math.min(0.24, Math.max(0.1, 1.35 / hiddenCount));
                const staggerSpan = Math.max(0.01, revealEndMax - 0.04 - windowLen);
                for (let i = plan.startVis; i < plan.totalChars; i += 1) {
                  const k = i - plan.startVis;
                  const charStart =
                    hiddenCount === 1
                      ? 0.06
                      : 0.04 + (k / (hiddenCount - 1)) * staggerSpan;
                  const alpha = Math.min(1, Math.max(0, (clamped - charStart) / windowLen));
                  plan.charEls[i].style.opacity = alpha.toFixed(3);
                }
              }
              if (plan.animateBadgeIn && plan.badgeEl) {
                const badgeProgress = Math.min(1, Math.max(0, (clamped - 0.6) / 0.4));
                plan.badgeEl.style.opacity = badgeProgress.toFixed(3);
                plan.badgeEl.style.maxWidth = `${(badgeProgress * 48).toFixed(1)}px`;
                plan.badgeEl.style.transform = `scale(${(0.85 + 0.15 * badgeProgress).toFixed(3)})`;
              }
            }

            for (const plan of collapsePlans) {
              const fadeCount = plan.totalChars - plan.targetVis;
              if (fadeCount > 0) {
                for (let i = plan.targetVis; i < plan.totalChars; i += 1) {
                  const revIdx = plan.totalChars - 1 - i;
                  const fadeStart = fadeCount === 1 ? 0 : (revIdx / (fadeCount - 1)) * 0.4;
                  const alpha = 1 - Math.min(1, Math.max(0, (clamped - fadeStart) / 0.24));
                  plan.charEls[i].style.opacity = alpha.toFixed(3);
                }
              }
            }

            pillX.set(startPill.x + (targetPill.x - startPill.x) * clamped);
            pillY.set(startPill.y + (targetPill.y - startPill.y) * clamped);
            pillW.set(startPill.width + (targetPill.width - startPill.width) * clamped);
            pillH.set(startPill.height + (targetPill.height - startPill.height) * clamped);
          },
          onComplete: () => {
            if (animTokenRef.current !== token) return;
            settleNow();
          },
        });

        activeControlsRef.current = [ctrl];
        clearWatchdog();
        watchdogTimerRef.current = window.setTimeout(() => {
          if (animTokenRef.current === token) {
            settleNow();
          }
        }, WATCHDOG_MAX_MS);
      });
    } else {
      // Path A: Direct velocity-preserving spring glide on MotionValues (silky retargeting!)
      isWidthAnimatingRef.current = false;
      activeTargetRef.current = targetPill;

      startAnimRafRef.current = window.requestAnimationFrame(() => {
        startAnimRafRef.current = null;
        if (animTokenRef.current !== token) return;

        const liveTarget = measureActiveButtonRect() ?? targetPill;
        activeTargetRef.current = liveTarget;

        const controls: AnimationPlaybackControls[] = [
          animate(pillX, liveTarget.x, PILL_SPRING),
          animate(pillY, liveTarget.y, PILL_SPRING),
          animate(pillW, liveTarget.width, PILL_SPRING),
          animate(pillH, liveTarget.height, PILL_SPRING),
        ];
        activeControlsRef.current = controls;

        Promise.all(controls.map((c) => c.finished))
          .then(() => {
            if (animTokenRef.current !== token) return;
            settleNow();
          })
          .catch(() => {
            // Stopped by newer animation
          });

        clearWatchdog();
        watchdogTimerRef.current = window.setTimeout(() => {
          if (animTokenRef.current === token) {
            settleNow();
          }
        }, WATCHDOG_MAX_MS);
      });
    }

    // Fallback watchdog in case rAF is suspended in a background tab
    watchdogTimerRef.current = window.setTimeout(() => {
      if (animTokenRef.current === token) {
        settleNow();
      }
    }, WATCHDOG_MAX_MS + 180);
  }, [
    value,
    isCompactExpand,
    itemsSignature,
    fullWidth,
    clearButtonWidthLocks,
    clearWatchdog,
    measureActiveButtonRect,
    pillH,
    pillW,
    pillX,
    pillY,
    setPillInstant,
    settleNow,
    snapshotButtonWidths,
    stopActiveAnimations,
  ]);

  // Persistent ResizeObserver (NEVER depends on `value`, so tab clicks never recreate it or cancel slides!)
  useEffect(() => {
    const trackEl = trackRef.current;
    if (!trackEl) return;

    const handleResizeObservation = () => {
      if (isAnimatingRef.current) {
        // If Path A (direct spring slide) is actively running and the container resized
        // (e.g. parent CSS grid/panel transition), smoothly retarget the pill instead of snapping later.
        if (
          !isWidthAnimatingRef.current &&
          startAnimRafRef.current === null &&
          !prefersReducedMotion()
        ) {
          const latestTarget = measureActiveButtonRect();
          const prevTarget = activeTargetRef.current;
          if (
            latestTarget &&
            (!prevTarget ||
              Math.abs(latestTarget.x - prevTarget.x) > 0.6 ||
              Math.abs(latestTarget.y - prevTarget.y) > 0.6 ||
              Math.abs(latestTarget.width - prevTarget.width) > 0.6 ||
              Math.abs(latestTarget.height - prevTarget.height) > 0.6)
          ) {
            clearWatchdog();
            animTokenRef.current += 1;
            const token = animTokenRef.current;
            activeTargetRef.current = latestTarget;
            const controls: AnimationPlaybackControls[] = [
              animate(pillX, latestTarget.x, PILL_SPRING),
              animate(pillY, latestTarget.y, PILL_SPRING),
              animate(pillW, latestTarget.width, PILL_SPRING),
              animate(pillH, latestTarget.height, PILL_SPRING),
            ];
            activeControlsRef.current = controls;
            Promise.all(controls.map((c) => c.finished))
              .then(() => {
                if (animTokenRef.current !== token) return;
                settleNow();
              })
              .catch(() => {});
            watchdogTimerRef.current = window.setTimeout(() => {
              if (animTokenRef.current === token) {
                settleNow();
              }
            }, WATCHDOG_MAX_MS);
          }
        }
        return;
      }
      syncPillIfDrifted();
    };

    const handleWindowResize = () => {
      if (isAnimatingRef.current) {
        settleNow();
      } else {
        syncPillIfDrifted();
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        settleNow();
      }
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(handleResizeObservation);
      ro.observe(trackEl);
      for (const item of itemsRef.current) {
        const btn = buttonRefs.current[item.id];
        if (btn) ro.observe(btn);
      }
    }

    window.addEventListener('resize', handleWindowResize);
    document.addEventListener('visibilitychange', handleVisibility);

    let cancelled = false;
    const rafId = window.requestAnimationFrame(() => {
      if (!cancelled && !isAnimatingRef.current) {
        syncPillIfDrifted();
      }
    });

    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled && !isAnimatingRef.current) {
          syncPillIfDrifted();
        }
      });
    }

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('resize', handleWindowResize);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [itemsSignature, isCompactExpand, fullWidth, clearWatchdog, measureActiveButtonRect, pillH, pillW, pillX, pillY, settleNow, syncPillIfDrifted]);

  if (items.length === 0) return null;

  const activeItem = items.find((item) => item.id === value) ?? items[0];
  const activePillTone = activeItem.tone ?? inferToneFromActiveTextClass(activeItem.activeTextClass);
  const activePillSurfaceClass = TONE_STYLES[activePillTone].activePillSurface;

  const widthClass = fitContent
    ? 'w-fit max-w-full'
    : fullWidth
      ? 'w-full max-w-full'
      : 'w-full max-w-full sm:w-fit';

  const horizontalPadClass = compact
    ? 'px-2 sm:px-2.5'
    : items.length >= 4
      ? 'px-2 sm:px-3'
      : 'px-2.5 sm:px-3';

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`group/track relative flex flex-nowrap items-center gap-1 ${TRACK_SURFACE_CLASS} ${widthClass} overflow-hidden ${className}`}
    >
      {/* Unified sliding pill with subtle harmonized semantic wash + stuck-pill watchdog */}
      {hasPill && (
        <motion.span
          aria-hidden="true"
          style={{
            x: pillX,
            y: pillY,
            width: pillW,
            height: pillH,
          }}
          className={`pointer-events-none absolute top-0 left-0 z-0 will-change-transform transition-[background-color,box-shadow] duration-200 ${PILL_RADIUS_CLASS} ${activePillSurfaceClass}`}
        />
      )}

      {items.map((item) => {
        const Icon = item.icon;
        const isActive = item.id === value;
        const resolvedTone = item.tone ?? inferToneFromActiveTextClass(item.activeTextClass);
        const toneStyle = TONE_STYLES[resolvedTone];
        const hideLabel = isCompactExpand && !isActive;

        const sizingClass = fitContent
          ? `flex-none shrink-0 overflow-hidden ${horizontalPadClass}`
          : isCompactExpand
            ? isActive
              ? 'flex-[2_0.2_auto] min-w-0 px-2.5 sm:px-3 overflow-hidden'
              : 'flex-[1_1_36px] min-w-[28px] max-w-[46px] px-0 overflow-hidden'
            : fullWidth
              ? isActive
                ? `flex-[1_0_auto] overflow-hidden group-data-[expanding=true]/track:min-w-0 ${horizontalPadClass}`
                : `flex-[1_1_auto] min-w-0 overflow-hidden ${horizontalPadClass}`
              : isActive
                ? `flex-[1_0_auto] sm:flex-none sm:shrink-0 overflow-hidden group-data-[expanding=true]/track:min-w-0 ${horizontalPadClass}`
                : `flex-[1_1_auto] sm:flex-[0_1_auto] min-w-0 overflow-hidden ${horizontalPadClass}`;

        const fallbackBgClass = isActive && !hasPill ? toneStyle.activePillSurface : '';

        const showBadge =
          !hideLabel &&
          item.badge !== undefined &&
          item.badge !== null &&
          (!badgeOnlyWhenExpanded || !isAdaptiveExpanding || isActive);

        return (
          <button
            key={item.id}
            ref={(el) => {
              buttonRefs.current[item.id] = el;
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-label={item.label}
            title={item.title || item.label}
            onClick={() => onChange(item.id)}
            className={`group/tab relative z-10 h-[34px] ${sizingClass} inline-flex flex-row items-center justify-center ${
              hideLabel
                ? 'gap-0'
                : compact || items.length >= 4
                  ? 'gap-1 sm:gap-1.5'
                  : 'gap-1.5'
            } text-xs leading-none font-semibold ${PILL_RADIUS_CLASS} ${fallbackBgClass} transition-colors duration-200 cursor-pointer whitespace-nowrap select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/70 ${
              isActive
                ? item.activeTextClass || toneStyle.activeText
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Icon
              className={`w-3.5 h-3.5 shrink-0 transition-colors duration-200 ${
                isActive ? toneStyle.activeIcon : toneStyle.inactiveIcon
              }`}
            />
            {!hideLabel && (
              <span
                className={
                  isActive
                    ? isCompactExpand
                      ? 'min-w-0 truncate group-data-[expanding=true]/track:text-clip'
                      : 'whitespace-nowrap group-data-[expanding=true]/track:min-w-0 group-data-[expanding=true]/track:overflow-hidden group-data-[expanding=true]/track:text-clip'
                    : 'min-w-0 truncate group-data-[expanding=true]/track:text-clip'
                }
              >
                {isAdaptiveExpanding
                  ? Array.from(item.label).map((ch, idx) => (
                      <span key={idx} data-char-idx={idx}>
                        {ch}
                      </span>
                    ))
                  : item.label}
              </span>
            )}
            {showBadge && (
              <span
                data-tab-badge="true"
                className="shrink-0 inline-flex items-center origin-left"
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

interface ScrollableTabStripProps<T extends string = string> {
  items: readonly AdaptiveTabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}

/**
 * Horizontally scrollable single-row tab strip for arbitrary-length lists
 * (e.g. multi-sheet Excel workbooks). Uses the exact same uniform 34px pill height,
 * 4px concentric inset, semantic icon/label tone, silky spring glide, and stuck-pill
 * watchdog as AdaptiveTabGroup.
 */
export function ScrollableTabStrip<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  className = '',
}: ScrollableTabStripProps<T>) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const prevValueRef = useRef<T>(value);
  const activeControlsRef = useRef<AnimationPlaybackControls[]>([]);
  const animTokenRef = useRef<number>(0);
  const watchdogTimerRef = useRef<number | null>(null);
  const isAnimatingRef = useRef<boolean>(false);
  const hasPillRef = useRef<boolean>(false);

  const pillX = useMotionValue(0);
  const pillY = useMotionValue(0);
  const pillW = useMotionValue(0);
  const pillH = useMotionValue(0);

  const [hasPill, setHasPill] = useState(false);

  const valueRef = useRef(value);
  valueRef.current = value;

  const itemsSignature = useMemo(
    () => items.map((item) => `${item.id}:${item.label}`).join('|'),
    [items],
  );

  const clearWatchdog = useCallback(() => {
    if (watchdogTimerRef.current !== null) {
      window.clearTimeout(watchdogTimerRef.current);
      watchdogTimerRef.current = null;
    }
  }, []);

  const measureActive = useCallback((): PillGeometry | null => {
    const trackEl = trackRef.current;
    const btnEl = buttonRefs.current[valueRef.current];
    if (!trackEl || !btnEl) return null;
    return measureButtonLocalRect(trackEl, btnEl);
  }, []);

  const setPillInstant = useCallback(
    (rect: PillGeometry) => {
      pillX.jump(rect.x);
      pillY.jump(rect.y);
      pillW.jump(rect.width);
      pillH.jump(rect.height);
      if (!hasPillRef.current) {
        hasPillRef.current = true;
        setHasPill(true);
      }
    },
    [pillX, pillY, pillW, pillH],
  );

  const settleNow = useCallback(() => {
    clearWatchdog();
    animTokenRef.current += 1;
    for (const ctrl of activeControlsRef.current) ctrl.stop();
    activeControlsRef.current = [];
    isAnimatingRef.current = false;
    const settled = measureActive();
    if (settled) setPillInstant(settled);
  }, [clearWatchdog, measureActive, setPillInstant]);

  useEffect(() => {
    return () => {
      clearWatchdog();
      for (const ctrl of activeControlsRef.current) ctrl.stop();
      activeControlsRef.current = [];
    };
  }, [clearWatchdog]);

  useLayoutEffect(() => {
    const valueChanged = prevValueRef.current !== value;
    prevValueRef.current = value;

    const target = measureActive();
    if (!target) {
      settleNow();
      return;
    }

    if (!valueChanged || !hasPillRef.current || prefersReducedMotion()) {
      settleNow();
      return;
    }

    clearWatchdog();
    animTokenRef.current += 1;
    const token = animTokenRef.current;
    isAnimatingRef.current = true;

    const controls: AnimationPlaybackControls[] = [
      animate(pillX, target.x, PILL_SPRING),
      animate(pillY, target.y, PILL_SPRING),
      animate(pillW, target.width, PILL_SPRING),
      animate(pillH, target.height, PILL_SPRING),
    ];
    activeControlsRef.current = controls;

    Promise.all(controls.map((c) => c.finished))
      .then(() => {
        if (animTokenRef.current !== token) return;
        settleNow();
      })
      .catch(() => {
        // Interrupted by newer tab selection
      });

    watchdogTimerRef.current = window.setTimeout(() => {
      if (animTokenRef.current === token) {
        settleNow();
      }
    }, WATCHDOG_MAX_MS);
  }, [value, itemsSignature, clearWatchdog, measureActive, pillH, pillW, pillX, pillY, settleNow]);

  useEffect(() => {
    const trackEl = trackRef.current;
    if (!trackEl) return;

    const syncIfIdle = () => {
      if (isAnimatingRef.current) return;
      const target = measureActive();
      if (!target) return;
      if (
        !hasPillRef.current ||
        Math.abs(pillX.get() - target.x) > 0.4 ||
        Math.abs(pillW.get() - target.width) > 0.4
      ) {
        setPillInstant(target);
      }
    };

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncIfIdle) : null;
    ro?.observe(trackEl);
    window.addEventListener('resize', settleNow);

    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', settleNow);
    };
  }, [itemsSignature, measureActive, pillW, pillX, setPillInstant, settleNow]);

  if (items.length === 0) return null;

  const activeItem = items.find((item) => item.id === value) ?? items[0];
  const activePillSurfaceClass = TONE_STYLES[activeItem.tone ?? 'emerald'].activePillSurface;

  return (
    <div className={`overflow-x-auto max-w-full ${className}`}>
      <div
        ref={trackRef}
        role="tablist"
        aria-label={ariaLabel}
        className={`relative inline-flex flex-nowrap items-center gap-1 ${TRACK_SURFACE_CLASS}`}
      >
        {hasPill && (
          <motion.span
            aria-hidden="true"
            style={{
              x: pillX,
              y: pillY,
              width: pillW,
              height: pillH,
            }}
            className={`pointer-events-none absolute top-0 left-0 z-0 will-change-transform transition-[background-color,box-shadow] duration-200 ${PILL_RADIUS_CLASS} ${activePillSurfaceClass}`}
          />
        )}

        {items.map((item) => {
          const Icon = item.icon;
          const isActive = item.id === value;
          const toneStyle = TONE_STYLES[item.tone ?? 'emerald'];
          const fallbackBgClass = isActive && !hasPill ? toneStyle.activePillSurface : '';

          return (
            <button
              key={item.id}
              ref={(el) => {
                buttonRefs.current[item.id] = el;
              }}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(item.id)}
              className={`group/tab relative z-10 shrink-0 inline-flex items-center justify-center gap-1.5 h-[34px] px-3 ${PILL_RADIUS_CLASS} ${fallbackBgClass} text-xs leading-none font-semibold transition-colors duration-200 cursor-pointer whitespace-nowrap select-none ${
                isActive
                  ? item.activeTextClass || toneStyle.activeText
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon
                className={`w-3.5 h-3.5 shrink-0 transition-colors duration-200 ${
                  isActive ? toneStyle.activeIcon : toneStyle.inactiveIcon
                }`}
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
