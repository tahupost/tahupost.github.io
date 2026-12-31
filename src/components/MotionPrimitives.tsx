import React, { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { motion, useIsPresent } from 'motion/react';

/**
 * Shared restrained motion language for SIAKAD Presisi.
 * All durations stay within 110ms–260ms, animating compositor-only properties
 * (transform & opacity) with zero rubbery overshoot.
 */
export const MOTION_EASE_OUT = [0.22, 1, 0.36, 1] as const;
export const MOTION_EASE_IN = [0.4, 0, 1, 1] as const;

export const INDICATOR_SPRING = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 36,
  mass: 0.72,
};

export const PAGE_TRANSITION_VARIANTS = {
  initial: (direction: number) => ({
    opacity: 0,
    x: direction === 0 ? 0 : direction > 0 ? 14 : -14,
    y: direction === 0 ? 6 : 0,
  }),
  animate: {
    opacity: 1,
    x: 0,
    y: 0,
    transition: {
      duration: 0.22,
      ease: MOTION_EASE_OUT,
    },
  },
  exit: (direction: number) => ({
    opacity: 0,
    x: direction === 0 ? 0 : direction > 0 ? -10 : 10,
    transition: {
      duration: 0.11,
      ease: MOTION_EASE_IN,
    },
  }),
};

export const SUBTAB_TRANSITION = {
  initial: { opacity: 0, y: 6 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.19, ease: MOTION_EASE_OUT },
  },
  exit: {
    opacity: 0,
    transition: { duration: 0.1, ease: MOTION_EASE_IN },
  },
};

export const DROPDOWN_MOTION = {
  initial: { opacity: 0, y: -4, scale: 0.99 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.16, ease: MOTION_EASE_OUT },
  },
  exit: {
    opacity: 0,
    y: -4,
    scale: 0.99,
    transition: { duration: 0.12, ease: MOTION_EASE_IN },
  },
};

function isVisibleModalElement(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  return el.offsetHeight > 0 || el.getBoundingClientRect().height > 0;
}

function findModalScrollElement(panel: HTMLElement): HTMLElement | null {
  const marked = Array.from(panel.querySelectorAll('[data-popup-scroll="true"]'));
  for (const el of marked) {
    if (el.closest('[role="listbox"]')) continue;
    if (isVisibleModalElement(el)) return el;
  }
  const fallbackCandidates = Array.from(panel.querySelectorAll('div, section, main'));
  for (const el of fallbackCandidates) {
    if (el.closest('[role="listbox"]')) continue;
    if (!isVisibleModalElement(el)) continue;
    const style = window.getComputedStyle(el);
    if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
      return el;
    }
  }
  return null;
}

function findAdjacentModalChrome(
  panel: HTMLElement,
  scroller: HTMLElement,
  direction: 'prev' | 'next',
): HTMLElement | null {
  let cursor: HTMLElement | null = scroller;
  while (cursor && cursor !== panel) {
    let sib =
      direction === 'prev'
        ? cursor.previousElementSibling
        : cursor.nextElementSibling;
    while (sib) {
      if (isVisibleModalElement(sib)) {
        return sib;
      }
      sib =
        direction === 'prev'
          ? sib.previousElementSibling
          : sib.nextElementSibling;
    }
    cursor = cursor.parentElement;
  }
  return null;
}

function clearModalShadowAttrs(el: HTMLElement | null): void {
  if (!el) return;
  el.removeAttribute('data-modal-shadow-role');
  el.removeAttribute('data-modal-shadow-active');
}

// Global Modal Stack Manager so multi-level pop-ups (Popup 1 -> Popup 2 -> Popup 3)
// always stack strictly in open order, avoid double-dimmed backdrops, and cleanly
// return focus & visibility to the parent pop-up whenever a child pop-up closes.
let modalStackOrder: string[] = [];
let modalStackSeq = 0;
const modalStackListeners = new Set<() => void>();

function notifyModalStackListeners(): void {
  modalStackListeners.forEach((listener) => listener());
}

function subscribeModalStack(listener: () => void): () => void {
  modalStackListeners.add(listener);
  return () => {
    modalStackListeners.delete(listener);
  };
}

function getModalStackSnapshot(): string[] {
  return modalStackOrder;
}

function registerModalInStack(id: string): void {
  if (!modalStackOrder.includes(id)) {
    modalStackOrder = [...modalStackOrder, id];
    notifyModalStackListeners();
  }
}

function unregisterModalFromStack(id: string): void {
  if (modalStackOrder.includes(id)) {
    modalStackOrder = modalStackOrder.filter((item) => item !== id);
    notifyModalStackListeners();
  }
}

function stripOverlayBackdropClasses(className: string): string {
  return className
    .split(/\s+/)
    .filter((token) => token && !/^(?:[a-z0-9:-]+:)?(?:bg-|backdrop-blur)/.test(token))
    .join(' ');
}

interface ModalOverlayProps {
  children: React.ReactNode;
  onBackdropClick?: () => void;
  overlayClassName?: string;
  panelClassName: string;
}

/**
 * Direct child of <AnimatePresence> that renders a smooth backdrop fade,
 * restrained dialog scale/lift on open/close, flicker-free hierarchical pop-up
 * stacking, topmost-only Escape closing, and automatic natural scroll shadows
 * on modal headers & footers matching the sidebar sticky shadow behavior.
 */
export const ModalOverlay: React.FC<ModalOverlayProps> = ({
  children,
  onBackdropClick,
  overlayClassName = 'bg-slate-950/50 p-4',
  panelClassName,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const rebindShadowsRef = useRef<(() => void) | null>(null);
  const modalIdRef = useRef<string>('');
  if (!modalIdRef.current) {
    modalStackSeq += 1;
    modalIdRef.current = `siakad-modal-${modalStackSeq}`;
  }
  const modalId = modalIdRef.current;

  const isPresent = useIsPresent();
  const stackSnapshot = useSyncExternalStore(
    subscribeModalStack,
    getModalStackSnapshot,
    getModalStackSnapshot,
  );
  const lastActiveIndexRef = useRef<number>(modalStackOrder.length);
  const wasTopMostRef = useRef<boolean>(true);
  const prevTopMostRef = useRef<boolean>(true);
  const onBackdropClickRef = useRef(onBackdropClick);
  onBackdropClickRef.current = onBackdropClick;

  useLayoutEffect(() => {
    if (!isPresent) {
      unregisterModalFromStack(modalId);
      return;
    }
    registerModalInStack(modalId);
    return () => {
      unregisterModalFromStack(modalId);
    };
  }, [modalId, isPresent]);

  const rawStackIndex = stackSnapshot.indexOf(modalId);
  let effectiveStackIndex: number;
  let isTopMost: boolean;

  if (isPresent) {
    effectiveStackIndex = rawStackIndex >= 0 ? rawStackIndex : stackSnapshot.length;
    isTopMost = rawStackIndex >= 0 ? rawStackIndex === stackSnapshot.length - 1 : true;
    lastActiveIndexRef.current = effectiveStackIndex;
    wasTopMostRef.current = isTopMost;
  } else {
    effectiveStackIndex = lastActiveIndexRef.current;
    isTopMost = false;
  }

  // Keep panel target frozen during exit so Motion never fights between `animate` and `exit`
  const visualTopMost = isPresent ? isTopMost : wasTopMostRef.current;
  const returningToTop = isPresent && isTopMost && !prevTopMostRef.current;
  useEffect(() => {
    prevTopMostRef.current = isTopMost;
  }, [isTopMost]);

  const isBaseLayer = effectiveStackIndex === 0;
  const computedZIndex = 60 + effectiveStackIndex * 5;

  // Handle Escape key strictly for the topmost active modal in the stack
  useEffect(() => {
    if (!isPresent || !isTopMost) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (!onBackdropClickRef.current) return;
      event.preventDefault();
      onBackdropClickRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPresent, isTopMost]);

  // Re-sync ONLY this modal's scroll shadows locally when returning to the top
  useEffect(() => {
    if (!isPresent || !isTopMost) return;
    const rafId = window.requestAnimationFrame(() => {
      rebindShadowsRef.current?.();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [isPresent, isTopMost]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    let activeScroller: HTMLElement | null = null;
    let activeHeader: HTMLElement | null = null;
    let activeFooter: HTMLElement | null = null;
    let rafId: number | null = null;
    let resizeObserver: ResizeObserver | null = null;

    const syncShadowState = () => {
      const topActive = activeScroller ? activeScroller.scrollTop > 1 : false;
      const bottomActive = activeScroller
        ? activeScroller.scrollTop + activeScroller.clientHeight <
          activeScroller.scrollHeight - 1
        : false;

      if (activeHeader) {
        const nextVal = topActive ? 'true' : 'false';
        if (activeHeader.getAttribute('data-modal-shadow-active') !== nextVal) {
          activeHeader.setAttribute('data-modal-shadow-active', nextVal);
        }
      }

      if (activeFooter) {
        const nextVal = bottomActive ? 'true' : 'false';
        if (activeFooter.getAttribute('data-modal-shadow-active') !== nextVal) {
          activeFooter.setAttribute('data-modal-shadow-active', nextVal);
        }
      }
    };

    const handleScroll = () => {
      syncShadowState();
    };

    const reobserveSizes = () => {
      if (typeof ResizeObserver === 'undefined') return;
      resizeObserver?.disconnect();
      resizeObserver = new ResizeObserver(() => {
        syncShadowState();
      });
      resizeObserver.observe(panel);
      if (activeScroller) {
        resizeObserver.observe(activeScroller);
        Array.from(activeScroller.children).forEach((child) => {
          if (child instanceof HTMLElement) {
            resizeObserver?.observe(child);
          }
        });
      }
    };

    const rebindAndSync = () => {
      const nextScroller = findModalScrollElement(panel);
      const nextHeader = nextScroller
        ? findAdjacentModalChrome(panel, nextScroller, 'prev')
        : null;
      const nextFooter = nextScroller
        ? findAdjacentModalChrome(panel, nextScroller, 'next')
        : null;

      if (activeHeader && activeHeader !== nextHeader) {
        clearModalShadowAttrs(activeHeader);
      }
      if (activeFooter && activeFooter !== nextFooter) {
        clearModalShadowAttrs(activeFooter);
      }

      activeHeader = nextHeader;
      activeFooter = nextFooter;

      if (activeHeader && activeHeader.getAttribute('data-modal-shadow-role') !== 'header') {
        activeHeader.setAttribute('data-modal-shadow-role', 'header');
      }
      if (activeFooter && activeFooter.getAttribute('data-modal-shadow-role') !== 'footer') {
        activeFooter.setAttribute('data-modal-shadow-role', 'footer');
      }

      if (activeScroller !== nextScroller) {
        activeScroller?.removeEventListener('scroll', handleScroll);
        activeScroller = nextScroller;
        activeScroller?.addEventListener('scroll', handleScroll, { passive: true });
      }

      reobserveSizes();
      syncShadowState();
    };

    const scheduleRebind = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        rebindAndSync();
      });
    };

    rebindShadowsRef.current = scheduleRebind;
    scheduleRebind();
    const settleTimerId = window.setTimeout(rebindAndSync, 220);

    const mutationObserver = new MutationObserver(() => {
      scheduleRebind();
    });
    mutationObserver.observe(panel, { childList: true, subtree: true });

    const handleAssetLoad = () => {
      syncShadowState();
    };
    panel.addEventListener('load', handleAssetLoad, true);
    window.addEventListener('resize', scheduleRebind);

    return () => {
      rebindShadowsRef.current = null;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.clearTimeout(settleTimerId);
      mutationObserver.disconnect();
      resizeObserver?.disconnect();
      activeScroller?.removeEventListener('scroll', handleScroll);
      panel.removeEventListener('load', handleAssetLoad, true);
      window.removeEventListener('resize', scheduleRebind);
      clearModalShadowAttrs(activeHeader);
      clearModalShadowAttrs(activeFooter);
    };
  }, []);

  const resolvedOverlayClasses = isBaseLayer
    ? `backdrop-blur-xs ${overlayClassName}`
    : stripOverlayBackdropClasses(overlayClassName);

  const panelTransition = !isPresent
    ? { duration: 0.13, ease: MOTION_EASE_OUT }
    : !visualTopMost
      ? { duration: 0.11, ease: MOTION_EASE_OUT }
      : returningToTop
        ? { duration: 0.17, delay: 0.045, ease: MOTION_EASE_OUT }
        : !isBaseLayer
          ? { duration: 0.17, delay: 0.035, ease: MOTION_EASE_OUT }
          : { duration: 0.18, ease: MOTION_EASE_OUT };

  const overlayNode = (
    <motion.div
      data-popup-overlay="true"
      data-popup-layer={effectiveStackIndex}
      data-popup-topmost={isTopMost ? 'true' : 'false'}
      aria-hidden={!isTopMost || undefined}
      style={{ zIndex: computedZIndex }}
      initial={isBaseLayer ? { opacity: 0 } : false}
      animate={{ opacity: 1 }}
      exit={isBaseLayer ? { opacity: 0 } : { opacity: 1 }}
      transition={isBaseLayer ? { duration: 0.16, ease: MOTION_EASE_OUT } : { duration: 0.13 }}
      onClick={isTopMost ? onBackdropClick : undefined}
      className={`fixed inset-x-0 bottom-0 top-[var(--wco-titlebar-height,0px)] flex items-center justify-center text-slate-900 dark:text-slate-100 ${
        isTopMost ? 'pointer-events-auto' : 'pointer-events-none'
      } ${resolvedOverlayClasses}`}
    >
      <motion.div
        ref={panelRef}
        initial={{ opacity: 0, scale: 0.975, y: 8 }}
        animate={
          visualTopMost
            ? { opacity: 1, scale: 1, y: 0 }
            : { opacity: 0, scale: 0.982, y: 0 }
        }
        exit={{ opacity: 0, scale: 0.98, y: 4 }}
        transition={panelTransition}
        onClick={(e) => e.stopPropagation()}
        className={panelClassName}
      >
        {children}
      </motion.div>
    </motion.div>
  );

  return typeof document !== 'undefined'
    ? createPortal(overlayNode, document.body)
    : overlayNode;
};
