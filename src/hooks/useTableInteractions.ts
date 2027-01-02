import { RefObject, useCallback, useEffect, useRef, useState } from 'react';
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
    const isExplicitScroller =
      curr.dataset.fullscreenScroller === 'true' ||
      curr.dataset.popupScroll === 'true' ||
      overflowY === 'scroll' ||
      (overflowY === 'auto' && style.overflowX !== 'hidden');
    if (isExplicitScroller && curr.scrollHeight > curr.clientHeight + 2) {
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

function getDashboardHeaderElement(): HTMLElement | null {
  return (
    document.querySelector<HTMLElement>('[data-app-header="true"]') ||
    document.querySelector<HTMLElement>('header')
  );
}

function getDashboardHeaderBottom(): number {
  const header = getDashboardHeaderElement();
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

function getMobileNavElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-app-mobile-nav="true"]');
}

const MIN_INTER_CARD_GAP_PX = 4;
const MAX_INTER_CARD_GAP_PX = 64;

function getFallbackMainHorizontalPadding(el: HTMLElement): number {
  const mainEl = el.closest<HTMLElement>('[data-app-main="true"], main');
  if (mainEl) {
    const padLeft = parseFloat(window.getComputedStyle(mainEl).paddingLeft);
    if (Number.isFinite(padLeft) && padLeft >= 8) {
      return Math.round(padLeft);
    }
  }
  const w = getEffectiveViewportWidth();
  if (w < 640) return 14;
  if (w < 1024) return 24;
  return 32;
}

/**
 * Measures the actual outer horizontal distance from the card container's left & right edges
 * to its enclosing workspace boundary (`[data-fullscreen-scroller]`, `[data-app-canvas]`, or viewport).
 * Uses the smaller of left/right distances so 2-column grid cards still measure their outer canvas margin.
 */
function getCardOuterHorizontalGap(dockCardEl: HTMLElement): number {
  const rectScale = getRectZoomScale();
  const cardRect = dockCardEl.getBoundingClientRect();

  if (cardRect.width > 1) {
    const outerBoundaryEl =
      dockCardEl.closest<HTMLElement>('[data-fullscreen-scroller="true"]') ||
      dockCardEl.closest<HTMLElement>('[data-app-canvas="true"]');

    let outerLeftLocal = 0;
    let outerRightLocal = 0;

    if (outerBoundaryEl) {
      const outerRect = outerBoundaryEl.getBoundingClientRect();
      if (outerRect.width > 1) {
        outerLeftLocal = outerRect.left / rectScale + outerBoundaryEl.clientLeft;
        const innerWidthLocal =
          outerBoundaryEl.clientWidth > 0
            ? outerBoundaryEl.clientWidth
            : outerRect.width / rectScale;
        outerRightLocal = outerLeftLocal + innerWidthLocal;
      }
    } else {
      const zoom = getRootCssZoom();
      outerLeftLocal = 0;
      outerRightLocal = (document.documentElement.clientWidth || window.innerWidth) / zoom;
    }

    if (outerRightLocal > outerLeftLocal) {
      const leftGap = cardRect.left / rectScale - outerLeftLocal;
      const rightGap = outerRightLocal - cardRect.right / rectScale;
      const minSideGap = Math.min(leftGap, rightGap);
      if (Number.isFinite(minSideGap) && minSideGap >= 8) {
        return Math.round(minSideGap);
      }
    }
  }

  return getFallbackMainHorizontalPadding(dockCardEl);
}

function isVisibleFlowElement(el: HTMLElement): boolean {
  const style = window.getComputedStyle(el);
  if (
    style.display === 'none' ||
    style.visibility === 'hidden' ||
    style.position === 'fixed' ||
    style.position === 'absolute'
  ) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 1 && rect.height > 1;
}

function hasHorizontalOverlap(a: DOMRect, b: DOMRect): boolean {
  return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 4;
}

function getStaticVerticalGapBetweenSiblings(
  prev: HTMLElement,
  next: HTMLElement,
): number | null {
  const parent = next.parentElement;
  if (!parent) return null;
  const parentStyle = window.getComputedStyle(parent);
  const prevStyle = window.getComputedStyle(prev);
  const nextStyle = window.getComputedStyle(next);

  const prevMarginBottom = parseFloat(prevStyle.marginBottom) || 0;
  const nextMarginTop = parseFloat(nextStyle.marginTop) || 0;
  const display = parentStyle.display;

  if (
    display === 'flex' ||
    display === 'inline-flex' ||
    display === 'grid' ||
    display === 'inline-grid'
  ) {
    const rowGap = parseFloat(parentStyle.rowGap) || 0;
    const total = rowGap + prevMarginBottom + nextMarginTop;
    return Number.isFinite(total) ? total : null;
  }

  const collapsed = Math.max(prevMarginBottom, nextMarginTop);
  return Number.isFinite(collapsed) ? collapsed : null;
}

/**
 * Measures the vertical spacing between the top edge of the table card container
 * and the bottom edge of the visible card container directly above it.
 * Safely handles `position: sticky` cards and transparent row/grid wrappers (e.g. `lg:grid-cols-12`)
 * so scroll position never distorts the measured inter-card spacing.
 */
function getInterCardVerticalGap(dockCardEl: HTMLElement): number | null {
  const rectScale = getRectZoomScale();
  const stopBoundary =
    dockCardEl.closest<HTMLElement>('[data-fullscreen-scroller="true"]') ||
    dockCardEl.closest<HTMLElement>('[data-app-main="true"], main') ||
    dockCardEl.closest<HTMLElement>('[data-app-canvas="true"]') ||
    document.body;

  const dockCardStyle = window.getComputedStyle(dockCardEl);
  const isDockCardSticky = dockCardStyle.position === 'sticky';
  const dockCardRect = dockCardEl.getBoundingClientRect();
  if (dockCardRect.width <= 1 || dockCardRect.height <= 1) {
    return null;
  }

  let current: HTMLElement | null = dockCardEl;
  let fallbackBelowGap: number | null = null;

  while (current && current !== stopBoundary && current !== document.body) {
    const parent: HTMLElement | null = current.parentElement;
    if (!parent) break;

    const currentRect = current === dockCardEl ? dockCardRect : current.getBoundingClientRect();
    const currentStyle = current === dockCardEl ? dockCardStyle : window.getComputedStyle(current);
    const isCurrentSticky = currentStyle.position === 'sticky';

    let prev = current.previousElementSibling as HTMLElement | null;
    while (prev) {
      if (isVisibleFlowElement(prev)) {
        const prevRect = prev.getBoundingClientRect();
        if (hasHorizontalOverlap(currentRect, prevRect)) {
          const prevSticky = window.getComputedStyle(prev).position === 'sticky';
          let gap: number | null = null;

          if (!isCurrentSticky && !prevSticky) {
            const referenceTop = !isDockCardSticky ? dockCardRect.top : currentRect.top;
            gap = (referenceTop - prevRect.bottom) / rectScale;
          } else {
            gap = getStaticVerticalGapBetweenSiblings(prev, current);
          }

          if (
            gap !== null &&
            Number.isFinite(gap) &&
            gap >= MIN_INTER_CARD_GAP_PX &&
            gap <= MAX_INTER_CARD_GAP_PX
          ) {
            return Math.round(gap);
          }
          if (gap !== null && gap > MAX_INTER_CARD_GAP_PX) {
            break;
          }
        }
      }
      prev = prev.previousElementSibling as HTMLElement | null;
    }

    if (fallbackBelowGap === null) {
      let next = current.nextElementSibling as HTMLElement | null;
      while (next) {
        if (isVisibleFlowElement(next)) {
          const nextRect = next.getBoundingClientRect();
          if (hasHorizontalOverlap(currentRect, nextRect)) {
            const nextSticky = window.getComputedStyle(next).position === 'sticky';
            let gap: number | null = null;
            if (!isCurrentSticky && !nextSticky) {
              gap = (nextRect.top - currentRect.bottom) / rectScale;
            } else {
              gap = getStaticVerticalGapBetweenSiblings(current, next);
            }
            if (
              gap !== null &&
              Number.isFinite(gap) &&
              gap >= MIN_INTER_CARD_GAP_PX &&
              gap <= MAX_INTER_CARD_GAP_PX
            ) {
              fallbackBelowGap = Math.round(gap);
            }
            break;
          }
        }
        next = next.nextElementSibling as HTMLElement | null;
      }
    }

    if (parent === stopBoundary || parent === document.body) {
      break;
    }
    const parentStyle = window.getComputedStyle(parent);
    const parentTopInset =
      (parseFloat(parentStyle.paddingTop) || 0) +
      (parseFloat(parentStyle.borderTopWidth) || 0);
    if (parentTopInset > 2) {
      break;
    }

    current = parent;
  }

  return fallbackBelowGap;
}

/**
 * Resolves the top & bottom docking clearance gap for a table card container:
 * - When the outer horizontal gap from the table card to the enclosing workspace edge is larger
 *   than the vertical gap between stacked card containers, uses the inter-card vertical gap
 *   (distance from the table card's top edge to the bottom edge of the card directly above it).
 * - Otherwise (e.g., narrow mobile screens), uses the outer horizontal margin.
 */
function getCardDockClearanceGap(dockCardEl: HTMLElement): number {
  const horizontalOuterGap = getCardOuterHorizontalGap(dockCardEl);
  const interCardGap = getInterCardVerticalGap(dockCardEl);
  if (interCardGap !== null && horizontalOuterGap > interCardGap) {
    return interCardGap;
  }
  return horizontalOuterGap;
}

/**
 * Returns the bottom viewport boundary in local CSS pixels:
 * - On mobile/tablet where the sticky bottom nav bar is visible: top edge of `[data-app-mobile-nav="true"]`.
 * - Inside a fullscreen scroller: bottom edge of the fullscreen scroller.
 * - Otherwise (desktop / public shared view): bottom edge of the visual viewport.
 */
function getViewportBottomBoundary(el: HTMLElement): number {
  const rectScale = getRectZoomScale();
  const mobileNav = getMobileNavElement();
  if (mobileNav) {
    const style = window.getComputedStyle(mobileNav);
    if (style.display !== 'none' && style.visibility !== 'hidden') {
      const rect = mobileNav.getBoundingClientRect();
      if (rect.height > 0 && rect.top > 0) {
        return rect.top / rectScale;
      }
    }
  }
  const fullscreenScroller = el.closest<HTMLElement>('[data-fullscreen-scroller="true"]');
  if (fullscreenScroller) {
    const rect = fullscreenScroller.getBoundingClientRect();
    if (rect.height > 0) {
      return rect.bottom / rectScale;
    }
  }
  const zoom = getRootCssZoom();
  return (window.innerHeight || document.documentElement.clientHeight) / zoom;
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

interface TouchSample {
  t: number;
  x: number;
  y: number;
}

const TOUCH_LOCK_DEADZONE_PX = 3;
const WHEEL_AXIS_RESET_MS = 150;
const AXIS_GUARD_WHEEL_MS = 220;
const AXIS_GUARD_TOUCH_TAIL_MS = 1500;
const TOUCH_VELOCITY_WINDOW_MS = 75;
const TOUCH_SAMPLE_KEEP_MS = 110;
const TOUCH_IDLE_CUTOFF_MS = 85;

function recordTouchSample(samples: TouchSample[], x: number, y: number, now: number) {
  samples.push({ t: now, x, y });
  const cutoff = now - TOUCH_SAMPLE_KEEP_MS;
  while (samples.length > 2 && samples[0].t < cutoff) {
    samples.shift();
  }
  if (samples.length > 10) {
    samples.splice(0, samples.length - 10);
  }
}

function computeFlingVelocity(
  samples: TouchSample[],
  now: number,
  zoom: number,
  axis: 'x' | 'y',
): number {
  if (samples.length < 2) return 0;
  const last = samples[samples.length - 1];
  if (now - last.t > TOUCH_IDLE_CUTOFF_MS) return 0;

  const coord = (s: TouchSample) => (axis === 'x' ? s.x : s.y);

  const windowCutoff = now - TOUCH_VELOCITY_WINDOW_MS;
  let windowFirst = samples[0];
  for (let i = 0; i < samples.length - 1; i += 1) {
    if (samples[i].t >= windowCutoff) {
      windowFirst = samples[i];
      break;
    }
  }
  const windowSpan = last.t - windowFirst.t;
  if (windowSpan < 2) return 0;
  const windowVel =
    (((coord(windowFirst) - coord(last)) / zoom) / Math.max(windowSpan, 5)) * 16.67;

  // Weight toward the final 32ms snap segment so sudden flicks after slower initial touch
  // preserve full release speed without getting diluted.
  const tailCutoff = last.t - 32;
  let tailFirst = samples[samples.length - 2];
  for (let i = samples.length - 2; i >= 0; i -= 1) {
    tailFirst = samples[i];
    if (samples[i].t <= tailCutoff) {
      break;
    }
  }
  const tailSpan = last.t - tailFirst.t;
  if (tailSpan < 2) {
    return windowVel;
  }
  const tailVel =
    (((coord(tailFirst) - coord(last)) / zoom) / Math.max(tailSpan, 5)) * 16.67;

  if (Math.sign(tailVel) !== 0 && Math.sign(tailVel) === Math.sign(windowVel)) {
    return windowVel * 0.25 + tailVel * 0.75;
  }
  return tailVel;
}

function applyFlingCurve(rawVelocityPerFrame: number, maxVelocityPerFrame: number): number {
  const absV = Math.abs(rawVelocityPerFrame);
  if (absV <= 2) return 0;
  const gain = absV <= 10 ? 1 : 1 + Math.min(0.75, (absV - 10) / 45);
  const boosted = Math.sign(rawVelocityPerFrame) * absV * gain;
  return Math.max(-maxVelocityPerFrame, Math.min(maxVelocityPerFrame, boosted));
}

function computeFlingVelocityX(samples: TouchSample[], now: number, zoom: number): number {
  return computeFlingVelocity(samples, now, zoom, 'x');
}

function computeFlingVelocityY(samples: TouchSample[], now: number, zoom: number): number {
  return computeFlingVelocity(samples, now, zoom, 'y');
}

function resolveWheelAxis(absX: number, absY: number, canOverflowX: boolean): 'x' | 'y' {
  if (canOverflowX) {
    return absX > absY ? 'x' : 'y';
  }
  // Tables without horizontal overflow only lock to 'x' on clear intentional horizontal flicks
  // so slightly-diagonal vertical trackpad scrolling never stalls.
  return absX > absY * 1.35 ? 'x' : 'y';
}

function resolveTouchAxis(absDx: number, absDy: number, canOverflowX: boolean): 'x' | 'y' {
  if (canOverflowX) {
    return absDx > absDy ? 'x' : 'y';
  }
  return absDx > absDy * 1.4 ? 'x' : 'y';
}

function isInsidePopupOrNativeScroll(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest('[data-popup-scroll="true"], [data-popup-overlay="true"], textarea, select'),
  );
}

export interface StickyTableScrollOptions {
  /**
   * Optional explicit outer card container ref whose top and bottom edges should dock cleanly
   * with symmetric horizontal-margin clearance below `<header>` (and above mobile sticky nav).
   * When omitted, automatically resolves the nearest `[data-academic-table-card="true"]` ancestor.
   */
  anchorRef?: RefObject<HTMLElement | null>;
}

/**
 * Enforces card-container-level two-phase sticky docking and strictly orthogonal (X or Y, never diagonal)
 * academic table scrolling across desktop, tablet, and mobile while preserving 100% native
 * browser touch & wheel momentum smoothness.
 */
export function useStickyTableScroll(
  scrollRef: RefObject<HTMLDivElement | null>,
  reattachKey?: unknown,
  options?: StickyTableScrollOptions,
) {
  const anchorRef = options?.anchorRef;
  const [resolvedScrollEl, setResolvedScrollEl] = useState<HTMLDivElement | null>(
    () => scrollRef.current,
  );
  const [resolvedAnchorEl, setResolvedAnchorEl] = useState<HTMLElement | null>(
    () => anchorRef?.current ?? null,
  );

  // Detect late-mounting viewports (e.g. after initial skeleton/loading states resolve)
  // even if caller reattachKey values did not change between renders.
  useEffect(() => {
    const nextScroll = scrollRef.current;
    if (nextScroll !== resolvedScrollEl) {
      setResolvedScrollEl(nextScroll);
    }
    const nextAnchor = anchorRef?.current ?? null;
    if (nextAnchor !== resolvedAnchorEl) {
      setResolvedAnchorEl(nextAnchor);
    }
  });

  useEffect(() => {
    const el = scrollRef.current || resolvedScrollEl;
    if (!el || !el.isConnected) return;
    el.dataset.stickyTableBound = 'true';

    const dockCardEl =
      anchorRef?.current ||
      resolvedAnchorEl ||
      el.closest<HTMLElement>('[data-academic-table-card="true"]') ||
      el;
    const hasOuterCard = dockCardEl !== el;
    const isFlexDockCard = hasOuterCard && dockCardEl.dataset.flexDockCard === 'true';

    let wheelAxis: 'x' | 'y' | null = null;
    let wheelIntercepted = false;
    let wheelResetTimer: number | null = null;
    let activeGuardAxis: 'x' | 'y' | null = null;
    let axisGuardUntilMs = 0;
    let axisGuardTimer: number | null = null;
    let lockedScrollLeft = el.scrollLeft;
    let lockedScrollTop = el.scrollTop;
    let lastDockedScrollTop = el.scrollTop;
    let lockedOuterScrollTop = 0;
    let momentumRafId: number | null = null;
    let geometryRafId: number | null = null;
    let appliedMaxHeight = '';
    let appliedStickyTop = '';
    let appliedOverflowX = '';
    let appliedOverflowY = '';
    let appliedDockedFlag = '';
    let appliedScrolledX = '';
    let appliedOverscrollY = '';
    let touchOuterRemainderY = 0;
    let touchInnerRemainderX = 0;
    let cachedGapPx = getCardDockClearanceGap(dockCardEl);
    let cachedHeaderBottom = getDashboardHeaderBottom();
    let cachedIsSticky =
      hasOuterCard && window.getComputedStyle(dockCardEl).position === 'sticky';

    const clearAxisGuard = () => {
      if (axisGuardTimer !== null) {
        window.clearTimeout(axisGuardTimer);
        axisGuardTimer = null;
      }
      activeGuardAxis = null;
      axisGuardUntilMs = 0;
      if (appliedOverflowX !== '') {
        el.style.overflowX = '';
        appliedOverflowX = '';
      }
    };

    const armAxisGuard = (axis: 'x' | 'y', durationMs: number, capturePositions = false) => {
      const now = performance.now();
      if (capturePositions || activeGuardAxis !== axis || now > axisGuardUntilMs) {
        lockedScrollLeft = el.scrollLeft;
        lockedScrollTop = el.scrollTop;
      }
      activeGuardAxis = axis;
      axisGuardUntilMs = now + durationMs;
      if (axisGuardTimer !== null) {
        window.clearTimeout(axisGuardTimer);
      }
      axisGuardTimer = window.setTimeout(() => {
        axisGuardTimer = null;
        if (performance.now() >= axisGuardUntilMs) {
          clearAxisGuard();
        }
      }, durationMs);

      const nextOverflowX = axis === 'y' ? 'hidden' : '';
      if (appliedOverflowX !== nextOverflowX) {
        el.style.overflowX = nextOverflowX;
        appliedOverflowX = nextOverflowX;
        if (nextOverflowX === 'hidden' && Math.abs(el.scrollLeft - lockedScrollLeft) > 0.5) {
          el.scrollLeft = lockedScrollLeft;
        }
      }
    };

    const cancelMomentum = () => {
      if (momentumRafId !== null) {
        window.cancelAnimationFrame(momentumRafId);
        momentumRafId = null;
      }
    };

    const canOverflowX = () => el.scrollWidth > el.clientWidth + 1;
    const canOverflowY = () => el.scrollHeight > el.clientHeight + 1;

    const syncScrollAttributes = () => {
      const nextScrolledX = el.scrollLeft > 1 ? 'true' : 'false';
      if (appliedScrolledX !== nextScrolledX) {
        el.dataset.scrolledX = nextScrolledX;
        appliedScrolledX = nextScrolledX;
      }

      // Keep vertical overscroll chaining 'auto' near top (so upward touch/wheel glides
      // seamlessly into the outer page with native browser inertia), and 'contain' near bottom.
      const nearBottom =
        canOverflowY() &&
        el.scrollTop > 1 &&
        Math.ceil(el.scrollTop + el.clientHeight) >= el.scrollHeight - 24;
      const nextOverscrollY = nearBottom ? 'contain' : 'auto';
      if (appliedOverscrollY !== nextOverscrollY) {
        el.style.overscrollBehaviorY = nextOverscrollY;
        appliedOverscrollY = nextOverscrollY;
      }
    };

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

    const getDockMetrics = () => {
      const targetDockTop = cachedHeaderBottom + cachedGapPx;
      const anchorTop = dockCardEl.getBoundingClientRect().top / getRectZoomScale();
      const distanceToDock = anchorTop - targetDockTop;
      const outer = findOuterVerticalScroller(el);
      const remainingDown = getOuterRemainingDown(outer);
      return { distanceToDock, remainingDown, targetDockTop, anchorTop, outer };
    };

    const isCardDocked = (): boolean => {
      const { distanceToDock, remainingDown } = getDockMetrics();
      if (distanceToDock <= 2) {
        return true;
      }
      return remainingDown <= 1;
    };

    const canOuterOvershootDock = (): boolean => {
      if (cachedIsSticky) return false;
      const { distanceToDock, remainingDown } = getDockMetrics();
      return remainingDown > Math.max(0, distanceToDock) + 2;
    };

    const isActiveNativeTouchScroll = (): boolean =>
      touchState.active && !touchState.interceptedOuterDown && !touchState.interceptedOuterUp;

    const syncDockLockState = (allowDeferDuringNativeTouch = false): boolean => {
      if (!appliedMaxHeight && dockCardEl.offsetHeight > 0) {
        syncDockGeometry();
      }
      const docked = isCardDocked();
      const deferLockToHidden =
        allowDeferDuringNativeTouch &&
        !docked &&
        appliedOverflowY === 'auto' &&
        isActiveNativeTouchScroll();
      const nextOverflowY = docked || deferLockToHidden ? 'auto' : 'hidden';
      const nextDockedFlag = docked ? 'true' : 'false';
      if (appliedOverflowY !== nextOverflowY) {
        el.style.overflowY = nextOverflowY;
        appliedOverflowY = nextOverflowY;
      }
      if (appliedDockedFlag !== nextDockedFlag) {
        el.dataset.docked = nextDockedFlag;
        appliedDockedFlag = nextDockedFlag;
      }
      if (docked) {
        lastDockedScrollTop = el.scrollTop;
      }
      return docked;
    };

    const syncDockGeometry = () => {
      if (!el.isConnected || !dockCardEl.isConnected) return;
      if (dockCardEl.offsetHeight <= 0) {
        syncDockLockState(true);
        return;
      }

      cachedGapPx = getCardDockClearanceGap(dockCardEl);
      cachedHeaderBottom = getDashboardHeaderBottom();
      cachedIsSticky =
        hasOuterCard && window.getComputedStyle(dockCardEl).position === 'sticky';

      const bottomBoundary = getViewportBottomBoundary(dockCardEl);
      const targetDockTop = cachedHeaderBottom + cachedGapPx;

      // Align non-sticky table card bottom clearance with `<main>`'s actual bottom padding
      // above the bottom boundary (e.g. 32px desktop, 24px tablet, 14px mobile) so `window`'s
      // natural maximum scroll stops cleanly at `targetDockTop` with zero physical overshoot.
      let bottomClearance = cachedGapPx;
      if (!cachedIsSticky && !dockCardEl.closest('[data-fullscreen-scroller="true"]')) {
        const mainEl = dockCardEl.closest<HTMLElement>('[data-app-main="true"], main');
        if (mainEl) {
          const zoom = getRootCssZoom();
          const viewportHeightLocal =
            (window.innerHeight || document.documentElement.clientHeight) / zoom;
          const mobileNavHeightLocal = Math.max(0, viewportHeightLocal - bottomBoundary);
          const mainPadBottom = parseFloat(window.getComputedStyle(mainEl).paddingBottom) || 0;
          const naturalBottomPad = Math.max(0, Math.round(mainPadBottom - mobileNavHeightLocal));
          bottomClearance = Math.min(48, Math.max(cachedGapPx, naturalBottomPad));
        }
      }

      const availableCardHeight = Math.max(
        220,
        Math.floor(bottomBoundary - bottomClearance - targetDockTop),
      );

      if (isFlexDockCard) {
        const nextCardMax = `${availableCardHeight}px`;
        if (appliedMaxHeight !== nextCardMax) {
          dockCardEl.style.maxHeight = nextCardMax;
          appliedMaxHeight = nextCardMax;
        }
        const nextTop = cachedIsSticky ? `${Math.round(targetDockTop)}px` : '';
        if (appliedStickyTop !== nextTop) {
          dockCardEl.style.top = nextTop;
          appliedStickyTop = nextTop;
        }
      } else if (hasOuterCard) {
        const chromeHeight = Math.max(0, dockCardEl.offsetHeight - el.offsetHeight);
        const nextTableMax = `${Math.max(140, Math.floor(availableCardHeight - chromeHeight))}px`;
        if (appliedMaxHeight !== nextTableMax) {
          el.style.maxHeight = nextTableMax;
          appliedMaxHeight = nextTableMax;
        }
      } else {
        const nextTableMax = `${availableCardHeight}px`;
        if (appliedMaxHeight !== nextTableMax) {
          el.style.maxHeight = nextTableMax;
          appliedMaxHeight = nextTableMax;
        }
      }

      syncScrollAttributes();
      syncDockLockState(true);
    };

    const scheduleDockGeometrySync = () => {
      if (geometryRafId !== null) return;
      geometryRafId = window.requestAnimationFrame(() => {
        geometryRafId = null;
        syncDockGeometry();
      });
    };

    const scrollOuterDownClamped = (deltaY: number): number => {
      if (deltaY <= 0) return 0;
      const { distanceToDock, remainingDown } = getDockMetrics();
      if (distanceToDock <= 1 || remainingDown <= 1) return 0;
      const step = Math.min(deltaY, distanceToDock, remainingDown);
      if (step > 0) {
        scrollOuterVertically(el, step);
      }
      return step;
    };

    const scrollOuterTouchSmooth = (deltaY: number, clampDown: boolean): number => {
      touchOuterRemainderY += deltaY;
      const whole =
        touchOuterRemainderY > 0
          ? Math.floor(touchOuterRemainderY)
          : Math.ceil(touchOuterRemainderY);
      if (whole === 0) return 0;
      touchOuterRemainderY -= whole;
      if (clampDown && whole > 0) {
        return scrollOuterDownClamped(whole);
      }
      scrollOuterVertically(el, whole);
      return whole;
    };

    const scrollInnerTouchHorizontal = (deltaX: number) => {
      touchInnerRemainderX += deltaX;
      const whole =
        touchInnerRemainderX > 0
          ? Math.floor(touchInnerRemainderX)
          : Math.ceil(touchInnerRemainderX);
      if (whole === 0) return;
      touchInnerRemainderX -= whole;
      el.scrollLeft += whole;
      lockedScrollLeft = el.scrollLeft;
      syncScrollAttributes();
    };

    const startHorizontalMomentum = (initialVelocityPxPerFrame: number) => {
      cancelMomentum();
      let velocity = initialVelocityPxPerFrame;
      let prevTime = performance.now();
      let remainderX = 0;
      const step = (now: number) => {
        if (!el.isConnected) {
          momentumRafId = null;
          return;
        }
        const dtFrames = Math.min(2.5, Math.max(0.25, (now - prevTime) / 16.67));
        prevTime = now;
        if (Math.abs(velocity) < 0.2) {
          momentumRafId = null;
          return;
        }
        remainderX += velocity * dtFrames;
        const whole = remainderX > 0 ? Math.floor(remainderX) : Math.ceil(remainderX);
        if (whole !== 0) {
          remainderX -= whole;
          const prevLeft = el.scrollLeft;
          el.scrollLeft = prevLeft + whole;
          lockedScrollLeft = el.scrollLeft;
          syncScrollAttributes();
          if (Math.abs(el.scrollLeft - prevLeft) < 0.25) {
            momentumRafId = null;
            return;
          }
        }
        if (Math.abs(el.scrollTop - lockedScrollTop) > 0.5) {
          el.scrollTop = lockedScrollTop;
        }
        velocity *= Math.pow(0.968, dtFrames);
        momentumRafId = window.requestAnimationFrame(step);
      };
      momentumRafId = window.requestAnimationFrame(step);
    };

    const startOuterMomentum = (initialVelocityPxPerFrame: number, allowInnerFallback: boolean) => {
      cancelMomentum();
      let velocity = initialVelocityPxPerFrame;
      let prevTime = performance.now();
      let remainderY = 0;
      const step = (now: number) => {
        if (!el.isConnected) {
          momentumRafId = null;
          return;
        }
        const dtFrames = Math.min(2.5, Math.max(0.25, (now - prevTime) / 16.67));
        prevTime = now;
        if (Math.abs(velocity) < 0.25) {
          momentumRafId = null;
          return;
        }
        const delta = velocity * dtFrames;
        if (delta > 0) {
          const movedOuter = scrollOuterDownClamped(delta);
          const leftover = delta - movedOuter;
          if (movedOuter > 0) {
            syncDockLockState(false);
          }
          if (leftover > 0 && allowInnerFallback && canOverflowY()) {
            remainderY += leftover;
            const wholeInner = Math.floor(remainderY);
            if (wholeInner > 0) {
              remainderY -= wholeInner;
              const prevTop = el.scrollTop;
              el.scrollTop += wholeInner;
              lockedScrollTop = el.scrollTop;
              lastDockedScrollTop = el.scrollTop;
              syncScrollAttributes();
              if (Math.abs(el.scrollTop - prevTop) < 0.25) {
                momentumRafId = null;
                return;
              }
            }
          } else if (movedOuter <= 0.25) {
            momentumRafId = null;
            return;
          }
        } else {
          scrollOuterVertically(el, delta);
        }
        if (Math.abs(el.scrollLeft - lockedScrollLeft) > 0.5) {
          el.scrollLeft = lockedScrollLeft;
        }
        velocity *= Math.pow(0.962, dtFrames);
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

      if (wheelResetTimer !== null) {
        window.clearTimeout(wheelResetTimer);
      }
      wheelResetTimer = window.setTimeout(() => {
        wheelAxis = null;
        wheelIntercepted = false;
        wheelResetTimer = null;
      }, WHEEL_AXIS_RESET_MS);

      const hasX = canOverflowX();
      if (e.shiftKey && hasX) {
        wheelAxis = 'x';
      } else if (!wheelAxis) {
        wheelAxis = resolveWheelAxis(absX, absY, hasX);
      }
      if (absX > 0 && absY > 0) {
        wheelIntercepted = true;
      }

      armAxisGuard(wheelAxis, AXIS_GUARD_WHEEL_MS);

      if (wheelAxis === 'x') {
        // Pure horizontal wheel without vertical component (outside a diagonal burst):
        // allow native browser smooth X scroll.
        if (absY === 0 && !wheelIntercepted && hasX) {
          return;
        }
        wheelIntercepted = true;
        e.preventDefault();
        if (dx !== 0 && hasX) {
          el.scrollLeft += dx;
          lockedScrollLeft = el.scrollLeft;
          syncScrollAttributes();
        }
        if (Math.abs(el.scrollTop - lockedScrollTop) > 0.5) {
          el.scrollTop = lockedScrollTop;
        }
        return;
      }

      if (dy === 0) {
        wheelIntercepted = true;
        e.preventDefault();
        if (Math.abs(el.scrollLeft - lockedScrollLeft) > 0.5) {
          el.scrollLeft = lockedScrollLeft;
        }
        return;
      }

      const targetInThead = isInsideThead(e.target);
      const dockedBeforeWheel = syncDockLockState();

      // Cursor over sticky table header (`<thead>`)
      if (targetInThead) {
        if (dy > 0) {
          // While undocked on pages whose natural bottom stops cleanly at dock top,
          // let native smooth wheel scroll glide seamlessly into the dock without jitter.
          if (!dockedBeforeWheel && absX === 0 && !wheelIntercepted && !canOuterOvershootDock()) {
            return;
          }
          wheelIntercepted = true;
          e.preventDefault();
          scrollOuterDownClamped(dy);
          return;
        }
        // Upward wheel on `<thead>`: let native smooth scroll glide up when undocked or at row 0
        if ((!dockedBeforeWheel || el.scrollTop <= 0) && absX === 0 && !wheelIntercepted) {
          return;
        }
        wheelIntercepted = true;
        e.preventDefault();
        scrollOuterVertically(el, dy);
        syncDockLockState();
        return;
      }

      // Phase 1: prevent inner table vertical scroll while card container top edge is NOT docked.
      // Because `el.style.overflowY === 'hidden'` already locks inner vertical scroll, allow pure
      // vertical wheel events to run 100% natively on the compositor when no overshoot is possible.
      if (!dockedBeforeWheel) {
        if (dy > 0) {
          if (absX === 0 && !wheelIntercepted && !canOuterOvershootDock()) {
            return;
          }
          wheelIntercepted = true;
          e.preventDefault();
          const outerStep = scrollOuterDownClamped(dy);
          const leftover = dy - outerStep;
          const dockedAfterWheel = syncDockLockState();
          if (dockedAfterWheel && leftover > 0 && canOverflowY()) {
            el.scrollTop += leftover;
            lockedScrollTop = el.scrollTop;
            lastDockedScrollTop = el.scrollTop;
          }
          syncScrollAttributes();
        } else if (absX > 0 || wheelIntercepted) {
          wheelIntercepted = true;
          e.preventDefault();
          scrollOuterVertically(el, dy);
          syncDockLockState();
        }
        return;
      }

      const canScrollUp = dy < 0 && el.scrollTop > 0;
      const canScrollDown =
        dy > 0 && Math.ceil(el.scrollTop + el.clientHeight) < el.scrollHeight - 1;

      if (dy < 0 && !canScrollUp) {
        if (absX > 0 || wheelIntercepted) {
          wheelIntercepted = true;
          e.preventDefault();
          scrollOuterVertically(el, dy);
          syncDockLockState();
        }
        return;
      }

      // Reached bottom row: NEVER force card container past the top clearance gap
      if (dy > 0 && !canScrollDown) {
        wheelIntercepted = true;
        e.preventDefault();
        scrollOuterDownClamped(dy);
        syncDockLockState();
        return;
      }

      // Prevent diagonal drift when trackpad simultaneously emits horizontal delta during vertical scroll
      if (absX > 0 || wheelIntercepted) {
        wheelIntercepted = true;
        e.preventDefault();
        el.scrollTop += dy;
        lockedScrollTop = el.scrollTop;
        lastDockedScrollTop = el.scrollTop;
        syncScrollAttributes();
      }
    };

    const touchState = {
      active: false,
      inThead: false,
      inOuterChrome: false,
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      axis: null as 'x' | 'y' | null,
      interceptedOuterDown: false,
      interceptedOuterUp: false,
      samples: [] as TouchSample[],
    };

    const beginTouch = (e: TouchEvent, inOuterChrome: boolean) => {
      cancelMomentum();
      clearAxisGuard();
      touchOuterRemainderY = 0;
      touchInnerRemainderX = 0;
      if (e.touches.length !== 1) {
        touchState.active = false;
        return;
      }
      const t = e.touches[0];
      const now = performance.now();
      touchState.active = true;
      touchState.inThead = !inOuterChrome && isInsideThead(e.target);
      touchState.inOuterChrome = inOuterChrome;
      touchState.startX = t.clientX;
      touchState.startY = t.clientY;
      touchState.lastX = t.clientX;
      touchState.lastY = t.clientY;
      touchState.axis = null;
      touchState.interceptedOuterDown = false;
      touchState.interceptedOuterUp = false;
      touchState.samples = [{ t: now, x: t.clientX, y: t.clientY }];
      lockedScrollLeft = el.scrollLeft;
      lockedScrollTop = el.scrollTop;
      lockedOuterScrollTop = getOuterScrollTop(findOuterVerticalScroller(el));
    };

    const handleTouchStart = (e: TouchEvent) => {
      syncDockLockState(false);
      beginTouch(e, false);
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!el.isConnected || !touchState.active || touchState.inOuterChrome || e.touches.length !== 1) {
        return;
      }
      const t = e.touches[0];
      const now = performance.now();
      const zoom = getRootCssZoom();
      const totalDx = (touchState.startX - t.clientX) / zoom;
      const totalDy = (touchState.startY - t.clientY) / zoom;
      const stepX = (touchState.lastX - t.clientX) / zoom;
      const stepY = (touchState.lastY - t.clientY) / zoom;
      touchState.lastX = t.clientX;
      touchState.lastY = t.clientY;
      recordTouchSample(touchState.samples, t.clientX, t.clientY, now);

      const hasX = canOverflowX();

      if (!touchState.axis) {
        if (Math.abs(totalDx) < TOUCH_LOCK_DEADZONE_PX && Math.abs(totalDy) < TOUCH_LOCK_DEADZONE_PX) {
          return;
        }
        touchState.axis = resolveTouchAxis(Math.abs(totalDx), Math.abs(totalDy), hasX);
        armAxisGuard(touchState.axis, AXIS_GUARD_TOUCH_TAIL_MS);
      } else {
        armAxisGuard(touchState.axis, AXIS_GUARD_TOUCH_TAIL_MS);
      }

      // Horizontal touch drag: prevent native diagonal pan so vertical position never oscillates,
      // and drive smooth 1:1 subpixel-accumulated horizontal scroll with inertia on release.
      if (touchState.axis === 'x') {
        if (e.cancelable) {
          e.preventDefault();
        }
        if (hasX && stepX !== 0) {
          scrollInnerTouchHorizontal(stepX);
        }
        lockedScrollLeft = el.scrollLeft;
        if (Math.abs(el.scrollTop - lockedScrollTop) > 0.5) {
          el.scrollTop = lockedScrollTop;
        }
        return;
      }

      // Vertical touch drag: compositor horizontal lock (`overflow-x: hidden`) prevents X vibration;
      // keep fallback clamp for safety.
      if (Math.abs(el.scrollLeft - lockedScrollLeft) > 0.5) {
        el.scrollLeft = lockedScrollLeft;
      }

      const docked = syncDockLockState(true);

      // Vertical touch drag on `<thead>`
      if (touchState.inThead) {
        if (stepY > 0) {
          if (!e.cancelable) return;
          e.preventDefault();
          touchState.interceptedOuterDown = true;
          scrollOuterTouchSmooth(stepY, true);
          syncDockLockState(true);
          return;
        }
        if (stepY < 0) {
          // When undocked or already at the top row, let native browser touch scroll glide up smoothly
          // unless this unbroken gesture already prevented native scroll earlier.
          if ((!docked || el.scrollTop <= 0) && !touchState.interceptedOuterDown) {
            return;
          }
          if (!e.cancelable) return;
          e.preventDefault();
          touchState.interceptedOuterUp = true;
          scrollOuterTouchSmooth(stepY, false);
          syncDockLockState(true);
        }
        return;
      }

      // Phase 1: not yet docked below dashboard header -> lock table content and scroll outer container only
      if (!docked) {
        if (stepY > 0) {
          if (!e.cancelable) return;
          e.preventDefault();
          touchState.interceptedOuterDown = true;
          const outerStep = scrollOuterTouchSmooth(stepY, true);
          const leftover = Math.max(0, stepY - outerStep);
          const dockedNow = syncDockLockState(false);
          if (dockedNow && leftover > 0 && canOverflowY()) {
            el.scrollTop += leftover;
            lockedScrollTop = el.scrollTop;
            lastDockedScrollTop = el.scrollTop;
          }
          syncScrollAttributes();
        } else if (stepY < 0) {
          // Let upward drags while undocked run 100% natively on the browser compositor (zero stutter/quantization)
          // unless we already cancelled native scroll earlier in this same unbroken touch gesture.
          if (!touchState.interceptedOuterDown) {
            return;
          }
          if (!e.cancelable) return;
          e.preventDefault();
          touchState.interceptedOuterUp = true;
          scrollOuterTouchSmooth(stepY, false);
          syncDockLockState(false);
        }
        return;
      }

      const canScrollDown = Math.ceil(el.scrollTop + el.clientHeight) < el.scrollHeight - 1;

      // At bottom row and continuing to scroll down: clamp so card container never passes the clearance gap
      if (stepY > 0 && !canScrollDown) {
        if (!e.cancelable) return;
        e.preventDefault();
        scrollOuterTouchSmooth(stepY, true);
        syncDockLockState(true);
        return;
      }

      // If this continuous touch gesture started while undocked (so native compositor pan was prevented),
      // keep driving smooth inner scroll once docked for the remainder of the drag.
      if (touchState.interceptedOuterDown && canOverflowY()) {
        if (!e.cancelable) return;
        if (stepY > 0 && canScrollDown) {
          e.preventDefault();
          el.scrollTop += stepY;
          lockedScrollTop = el.scrollTop;
          lastDockedScrollTop = el.scrollTop;
          syncScrollAttributes();
          return;
        }
        if (stepY < 0 && el.scrollTop > 0) {
          e.preventDefault();
          el.scrollTop = Math.max(0, el.scrollTop + stepY);
          lockedScrollTop = el.scrollTop;
          lastDockedScrollTop = el.scrollTop;
          syncScrollAttributes();
          return;
        }
        if (stepY < 0 && el.scrollTop <= 0) {
          e.preventDefault();
          touchState.interceptedOuterUp = true;
          scrollOuterTouchSmooth(stepY, false);
          syncDockLockState(false);
          return;
        }
      }

      // Normal docked touch scroll: keep 100% native browser touch scroll & momentum (compositor overflow-x lock prevents diagonal X drift).
    };

    const handleTouchEnd = () => {
      const now = performance.now();
      const zoom = getRootCssZoom();
      if (touchState.active && touchState.axis) {
        armAxisGuard(touchState.axis, AXIS_GUARD_TOUCH_TAIL_MS);
        if (touchState.axis === 'x') {
          if (canOverflowX() && !touchState.inOuterChrome) {
            const vx = applyFlingCurve(computeFlingVelocityX(touchState.samples, now, zoom), 125);
            if (vx !== 0) {
              startHorizontalMomentum(vx);
            }
          }
        } else if (touchState.axis === 'y') {
          const v = applyFlingCurve(computeFlingVelocityY(touchState.samples, now, zoom), 95);
          if (touchState.interceptedOuterDown && v > 0) {
            startOuterMomentum(v, !touchState.inThead && !touchState.inOuterChrome);
          } else if (touchState.interceptedOuterUp && v < 0) {
            startOuterMomentum(v, false);
          }
        }
      }
      touchOuterRemainderY = 0;
      touchInnerRemainderX = 0;
      touchState.active = false;
      touchState.inThead = false;
      touchState.inOuterChrome = false;
      touchState.axis = null;
      touchState.interceptedOuterDown = false;
      touchState.interceptedOuterUp = false;
      touchState.samples = [];
      // Reconcile overflowY cleanly after finger lifts (if deferred during an active native upward drag)
      syncDockLockState(false);
    };

    // Safety guard for native touch/trackpad momentum + orthogonal drift clamp + dock lock & shadow sync
    const handleInnerScroll = () => {
      if (!el.isConnected) return;
      if (el.dataset.thumbDragging) {
        clearAxisGuard();
      } else if (activeGuardAxis && performance.now() <= axisGuardUntilMs) {
        if (activeGuardAxis === 'y' && Math.abs(el.scrollLeft - lockedScrollLeft) > 0.5) {
          el.scrollLeft = lockedScrollLeft;
        } else if (activeGuardAxis === 'x' && Math.abs(el.scrollTop - lockedScrollTop) > 0.5) {
          el.scrollTop = lockedScrollTop;
        }
      }
      const docked = syncDockLockState(true);
      if (!docked) {
        if (el.scrollTop > lastDockedScrollTop + 0.5) {
          el.scrollTop = lastDockedScrollTop;
        }
      } else {
        lastDockedScrollTop = el.scrollTop;
      }
      syncScrollAttributes();
    };

    const handlePointerDownReset = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') {
        clearAxisGuard();
      }
    };

    const handleFocusInReset = () => {
      clearAxisGuard();
    };

    // Outer-scroller sync: keeps dock lock state aligned without fighting native browser scroll
    // (zero reactive backward scroll-yanking -> eliminates desktop fast-scroll header vibration).
    let isClampingOuter = false;

    const handleOuterScroll = () => {
      if (isClampingOuter || !el.isConnected) return;

      // Keep outer page steady during active horizontal touch swipe across the table
      if (touchState.active && touchState.axis === 'x') {
        const outer = findOuterVerticalScroller(el);
        const currTop = getOuterScrollTop(outer);
        const driftY = currTop - lockedOuterScrollTop;
        if (Math.abs(driftY) > 1.5) {
          isClampingOuter = true;
          scrollOuterVertically(el, -driftY);
          window.requestAnimationFrame(() => {
            isClampingOuter = false;
          });
          return;
        }
      }

      syncDockLockState(true);
    };

    syncDockGeometry();
    scheduleDockGeometrySync();

    // Outer card chrome listeners (toolbar, search/filter bar, footer, formula bar, sheet tabs)
    // so dragging/wheeling over the card chrome shares the exact same card-container dock + gap clamp.
    const handleAnchorWheel = (e: WheelEvent) => {
      if (!hasOuterCard || !el.isConnected) return;
      if (e.target instanceof Node && el.contains(e.target)) return;
      if (isInsidePopupOrNativeScroll(e.target)) return;
      const zoom = getRootCssZoom();
      const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? dockCardEl.clientHeight : 1 / zoom;
      if (isInsideHorizontalStrip(e.target)) {
        const absX = Math.abs(e.deltaX * unit);
        const absY = Math.abs(e.deltaY * unit);
        if (absX > absY || e.shiftKey) return;
      }
      cancelMomentum();
      const dy = e.deltaY * unit;
      const dx = e.deltaX * unit;
      if (Math.abs(dy) >= Math.abs(dx) && dy > 0 && canOuterOvershootDock()) {
        e.preventDefault();
        scrollOuterDownClamped(dy);
      }
    };

    const handleAnchorTouchStart = (e: TouchEvent) => {
      if (!hasOuterCard || !el.isConnected) return;
      if (e.target instanceof Node && el.contains(e.target)) return;
      if (isInsideHorizontalStrip(e.target) || isInsidePopupOrNativeScroll(e.target)) return;
      if (e.target instanceof Element && e.target.closest('input')) return;
      beginTouch(e, true);
    };

    const handleAnchorTouchMove = (e: TouchEvent) => {
      if (
        !hasOuterCard ||
        !el.isConnected ||
        !touchState.active ||
        !touchState.inOuterChrome ||
        e.touches.length !== 1
      ) {
        return;
      }
      const t = e.touches[0];
      const now = performance.now();
      const zoom = getRootCssZoom();
      const totalDx = (touchState.startX - t.clientX) / zoom;
      const totalDy = (touchState.startY - t.clientY) / zoom;
      const stepY = (touchState.lastY - t.clientY) / zoom;
      touchState.lastX = t.clientX;
      touchState.lastY = t.clientY;
      recordTouchSample(touchState.samples, t.clientX, t.clientY, now);

      if (!touchState.axis) {
        if (Math.abs(totalDx) < TOUCH_LOCK_DEADZONE_PX && Math.abs(totalDy) < TOUCH_LOCK_DEADZONE_PX) {
          return;
        }
        touchState.axis = Math.abs(totalDx) > Math.abs(totalDy) ? 'x' : 'y';
      }
      if (touchState.axis !== 'y') return;

      if (stepY > 0) {
        if (!e.cancelable) return;
        e.preventDefault();
        touchState.interceptedOuterDown = true;
        scrollOuterTouchSmooth(stepY, true);
      } else if (stepY < 0 && touchState.interceptedOuterDown) {
        if (!e.cancelable) return;
        e.preventDefault();
        touchState.interceptedOuterUp = true;
        scrollOuterTouchSmooth(stepY, false);
      }
    };

    const fullscreenScroller = el.closest('[data-fullscreen-scroller="true"]');

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        scheduleDockGeometrySync();
      });
      resizeObserver.observe(dockCardEl);
      if (hasOuterCard) {
        resizeObserver.observe(el);
      }
      const headerEl = getDashboardHeaderElement();
      if (headerEl) resizeObserver.observe(headerEl);
      const mobileNavEl = getMobileNavElement();
      if (mobileNavEl) resizeObserver.observe(mobileNavEl);
      const mainEl = dockCardEl.closest<HTMLElement>('[data-app-main="true"], main');
      if (mainEl && mainEl !== dockCardEl) resizeObserver.observe(mainEl);
      const canvasEl = dockCardEl.closest<HTMLElement>('[data-app-canvas="true"]');
      if (canvasEl && canvasEl !== dockCardEl && canvasEl !== mainEl) {
        resizeObserver.observe(canvasEl);
      }
      if (document.body) resizeObserver.observe(document.body);
    }

    // Re-sync after initial page-transition animations (220ms) and webfont hydration settle
    let isDisposed = false;
    const settleTimers = [
      window.setTimeout(scheduleDockGeometrySync, 90),
      window.setTimeout(scheduleDockGeometrySync, 280),
    ];
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!isDisposed) scheduleDockGeometrySync();
      });
    }

    el.addEventListener('wheel', handleWheel, { passive: false });
    el.addEventListener('touchstart', handleTouchStart, { passive: true });
    el.addEventListener('touchmove', handleTouchMove, { passive: false });
    el.addEventListener('touchend', handleTouchEnd, { passive: true });
    el.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    el.addEventListener('scroll', handleInnerScroll, { passive: true });
    el.addEventListener('pointerdown', handlePointerDownReset, { passive: true });
    el.addEventListener('focusin', handleFocusInReset, { passive: true });
    window.addEventListener('scroll', handleOuterScroll, { passive: true });
    fullscreenScroller?.addEventListener('scroll', handleOuterScroll, { passive: true });
    window.addEventListener('resize', scheduleDockGeometrySync);
    window.addEventListener(PWA_VIEWPORT_SYNC_EVENT, scheduleDockGeometrySync);

    if (hasOuterCard) {
      dockCardEl.addEventListener('wheel', handleAnchorWheel, { passive: false });
      dockCardEl.addEventListener('touchstart', handleAnchorTouchStart, { passive: true });
      dockCardEl.addEventListener('touchmove', handleAnchorTouchMove, { passive: false });
      dockCardEl.addEventListener('touchend', handleTouchEnd, { passive: true });
      dockCardEl.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    }

    return () => {
      isDisposed = true;
      cancelMomentum();
      if (geometryRafId !== null) window.cancelAnimationFrame(geometryRafId);
      if (wheelResetTimer !== null) window.clearTimeout(wheelResetTimer);
      if (axisGuardTimer !== null) window.clearTimeout(axisGuardTimer);
      settleTimers.forEach((id) => window.clearTimeout(id));
      resizeObserver?.disconnect();
      el.removeEventListener('wheel', handleWheel);
      el.removeEventListener('touchstart', handleTouchStart);
      el.removeEventListener('touchmove', handleTouchMove);
      el.removeEventListener('touchend', handleTouchEnd);
      el.removeEventListener('touchcancel', handleTouchEnd);
      el.removeEventListener('scroll', handleInnerScroll);
      el.removeEventListener('pointerdown', handlePointerDownReset);
      el.removeEventListener('focusin', handleFocusInReset);
      window.removeEventListener('scroll', handleOuterScroll);
      fullscreenScroller?.removeEventListener('scroll', handleOuterScroll);
      window.removeEventListener('resize', scheduleDockGeometrySync);
      window.removeEventListener(PWA_VIEWPORT_SYNC_EVENT, scheduleDockGeometrySync);
      delete el.dataset.stickyTableBound;
      delete el.dataset.docked;
      if (appliedOverflowX !== '') {
        el.style.overflowX = '';
      }
      el.style.overflowY = '';
      el.style.overscrollBehaviorY = '';
      if (isFlexDockCard) {
        dockCardEl.style.maxHeight = '';
        dockCardEl.style.top = '';
      } else {
        el.style.maxHeight = '';
      }

      if (hasOuterCard) {
        dockCardEl.removeEventListener('wheel', handleAnchorWheel);
        dockCardEl.removeEventListener('touchstart', handleAnchorTouchStart);
        dockCardEl.removeEventListener('touchmove', handleAnchorTouchMove);
        dockCardEl.removeEventListener('touchend', handleTouchEnd);
        dockCardEl.removeEventListener('touchcancel', handleTouchEnd);
      }
    };
  }, [scrollRef, resolvedScrollEl, reattachKey, anchorRef, resolvedAnchorEl]);
}

/**
 * Lightweight standalone single-axis (strictly vertical OR horizontal, never diagonal) scroll lock
 * attached automatically inside `<AcademicTableViewport>` for tables that do not use
 * `useStickyTableScroll`. Preserves native touch/wheel smoothness while clamping orthogonal drift.
 */
export function useOrthogonalTableScroll(scrollRef: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    let wheelAxis: 'x' | 'y' | null = null;
    let wheelIntercepted = false;
    let wheelResetTimer: number | null = null;
    let activeGuardAxis: 'x' | 'y' | null = null;
    let axisGuardUntilMs = 0;
    let axisGuardTimer: number | null = null;
    let momentumRafId: number | null = null;
    let appliedOverflowX = '';
    let touchInnerRemainderX = 0;
    let lockedScrollLeft = el.scrollLeft;
    let lockedScrollTop = el.scrollTop;
    let lockedOuterScrollTop = 0;

    const clearAxisGuard = () => {
      if (axisGuardTimer !== null) {
        window.clearTimeout(axisGuardTimer);
        axisGuardTimer = null;
      }
      activeGuardAxis = null;
      axisGuardUntilMs = 0;
      if (appliedOverflowX !== '') {
        el.style.overflowX = '';
        appliedOverflowX = '';
      }
    };

    const armAxisGuard = (axis: 'x' | 'y', durationMs: number, capturePositions = false) => {
      const now = performance.now();
      if (capturePositions || activeGuardAxis !== axis || now > axisGuardUntilMs) {
        lockedScrollLeft = el.scrollLeft;
        lockedScrollTop = el.scrollTop;
      }
      activeGuardAxis = axis;
      axisGuardUntilMs = now + durationMs;
      if (axisGuardTimer !== null) {
        window.clearTimeout(axisGuardTimer);
      }
      axisGuardTimer = window.setTimeout(() => {
        axisGuardTimer = null;
        if (performance.now() >= axisGuardUntilMs) {
          clearAxisGuard();
        }
      }, durationMs);

      const nextOverflowX = axis === 'y' ? 'hidden' : '';
      if (appliedOverflowX !== nextOverflowX) {
        el.style.overflowX = nextOverflowX;
        appliedOverflowX = nextOverflowX;
        if (nextOverflowX === 'hidden' && Math.abs(el.scrollLeft - lockedScrollLeft) > 0.5) {
          el.scrollLeft = lockedScrollLeft;
        }
      }
    };

    const cancelMomentum = () => {
      if (momentumRafId !== null) {
        window.cancelAnimationFrame(momentumRafId);
        momentumRafId = null;
      }
    };

    const canOverflowX = () => el.scrollWidth > el.clientWidth + 1;
    const canOverflowY = () => el.scrollHeight > el.clientHeight + 1;

    const syncStandaloneAttributes = () => {
      if (el.dataset.stickyTableBound === 'true') return;
      el.dataset.scrolledX = el.scrollLeft > 1 ? 'true' : 'false';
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

    const scrollInnerTouchHorizontal = (deltaX: number) => {
      touchInnerRemainderX += deltaX;
      const whole =
        touchInnerRemainderX > 0
          ? Math.floor(touchInnerRemainderX)
          : Math.ceil(touchInnerRemainderX);
      if (whole === 0) return;
      touchInnerRemainderX -= whole;
      el.scrollLeft += whole;
      lockedScrollLeft = el.scrollLeft;
      syncStandaloneAttributes();
    };

    const startHorizontalMomentum = (initialVelocityPxPerFrame: number) => {
      cancelMomentum();
      let velocity = initialVelocityPxPerFrame;
      let prevTime = performance.now();
      let remainderX = 0;
      const step = (now: number) => {
        if (!el.isConnected || el.dataset.stickyTableBound === 'true') {
          momentumRafId = null;
          return;
        }
        const dtFrames = Math.min(2.5, Math.max(0.25, (now - prevTime) / 16.67));
        prevTime = now;
        if (Math.abs(velocity) < 0.2) {
          momentumRafId = null;
          return;
        }
        remainderX += velocity * dtFrames;
        const whole = remainderX > 0 ? Math.floor(remainderX) : Math.ceil(remainderX);
        if (whole !== 0) {
          remainderX -= whole;
          const prevLeft = el.scrollLeft;
          el.scrollLeft = prevLeft + whole;
          lockedScrollLeft = el.scrollLeft;
          syncStandaloneAttributes();
          if (Math.abs(el.scrollLeft - prevLeft) < 0.25) {
            momentumRafId = null;
            return;
          }
        }
        if (Math.abs(el.scrollTop - lockedScrollTop) > 0.5) {
          el.scrollTop = lockedScrollTop;
        }
        velocity *= Math.pow(0.968, dtFrames);
        momentumRafId = window.requestAnimationFrame(step);
      };
      momentumRafId = window.requestAnimationFrame(step);
    };

    const handleWheel = (e: WheelEvent) => {
      if (!el.isConnected || el.dataset.stickyTableBound === 'true') return;
      if (isInsidePopupOrNativeScroll(e.target) && !(e.target instanceof Element && e.target.closest('table'))) {
        return;
      }
      cancelMomentum();

      const zoom = getRootCssZoom();
      const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? el.clientHeight : 1 / zoom;
      let dx = e.deltaX * unit;
      let dy = e.deltaY * unit;

      if (e.shiftKey && dx === 0 && dy !== 0) {
        dx = dy;
        dy = 0;
      }

      const absX = Math.abs(dx);
      const absY = Math.abs(dy);
      if (absX === 0 && absY === 0) return;

      if (wheelResetTimer !== null) {
        window.clearTimeout(wheelResetTimer);
      }
      wheelResetTimer = window.setTimeout(() => {
        wheelAxis = null;
        wheelIntercepted = false;
        wheelResetTimer = null;
      }, WHEEL_AXIS_RESET_MS);

      const hasX = canOverflowX();
      if (e.shiftKey && hasX) {
        wheelAxis = 'x';
      } else if (!wheelAxis) {
        wheelAxis = resolveWheelAxis(absX, absY, hasX);
      }
      if (absX > 0 && absY > 0) {
        wheelIntercepted = true;
      }

      armAxisGuard(wheelAxis, AXIS_GUARD_WHEEL_MS);

      if (wheelAxis === 'x') {
        if (absY === 0 && !wheelIntercepted && hasX) {
          return;
        }
        wheelIntercepted = true;
        e.preventDefault();
        if (dx !== 0 && hasX) {
          el.scrollLeft += dx;
          lockedScrollLeft = el.scrollLeft;
          syncStandaloneAttributes();
        }
        if (Math.abs(el.scrollTop - lockedScrollTop) > 0.5) {
          el.scrollTop = lockedScrollTop;
        }
        return;
      }

      if (dy === 0) {
        wheelIntercepted = true;
        e.preventDefault();
        if (Math.abs(el.scrollLeft - lockedScrollLeft) > 0.5) {
          el.scrollLeft = lockedScrollLeft;
        }
        return;
      }

      if (absX > 0 || wheelIntercepted) {
        wheelIntercepted = true;
        e.preventDefault();
        const canInnerUp = dy < 0 && el.scrollTop > 0;
        const canInnerDown =
          dy > 0 && canOverflowY() && Math.ceil(el.scrollTop + el.clientHeight) < el.scrollHeight - 1;
        if (canInnerUp || canInnerDown) {
          el.scrollTop += dy;
          lockedScrollTop = el.scrollTop;
          syncStandaloneAttributes();
        } else {
          scrollOuterVertically(el, dy);
        }
      }
    };

    const touchState = {
      active: false,
      startX: 0,
      startY: 0,
      lastX: 0,
      axis: null as 'x' | 'y' | null,
      samples: [] as TouchSample[],
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (!el.isConnected || el.dataset.stickyTableBound === 'true') return;
      cancelMomentum();
      clearAxisGuard();
      touchInnerRemainderX = 0;
      if (e.touches.length !== 1) {
        touchState.active = false;
        return;
      }
      const t = e.touches[0];
      const now = performance.now();
      touchState.active = true;
      touchState.startX = t.clientX;
      touchState.startY = t.clientY;
      touchState.lastX = t.clientX;
      touchState.axis = null;
      touchState.samples = [{ t: now, x: t.clientX, y: t.clientY }];
      lockedScrollLeft = el.scrollLeft;
      lockedScrollTop = el.scrollTop;
      lockedOuterScrollTop = getOuterScrollTop(findOuterVerticalScroller(el));
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (
        !el.isConnected ||
        el.dataset.stickyTableBound === 'true' ||
        !touchState.active ||
        e.touches.length !== 1
      ) {
        return;
      }
      const t = e.touches[0];
      const now = performance.now();
      const zoom = getRootCssZoom();
      const totalDx = (touchState.startX - t.clientX) / zoom;
      const totalDy = (touchState.startY - t.clientY) / zoom;
      const stepX = (touchState.lastX - t.clientX) / zoom;
      touchState.lastX = t.clientX;
      recordTouchSample(touchState.samples, t.clientX, t.clientY, now);
      const hasX = canOverflowX();

      if (!touchState.axis) {
        if (Math.abs(totalDx) < TOUCH_LOCK_DEADZONE_PX && Math.abs(totalDy) < TOUCH_LOCK_DEADZONE_PX) {
          return;
        }
        touchState.axis = resolveTouchAxis(Math.abs(totalDx), Math.abs(totalDy), hasX);
        armAxisGuard(touchState.axis, AXIS_GUARD_TOUCH_TAIL_MS);
      } else {
        armAxisGuard(touchState.axis, AXIS_GUARD_TOUCH_TAIL_MS);
      }

      if (touchState.axis === 'x') {
        if (e.cancelable) {
          e.preventDefault();
        }
        if (hasX && stepX !== 0) {
          scrollInnerTouchHorizontal(stepX);
        }
        lockedScrollLeft = el.scrollLeft;
        if (Math.abs(el.scrollTop - lockedScrollTop) > 0.5) {
          el.scrollTop = lockedScrollTop;
        }
      } else if (Math.abs(el.scrollLeft - lockedScrollLeft) > 0.5) {
        el.scrollLeft = lockedScrollLeft;
      }
    };

    const handleTouchEnd = () => {
      if (el.dataset.stickyTableBound === 'true') {
        touchState.active = false;
        return;
      }
      const now = performance.now();
      const zoom = getRootCssZoom();
      if (touchState.active && touchState.axis) {
        armAxisGuard(touchState.axis, AXIS_GUARD_TOUCH_TAIL_MS);
        if (touchState.axis === 'x' && canOverflowX()) {
          const vx = applyFlingCurve(computeFlingVelocityX(touchState.samples, now, zoom), 125);
          if (vx !== 0) {
            startHorizontalMomentum(vx);
          }
        }
      }
      touchInnerRemainderX = 0;
      touchState.active = false;
      touchState.axis = null;
      touchState.samples = [];
    };

    const handleInnerScroll = () => {
      if (!el.isConnected || el.dataset.stickyTableBound === 'true') return;
      if (el.dataset.thumbDragging) {
        clearAxisGuard();
      } else if (activeGuardAxis && performance.now() <= axisGuardUntilMs) {
        if (activeGuardAxis === 'y' && Math.abs(el.scrollLeft - lockedScrollLeft) > 0.5) {
          el.scrollLeft = lockedScrollLeft;
        } else if (activeGuardAxis === 'x' && Math.abs(el.scrollTop - lockedScrollTop) > 0.5) {
          el.scrollTop = lockedScrollTop;
        }
      }
      syncStandaloneAttributes();
    };

    let isClampingOuter = false;
    const handleOuterScroll = () => {
      if (isClampingOuter || !el.isConnected || el.dataset.stickyTableBound === 'true') return;
      if (touchState.active && touchState.axis === 'x') {
        const outer = findOuterVerticalScroller(el);
        const currTop = getOuterScrollTop(outer);
        const driftY = currTop - lockedOuterScrollTop;
        if (Math.abs(driftY) > 0.5) {
          isClampingOuter = true;
          scrollOuterVertically(el, -driftY);
          window.requestAnimationFrame(() => {
            isClampingOuter = false;
          });
        }
      }
    };

    const handlePointerDownReset = (e: PointerEvent) => {
      if (el.dataset.stickyTableBound === 'true') return;
      if (e.pointerType !== 'touch') {
        clearAxisGuard();
      }
    };

    const handleFocusInReset = () => {
      if (el.dataset.stickyTableBound === 'true') return;
      clearAxisGuard();
    };

    const fullscreenScroller = el.closest('[data-fullscreen-scroller="true"]');

    syncStandaloneAttributes();

    el.addEventListener('wheel', handleWheel, { passive: false });
    el.addEventListener('touchstart', handleTouchStart, { passive: true });
    el.addEventListener('touchmove', handleTouchMove, { passive: false });
    el.addEventListener('touchend', handleTouchEnd, { passive: true });
    el.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    el.addEventListener('scroll', handleInnerScroll, { passive: true });
    el.addEventListener('pointerdown', handlePointerDownReset, { passive: true });
    el.addEventListener('focusin', handleFocusInReset, { passive: true });
    window.addEventListener('scroll', handleOuterScroll, { passive: true });
    fullscreenScroller?.addEventListener('scroll', handleOuterScroll, { passive: true });

    return () => {
      cancelMomentum();
      if (wheelResetTimer !== null) window.clearTimeout(wheelResetTimer);
      if (axisGuardTimer !== null) window.clearTimeout(axisGuardTimer);
      el.removeEventListener('wheel', handleWheel);
      el.removeEventListener('touchstart', handleTouchStart);
      el.removeEventListener('touchmove', handleTouchMove);
      el.removeEventListener('touchend', handleTouchEnd);
      el.removeEventListener('touchcancel', handleTouchEnd);
      el.removeEventListener('scroll', handleInnerScroll);
      el.removeEventListener('pointerdown', handlePointerDownReset);
      el.removeEventListener('focusin', handleFocusInReset);
      window.removeEventListener('scroll', handleOuterScroll);
      fullscreenScroller?.removeEventListener('scroll', handleOuterScroll);
      if (appliedOverflowX !== '') {
        el.style.overflowX = '';
      }
    };
  }, [scrollRef]);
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

  const selectCell = useCallback((row: number, col: number, toggleOnSame = false) => {
    setActiveCell((prev) => {
      if (toggleOnSame && prev && prev.row === row && prev.col === col) {
        return null;
      }
      return { row, col };
    });
  }, []);

  return { activeCell, setActiveCell, selectCell };
}

/**
 * Unified single-click highlight toggle + double-click / double-tap detail opener
 * for SIAKAD academic tables (works identically across desktop mouse and mobile touch):
 * - 1st click: immediately highlights cell (0ms delay); clicking the same highlighted cell
 *   again removes the highlight.
 * - 2nd click within 320ms on the same cell (double-click / double-tap): preserves highlight
 *   and opens the cell detail popup. Closing the popup keeps the highlight active until clicked
 *   once more.
 */
export function useTableCellInteraction(
  selectCell: (row: number, col: number, toggleOnSame?: boolean) => void,
  onOpenDetail: (row: number, col: number) => void,
) {
  const lastTapRef = useRef<{ row: number; col: number; time: number } | null>(null);

  const handleCellClick = useCallback(
    (row: number, col: number) => {
      const now = Date.now();
      const prev = lastTapRef.current;
      if (prev && prev.row === row && prev.col === col && now - prev.time <= 320) {
        lastTapRef.current = null;
        selectCell(row, col, false);
        onOpenDetail(row, col);
        return;
      }
      lastTapRef.current = { row, col, time: now };
      selectCell(row, col, true);
    },
    [selectCell, onOpenDetail],
  );

  return { handleCellClick };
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
    return 'bg-[#e6f7f4] dark:bg-[#102d2c] ring-1 ring-inset ring-teal-500/75 dark:ring-teal-400/70';
  }
  if (kind === 'row_left') {
    return 'bg-[#f2fbf9] dark:bg-[#112427] shadow-[inset_0_1px_0_rgba(13,148,136,0.18),inset_0_-1px_0_rgba(13,148,136,0.18)]';
  }
  if (kind === 'col_top') {
    return 'bg-[#f2fbf9] dark:bg-[#112427] shadow-[inset_1px_0_0_rgba(13,148,136,0.18),inset_-1px_0_0_rgba(13,148,136,0.18)]';
  }
  return 'bg-white dark:bg-slate-900 group-hover:bg-[#f8fafc] dark:group-hover:bg-[#172133]';
}

export function getBodyCellCrosshairClass(kind: CrosshairKind): string {
  if (kind === 'corner') {
    return 'bg-teal-50/95 dark:bg-teal-950/75 ring-1 ring-inset ring-teal-500/75 dark:ring-teal-400/70';
  }
  if (kind === 'row_left') {
    return 'bg-teal-50/55 dark:bg-teal-950/35 shadow-[inset_0_1px_0_rgba(13,148,136,0.16),inset_0_-1px_0_rgba(13,148,136,0.16)]';
  }
  if (kind === 'col_top') {
    return 'bg-teal-50/55 dark:bg-teal-950/35 shadow-[inset_1px_0_0_rgba(13,148,136,0.16),inset_-1px_0_0_rgba(13,148,136,0.16)]';
  }
  return '';
}

export function getHeaderCrosshairClass(active: boolean): string {
  return active
    ? '!bg-[#e6f7f4] dark:!bg-[#102d2c] !text-teal-800 dark:!text-teal-200'
    : '';
}
