import { RefObject, useEffect, useState } from 'react';
import {
  getEffectiveViewportWidth,
  getRectZoomScale,
  getRootCssZoom,
  PWA_VIEWPORT_SYNC_EVENT,
} from '../utils/pwaViewportGuard';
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
    const zoom = getRootCssZoom();
    if (zoom > 1.001) {
      const rectScale = getRectZoomScale();
      const viewportBottomLocal =
        (window.innerHeight || document.documentElement.clientHeight) / zoom;
      const docRect = document.documentElement.getBoundingClientRect();
      const bodyRect = document.body ? document.body.getBoundingClientRect() : docRect;
      const contentBottomLocal = Math.max(docRect.bottom, bodyRect.bottom) / rectScale;
      return Math.max(0, contentBottomLocal - viewportBottomLocal);
    }
    return Math.max(
      0,
      document.documentElement.scrollHeight - (window.scrollY + window.innerHeight),
    );
  }
  return Math.max(0, scroller.scrollHeight - (scroller.scrollTop + scroller.clientHeight));
}

const TABLE_HEADER_CLEARANCE_PX = 16;

function getDashboardHeaderBottom(): number {
  const header =
    document.querySelector<HTMLElement>('[data-app-header="true"]') ||
    document.querySelector<HTMLElement>('header');
  if (!header) return 0;
  const style = window.getComputedStyle(header);
  if (style.display === 'none' || style.visibility === 'hidden') {
    return 0;
  }
  const rect = header.getBoundingClientRect();
  if (rect.height <= 0 || rect.bottom <= 0) {
    return 0;
  }
  return Math.max(0, rect.bottom / getRectZoomScale());
}

let cachedWindowScrollScale = 1;
let windowScrollScaleCalibratedForZoom = 1;

function getWindowScrollScale(): number {
  const zoom = getRootCssZoom();
  if (zoom <= 1.001) {
    cachedWindowScrollScale = 1;
    windowScrollScaleCalibratedForZoom = 1;
    return 1;
  }
  if (Math.abs(windowScrollScaleCalibratedForZoom - zoom) > 0.05) {
    cachedWindowScrollScale = 1;
    windowScrollScaleCalibratedForZoom = 1;
  }
  return cachedWindowScrollScale;
}

function scrollOuterVertically(tableContainer: HTMLElement, deltaLocalY: number) {
  if (!deltaLocalY) return;
  const scroller = findOuterVerticalScroller(tableContainer);
  if (
    scroller &&
    scroller !== document.scrollingElement &&
    scroller !== document.documentElement
  ) {
    scroller.scrollTop += deltaLocalY;
    return;
  }

  const zoom = getRootCssZoom();
  if (zoom <= 1.001) {
    window.scrollBy(0, deltaLocalY);
    return;
  }

  const scale = getWindowScrollScale();
  const hasCalibrationRoom =
    deltaLocalY > 0
      ? getOuterRemainingDown(scroller) > deltaLocalY + 6
      : window.scrollY > Math.abs(deltaLocalY) * zoom + 6;
  const needsCalibration =
    hasCalibrationRoom &&
    Math.abs(windowScrollScaleCalibratedForZoom - zoom) > 0.05 &&
    Math.abs(deltaLocalY) >= 4;

  if (!needsCalibration) {
    window.scrollBy(0, deltaLocalY * scale);
    return;
  }

  const rectScale = getRectZoomScale();
  const beforeTop = tableContainer.getBoundingClientRect().top;
  window.scrollBy(0, deltaLocalY * scale);
  const afterTop = tableContainer.getBoundingClientRect().top;
  const actualLocalDelta = (beforeTop - afterTop) / rectScale;

  // Only lock calibration if the page actually moved freely (not clamped at top/bottom edge)
  if (
    Math.abs(actualLocalDelta) >= 2 &&
    Math.sign(actualLocalDelta) === Math.sign(deltaLocalY)
  ) {
    const ratio = Math.abs(actualLocalDelta / deltaLocalY);
    // Distinguish ~1.0 (scrollBy already scales with html zoom) vs ~1/zoom (scrollBy in viewport px)
    if (ratio < 0.72) {
      const calibrated = Math.min(zoom * 1.15, Math.max(1, scale / ratio));
      cachedWindowScrollScale = calibrated;
      windowScrollScaleCalibratedForZoom = zoom;
      const remainderLocal = deltaLocalY - actualLocalDelta;
      if (Math.abs(remainderLocal) > 0.5) {
        window.scrollBy(0, remainderLocal * calibrated);
      }
    } else if (ratio > 1.35) {
      const calibrated = Math.max(0.25, scale / ratio);
      cachedWindowScrollScale = calibrated;
      windowScrollScaleCalibratedForZoom = zoom;
    } else {
      cachedWindowScrollScale = scale;
      windowScrollScaleCalibratedForZoom = zoom;
    }
  }
}

export interface StickyTableScrollOptions {
  /**
   * Optional outer box ref whose top edge should dock at the clearance gap below the main
   * dashboard `<header>` (used e.g. by the Excel export preview box so its title + formula bar
   * stay cleanly visible below `<header>`).
   */
  anchorRef?: RefObject<HTMLElement | null>;
}

/**
 * Enforces two-phase sticky scrolling and strictly orthogonal (X or Y, never diagonal)
 * table scrolling:
 * 1) Before the table header (`<thead>`) or dock anchor reaches the clearance gap below the main
 *    dashboard `<header>`, vertical wheel or touch gestures scroll the outer container smoothly
 *    and clamp right at the clearance line without overlapping `<header>`.
 * 2) Once docked at the clearance gap, the table body scrolls vertically.
 *    - Scrolling back up past `scrollTop === 0` yields naturally to the outer container (preserving
 *      full native touch fling inertia on smartphones).
 *    - Reaching the bottom row clamps downward scroll so the header / preview top is never pushed
 *      above the clearance gap below `<header>`.
 * 3) Horizontal wheel / Shift+Wheel / touch gestures work anywhere on the table including `<thead>`.
 * 4) Tracks `data-scrolled-x="true"|"false"` on the scroll container so sticky column shadows only
 *    appear after horizontal scrolling begins.
 */
export function useStickyTableScroll(
  scrollRef: RefObject<HTMLDivElement | null>,
  reattachKey?: unknown,
  options?: StickyTableScrollOptions,
) {
  const anchorRef = options?.anchorRef;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const anchorEl = anchorRef?.current || null;

    let wheelAxis: 'x' | 'y' | null = null;
    let wheelResetTimer: number | null = null;
    let momentumRafId: number | null = null;

    const cancelMomentum = () => {
      if (momentumRafId !== null) {
        window.cancelAnimationFrame(momentumRafId);
        momentumRafId = null;
      }
    };

    const syncScrollAttributes = () => {
      const scrolledX = el.scrollLeft > 1;
      el.dataset.scrolledX = scrolledX ? 'true' : 'false';

      // Keep vertical overscroll chaining 'auto' at top (so fast upward touch flicks glide
      // smoothly with native browser inertia), and 'contain' once scrolled toward the bottom
      // (so fast downward touch flicks at the last row never push the header past the gap).
      const hasVerticalOverflow = el.scrollHeight > el.clientHeight + 1;
      const nearBottom =
        hasVerticalOverflow &&
        el.scrollTop > 1 &&
        Math.ceil(el.scrollTop + el.clientHeight) >= el.scrollHeight - 24;
      el.style.overscrollBehaviorY = nearBottom ? 'contain' : 'auto';
    };

    syncScrollAttributes();

    const isInsideThead = (target: EventTarget | null): boolean => {
      if (!(target instanceof Element)) return false;
      return Boolean(target.closest('thead'));
    };

    const isInsideHorizontalStrip = (target: EventTarget | null): boolean => {
      if (!(target instanceof Element)) return false;
      return Boolean(target.closest('[data-horizontal-strip="true"]'));
    };

    const getOuterScrollTop = (scroller: HTMLElement | null): number => {
      if (!scroller) return window.scrollY / getWindowScrollScale();
      if (
        scroller === document.scrollingElement ||
        scroller === document.documentElement
      ) {
        return window.scrollY / getWindowScrollScale();
      }
      return scroller.scrollTop;
    };

    const isAnchorCssSticky = (): boolean => {
      if (!anchorEl) return false;
      return window.getComputedStyle(anchorEl).position === 'sticky';
    };

    const getDockMetrics = () => {
      const targetDockTop = getDashboardHeaderBottom() + TABLE_HEADER_CLEARANCE_PX;
      const dockNode = anchorEl || el;
      const anchorTop = dockNode.getBoundingClientRect().top / getRectZoomScale();
      const distanceToDock = anchorTop - targetDockTop;
      const outer = findOuterVerticalScroller(el);
      const remainingDown = getOuterRemainingDown(outer);
      return { distanceToDock, remainingDown, targetDockTop, anchorTop, outer };
    };

    const isTableHeaderDocked = (): boolean => {
      const { distanceToDock, remainingDown } = getDockMetrics();
      if (distanceToDock <= 2) {
        return true;
      }
      return remainingDown <= 2;
    };

    const scrollOuterDownClamped = (deltaY: number): number => {
      if (deltaY <= 0) return 0;
      const { distanceToDock, remainingDown } = getDockMetrics();
      if (distanceToDock < -0.5 && !isAnchorCssSticky()) {
        scrollOuterVertically(el, distanceToDock);
        return 0;
      }
      if (distanceToDock <= 1 || remainingDown <= 1) return 0;
      const step = Math.min(deltaY, distanceToDock, remainingDown);
      if (step > 0) {
        scrollOuterVertically(el, step);
      }
      return step;
    };

    const startOuterMomentum = (initialVelocityPxPerFrame: number, allowInnerFallback: boolean) => {
      cancelMomentum();
      let velocity = initialVelocityPxPerFrame;
      const step = () => {
        if (Math.abs(velocity) < 0.6) {
          momentumRafId = null;
          return;
        }
        if (velocity > 0) {
          const movedOuter = scrollOuterDownClamped(velocity);
          const leftover = velocity - movedOuter;
          if (leftover > 0 && allowInnerFallback && el.scrollHeight > el.clientHeight + 1) {
            const prevTop = el.scrollTop;
            el.scrollTop += leftover;
            if (Math.abs(el.scrollTop - prevTop) < 0.25) {
              momentumRafId = null;
              return;
            }
          } else if (movedOuter <= 0.25) {
            momentumRafId = null;
            return;
          }
        } else {
          scrollOuterVertically(el, velocity);
        }
        velocity *= 0.92;
        momentumRafId = window.requestAnimationFrame(step);
      };
      momentumRafId = window.requestAnimationFrame(step);
    };

    const handleWheel = (e: WheelEvent) => {
      if (!el.isConnected) return;
      cancelMomentum();
      const zoom = getRootCssZoom();
      const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? el.clientHeight : 1 / zoom;
      let dx = e.deltaX * unit;
      let dy = e.deltaY * unit;

      // Support Shift + vertical wheel as horizontal scroll
      if (e.shiftKey && dx === 0 && dy !== 0) {
        dx = dy;
        dy = 0;
      }

      const absX = Math.abs(dx);
      const absY = Math.abs(dy);
      if (absX === 0 && absY === 0) return;

      const targetInThead = isInsideThead(e.target);

      // Cursor over sticky table header (`<thead>`): allow horizontal scrolling freely,
      // and scroll outer vertically while clamping downward motion at the clearance gap.
      if (targetInThead) {
        if (absX > absY) {
          e.preventDefault();
          el.scrollLeft += dx;
          syncScrollAttributes();
          return;
        }
        e.preventDefault();
        if (dy > 0) {
          scrollOuterDownClamped(dy);
        } else if (dy < 0) {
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

      if (!wheelAxis) {
        wheelAxis = absX > absY ? 'x' : 'y';
      }

      if (wheelAxis === 'x') {
        e.preventDefault();
        if (dx !== 0) {
          el.scrollLeft += dx;
          syncScrollAttributes();
        }
        return;
      }

      // Phase 1: before header / preview box docks at clearance gap below dashboard header
      if (dy > 0) {
        const { distanceToDock, remainingDown } = getDockMetrics();
        if (distanceToDock < -0.5 && !isAnchorCssSticky()) {
          scrollOuterVertically(el, distanceToDock);
        } else if (distanceToDock > 1 && remainingDown > 1) {
          e.preventDefault();
          const outerStep = Math.min(dy, distanceToDock, remainingDown);
          scrollOuterVertically(el, outerStep);
          const leftover = dy - outerStep;
          if (leftover > 0 && el.scrollHeight > el.clientHeight + 1) {
            el.scrollTop += leftover;
          }
          syncScrollAttributes();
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

      // Reached bottom row: NEVER force table header / preview box past the clearance gap
      if (dy > 0 && !canScrollDown) {
        e.preventDefault();
        scrollOuterDownClamped(dy);
        return;
      }

      // Prevent diagonal drift while scrolling inside the table body
      if (absX > 0) {
        e.preventDefault();
        if (canScrollUp || canScrollDown) {
          el.scrollTop += dy;
          syncScrollAttributes();
        }
      }
    };

    const touchState = {
      active: false,
      inThead: false,
      inOuterChrome: false,
      startX: 0,
      startY: 0,
      lastY: 0,
      lastTime: 0,
      velocityY: 0,
      axis: null as 'x' | 'y' | null,
      interceptedOuterDown: false,
      interceptedOuterUp: false,
    };

    const beginTouch = (e: TouchEvent, inOuterChrome: boolean) => {
      cancelMomentum();
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      touchState.active = true;
      touchState.inThead = !inOuterChrome && isInsideThead(e.target);
      touchState.inOuterChrome = inOuterChrome;
      touchState.startX = t.clientX;
      touchState.startY = t.clientY;
      touchState.lastY = t.clientY;
      touchState.lastTime = performance.now();
      touchState.velocityY = 0;
      touchState.axis = null;
      touchState.interceptedOuterDown = false;
      touchState.interceptedOuterUp = false;
    };

    const handleTouchStart = (e: TouchEvent) => {
      beginTouch(e, false);
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!el.isConnected || !touchState.active || touchState.inOuterChrome || e.touches.length !== 1) return;
      const t = e.touches[0];
      const now = performance.now();
      const dt = Math.max(1, now - touchState.lastTime);
      const zoom = getRootCssZoom();
      const dx = (touchState.startX - t.clientX) / zoom;
      const dy = (touchState.startY - t.clientY) / zoom;
      const stepY = (touchState.lastY - t.clientY) / zoom;
      touchState.lastY = t.clientY;
      touchState.lastTime = now;
      touchState.velocityY = touchState.velocityY * 0.4 + ((stepY / dt) * 16.67) * 0.6;

      if (!touchState.axis) {
        if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
        touchState.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      }

      // Horizontal touch drag (both in table body and in `<thead>`): allow native smooth X scroll
      if (touchState.axis !== 'y') {
        return;
      }

      const { distanceToDock, remainingDown } = getDockMetrics();
      const docked = distanceToDock <= 2 || remainingDown <= 2;

      // Vertical touch drag on `<thead>`
      if (touchState.inThead) {
        if (stepY > 0) {
          // Scrolling down from header: dock cleanly up to clearance gap, never push past gap
          if (e.cancelable) e.preventDefault();
          touchState.interceptedOuterDown = true;
          scrollOuterDownClamped(stepY);
          return;
        }
        // Scrolling up from header:
        // If inner body is already at top, let native scroll-chaining give silky-smooth flick inertia.
        if (el.scrollTop <= 0) {
          return;
        }
        if (e.cancelable) e.preventDefault();
        touchState.interceptedOuterUp = true;
        scrollOuterVertically(el, stepY);
        return;
      }

      // Phase 1: not yet docked below dashboard header -> move entire table + header and clamp at clearance gap
      if (stepY > 0 && !docked) {
        touchState.interceptedOuterDown = true;
        if (e.cancelable) e.preventDefault();
        const outerStep = Math.min(stepY, Math.max(0, distanceToDock), remainingDown);
        scrollOuterVertically(el, outerStep);
        const leftover = stepY - outerStep;
        if (leftover > 0 && el.scrollHeight > el.clientHeight + 1) {
          el.scrollTop += leftover;
        }
        syncScrollAttributes();
        return;
      }

      const canScrollDown = Math.ceil(el.scrollTop + el.clientHeight) < el.scrollHeight - 1;

      // At bottom row and continuing to scroll down: clamp so header never passes the clearance gap
      if (stepY > 0 && !canScrollDown) {
        if (e.cancelable) e.preventDefault();
        scrollOuterDownClamped(stepY);
        return;
      }

      // Scrolling UP (`stepY < 0`): NEVER block or hijack with preventDefault so fast upward
      // touch flicks keep 100% native browser deceleration and momentum on smartphones.
      if (stepY < 0) {
        return;
      }

      // If this downward gesture already committed to outer scroll before docking, clamp cleanly
      if (touchState.interceptedOuterDown && !docked) {
        if (e.cancelable) e.preventDefault();
        scrollOuterDownClamped(stepY);
      }
    };

    const handleTouchEnd = () => {
      if (touchState.active && touchState.axis === 'y') {
        const v = touchState.velocityY;
        if (touchState.interceptedOuterDown && v > 2) {
          startOuterMomentum(Math.min(v, 48), !touchState.inThead && !touchState.inOuterChrome);
        } else if (touchState.interceptedOuterUp && v < -2) {
          startOuterMomentum(Math.max(v, -48), false);
        }
      }
      touchState.active = false;
      touchState.inThead = false;
      touchState.inOuterChrome = false;
      touchState.axis = null;
      touchState.interceptedOuterDown = false;
      touchState.interceptedOuterUp = false;
    };

    // Safety guard for native touch/trackpad momentum + horizontal shadow sync
    const handleInnerScroll = () => {
      if (!el.isConnected) return;
      syncScrollAttributes();
      if (el.scrollTop > 0 && !isTableHeaderDocked()) {
        const { distanceToDock, remainingDown } = getDockMetrics();
        const overflowDelta = el.scrollTop;
        el.scrollTop = 0;
        const clampedStep = Math.min(overflowDelta, Math.max(0, distanceToDock), remainingDown);
        if (clampedStep > 0) {
          scrollOuterVertically(el, clampedStep);
        }
      }
    };

    // Outer-scroller clearance guard: even when the user initiates a fast wheel/touch fling
    // above the table, never allow the table card to overshoot past the 16px gap below <header>.
    let lastOuterScrollTop = getOuterScrollTop(findOuterVerticalScroller(el));
    let isClampingOuter = false;

    const handleOuterScroll = () => {
      if (isClampingOuter || !el.isConnected) return;
      const outer = findOuterVerticalScroller(el);
      const currTop = getOuterScrollTop(outer);
      const movedDown = currTop > lastOuterScrollTop + 0.5;
      lastOuterScrollTop = currTop;

      if (isAnchorCssSticky()) return;
      const headerBottom = getDashboardHeaderBottom();
      if (headerBottom <= 0) return;

      const { distanceToDock } = getDockMetrics();
      if (distanceToDock < -0.5) {
        const overshoot = -distanceToDock;
        isClampingOuter = true;
        scrollOuterVertically(el, -overshoot);
        lastOuterScrollTop = getOuterScrollTop(outer);
        if (movedDown && el.scrollHeight > el.clientHeight + 1) {
          el.scrollTop += overshoot;
          syncScrollAttributes();
        }
        window.requestAnimationFrame(() => {
          isClampingOuter = false;
        });
      }
    };

    // Optional outer chrome listeners (e.g. Excel preview box header, formula bar, sheet tabs)
    // so dragging/wheeling over the preview box chrome shares the exact same docking + gap clamp.
    const handleAnchorWheel = (e: WheelEvent) => {
      if (!anchorEl || !el.isConnected) return;
      if (e.target instanceof Node && el.contains(e.target)) return;
      const zoom = getRootCssZoom();
      const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? anchorEl.clientHeight : 1 / zoom;
      if (isInsideHorizontalStrip(e.target)) {
        const absX = Math.abs(e.deltaX * unit);
        const absY = Math.abs(e.deltaY * unit);
        if (absX > absY || e.shiftKey) return;
      }
      cancelMomentum();
      const dy = e.deltaY * unit;
      const dx = e.deltaX * unit;
      if (Math.abs(dy) >= Math.abs(dx) && dy !== 0) {
        e.preventDefault();
        if (dy > 0) {
          scrollOuterDownClamped(dy);
        } else {
          scrollOuterVertically(el, dy);
        }
      }
    };

    const handleAnchorTouchStart = (e: TouchEvent) => {
      if (!anchorEl || !el.isConnected) return;
      if (e.target instanceof Node && el.contains(e.target)) return;
      if (isInsideHorizontalStrip(e.target)) return;
      beginTouch(e, true);
    };

    const handleAnchorTouchMove = (e: TouchEvent) => {
      if (!anchorEl || !el.isConnected || !touchState.active || !touchState.inOuterChrome || e.touches.length !== 1) {
        return;
      }
      const t = e.touches[0];
      const now = performance.now();
      const dt = Math.max(1, now - touchState.lastTime);
      const zoom = getRootCssZoom();
      const dx = (touchState.startX - t.clientX) / zoom;
      const dy = (touchState.startY - t.clientY) / zoom;
      const stepY = (touchState.lastY - t.clientY) / zoom;
      touchState.lastY = t.clientY;
      touchState.lastTime = now;
      touchState.velocityY = touchState.velocityY * 0.4 + ((stepY / dt) * 16.67) * 0.6;

      if (!touchState.axis) {
        if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
        touchState.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      }
      if (touchState.axis !== 'y') return;

      if (stepY > 0) {
        if (e.cancelable) e.preventDefault();
        touchState.interceptedOuterDown = true;
        scrollOuterDownClamped(stepY);
      }
      // When scrolling UP (`stepY < 0`) on outer chrome, let native browser scroll handle it with full inertia
    };

    const fullscreenScroller = el.closest('[data-fullscreen-scroller="true"]');

    el.addEventListener('wheel', handleWheel, { passive: false });
    el.addEventListener('touchstart', handleTouchStart, { passive: true });
    el.addEventListener('touchmove', handleTouchMove, { passive: false });
    el.addEventListener('touchend', handleTouchEnd, { passive: true });
    el.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    el.addEventListener('scroll', handleInnerScroll, { passive: true });
    window.addEventListener('scroll', handleOuterScroll, { passive: true });
    fullscreenScroller?.addEventListener('scroll', handleOuterScroll, { passive: true });
    window.addEventListener('resize', syncScrollAttributes);
    window.addEventListener(PWA_VIEWPORT_SYNC_EVENT, syncScrollAttributes);

    if (anchorEl && anchorEl !== el) {
      anchorEl.addEventListener('wheel', handleAnchorWheel, { passive: false });
      anchorEl.addEventListener('touchstart', handleAnchorTouchStart, { passive: true });
      anchorEl.addEventListener('touchmove', handleAnchorTouchMove, { passive: false });
      anchorEl.addEventListener('touchend', handleTouchEnd, { passive: true });
      anchorEl.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    }

    return () => {
      cancelMomentum();
      if (wheelResetTimer !== null) window.clearTimeout(wheelResetTimer);
      el.removeEventListener('wheel', handleWheel);
      el.removeEventListener('touchstart', handleTouchStart);
      el.removeEventListener('touchmove', handleTouchMove);
      el.removeEventListener('touchend', handleTouchEnd);
      el.removeEventListener('touchcancel', handleTouchEnd);
      el.removeEventListener('scroll', handleInnerScroll);
      window.removeEventListener('scroll', handleOuterScroll);
      fullscreenScroller?.removeEventListener('scroll', handleOuterScroll);
      window.removeEventListener('resize', syncScrollAttributes);
      window.removeEventListener(PWA_VIEWPORT_SYNC_EVENT, syncScrollAttributes);
      el.style.overscrollBehaviorY = '';

      if (anchorEl && anchorEl !== el) {
        anchorEl.removeEventListener('wheel', handleAnchorWheel);
        anchorEl.removeEventListener('touchstart', handleAnchorTouchStart);
        anchorEl.removeEventListener('touchmove', handleAnchorTouchMove);
        anchorEl.removeEventListener('touchend', handleTouchEnd);
        anchorEl.removeEventListener('touchcancel', handleTouchEnd);
      }
    };
  }, [scrollRef, reattachKey, anchorRef]);
}

export function useAdaptiveNameTier(): AdaptiveNameTier {
  const [tier, setTier] = useState<AdaptiveNameTier>(() => {
    if (typeof window === 'undefined') return 'full';
    const w = getEffectiveViewportWidth();
    if (w < 480) return 'ultra';
    if (w < 1024) return 'compact';
    return 'full';
  });

  useEffect(() => {
    const update = () => {
      const w = getEffectiveViewportWidth();
      const next: AdaptiveNameTier = w < 480 ? 'ultra' : w < 1024 ? 'compact' : 'full';
      setTier((prev) => (prev === next ? prev : next));
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener(PWA_VIEWPORT_SYNC_EVENT, update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener(PWA_VIEWPORT_SYNC_EVENT, update);
    };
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
