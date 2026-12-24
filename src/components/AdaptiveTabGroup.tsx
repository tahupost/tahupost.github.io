import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { motion } from 'motion/react';
import { INDICATOR_SPRING, MOTION_EASE_OUT } from './MotionPrimitives';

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

interface PillRect {
  x: number;
  y: number;
  width: number;
  height: number;
  animate: boolean;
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
  const lastRectRef = useRef<{ x: number; y: number; width: number; height: number } | null>(
    null,
  );
  const [pillRect, setPillRect] = useState<PillRect | null>(null);
  const [pillTransitionMode, setPillTransitionMode] = useState<'default' | 'layout'>('default');
  const [trackHeight, setTrackHeight] = useState<number | null>(null);

  const rows = useMemo(
    () => partitionAdaptiveTabRows(items, isWideForFour, isSingleRowForced),
    [items, isWideForFour, isSingleRowForced],
  );
  const prevRowsLengthRef = useRef<number>(rows.length);

  const itemsSignature = useMemo(
    () => items.map((item) => `${item.id}:${item.label}`).join('|'),
    [items],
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

  const measurePill = useCallback(
    (shouldAnimate: boolean) => {
      const trackEl = trackRef.current;
      const btnEl = buttonRefs.current[value];
      if (!trackEl || !btnEl) return;

      const trackRect = trackEl.getBoundingClientRect();
      const btnRect = btnEl.getBoundingClientRect();
      if (btnRect.width <= 0 || btnRect.height <= 0) return;

      const nextX = btnRect.left - trackRect.left - trackEl.clientLeft;
      const nextY = btnRect.top - trackRect.top - trackEl.clientTop;
      const nextWidth = btnRect.width;
      const nextHeight = btnRect.height;

      const prev = lastRectRef.current;
      if (
        prev &&
        Math.abs(prev.x - nextX) < 0.25 &&
        Math.abs(prev.y - nextY) < 0.25 &&
        Math.abs(prev.width - nextWidth) < 0.25 &&
        Math.abs(prev.height - nextHeight) < 0.25
      ) {
        return;
      }

      lastRectRef.current = {
        x: nextX,
        y: nextY,
        width: nextWidth,
        height: nextHeight,
      };
      setPillRect({
        x: nextX,
        y: nextY,
        width: nextWidth,
        height: nextHeight,
        animate: shouldAnimate && prev !== null,
      });
    },
    [value],
  );

  useLayoutEffect(() => {
    const valueChanged = prevValueRef.current !== value;
    const rowsChanged = prevRowsLengthRef.current !== rows.length;
    prevValueRef.current = value;
    prevRowsLengthRef.current = rows.length;

    measureTrackHeight();

    if (valueChanged) {
      animatingUntilRef.current =
        performance.now() + (rowsChanged || animateLayout ? 480 : 320);
      setPillTransitionMode(rowsChanged && animateLayout ? 'layout' : 'default');
      measurePill(true);
    } else {
      const stillAnimating = performance.now() < animatingUntilRef.current;
      measurePill(stillAnimating);
    }
  }, [
    value,
    rows.length,
    itemsSignature,
    isWideForFour,
    isSingleRowForced,
    fullWidth,
    size,
    animateLayout,
    measurePill,
    measureTrackHeight,
  ]);

  useEffect(() => {
    const trackEl = trackRef.current;
    if (!trackEl) return;

    const handleLayoutShift = () => {
      measureTrackHeight();
      const stillAnimating = performance.now() < animatingUntilRef.current;
      measurePill(stillAnimating);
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
  }, [measurePill, measureTrackHeight, value, rows.length, itemsSignature, animateLayout]);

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

  const activeSpring =
    pillTransitionMode === 'layout' ? LAYOUT_INDICATOR_SPRING : INDICATOR_SPRING;

  const pillNode = pillRect && (
    <motion.span
      aria-hidden="true"
      initial={false}
      animate={{
        x: pillRect.x,
        y: pillRect.y,
        width: pillRect.width,
        height: pillRect.height,
      }}
      transition={pillRect.animate ? activeSpring : { duration: 0 }}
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
      // - Active tab NEVER shrinks below its full icon + label width (shrink-0).
      // - Inactive tabs use auto basis + shrink-1 + min-w-0 + overflow-hidden so:
      //   1) On wide containers (w-fit), every tab expands to its full natural label without collapsing.
      //   2) On narrow desktop or mobile viewports (max-w-full), ONLY inactive tabs shrink
      //      proportionally and truncate with '...' while the active tab stays 100% complete.
      //   3) On multi-row groups (e.g. 3+2 or 2+2), grow-1 fills each row flush with zero empty gaps.
      const sizingClass = isMultiRow
        ? isActive
          ? 'flex-[1_0_auto] px-2.5 sm:px-3'
          : 'flex-[1_1_auto] min-w-0 overflow-hidden px-2 sm:px-3'
        : fullWidth
          ? isActive
            ? 'flex-[1_0_auto] px-2.5 sm:px-3'
            : 'flex-[1_1_auto] min-w-0 overflow-hidden px-2 sm:px-3'
          : isActive
            ? 'flex-[1_0_auto] sm:flex-none sm:shrink-0 px-2.5 sm:px-3'
            : 'flex-[1_1_auto] sm:flex-[0_1_auto] min-w-0 overflow-hidden px-2 sm:px-3';

      const fallbackBgClass =
        isActive && !pillRect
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
          className={`relative z-10 ${buttonHeightTextClass} ${sizingClass} inline-flex flex-row items-center justify-center gap-1 sm:gap-1.5 font-semibold ${pillRadiusClass} ${fallbackBgClass} transition-colors cursor-pointer whitespace-nowrap ${
            isActive
              ? item.activeTextClass || defaultActiveTextClass
              : inactiveTextClass
          }`}
        >
          <Icon className={`${iconSizeClass} shrink-0`} />
          <span className={isActive ? 'whitespace-nowrap' : 'truncate'}>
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
        className={`relative ${trackBgClass} ${widthClass} overflow-hidden ${className}`}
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
      className={`relative ${
        isMultiRow ? 'flex flex-col gap-1' : 'flex flex-nowrap items-stretch gap-1'
      } ${trackBgClass} ${widthClass} overflow-hidden ${className}`}
    >
      {/* Single track-level active pill: glides cleanly horizontally, vertically, and diagonally without FLIP squashing or row-clipping */}
      {pillNode}
      {renderedRows}
    </div>
  );
}
