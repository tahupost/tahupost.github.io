import { RefObject, useEffect, useState } from 'react';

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
 * Enforces strictly orthogonal (horizontal OR vertical, never diagonal) scrolling
 * inside sticky-header table containers, and prevents scrolling the table when the
 * pointer/touch starts on the sticky `<thead>` (forwarding vertical scroll to the outer page).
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

      // Vertical axis locked: prevent any horizontal diagonal drift
      const canScrollUp = dy < 0 && el.scrollTop > 0;
      const canScrollDown =
        dy > 0 && Math.ceil(el.scrollTop + el.clientHeight) < el.scrollHeight;

      if (absX > 0) {
        e.preventDefault();
        if (canScrollUp || canScrollDown) {
          el.scrollTop += dy;
        } else {
          scrollOuterVertically(el, dy);
        }
      }
    };

    const thead = el.querySelector('thead');
    const theadTouchState = {
      active: false,
      startX: 0,
      startY: 0,
      lastY: 0,
      axis: null as 'x' | 'y' | null,
    };

    const handleTheadTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      theadTouchState.active = true;
      theadTouchState.startX = t.clientX;
      theadTouchState.startY = t.clientY;
      theadTouchState.lastY = t.clientY;
      theadTouchState.axis = null;
    };

    const handleTheadTouchMove = (e: TouchEvent) => {
      if (!theadTouchState.active || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = theadTouchState.startX - t.clientX;
      const dy = theadTouchState.startY - t.clientY;
      const stepY = theadTouchState.lastY - t.clientY;
      theadTouchState.lastY = t.clientY;

      if (!theadTouchState.axis) {
        if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
        theadTouchState.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      }

      if (theadTouchState.axis === 'y') {
        if (e.cancelable) e.preventDefault();
        scrollOuterVertically(el, stepY);
      }
    };

    const handleTheadTouchEnd = () => {
      theadTouchState.active = false;
      theadTouchState.axis = null;
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    if (thead) {
      thead.addEventListener('touchstart', handleTheadTouchStart, { passive: true });
      thead.addEventListener('touchmove', handleTheadTouchMove, { passive: false });
      thead.addEventListener('touchend', handleTheadTouchEnd, { passive: true });
      thead.addEventListener('touchcancel', handleTheadTouchEnd, { passive: true });
    }

    return () => {
      if (wheelResetTimer !== null) window.clearTimeout(wheelResetTimer);
      el.removeEventListener('wheel', handleWheel);
      if (thead) {
        thead.removeEventListener('touchstart', handleTheadTouchStart);
        thead.removeEventListener('touchmove', handleTheadTouchMove);
        thead.removeEventListener('touchend', handleTheadTouchEnd);
        thead.removeEventListener('touchcancel', handleTheadTouchEnd);
      }
    };
  }, [scrollRef, reattachKey]);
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
