import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getRectZoomScale, PWA_VIEWPORT_SYNC_EVENT } from '../utils/pwaViewportGuard';
import { useOrthogonalTableScroll } from '../hooks/useTableInteractions';

/**
 * Shared SIAKAD Academic Table Design System
 *
 * Single source of truth for seamless, card-integrated academic tables across:
 * - Dashboard (Penilaian, Daftar Hadir, Nilai Rapor, Susulan & Remedial, Kelas & Mapel,
 *   Data Induk, Manajemen Akun, Kebijakan Nilai, Riwayat Aktivitas, Monitor Firestore, Ekspor Excel)
 * - Public / Shared Student View (Asesmen Susulan, Nilai Rapor, Pratinjau Rapor)
 * - Document Preview Modal (DOCX, XLSX/CSV, PPTX)
 */
export const ACADEMIC_TABLE_TOKENS = {
  /** Single-elevation card wrapper that houses toolbar + table + optional footer seamlessly */
  card:
    'bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:shadow-none',

  /** Integrated toolbar bar flush inside the top of an AcademicTableCard */
  toolbar:
    'px-3.5 sm:px-4 py-3 border-b border-slate-100 dark:border-slate-800/80 bg-white dark:bg-slate-900',

  /** Subtle footer / summary / pagination strip flush inside the bottom of an AcademicTableCard */
  footer:
    'px-3.5 sm:px-4 py-2.5 border-t border-slate-100 dark:border-slate-800/80 bg-[#fbfcfd] dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400',

  /** Standard fluid academic table element (edge-to-edge inside card, clean horizontal hairlines only) */
  table:
    'w-full siakad-table border-separate border-spacing-0 text-left text-xs sm:text-[13px] [&_thead_th]:border-b [&_thead_th]:border-slate-200 dark:[&_thead_th]:border-slate-800 [&_tbody_td]:border-b [&_tbody_td]:border-slate-100 dark:[&_tbody_td]:border-slate-800',

  /** Fixed-layout table variant for ReportCard multi-tier column trees */
  tableFixed:
    'w-max min-w-full table-fixed siakad-table border-separate border-spacing-0 text-left text-xs sm:text-[13px] [&_thead_th]:border-b [&_thead_th]:border-slate-200 dark:[&_thead_th]:border-slate-800 [&_tbody_td]:border-b [&_tbody_td]:border-slate-100 dark:[&_tbody_td]:border-slate-800',

  /** Minimalist, airy opaque sticky thead surface (zero bleed-through while scrolling) */
  thead: 'sticky top-0 z-20 bg-[#f8fafc] dark:bg-[#111927]',

  /** Primary header row */
  theadRow: 'bg-[#f8fafc] dark:bg-[#111927]',

  /** Secondary / sub-header row in multi-tier grouped tables */
  theadSubRow: 'bg-[#fbfcfd] dark:bg-[#0f1726]',

  /** Clean, understated header cell typography */
  th: 'text-[11px] font-semibold tracking-[0.01em] text-slate-500 dark:text-slate-400',

  /** Sticky header cell (opaque surface matching thead) */
  thSticky:
    'sticky z-30 bg-[#f8fafc] dark:bg-[#111927] text-[11px] font-semibold tracking-[0.01em] text-slate-500 dark:text-slate-400',

  /** Whisper-subtle vertical separator reserved for logical group boundaries only */
  groupSep: 'border-r border-slate-200/70 dark:border-slate-800/80',

  /** Crisp opaque hairline right edge of sticky identity columns */
  stickySep: 'border-r border-slate-200 dark:border-slate-800',

  /** Smooth, restrained body row hover */
  row: 'group hover:bg-slate-50/75 dark:hover:bg-slate-800/35 transition-colors duration-150',

  /** Fallback initial max-height for docked tables before dynamic card-dock geometry hydrates */
  dockedMaxHeight:
    'max-h-[max(16rem,calc(100dvh-10.75rem-env(safe-area-inset-top,0px)))] lg:max-h-[max(18rem,calc(100dvh-7.75rem-env(safe-area-inset-top,0px)))]',
} as const;

const MIN_THUMB_SIZE_PX = 32;
const EDGE_INSET_PX = 5;
const CORNER_INSET_PX = 14;

function isDesktopFinePointer(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

export interface FloatingTableScrollbarsProps {
  scrollRef: React.RefObject<HTMLDivElement | null>;
}

/**
 * Desktop-only seamless floating overlay pill scrollbars for SIAKAD tables.
 * Renders ZERO background track or layout gutter — only subtle floating pill thumbs
 * hovering directly over the table edges with smooth pointer dragging.
 */
export const FloatingTableScrollbars: React.FC<FloatingTableScrollbarsProps> = ({
  scrollRef,
}) => {
  const [desktopPointer, setDesktopPointer] = useState<boolean>(() => isDesktopFinePointer());
  const vThumbRef = useRef<HTMLDivElement | null>(null);
  const hThumbRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    const sync = () => setDesktopPointer(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!desktopPointer) return;
    const scrollEl = scrollRef.current;
    if (!scrollEl) return;

    let rafId: number | null = null;
    let hideTimer: number | null = null;
    let isHovered = false;
    let isScrolling = false;
    let activeDrag: {
      axis: 'x' | 'y';
      pointerId: number;
      startClientPos: number;
      startScrollPos: number;
      maxScroll: number;
      travel: number;
    } | null = null;

    const applyVisibility = (hasY: boolean, hasX: boolean) => {
      const vEl = vThumbRef.current;
      const hEl = hThumbRef.current;
      const targetOpacity =
        activeDrag || isScrolling ? '1' : isHovered ? '0.88' : '0.46';

      if (vEl) {
        if (!hasY) {
          vEl.style.opacity = '0';
          vEl.style.pointerEvents = 'none';
        } else {
          vEl.style.opacity = activeDrag?.axis === 'y' ? '1' : targetOpacity;
          vEl.style.pointerEvents = 'auto';
        }
      }
      if (hEl) {
        if (!hasX) {
          hEl.style.opacity = '0';
          hEl.style.pointerEvents = 'none';
        } else {
          hEl.style.opacity = activeDrag?.axis === 'x' ? '1' : targetOpacity;
          hEl.style.pointerEvents = 'auto';
        }
      }
    };

    const updateThumbs = () => {
      if (!scrollEl.isConnected) return;
      const cw = scrollEl.clientWidth;
      const ch = scrollEl.clientHeight;
      const sw = scrollEl.scrollWidth;
      const sh = scrollEl.scrollHeight;

      const isDocked = scrollEl.dataset.docked !== 'false';
      const hasY = isDocked && ch > 0 && sh > ch + 2;
      const hasX = cw > 0 && sw > cw + 2;

      const vEl = vThumbRef.current;
      if (vEl && hasY) {
        const trackLen = Math.max(
          MIN_THUMB_SIZE_PX,
          ch - EDGE_INSET_PX - (hasX ? CORNER_INSET_PX : EDGE_INSET_PX),
        );
        const thumbH = Math.min(
          trackLen,
          Math.max(MIN_THUMB_SIZE_PX, Math.round((ch / sh) * trackLen)),
        );
        const maxScrollY = Math.max(1, sh - ch);
        const maxTravelY = Math.max(0, trackLen - thumbH);
        const ratioY = Math.min(1, Math.max(0, scrollEl.scrollTop / maxScrollY));
        const offsetY = EDGE_INSET_PX + ratioY * maxTravelY;
        vEl.style.height = `${thumbH}px`;
        vEl.style.transform = `translate3d(0, ${offsetY.toFixed(1)}px, 0)`;
      }

      const hEl = hThumbRef.current;
      if (hEl && hasX) {
        const trackLen = Math.max(
          MIN_THUMB_SIZE_PX,
          cw - EDGE_INSET_PX - (hasY ? CORNER_INSET_PX : EDGE_INSET_PX),
        );
        const thumbW = Math.min(
          trackLen,
          Math.max(MIN_THUMB_SIZE_PX, Math.round((cw / sw) * trackLen)),
        );
        const maxScrollX = Math.max(1, sw - cw);
        const maxTravelX = Math.max(0, trackLen - thumbW);
        const ratioX = Math.min(1, Math.max(0, scrollEl.scrollLeft / maxScrollX));
        const offsetX = EDGE_INSET_PX + ratioX * maxTravelX;
        hEl.style.width = `${thumbW}px`;
        hEl.style.transform = `translate3d(${offsetX.toFixed(1)}px, 0, 0)`;
      }

      applyVisibility(hasY, hasX);
    };

    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        updateThumbs();
      });
    };

    const handleScroll = () => {
      isScrolling = true;
      if (hideTimer !== null) window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => {
        isScrolling = false;
        hideTimer = null;
        scheduleUpdate();
      }, 750);
      scheduleUpdate();
    };

    const hostEl = scrollEl.parentElement || scrollEl;
    const handlePointerEnter = () => {
      isHovered = true;
      scheduleUpdate();
    };
    const handlePointerLeave = () => {
      isHovered = false;
      scheduleUpdate();
    };

    const startThumbDrag = (axis: 'x' | 'y', e: PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      const cw = scrollEl.clientWidth;
      const ch = scrollEl.clientHeight;
      const sw = scrollEl.scrollWidth;
      const sh = scrollEl.scrollHeight;
      const isDocked = scrollEl.dataset.docked !== 'false';
      const hasY = isDocked && ch > 0 && sh > ch + 2;
      const hasX = cw > 0 && sw > cw + 2;

      if (axis === 'y' && hasY) {
        const trackLen = Math.max(
          MIN_THUMB_SIZE_PX,
          ch - EDGE_INSET_PX - (hasX ? CORNER_INSET_PX : EDGE_INSET_PX),
        );
        const thumbH = Math.min(
          trackLen,
          Math.max(MIN_THUMB_SIZE_PX, Math.round((ch / sh) * trackLen)),
        );
        scrollEl.dataset.thumbDragging = 'y';
        activeDrag = {
          axis: 'y',
          pointerId: e.pointerId,
          startClientPos: e.clientY,
          startScrollPos: scrollEl.scrollTop,
          maxScroll: Math.max(1, sh - ch),
          travel: Math.max(1, trackLen - thumbH),
        };
        vThumbRef.current?.setPointerCapture(e.pointerId);
      } else if (axis === 'x' && hasX) {
        const trackLen = Math.max(
          MIN_THUMB_SIZE_PX,
          cw - EDGE_INSET_PX - (hasY ? CORNER_INSET_PX : EDGE_INSET_PX),
        );
        const thumbW = Math.min(
          trackLen,
          Math.max(MIN_THUMB_SIZE_PX, Math.round((cw / sw) * trackLen)),
        );
        scrollEl.dataset.thumbDragging = 'x';
        activeDrag = {
          axis: 'x',
          pointerId: e.pointerId,
          startClientPos: e.clientX,
          startScrollPos: scrollEl.scrollLeft,
          maxScroll: Math.max(1, sw - cw),
          travel: Math.max(1, trackLen - thumbW),
        };
        hThumbRef.current?.setPointerCapture(e.pointerId);
      }
      scheduleUpdate();
    };

    const handleThumbMove = (e: PointerEvent) => {
      if (!activeDrag || e.pointerId !== activeDrag.pointerId) return;
      e.preventDefault();
      const rectScale = getRectZoomScale();
      const deltaPx =
        ((activeDrag.axis === 'y' ? e.clientY : e.clientX) - activeDrag.startClientPos) /
        rectScale;
      const scrollDelta = (deltaPx / activeDrag.travel) * activeDrag.maxScroll;
      if (activeDrag.axis === 'y') {
        scrollEl.scrollTop = Math.min(
          activeDrag.maxScroll,
          Math.max(0, activeDrag.startScrollPos + scrollDelta),
        );
      } else {
        scrollEl.scrollLeft = Math.min(
          activeDrag.maxScroll,
          Math.max(0, activeDrag.startScrollPos + scrollDelta),
        );
      }
      scheduleUpdate();
    };

    const endThumbDrag = (e: PointerEvent) => {
      if (!activeDrag || e.pointerId !== activeDrag.pointerId) return;
      const axis = activeDrag.axis;
      activeDrag = null;
      delete scrollEl.dataset.thumbDragging;
      try {
        if (axis === 'y') vThumbRef.current?.releasePointerCapture(e.pointerId);
        else hThumbRef.current?.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if capture was already released
      }
      scheduleUpdate();
    };

    const onVDown = (e: PointerEvent) => startThumbDrag('y', e);
    const onHDown = (e: PointerEvent) => startThumbDrag('x', e);

    const vEl = vThumbRef.current;
    const hEl = hThumbRef.current;
    vEl?.addEventListener('pointerdown', onVDown);
    vEl?.addEventListener('pointermove', handleThumbMove);
    vEl?.addEventListener('pointerup', endThumbDrag);
    vEl?.addEventListener('pointercancel', endThumbDrag);
    hEl?.addEventListener('pointerdown', onHDown);
    hEl?.addEventListener('pointermove', handleThumbMove);
    hEl?.addEventListener('pointerup', endThumbDrag);
    hEl?.addEventListener('pointercancel', endThumbDrag);

    scrollEl.addEventListener('scroll', handleScroll, { passive: true });
    hostEl.addEventListener('pointerenter', handlePointerEnter);
    hostEl.addEventListener('pointerleave', handlePointerLeave);
    window.addEventListener('resize', scheduleUpdate);
    window.addEventListener(PWA_VIEWPORT_SYNC_EVENT, scheduleUpdate);

    let resizeObserver: ResizeObserver | null = null;
    let observedChild: Element | null = scrollEl.firstElementChild;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => scheduleUpdate());
      resizeObserver.observe(scrollEl);
      if (observedChild) resizeObserver.observe(observedChild);
    }

    let mutationObserver: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined') {
      mutationObserver = new MutationObserver(() => {
        if (resizeObserver && scrollEl.firstElementChild !== observedChild) {
          if (observedChild) resizeObserver.unobserve(observedChild);
          observedChild = scrollEl.firstElementChild;
          if (observedChild) resizeObserver.observe(observedChild);
        }
        scheduleUpdate();
      });
      mutationObserver.observe(scrollEl, {
        childList: true,
        attributes: true,
        attributeFilter: ['data-docked'],
      });
    }

    updateThumbs();

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (hideTimer !== null) window.clearTimeout(hideTimer);
      delete scrollEl.dataset.thumbDragging;
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      scrollEl.removeEventListener('scroll', handleScroll);
      hostEl.removeEventListener('pointerenter', handlePointerEnter);
      hostEl.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('resize', scheduleUpdate);
      window.removeEventListener(PWA_VIEWPORT_SYNC_EVENT, scheduleUpdate);
      vEl?.removeEventListener('pointerdown', onVDown);
      vEl?.removeEventListener('pointermove', handleThumbMove);
      vEl?.removeEventListener('pointerup', endThumbDrag);
      vEl?.removeEventListener('pointercancel', endThumbDrag);
      hEl?.removeEventListener('pointerdown', onHDown);
      hEl?.removeEventListener('pointermove', handleThumbMove);
      hEl?.removeEventListener('pointerup', endThumbDrag);
      hEl?.removeEventListener('pointercancel', endThumbDrag);
    };
  }, [desktopPointer, scrollRef]);

  if (!desktopPointer) return null;

  return (
    <>
      <div
        ref={vThumbRef}
        aria-hidden="true"
        style={{ opacity: 0, pointerEvents: 'none' }}
        className="absolute top-0 right-[4px] z-[35] w-[6px] hover:w-[7px] rounded-full bg-slate-500/42 hover:bg-slate-600/68 active:bg-slate-700/78 dark:bg-slate-400/42 dark:hover:bg-slate-300/68 dark:active:bg-slate-200/80 shadow-[0_1px_4px_rgba(15,23,42,0.14)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.45)] cursor-grab active:cursor-grabbing transition-[opacity,background-color,width] duration-150 select-none will-change-transform"
      />
      <div
        ref={hThumbRef}
        aria-hidden="true"
        style={{ opacity: 0, pointerEvents: 'none' }}
        className="absolute left-0 bottom-[4px] z-[35] h-[6px] hover:h-[7px] rounded-full bg-slate-500/42 hover:bg-slate-600/68 active:bg-slate-700/78 dark:bg-slate-400/42 dark:hover:bg-slate-300/68 dark:active:bg-slate-200/80 shadow-[0_1px_4px_rgba(15,23,42,0.14)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.45)] cursor-grab active:cursor-grabbing transition-[opacity,background-color,height] duration-150 select-none will-change-transform"
      />
    </>
  );
};

export interface AcademicTableCardProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * Unified single-elevation card container for SIAKAD academic tables.
 * Houses integrated toolbars, filter panels, flush tables, and footers inside one container,
 * and marks itself as the card-container scroll dock anchor (`data-academic-table-card="true"`).
 */
export const AcademicTableCard: React.FC<AcademicTableCardProps> = ({
  children,
  className = '',
}) => (
  <div
    data-academic-table-card="true"
    className={`${ACADEMIC_TABLE_TOKENS.card} ${className}`}
  >
    {children}
  </div>
);

export type AcademicTableViewportHeight = 'docked' | 'modal' | 'compact' | 'auto';

export interface AcademicTableViewportProps {
  children: React.ReactNode;
  height?: AcademicTableViewportHeight;
  className?: string;
  wrapperClassName?: string;
}

const VIEWPORT_HEIGHT_CLASS: Record<AcademicTableViewportHeight, string> = {
  docked: ACADEMIC_TABLE_TOKENS.dockedMaxHeight,
  modal: 'max-h-[58dvh]',
  compact: 'max-h-[430px]',
  auto: '',
};

/**
 * Scrollable viewport wrapper for SIAKAD academic tables.
 * Applies smooth touch scrolling, desktop-only seamless floating overlay pill scrollbars
 * (with zero white track), and ref forwarding for SIAKAD's card-container docking hook.
 */
/**
 * Single continuous vertical shadow overlay for sticky identity columns across all
 * AcademicTableViewport instances. Casts ONE razor-straight shadow from the top of the
 * sticky header down to the bottom of the visible table — eliminating per-row wavy shadows
 * and shadow bleed between row borders.
 */
const UnifiedStickyColumnShadow: React.FC<{
  scrollRef: React.RefObject<HTMLDivElement | null>;
}> = ({ scrollRef }) => {
  const shadowRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const scrollEl = scrollRef.current;
    if (!scrollEl) return;

    let rafId: number | null = null;

    const findVisibleStickyAnchor = (): HTMLElement | null => {
      const candidates = scrollEl.querySelectorAll<HTMLElement>('.sticky-col-shadow');
      for (let i = 0; i < candidates.length; i += 1) {
        const el = candidates[i];
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          return el;
        }
      }
      return null;
    };

    const updateShadow = () => {
      const shadowEl = shadowRef.current;
      if (!shadowEl || !scrollEl.isConnected) return;

      const isScrolledX = scrollEl.scrollLeft > 1;
      const anchor = findVisibleStickyAnchor();
      if (!anchor || !isScrolledX) {
        shadowEl.style.opacity = '0';
        return;
      }

      const computedPos = window.getComputedStyle(anchor).position;
      if (computedPos !== 'sticky') {
        shadowEl.style.opacity = '0';
        return;
      }

      const rectScale = getRectZoomScale();
      const scrollRect = scrollEl.getBoundingClientRect();
      const anchorRect = anchor.getBoundingClientRect();
      const rightX = (anchorRect.right - scrollRect.left) / rectScale;

      if (rightX <= 2 || rightX >= scrollEl.clientWidth - 2) {
        shadowEl.style.opacity = '0';
        return;
      }

      const tableEl = scrollEl.querySelector<HTMLElement>('table');
      const visibleH = tableEl
        ? Math.min(scrollEl.clientHeight, tableEl.offsetHeight)
        : scrollEl.clientHeight;

      shadowEl.style.transform = `translate3d(${rightX.toFixed(1)}px, 0, 0)`;
      shadowEl.style.height = `${Math.max(0, visibleH).toFixed(1)}px`;
      shadowEl.style.opacity = '1';
    };

    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        updateShadow();
      });
    };

    scrollEl.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate);
    window.addEventListener(PWA_VIEWPORT_SYNC_EVENT, scheduleUpdate);

    let resizeObserver: ResizeObserver | null = null;
    let observedTable: Element | null = scrollEl.querySelector('table');
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(scheduleUpdate);
      resizeObserver.observe(scrollEl);
      if (observedTable) resizeObserver.observe(observedTable);
    }

    let mutationObserver: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined') {
      mutationObserver = new MutationObserver(() => {
        const nextTable = scrollEl.querySelector('table');
        if (resizeObserver && nextTable !== observedTable) {
          if (observedTable) resizeObserver.unobserve(observedTable);
          observedTable = nextTable;
          if (observedTable) resizeObserver.observe(observedTable);
        }
        scheduleUpdate();
      });
      mutationObserver.observe(scrollEl, { childList: true, subtree: true });
    }

    updateShadow();

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      scrollEl.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      window.removeEventListener(PWA_VIEWPORT_SYNC_EVENT, scheduleUpdate);
    };
  }, [scrollRef]);

  return (
    <div
      ref={shadowRef}
      aria-hidden="true"
      style={{ opacity: 0 }}
      className="pointer-events-none absolute top-0 left-0 z-[31] w-[4px] siakad-unified-sticky-shadow transition-opacity duration-150 will-change-transform"
    />
  );
};

export const AcademicTableViewport = React.forwardRef<
  HTMLDivElement,
  AcademicTableViewportProps
>(({ children, height = 'auto', className = '', wrapperClassName = '' }, forwardedRef) => {
  const internalRef = useRef<HTMLDivElement | null>(null);
  useOrthogonalTableScroll(internalRef);

  const setRefs = useCallback(
    (node: HTMLDivElement | null) => {
      internalRef.current = node;
      if (typeof forwardedRef === 'function') {
        forwardedRef(node);
      } else if (forwardedRef) {
        forwardedRef.current = node;
      }
    },
    [forwardedRef],
  );

  const overflowClass =
    height === 'docked' ? 'overflow-x-auto overflow-y-hidden' : 'overflow-auto';

  return (
    <div className={`relative min-w-0 ${wrapperClassName}`}>
      <div
        ref={setRefs}
        data-academic-viewport="true"
        className={`${overflowClass} academic-scroll ${VIEWPORT_HEIGHT_CLASS[height]} ${className}`}
      >
        {children}
      </div>
      <UnifiedStickyColumnShadow scrollRef={internalRef} />
      <FloatingTableScrollbars scrollRef={internalRef} />
    </div>
  );
});

AcademicTableViewport.displayName = 'AcademicTableViewport';
