import { RefObject, useEffect, useState } from 'react';
import { AdaptiveNameTier } from '../types/academic';

export interface ActiveTableCell {
  row: number;
  col: number;
}

export type CrosshairKind = 'corner' | 'row_left' | 'col_top' | 'none';

function findOuterVerticalScroller(el: HTMLElement): HTMLElement | null {
  let curr: HTMLElement | null = el.parentElement;
  while (curr && curr !== document.documentElement) {
    const style = window.getComputedStyle(curr);
    const overflowY = style.overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      curr.scrollHeight > curr.clientHeight + 1
    ) {
      return curr;
    }
    curr = curr.parentElement;
  }
  return (document.scrollingElement as HTMLElement | null) || document.documentElement;
}

function getOuterRemainingDown(scroller: HTMLElement | null): number {
  if (!scroller) return 0;
  if (
    scroller === document.scrollingElement ||
    scroller === document.documentElement
  ) {
    return Math.max(0, document.documentElement.scrollHeight - (window.scrollY + window.innerHeight));
  }
  return Math.max(0, scroller.scrollHeight - (scroller.scrollTop + scroller.clientHeight));
}

const TABLE_HEADER_CLEARANCE_PX = 16;

function getDashboardHeaderBottom(): number {
  const header = document.querySelector('header');
  if (!header) return 0;
  const style = window.getComputedStyle(header);
  if (style.display === 'none' || style.visibility === 'hidden') {
    return 0;
  }
  const rect = header.getBoundingClientRect();
  if (rect.height <= 0 || rect.bottom <= 0) {
    return 0;
  }
  return Math.max(0, rect.bottom);
}

function scrollOuterVertically(tableContainer: HTMLElement, deltaY: number) {
  if (!deltaY) return;
  const scroller = findOuterVerticalScroller(tableContainer);
  if (
    scroller &&
    scroller !== document.scrollingElement &&
    scroller !== document.documentElement
  ) {
    scroller.scrollTop += deltaY;
  } else {
    window.scrollBy(0, deltaY);
  }
}

/**
 * Enforces two-phase sticky scrolling and strictly orthogonal (X or Y, never diagonal)
 * table scrolling:
 * 1) Before the table header (`<thead>`) docks with a comfortable clearance gap below the main
 *    dashboard `<header>`, vertical wheel or touch gestures anywhere on the table scroll the
 *    outer container smoothly and clamp right at the clearance line without overlapping `<header>`.
 * 2) Once `<thead>` reaches the clearance gap below `<header>`, the table body scrolls vertically.
 *    Scrolling back up past `scrollTop === 0` hands control back to the outer container.
 */
export function useStickyTableScroll(
  scrollRef: RefObject<HTMLDivElement | null>,
  reattachKey?: unknown,
) {
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    let wheelAxis: 'x' | 'y' | null = null;
    let wheelResetTimer: number | null = null;

    const isInsideThead = (target: EventTarget | null): boolean => {
      if (!(target instanceof Element)) return false;
      return Boolean(target.closest('thead'));
    };

    const getDockMetrics = () => {
      const thead = el.querySelector('thead');
      const targetDockTop = getDashboardHeaderBottom() + TABLE_HEADER_CLEARANCE_PX;
      const anchorTop = (thead || el).getBoundingClientRect().top;
      const distanceToDock = anchorTop - targetDockTop;
      const outer = findOuterVerticalScroller(el);
      const remainingDown = getOuterRemainingDown(outer);
      return { distanceToDock, remainingDown };
    };

    const isTableHeaderDocked = (): boolean => {
      const { distanceToDock, remainingDown } = getDockMetrics();
      if (distanceToDock <= 2) {
        return true;
      }
      return remainingDown <= 2;
    };

    const handleWheel = (e: WheelEvent) => {
      const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? el.clientHeight : 1;
      const dx = e.deltaX * unit;
      const dy = e.deltaY * unit;
      const targetInThead = isInsideThead(e.target);

      // When cursor is over sticky header, never scroll table contents; scroll outer page vertically
      if (targetInThead) {
        e.preventDefault();
        if (Math.abs(dy) >= Math.abs(dx) && dy !== 0) {
          scrollOuterVertically(el, dy);
        }
        return;
      }

      if (wheelResetTimer !== null) {
        window.clearTimeout(wheelResetTimer);
      }
      wheelResetTimer = window.setTimeout(() => {
        wheelAxis = null;
        wheelResetTimer = null;
      }, 140);

      const absX = Math.abs(dx);
      const absY = Math.abs(dy);
      if (absX === 0 && absY === 0) return;

      if (!wheelAxis) {
        wheelAxis = absX > absY ? 'x' : 'y';
      }

      if (wheelAxis === 'x') {
        e.preventDefault();
        if (dx !== 0) {
          el.scrollLeft += dx;
        }
        return;
      }

      // Phase 1: before header docks at clearance gap below dashboard header, scroll outer container and clamp
      if (dy > 0) {
        const { distanceToDock, remainingDown } = getDockMetrics();
        if (distanceToDock > 2 && remainingDown > 2) {
          e.preventDefault();
          const outerStep = Math.min(dy, distanceToDock);
          scrollOuterVertically(el, outerStep);
          const leftover = dy - outerStep;
          if (leftover > 0 && el.scrollHeight > el.clientHeight) {
            el.scrollTop += leftover;
          }
          return;
        }
      }

      const canScrollUp = dy < 0 && el.scrollTop > 0;
      const canScrollDown =
        dy > 0 && Math.ceil(el.scrollTop + el.clientHeight) < el.scrollHeight - 1;

      if (dy < 0 && !canScrollUp) {
        e.preventDefault();
        scrollOuterVertically(el, dy);
        return;
      }

      if (dy > 0 && !canScrollDown) {
        e.preventDefault();
        scrollOuterVertically(el, dy);
        return;
      }

      // Prevent diagonal drift while scrolling inside the table body
      if (absX > 0) {
        e.preventDefault();
        if (canScrollUp || canScrollDown) {
          el.scrollTop += dy;
        }
      }
    };

    const touchState = {
      active: false,
      inThead: false,
      startX: 0,
      startY: 0,
      lastY: 0,
      axis: null as 'x' | 'y' | null,
      scrollOuterLock: false,
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      touchState.active = true;
      touchState.inThead = isInsideThead(e.target);
      touchState.startX = t.clientX;
      touchState.startY = t.clientY;
      touchState.lastY = t.clientY;
      touchState.axis = null;
      touchState.scrollOuterLock = false;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!touchState.active || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = touchState.startX - t.clientX;
      const dy = touchState.startY - t.clientY;
      const stepY = touchState.lastY - t.clientY;
      touchState.lastY = t.clientY;

      if (!touchState.axis) {
        if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
        touchState.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      }

      if (touchState.axis !== 'y') {
        return;
      }

      if (touchState.inThead) {
        if (e.cancelable) e.preventDefault();
        scrollOuterVertically(el, stepY);
        return;
      }

      const { distanceToDock, remainingDown } = getDockMetrics();
      const docked = distanceToDock <= 2 || remainingDown <= 2;

      // Phase 1: not yet docked below dashboard header -> move entire table + header and clamp at clearance gap
      if (stepY > 0 && !docked) {
        touchState.scrollOuterLock = true;
        if (e.cancelable) e.preventDefault();
        const outerStep = Math.min(stepY, Math.max(0, distanceToDock));
        scrollOuterVertically(el, outerStep);
        const leftover = stepY - outerStep;
        if (leftover > 0 && el.scrollHeight > el.clientHeight) {
          el.scrollTop += leftover;
        }
        return;
      }

      // If scrolling up when body is already at top, move entire table back down
      if (stepY < 0 && el.scrollTop <= 0) {
        touchState.scrollOuterLock = true;
        if (e.cancelable) e.preventDefault();
        scrollOuterVertically(el, stepY);
        return;
      }

      // If this gesture already committed to outer scroll and hasn't docked yet, clamp to clearance gap
      if (touchState.scrollOuterLock && !docked) {
        if (e.cancelable) e.preventDefault();
        const outerStep = stepY > 0 ? Math.min(stepY, Math.max(0, distanceToDock)) : stepY;
        scrollOuterVertically(el, outerStep);
      }
    };

    const handleTouchEnd = () => {
      touchState.active = false;
      touchState.inThead = false;
      touchState.axis = null;
      touchState.scrollOuterLock = false;
    };

    // Safety guard for native touch/trackpad momentum that bypasses touchmove.preventDefault
    const handleInnerScroll = () => {
      if (el.scrollTop > 0 && !isTableHeaderDocked()) {
        const { distanceToDock } = getDockMetrics();
        const overflowDelta = el.scrollTop;
        el.scrollTop = 0;
        scrollOuterVertically(el, Math.min(overflowDelta, Math.max(0, distanceToDock)));
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    el.addEventListener('touchstart', handleTouchStart, { passive: true });
    el.addEventListener('touchmove', handleTouchMove, { passive: false });
    el.addEventListener('touchend', handleTouchEnd, { passive: true });
    el.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    el.addEventListener('scroll', handleInnerScroll, { passive: true });

    return () => {
      if (wheelResetTimer !== null) window.clearTimeout(wheelResetTimer);
      el.removeEventListener('wheel', handleWheel);
      el.removeEventListener('touchstart', handleTouchStart);
      el.removeEventListener('touchmove', handleTouchMove);
      el.removeEventListener('touchend', handleTouchEnd);
      el.removeEventListener('touchcancel', handleTouchEnd);
      el.removeEventListener('scroll', handleInnerScroll);
    };
  }, [scrollRef, reattachKey]);
}

export function useAdaptiveNameTier(): AdaptiveNameTier {
  const [tier, setTier] = useState<AdaptiveNameTier>(() => {
    if (typeof window === 'undefined') return 'full';
    if (window.innerWidth < 480) return 'ultra';
    if (window.innerWidth < 1024) return 'compact';
    return 'full';
  });

  useEffect(() => {
    const update = () => {
      const w = window.innerWidth;
      const next: AdaptiveNameTier = w < 480 ? 'ultra' : w < 1024 ? 'compact' : 'full';
      setTier((prev) => (prev === next ? prev : next));
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  return tier;
}

export function useTableCrosshair() {
  const [activeCell, setActiveCell] = useState<ActiveTableCell | null>(null);

  const selectCell = (row: number, col: number, toggleOnSame = false) => {
    setActiveCell((prev) => {
      if (toggleOnSame && prev && prev.row === row && prev.col === col) {
        return null;
      }
      return { row, col };
    });
  };

  return { activeCell, setActiveCell, selectCell };
}

export function getCrosshairKind(
  activeCell: ActiveTableCell | null,
  row: number,
  col: number,
): CrosshairKind {
  if (!activeCell) return 'none';
  if (activeCell.row === row && activeCell.col === col) return 'corner';
  if (activeCell.row === row && col < activeCell.col) return 'row_left';
  if (activeCell.col === col && row < activeCell.row) return 'col_top';
  return 'none';
}

export function isColumnInCrosshair(
  activeCell: ActiveTableCell | null,
  colStart: number,
  colEnd = colStart,
): boolean {
  if (!activeCell) return false;
  return activeCell.col >= colStart && activeCell.col <= colEnd;
}

export function getStickyCellBgClass(kind: CrosshairKind): string {
  if (kind === 'corner') {
    return 'bg-teal-100 dark:bg-teal-900 ring-2 ring-inset ring-teal-600 dark:ring-teal-400';
  }
  if (kind === 'row_left') {
    return 'bg-teal-50 dark:bg-teal-950 shadow-[inset_0_1px_0_rgba(13,148,136,0.32),inset_0_-1px_0_rgba(13,148,136,0.32)]';
  }
  if (kind === 'col_top') {
    return 'bg-teal-50 dark:bg-teal-950 shadow-[inset_1px_0_0_rgba(13,148,136,0.32),inset_-1px_0_0_rgba(13,148,136,0.32)]';
  }
  return 'bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800';
}

export function getBodyCellCrosshairClass(kind: CrosshairKind): string {
  if (kind === 'corner') {
    return 'bg-teal-100/90 dark:bg-teal-900/60 ring-2 ring-inset ring-teal-600 dark:ring-teal-400';
  }
  if (kind === 'row_left') {
    return 'bg-teal-50/85 dark:bg-teal-950/40 shadow-[inset_0_1px_0_rgba(13,148,136,0.28),inset_0_-1px_0_rgba(13,148,136,0.28)]';
  }
  if (kind === 'col_top') {
    return 'bg-teal-50/85 dark:bg-teal-950/40 shadow-[inset_1px_0_0_rgba(13,148,136,0.28),inset_-1px_0_0_rgba(13,148,136,0.28)]';
  }
  return '';
}

export function getHeaderCrosshairClass(active: boolean): string {
  return active
    ? '!bg-teal-100 dark:!bg-teal-900 !text-teal-900 dark:!text-teal-100 shadow-[inset_1px_0_0_rgba(13,148,136,0.35),inset_-1px_0_0_rgba(13,148,136,0.35)]'
    : '';
}
