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
import { INDICATOR_SPRING, MOTION_EASE_OUT } from './MotionPrimitives';

/**
 * Critically-damped spring (zeta = 1.0) for synchronized adaptive button
 * width expansion/collapse and sliding active indicator glide — silky smooth
 * with zero rubbery overshoot.
 */
const ADAPTIVE_EXPAND_SPRING = {
  type: 'spring' as const,
  stiffness: 340,
  damping: 34,
  mass: 0.85,
};

const LAYOUT_INDICATOR_SPRING = {
  type: 'spring' as const,
  stiffness: 340,
  damping: 31,
  mass: 0.85,
};

export interface AdaptiveTabItem<T extends string = string> {
  id: T;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: React.ReactNode;
  activeTextClass?: string;
  activePillClass?: string;
  title?: string;
}

export type AdaptiveTabVariant = 'surface' | 'accent' | 'accent-card';

interface AdaptiveTabGroupProps<T extends string = string> {
  items: readonly AdaptiveTabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  variant?: AdaptiveTabVariant;
  /**
   * For groups of 4 items:
   * - 'sm' | 'md' | 'lg': renders 2+2 below the breakpoint and 1 single row (with adaptive expanding) at/above it.
   * - 'never': always renders 2+2 (ideal for narrow sidebar panels).
   * Note: Groups of 3 ALWAYS stay 1 single row with adaptive expanding; groups of 5 ALWAYS split 3 on top + 2 on bottom.
   */
  singleRowForFourAt?: 'sm' | 'md' | 'lg' | 'never';
  /**
   * Optional breakpoint at/above which ANY number of items renders on 1 single row
   * using the adaptive expanding mechanism (active tab stays complete, inactive tabs shrink gracefully).
   * Defaults to 'never' (preserves balanced multi-row partitioning for N >= 5).
   */
  singleRowAt?: 'sm' | 'md' | 'lg' | 'never';
  /** Smoothly animate track height and use a silky spring when rows toggle between single-row and multi-row */
  animateLayout?: boolean;
  /** Keep container w-full instead of shrinking to w-fit on wide viewports */
  fullWidth?: boolean;
  size?: 'sm' | 'md';
  bordered?: boolean;
  className?: string;
  layoutGroupId?: string;
}

interface PillGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

const BREAKPOINT_PX: Record<'sm' | 'md' | 'lg', number> = {
  sm: 640,
  md: 768,
  lg: 1024,
};

function useMinWidth(breakpoint: 'sm' | 'md' | 'lg' | 'never'): boolean {
  const [matches, setMatches] = useState<boolean>(() => {
    if (breakpoint === 'never' || typeof window === 'undefined') return false;
    return window.innerWidth >= BREAKPOINT_PX[breakpoint];
  });

  useEffect(() => {
    if (breakpoint === 'never' || typeof window === 'undefined') {
      setMatches(false);
      return;
    }
    const mq = window.matchMedia(`(min-width: ${BREAKPOINT_PX[breakpoint]}px)`);
    const update = () => setMatches(mq.matches);
    update();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, [breakpoint]);

  return matches;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Splits tab items into balanced rows that NEVER produce a 1-item orphan row (for N >= 2):
 * - N = 1 -> [1]
 * - N = 2 -> [2]
 * - N = 3 -> [3] (always 1 single row with adaptive expanding)
 * - N = 4 -> [4] on wide viewports (when allowed) or [2, 2]
 * - N = 5 -> [3, 2] (always 3 on top, 2 on bottom)
 * - N = 6 -> [3, 3]
 * - N = 7 -> [3, 2, 2]
 * - N = 8 -> [3, 3, 2]
 */
export function partitionAdaptiveTabRows<T>(
  items: readonly T[],
  allowSingleRowForFour: boolean,
  forceSingleRow = false,
): T[][] {
  const n = items.length;
  if (n === 0) return [];
  if (forceSingleRow) return [Array.from(items)];
  if (n <= 3) return [Array.from(items)];
  if (n === 4) {
    return allowSingleRowForFour
      ? [Array.from(items)]
      : [items.slice(0, 2), items.slice(2, 4)];
  }
  if (n === 5) {
    return [items.slice(0, 3), items.slice(3, 5)];
  }

  const rows: T[][] = [];
  let idx = 0;
  while (idx < n) {
    const remaining = n - idx;
    if (remaining === 4) {
      rows.push(items.slice(idx, idx + 2));
      rows.push(items.slice(idx + 2, idx + 4));
      break;
    }
    if (remaining === 5) {
      rows.push(items.slice(idx, idx + 3));
      rows.push(items.slice(idx + 3, idx + 5));
      break;
    }
    if (remaining <= 3) {
      rows.push(items.slice(idx, n));
      break;
    }
    rows.push(items.slice(idx, idx + 3));
    idx += 3;
  }
  return rows;
}

export function AdaptiveTabGroup<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  variant = 'surface',
  singleRowForFourAt = 'sm',
  singleRowAt = 'never',
  animateLayout = false,
  fullWidth = false,
  size = 'md',
  bordered = false,
  className = '',
}: AdaptiveTabGroupProps<T>) {
  const isWideForFour = useMinWidth(singleRowForFourAt);
  const isSingleRowForced = useMinWidth(singleRowAt);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const prevValueRef = useRef<T>(value);
  const animatingUntilRef = useRef<number>(0);
  const animControlRef = useRef<AnimationPlaybackControls | null>(null);
  const isWidthAnimatingRef = useRef<boolean>(false);
  const animStartTrackWidthRef = useRef<number>(0);
  const lastWidthsRef = useRef<Record<string, number>>({});
  const lastPillTargetRef = useRef<PillGeometry | null>(null);
  const hasPillRef = useRef<boolean>(false);

  const pillX = useMotionValue(0);
  const pillY = useMotionValue(0);
  const pillW = useMotionValue(0);
  const pillH = useMotionValue(0);

  const [hasPill, setHasPill] = useState(false);
  const [trackHeight, setTrackHeight] = useState<number | null>(null);

  const rows = useMemo(
    () => partitionAdaptiveTabRows(items, isWideForFour, isSingleRowForced),
    [items, isWideForFour, isSingleRowForced],
  );
  const prevRowsLengthRef = useRef<number>(rows.length);

  const itemsRef = useRef(items);
  itemsRef.current = items;

  const itemsSignature = useMemo(
    () => items.map((item) => `${item.id}:${item.label}`).join('|'),
    [items],
  );

  const clearButtonWidthLocks = useCallback(() => {
    Object.values(buttonRefs.current).forEach((btn) => {
      if (!btn) return;
      btn.style.flex = '';
      btn.style.width = '';
      btn.style.minWidth = '';
      btn.style.maxWidth = '';
    });
    trackRef.current?.removeAttribute('data-expanding');
  }, []);

  const snapshotButtonWidths = useCallback((): Record<string, number> => {
    const widths: Record<string, number> = {};
    for (const item of itemsRef.current) {
      const btn = buttonRefs.current[item.id];
      if (!btn) continue;
      const w = btn.getBoundingClientRect().width;
      if (w > 0) widths[item.id] = w;
    }
    return widths;
  }, []);

  const measureActiveButtonRect = useCallback((): PillGeometry | null => {
    const trackEl = trackRef.current;
    const btnEl = buttonRefs.current[value];
    if (!trackEl || !btnEl) return null;

    const trackRect = trackEl.getBoundingClientRect();
    const btnRect = btnEl.getBoundingClientRect();
    if (btnRect.width <= 0 || btnRect.height <= 0) return null;

    return {
      x: btnRect.left - trackRect.left - trackEl.clientLeft,
      y: btnRect.top - trackRect.top - trackEl.clientTop,
      width: btnRect.width,
      height: btnRect.height,
    };
  }, [value]);

  const setPillInstant = useCallback(
    (rect: PillGeometry) => {
      pillX.set(rect.x);
      pillY.set(rect.y);
      pillW.set(rect.width);
      pillH.set(rect.height);
      lastPillTargetRef.current = rect;
      if (!hasPillRef.current) {
        hasPillRef.current = true;
        setHasPill(true);
      }
    },
    [pillX, pillY, pillW, pillH],
  );

  const measureTrackHeight = useCallback(() => {
    if (!animateLayout) return;
    const trackEl = trackRef.current;
    const contentEl = contentRef.current;
    if (!trackEl || !contentEl) return;
    const cs = window.getComputedStyle(trackEl);
    const verticalChrome =
      parseFloat(cs.paddingTop) +
      parseFloat(cs.paddingBottom) +
      parseFloat(cs.borderTopWidth) +
      parseFloat(cs.borderBottomWidth);
    const nextHeight = Math.round(contentEl.offsetHeight + verticalChrome);
    if (nextHeight > 0) {
      setTrackHeight((prev) => (prev === nextHeight ? prev : nextHeight));
    }
  }, [animateLayout]);

  const syncPillOnLayoutShift = useCallback(
    (shouldAnimate: boolean) => {
      const targetPill = measureActiveButtonRect();
      if (!targetPill) {
        if (hasPillRef.current) {
          hasPillRef.current = false;
          setHasPill(false);
        }
        lastPillTargetRef.current = null;
        return;
      }

      const prev = lastPillTargetRef.current;
      if (
        prev &&
        Math.abs(prev.x - targetPill.x) < 0.25 &&
        Math.abs(prev.y - targetPill.y) < 0.25 &&
        Math.abs(prev.width - targetPill.width) < 0.25 &&
        Math.abs(prev.height - targetPill.height) < 0.25
      ) {
        return;
      }

      if (!shouldAnimate || !hasPillRef.current || prefersReducedMotion()) {
        animControlRef.current?.stop();
        animControlRef.current = null;
        setPillInstant(targetPill);
        return;
      }

      const fromPill: PillGeometry = {
        x: pillX.get(),
        y: pillY.get(),
        width: pillW.get(),
        height: pillH.get(),
      };
      lastPillTargetRef.current = targetPill;
      animControlRef.current?.stop();

      const controls = animate(0, 1, {
        ...LAYOUT_INDICATOR_SPRING,
        onUpdate: (p) => {
          pillX.set(fromPill.x + (targetPill.x - fromPill.x) * p);
          pillY.set(fromPill.y + (targetPill.y - fromPill.y) * p);
          pillW.set(fromPill.width + (targetPill.width - fromPill.width) * p);
          pillH.set(fromPill.height + (targetPill.height - fromPill.height) * p);
        },
        onComplete: () => {
          if (animControlRef.current !== controls) return;
          animControlRef.current = null;
          const settled = measureActiveButtonRect();
          if (settled) setPillInstant(settled);
          lastWidthsRef.current = snapshotButtonWidths();
        },
      });
      animControlRef.current = controls;
    },
    [
      measureActiveButtonRect,
      pillH,
      pillW,
      pillX,
      pillY,
      setPillInstant,
      snapshotButtonWidths,
    ],
  );

  // Stop any running imperative animation on unmount
  useEffect(() => {
    return () => {
      animControlRef.current?.stop();
      animControlRef.current = null;
      isWidthAnimatingRef.current = false;
    };
  }, []);

  useLayoutEffect(() => {
    const trackEl = trackRef.current;
    const valueChanged = prevValueRef.current !== value;
    const rowsChanged = prevRowsLengthRef.current !== rows.length;
    prevValueRef.current = value;
    prevRowsLengthRef.current = rows.length;

    // 1) Snapshot live pre-transition geometry BEFORE clearing inline locks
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

    // 2) Release any previous width locks so the DOM synchronously reflects the true target flex layout
    animControlRef.current?.stop();
    animControlRef.current = null;
    isWidthAnimatingRef.current = false;
    clearButtonWidthLocks();

    // 3) Measure natural target track height, button widths, and active pill rect before paint
    measureTrackHeight();
    const targetWidths = snapshotButtonWidths();
    const targetPill = measureActiveButtonRect();

    if (!targetPill) {
      if (hasPillRef.current) {
        hasPillRef.current = false;
        setHasPill(false);
      }
      lastPillTargetRef.current = null;
      lastWidthsRef.current = targetWidths;
      return;
    }

    const reducedMotion = prefersReducedMotion();
    const canAnimate =
      !reducedMotion &&
      startPill !== null &&
      (valueChanged || performance.now() < animatingUntilRef.current);

    const currentItems = itemsRef.current;

    const hasAllWidths =
      currentItems.length > 0 &&
      currentItems.every(
        (item) => (startWidths[item.id] ?? 0) > 0 && (targetWidths[item.id] ?? 0) > 0,
      );
    const hasMeaningfulWidthDelta =
      hasAllWidths &&
      currentItems.some(
        (item) => Math.abs((targetWidths[item.id] ?? 0) - (startWidths[item.id] ?? 0)) > 1,
      );

    const shouldAnimateWidths =
      canAnimate && valueChanged && !rowsChanged && Boolean(trackEl) && hasMeaningfulWidthDelta;

    if (!canAnimate || !startPill) {
      setPillInstant(targetPill);
      lastWidthsRef.current = targetWidths;
      return;
    }

    animatingUntilRef.current =
      performance.now() +
      (rowsChanged || animateLayout ? 480 : shouldAnimateWidths ? 420 : 320);

    if (!hasPillRef.current) {
      hasPillRef.current = true;
      setHasPill(true);
    }
    lastPillTargetRef.current = targetPill;

    // 4) If adaptive expanding changed button widths, lock buttons to startWidths BEFORE paint
    //    and enable `data-expanding` so the newly active label smoothly unveils instead of jumping
    if (shouldAnimateWidths && trackEl) {
      trackEl.setAttribute('data-expanding', 'true');
      for (const item of currentItems) {
        const btn = buttonRefs.current[item.id];
        const sw = startWidths[item.id];
        if (!btn || !(sw > 0)) continue;
        btn.style.flex = '0 0 auto';
        btn.style.minWidth = '0px';
        btn.style.width = `${sw}px`;
        btn.style.maxWidth = `${sw}px`;
      }
      isWidthAnimatingRef.current = true;
      animStartTrackWidthRef.current = trackEl.clientWidth;
    }

    const springConfig =
      rowsChanged && animateLayout
        ? LAYOUT_INDICATOR_SPRING
        : shouldAnimateWidths
          ? ADAPTIVE_EXPAND_SPRING
          : INDICATOR_SPRING;

    // 5) Drive BOTH button widths AND active pill from ONE single spring progress curve
    //    so tab expansion/contraction and pill movement stay 100% phase-locked every frame
    const controls = animate(0, 1, {
      ...springConfig,
      onUpdate: (rawProgress) => {
        const p = shouldAnimateWidths ? Math.min(1, Math.max(0, rawProgress)) : rawProgress;

        if (shouldAnimateWidths) {
          for (const item of currentItems) {
            const btn = buttonRefs.current[item.id];
            if (!btn) continue;
            const sw = startWidths[item.id];
            const tw = targetWidths[item.id];
            if (!(sw > 0) || !(tw > 0)) continue;
            const curW = sw + (tw - sw) * p;
            btn.style.width = `${curW}px`;
            btn.style.maxWidth = `${curW}px`;
          }
        }

        pillX.set(startPill.x + (targetPill.x - startPill.x) * p);
        pillY.set(startPill.y + (targetPill.y - startPill.y) * p);
        pillW.set(startPill.width + (targetPill.width - startPill.width) * p);
        pillH.set(startPill.height + (targetPill.height - startPill.height) * p);
      },
      onComplete: () => {
        if (animControlRef.current !== controls) return;
        animControlRef.current = null;
        if (shouldAnimateWidths) {
          clearButtonWidthLocks();
          isWidthAnimatingRef.current = false;
        }
        const settled = measureActiveButtonRect();
        if (settled) {
          setPillInstant(settled);
        }
        lastWidthsRef.current = snapshotButtonWidths();
      },
    });

    animControlRef.current = controls;
  }, [
    value,
    rows.length,
    itemsSignature,
    isWideForFour,
    isSingleRowForced,
    fullWidth,
    size,
    animateLayout,
    clearButtonWidthLocks,
    measureActiveButtonRect,
    measureTrackHeight,
    pillH,
    pillW,
    pillX,
    pillY,
    setPillInstant,
    snapshotButtonWidths,
  ]);

  useEffect(() => {
    const trackEl = trackRef.current;
    if (!trackEl) return;

    const handleLayoutShift = () => {
      // Ignore internal ResizeObserver ticks fired by our own synchronized width animation
      // unless the outer track width itself actually resized (e.g. viewport resize or CSS grid transition)
      if (isWidthAnimatingRef.current) {
        if (Math.abs(trackEl.clientWidth - animStartTrackWidthRef.current) <= 1.5) {
          return;
        }
        animControlRef.current?.stop();
        animControlRef.current = null;
        isWidthAnimatingRef.current = false;
        clearButtonWidthLocks();
      }

      measureTrackHeight();
      lastWidthsRef.current = snapshotButtonWidths();
      const stillAnimating = performance.now() < animatingUntilRef.current;
      syncPillOnLayoutShift(stillAnimating);
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(handleLayoutShift);
      ro.observe(trackEl);
      if (contentRef.current) ro.observe(contentRef.current);
      const activeBtn = buttonRefs.current[value];
      if (activeBtn) ro.observe(activeBtn);
    }

    window.addEventListener('resize', handleLayoutShift);
    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) handleLayoutShift();
      });
    }

    return () => {
      cancelled = true;
      ro?.disconnect();
      window.removeEventListener('resize', handleLayoutShift);
    };
  }, [
    animateLayout,
    clearButtonWidthLocks,
    itemsSignature,
    measureTrackHeight,
    rows.length,
    snapshotButtonWidths,
    syncPillOnLayoutShift,
    value,
  ]);

  if (items.length === 0) return null;

  const isMultiRow = rows.length > 1;
  const isAccent = variant === 'accent' || variant === 'accent-card';
  const activeItem = items.find((item) => item.id === value);

  const trackBgClass =
    variant === 'accent-card'
      ? 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-1.5'
      : `bg-slate-100 dark:bg-slate-800 rounded-xl p-1 ${
          bordered || variant === 'accent'
            ? 'border border-slate-200 dark:border-slate-700'
            : ''
        }`;

  const pillRadiusClass = variant === 'accent-card' ? 'rounded-xl' : 'rounded-lg';
  const defaultActivePillClass = isAccent
    ? 'bg-teal-700 shadow-xs'
    : 'bg-white dark:bg-slate-900 shadow-xs';

  const defaultActiveTextClass = isAccent
    ? 'text-white'
    : 'text-slate-900 dark:text-slate-100';

  const inactiveTextClass =
    variant === 'accent-card'
      ? 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200';

  const buttonHeightTextClass =
    size === 'sm'
      ? 'min-h-[32px] py-1 text-[10.5px] sm:text-[11px]'
      : 'min-h-[34px] py-1.5 text-[10.5px] sm:text-xs';

  const iconSizeClass = size === 'sm' ? 'w-3 h-3 sm:w-3.5 sm:h-3.5' : 'w-3.5 h-3.5';

  const widthClass = fullWidth
    ? 'w-full max-w-full'
    : isMultiRow
      ? 'w-full max-w-full md:w-fit'
      : 'w-full max-w-full sm:w-fit';

  const pillNode = hasPill && (
    <motion.span
      aria-hidden="true"
      style={{
        x: pillX,
        y: pillY,
        width: pillW,
        height: pillH,
      }}
      className={`pointer-events-none absolute top-0 left-0 z-0 ${pillRadiusClass} ${
        activeItem?.activePillClass || defaultActivePillClass
      } transition-colors duration-200`}
    />
  );

  const renderedRows = rows.map((row, rowIdx) => {
    const rowContent = row.map((item) => {
      const Icon = item.icon;
      const isActive = item.id === value;

      // Adaptive Expanding:
      // - Active tab NEVER shrinks below its full icon + label width at rest (shrink-0).
      // - Inactive tabs use auto basis + shrink-1 + min-w-0 + overflow-hidden so:
      //   1) On wide containers (w-fit), every tab expands to its full natural label without collapsing.
      //   2) On narrow desktop or mobile viewports (max-w-full), ONLY inactive tabs shrink
      //      proportionally and truncate with '...' while the active tab stays 100% complete.
      //   3) During tab transitions (`data-expanding="true"`), widths smoothly interpolate in
      //      lockstep with the sliding pill so the active label unfurls instead of jumping.
      const sizingClass = isMultiRow
        ? isActive
          ? 'flex-[1_0_auto] overflow-hidden group-data-[expanding=true]/track:min-w-0 px-2.5 sm:px-3'
          : 'flex-[1_1_auto] min-w-0 overflow-hidden px-2 sm:px-3'
        : fullWidth
          ? isActive
            ? 'flex-[1_0_auto] overflow-hidden group-data-[expanding=true]/track:min-w-0 px-2.5 sm:px-3'
            : 'flex-[1_1_auto] min-w-0 overflow-hidden px-2 sm:px-3'
          : isActive
            ? 'flex-[1_0_auto] sm:flex-none sm:shrink-0 overflow-hidden group-data-[expanding=true]/track:min-w-0 px-2.5 sm:px-3'
            : 'flex-[1_1_auto] sm:flex-[0_1_auto] min-w-0 overflow-hidden px-2 sm:px-3';

      const fallbackBgClass =
        isActive && !hasPill
          ? item.activePillClass || defaultActivePillClass
          : '';

      return (
        <button
          key={item.id}
          ref={(el) => {
            buttonRefs.current[item.id] = el;
          }}
          type="button"
          role="tab"
          aria-selected={isActive}
          title={item.title || item.label}
          onClick={() => onChange(item.id)}
          className={`relative z-10 ${buttonHeightTextClass} ${sizingClass} inline-flex flex-row items-center justify-center gap-1 sm:gap-1.5 font-semibold ${pillRadiusClass} ${fallbackBgClass} transition-[color,background-color,padding] duration-200 cursor-pointer whitespace-nowrap ${
            isActive
              ? item.activeTextClass || defaultActiveTextClass
              : inactiveTextClass
          }`}
        >
          <Icon className={`${iconSizeClass} shrink-0`} />
          <span
            className={
              isActive
                ? 'whitespace-nowrap group-data-[expanding=true]/track:min-w-0 group-data-[expanding=true]/track:truncate'
                : 'min-w-0 truncate'
            }
          >
            {item.label}
          </span>
          {item.badge !== undefined && item.badge !== null && (
            <span
              className={`shrink-0 ${
                isActive ? 'inline-flex' : 'hidden md:inline-flex'
              }`}
            >
              {item.badge}
            </span>
          )}
        </button>
      );
    });

    if (!isMultiRow) {
      return <React.Fragment key={rowIdx}>{rowContent}</React.Fragment>;
    }

    return (
      <div
        key={rowIdx}
        className="relative z-10 flex flex-nowrap items-stretch gap-1 w-full"
      >
        {rowContent}
      </div>
    );
  });

  if (animateLayout) {
    return (
      <motion.div
        ref={trackRef}
        role="tablist"
        aria-label={ariaLabel}
        initial={false}
        animate={trackHeight !== null ? { height: trackHeight } : undefined}
        transition={{ duration: 0.28, ease: MOTION_EASE_OUT }}
        className={`group/track relative ${trackBgClass} ${widthClass} overflow-hidden ${className}`}
      >
        {pillNode}
        <div
          ref={contentRef}
          className={`relative z-10 w-full ${
            isMultiRow ? 'flex flex-col gap-1' : 'flex flex-nowrap items-stretch gap-1'
          }`}
        >
          {renderedRows}
        </div>
      </motion.div>
    );
  }

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`group/track relative ${
        isMultiRow ? 'flex flex-col gap-1' : 'flex flex-nowrap items-stretch gap-1'
      } ${trackBgClass} ${widthClass} overflow-hidden ${className}`}
    >
      {/* Single track-level active pill: glides in phase-lockstep with adaptive button expansion/contraction */}
      {pillNode}
      {renderedRows}
    </div>
  );
}
