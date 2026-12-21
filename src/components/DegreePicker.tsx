import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, GraduationCap, Plus, Search, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { DROPDOWN_MOTION, MOTION_EASE_OUT } from './MotionPrimitives';
import { getRectZoomScale, getRootCssZoom } from '../utils/pwaViewportGuard';
import {
  INDONESIAN_DEGREES,
  IndonesianDegree,
  matchesDegreeQuery,
  normalizeDegreeSearch,
} from '../utils/indonesianDegrees';

interface DegreePickerProps {
  selectedDegrees: string[];
  onChange: (degrees: string[]) => void;
  disabled?: boolean;
}

interface MenuCoords {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

export const DegreePicker: React.FC<DegreePickerProps> = ({
  selectedDegrees,
  onChange,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [coords, setCoords] = useState<MenuCoords | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const selectedLowerSet = useMemo(
    () => new Set(selectedDegrees.map((d) => d.trim().toLowerCase())),
    [selectedDegrees],
  );

  const filteredDegrees = useMemo(() => {
    if (!searchQuery.trim()) return INDONESIAN_DEGREES;
    const normQ = normalizeDegreeSearch(searchQuery);
    return INDONESIAN_DEGREES.filter((d) => matchesDegreeQuery(d, searchQuery)).sort((a, b) => {
      const aCode = normalizeDegreeSearch(a.code);
      const bCode = normalizeDegreeSearch(b.code);
      const aExact = aCode === normQ ? 0 : aCode.startsWith(normQ) ? 1 : 2;
      const bExact = bCode === normQ ? 0 : bCode.startsWith(normQ) ? 1 : 2;
      return aExact - bExact;
    });
  }, [searchQuery]);

  const customDegreeCandidate = useMemo(() => {
    const raw = searchQuery.trim().replace(/^,+|,+$/g, '').trim();
    if (!raw || raw.length > 24) return '';
    const normRaw = normalizeDegreeSearch(raw);
    if (!normRaw) return '';
    const existsInPreset = INDONESIAN_DEGREES.some(
      (d) => normalizeDegreeSearch(d.code) === normRaw,
    );
    if (existsInPreset) return '';
    if (selectedLowerSet.has(raw.toLowerCase())) return '';
    return raw;
  }, [searchQuery, selectedLowerSet]);

  const updateCoords = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const zoom = getRootCssZoom();
    const rectScale = getRectZoomScale();
    const rect = el.getBoundingClientRect();
    const rectTop = rect.top / rectScale;
    const rectBottom = rect.bottom / rectScale;
    const rectLeft = rect.left / rectScale;
    const rectWidth = rect.width / rectScale;
    const viewportW = window.innerWidth / zoom;
    const viewportH = window.innerHeight / zoom;

    if (rectBottom < 0 || rectTop > viewportH) {
      setOpen(false);
      return;
    }

    const safeMargin = 10;
    const width = Math.min(Math.max(rectWidth, 280), viewportW - safeMargin * 2);
    const left = Math.max(safeMargin, Math.min(rectLeft, viewportW - width - safeMargin));
    const availableBelow = viewportH - rectBottom - 14;
    const availableAbove = rectTop - 14;

    if (availableBelow < 180 && availableAbove > availableBelow) {
      const maxHeight = Math.max(150, Math.min(280, availableAbove));
      setCoords({
        top: Math.max(safeMargin, rectTop - maxHeight - 52),
        left,
        width,
        maxHeight,
      });
    } else {
      const maxHeight = Math.max(150, Math.min(260, availableBelow - 52));
      setCoords({
        top: rectBottom + 4,
        left,
        width,
        maxHeight,
      });
    }
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updateCoords();
  }, [open, updateCoords, filteredDegrees.length]);

  useEffect(() => {
    if (!open) return;
    const focusTimer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 20);

    const handleScrollOrResize = () => updateCoords();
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

    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, updateCoords]);

  const toggleDegree = (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    const exists = selectedDegrees.some((d) => d.toLowerCase() === clean.toLowerCase());
    if (exists) {
      onChange(selectedDegrees.filter((d) => d.toLowerCase() !== clean.toLowerCase()));
    } else {
      onChange([...selectedDegrees, clean]);
    }
  };

  const addCustomDegree = (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    if (!selectedDegrees.some((d) => d.toLowerCase() === clean.toLowerCase())) {
      onChange([...selectedDegrees, clean]);
    }
    setSearchQuery('');
  };

  const removeDegree = (code: string) => {
    onChange(selectedDegrees.filter((d) => d.toLowerCase() !== code.toLowerCase()));
  };

  const groupedList = useMemo(() => {
    const groups: { category: string; items: IndonesianDegree[] }[] = [];
    const map = new Map<string, IndonesianDegree[]>();
    filteredDegrees.forEach((item) => {
      const arr = map.get(item.category) || [];
      arr.push(item);
      map.set(item.category, arr);
    });
    map.forEach((items, category) => groups.push({ category, items }));
    return groups;
  }, [filteredDegrees]);

  return (
    <div className="space-y-2">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => {
          if (disabled) return;
          setOpen((prev) => !prev);
        }}
        className={`w-full min-h-[44px] px-3.5 py-2 flex items-center justify-between gap-2 rounded-xl border text-sm font-medium transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
          open
            ? 'bg-white dark:bg-slate-950 border-teal-600/80 dark:border-teal-500/80 text-slate-900 dark:text-slate-100 ring-2 ring-teal-600/20'
            : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 text-slate-700 dark:text-slate-200'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0 truncate">
          <GraduationCap className="w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400" />
          <span className="truncate">
            {selectedDegrees.length > 0
              ? `Tambah / Ubah Gelar (${selectedDegrees.length} dipilih)`
              : 'Pilih atau cari gelar (opsional)...'}
          </span>
        </span>
        <ChevronDown
          className={`w-4 h-4 shrink-0 text-slate-400 transition-transform duration-150 ${
            open ? 'rotate-180 text-teal-700 dark:text-teal-400' : ''
          }`}
        />
      </button>

      {selectedDegrees.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <AnimatePresence initial={false}>
            {selectedDegrees.map((deg) => (
              <motion.span
                key={deg}
                layout
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={{ duration: 0.15, ease: MOTION_EASE_OUT }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-xs font-semibold text-teal-800 dark:text-teal-200"
              >
                <span>{deg}</span>
                <button
                  type="button"
                  onClick={() => removeDegree(deg)}
                  aria-label={`Hapus gelar ${deg}`}
                  className="p-0.5 rounded hover:bg-teal-200/70 dark:hover:bg-teal-900/70 text-teal-700 dark:text-teal-300 transition-colors cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </motion.span>
            ))}
          </AnimatePresence>
          <button
            type="button"
            onClick={() => onChange([])}
            className="text-[11px] font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 px-1.5 py-1 transition-colors cursor-pointer"
          >
            Hapus semua
          </button>
        </div>
      )}

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && coords && (
              <motion.div
                key={listId}
                ref={menuRef}
                id={listId}
                role="listbox"
                aria-label="Pilih Gelar Akademik Indonesia"
                initial={DROPDOWN_MOTION.initial}
                animate={DROPDOWN_MOTION.animate}
                exit={DROPDOWN_MOTION.exit}
                style={{
                  position: 'fixed',
                  top: `${coords.top}px`,
                  left: `${coords.left}px`,
                  width: `${coords.width}px`,
                  transformOrigin: 'top center',
                }}
                className="z-[95] rounded-xl border border-teal-600/80 dark:border-teal-500/80 bg-white dark:bg-slate-900 shadow-xl shadow-slate-950/15 dark:shadow-black/60 overflow-hidden"
              >
            {/* Search input */}
            <div className="p-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60">
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (filteredDegrees.length === 1) {
                        toggleDegree(filteredDegrees[0].code);
                      } else if (customDegreeCandidate) {
                        addCustomDegree(customDegreeCandidate);
                      }
                    }
                  }}
                  placeholder="Cari gelar (mis. spd, skom, strt, pendidikan)..."
                  className="w-full h-9 pl-8 pr-8 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/60"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Bersihkan pencarian"
                    className="absolute right-2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 px-0.5">
                Pencarian mengabaikan tanda titik. Klik beberapa gelar untuk menambahkan sekaligus.
              </p>
            </div>

            {/* Filtered list */}
            <div
              data-popup-scroll="true"
              style={{ maxHeight: `${coords.maxHeight}px` }}
              className="overflow-y-auto overscroll-contain academic-scroll py-1"
            >
              {groupedList.length === 0 ? (
                <div className="px-3.5 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                  Gelar &ldquo;{searchQuery.trim()}&rdquo; tidak ada di daftar standar.
                </div>
              ) : (
                groupedList.map((group) => (
                  <div key={group.category}>
                    <div className="sticky top-0 z-10 px-3 py-1 bg-slate-100/95 dark:bg-slate-800/95 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {group.category}
                    </div>
                    {group.items.map((deg) => {
                      const isSelected = selectedLowerSet.has(deg.code.toLowerCase());
                      return (
                        <button
                          key={`${deg.category}:${deg.code}`}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => toggleDegree(deg.code)}
                          className={`w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200'
                              : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="text-xs font-bold font-mono">{deg.code}</span>
                            <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {deg.name}
                            </span>
                          </span>
                          {isSelected ? (
                            <Check className="w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400" />
                          ) : (
                            <Plus className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))
              )}

              {customDegreeCandidate && (
                <div className="p-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => addCustomDegree(customDegreeCandidate)}
                    className="w-full min-h-[36px] px-3 py-1.5 rounded-lg bg-teal-50 dark:bg-teal-950/50 hover:bg-teal-100 dark:hover:bg-teal-950/80 text-teal-800 dark:text-teal-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Tambah gelar manual &ldquo;{customDegreeCandidate}&rdquo;
                  </button>
                </div>
              )}
            </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </div>
  );
};
