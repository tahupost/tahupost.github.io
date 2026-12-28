import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Loader2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { DROPDOWN_MOTION } from './MotionPrimitives';
import { getRectZoomScale, getRootCssZoom } from '../utils/pwaViewportGuard';

export interface SeamlessSelectOption {
  value: string;
  label: string;
  sublabel?: string;
  group?: string;
  disabled?: boolean;
}

interface SeamlessSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SeamlessSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  loading?: boolean;
  ariaLabel?: string;
  size?: 'compact' | 'default';
  variant?: 'surface' | 'subtle';
  className?: string;
}

interface MenuCoords {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

export function SeamlessSelect({
  value,
  onChange,
  options,
  placeholder = 'Pilih opsi',
  disabled = false,
  loading = false,
  ariaLabel,
  size = 'default',
  variant = 'surface',
  className = '',
}: SeamlessSelectProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const selectedOption = options.find((opt) => opt.value === value) || null;
  const isDisabled = disabled || options.length === 0;

  const updateCoords = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const zoom = getRootCssZoom();
    const rectScale = getRectZoomScale();
    const rect = el.getBoundingClientRect();
    const rectTop = rect.top / rectScale;
    const rectBottom = rect.bottom / rectScale;
    const rectLeft = rect.left / rectScale;
    const rectRight = rect.right / rectScale;
    const viewportW = window.innerWidth / zoom;
    const viewportH = window.innerHeight / zoom;

    if (rectBottom < 0 || rectTop > viewportH) {
      setOpen(false);
      return;
    }

    const triggerWidth = rectRight - rectLeft;
    const width = Math.min(triggerWidth, viewportW);
    let left = rectLeft;
    if (left < 0) left = 0;
    if (left + width > viewportW) left = Math.max(0, viewportW - width);

    const availableBelow = viewportH - rectBottom - 12;
    const maxHeight = Math.max(120, Math.min(280, availableBelow));

    setCoords({
      top: rectBottom - 1,
      left,
      width,
      maxHeight,
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updateCoords();
  }, [open, updateCoords, options.length]);

  useEffect(() => {
    if (!open) return;

    const handleScrollOrResize = () => {
      updateCoords();
    };

    const el = triggerRef.current;
    let ro: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        updateCoords();
      });
      ro.observe(el);
    }

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !triggerRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleWheelInMenu = (e: WheelEvent) => {
      const menuEl = menuRef.current;
      if (!menuEl || !menuEl.contains(e.target as Node)) return;
      const scroller = menuEl.querySelector('[data-popup-scroll="true"]') as HTMLElement | null;
      if (!scroller) return;
      const canScroll = scroller.scrollHeight > scroller.clientHeight + 1;
      if (!canScroll) {
        e.preventDefault();
        return;
      }
      const atTop = scroller.scrollTop <= 0 && e.deltaY < 0;
      const atBottom =
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1 &&
        e.deltaY > 0;
      if (atTop || atBottom) {
        e.preventDefault();
      }
    };

    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('wheel', handleWheelInMenu, { passive: false });
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      ro?.disconnect();
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('wheel', handleWheelInMenu);
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, updateCoords]);

  const handleToggle = () => {
    if (isDisabled) return;
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        const currentIdx = options.findIndex((o) => o.value === value);
        setHighlightedIndex(currentIdx >= 0 ? currentIdx : 0);
      }
      return next;
    });
  };

  const handleSelect = (opt: SeamlessSelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (isDisabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        const currentIdx = options.findIndex((o) => o.value === value);
        setHighlightedIndex(currentIdx >= 0 ? currentIdx : 0);
        setOpen(true);
        return;
      }
      setHighlightedIndex((prev) => {
        if (e.key === 'ArrowDown') return (prev + 1) % options.length;
        return (prev - 1 + options.length) % options.length;
      });
    } else if (e.key === 'Enter' && open && highlightedIndex >= 0) {
      e.preventDefault();
      const targetOpt = options[highlightedIndex];
      if (targetOpt) handleSelect(targetOpt);
    }
  };

  const closedSurfaceClass =
    variant === 'subtle'
      ? 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600';

  const sizeClass =
    size === 'compact'
      ? `min-h-[38px] pl-3.5 pr-3.5 ${open ? 'pt-1.5 pb-[7px]' : 'py-1.5'} text-xs gap-2.5`
      : `min-h-[44px] pl-3.5 pr-3.5 ${open ? 'pt-2 pb-[9px]' : 'py-2'} text-sm gap-3`;

  return (
    <div className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={isDisabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={handleToggle}
        onKeyDown={handleTriggerKeyDown}
        className={`w-full flex items-center justify-between border font-medium transition-colors duration-150 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none ${sizeClass} ${
          open
            ? 'rounded-t-xl rounded-b-none bg-white dark:bg-slate-900 border-teal-600 dark:border-teal-500 border-b-0 text-slate-900 dark:text-slate-100'
            : `rounded-xl text-slate-800 dark:text-slate-100 focus-visible:ring-2 focus-visible:ring-teal-600/70 ${closedSurfaceClass}`
        }`}
      >
        <span className="flex-1 min-w-0 truncate text-left">
          {selectedOption
            ? selectedOption.label
            : loading
              ? 'Memuat...'
              : placeholder}
        </span>
        <span className="shrink-0 flex items-center justify-center gap-1 pl-1 text-slate-400 dark:text-slate-500">
          {loading && (
            <Loader2
              aria-hidden="true"
              className="w-3.5 h-3.5 animate-spin text-teal-600 dark:text-teal-400"
            />
          )}
          <ChevronDown
            className={`w-4 h-4 transition-transform duration-150 ${
              open ? 'rotate-180 text-teal-700 dark:text-teal-400' : ''
            }`}
          />
        </span>
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && coords && (
              <motion.div
                key={listId}
                ref={menuRef}
                id={listId}
                role="listbox"
                aria-label={ariaLabel}
                initial={{ opacity: 0, y: -3 }}
                animate={{ opacity: 1, y: 0, transition: DROPDOWN_MOTION.animate.transition }}
                exit={{ opacity: 0, y: -3, transition: DROPDOWN_MOTION.exit.transition }}
                style={{
                  position: 'fixed',
                  top: `${coords.top}px`,
                  left: `${coords.left}px`,
                  width: `${coords.width}px`,
                }}
                className="z-[90] box-border rounded-t-none rounded-b-xl border border-t-0 border-teal-600 dark:border-teal-500 bg-white dark:bg-slate-900 shadow-xl shadow-slate-950/10 dark:shadow-black/50 overflow-hidden"
              >
                <div className="mx-3 border-t border-slate-100 dark:border-slate-800" />
                <div
                  data-popup-scroll="true"
                  style={{ maxHeight: `${coords.maxHeight}px` }}
                  className="py-1.5 overflow-y-auto overscroll-contain academic-scroll"
                >
                  {options.map((opt, idx) => {
                    const isSelected = opt.value === value;
                    const isHighlighted = idx === highlightedIndex;
                    const prevGroup = idx > 0 ? options[idx - 1]?.group : undefined;
                    const showGroupHeader = Boolean(opt.group && opt.group !== prevGroup);
                    return (
                      <React.Fragment key={opt.value}>
                        {showGroupHeader && (
                          <div
                            className={`px-3.5 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 select-none ${
                              idx > 0
                                ? 'mt-1 border-t border-slate-100 dark:border-slate-800/90'
                                : ''
                            }`}
                          >
                            {opt.group}
                          </div>
                        )}
                        <button
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          disabled={opt.disabled}
                          onClick={() => handleSelect(opt)}
                          onMouseEnter={() => setHighlightedIndex(idx)}
                          className={`w-full min-h-[44px] sm:min-h-[38px] px-3.5 py-2 flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                            size === 'compact' ? 'text-xs' : 'text-sm'
                          } ${
                            isSelected
                              ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 font-semibold'
                              : isHighlighted
                                ? 'bg-slate-50 dark:bg-slate-800/70 text-slate-900 dark:text-slate-100'
                                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <span className="flex-1 min-w-0 leading-snug break-words">
                            <span className="block">{opt.label}</span>
                            {opt.sublabel && (
                              <span className="block text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-0.5">
                                {opt.sublabel}
                              </span>
                            )}
                          </span>
                          {isSelected && (
                            <Check className="w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400" />
                          )}
                        </button>
                      </React.Fragment>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </div>
  );
}
