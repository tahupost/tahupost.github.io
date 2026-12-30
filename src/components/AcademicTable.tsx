import React from 'react';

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
    'w-full siakad-table border-separate border-spacing-0 text-left text-xs sm:text-[13px] [&_thead_th]:border-b [&_thead_th]:border-slate-200/85 dark:[&_thead_th]:border-slate-800 [&_tbody_td]:border-b [&_tbody_td]:border-slate-100/90 dark:[&_tbody_td]:border-slate-800/70',

  /** Fixed-layout table variant for ReportCard multi-tier column trees */
  tableFixed:
    'w-max min-w-full table-fixed siakad-table border-separate border-spacing-0 text-left text-xs sm:text-[13px] [&_thead_th]:border-b [&_thead_th]:border-slate-200/85 dark:[&_thead_th]:border-slate-800 [&_tbody_td]:border-b [&_tbody_td]:border-slate-100/90 dark:[&_tbody_td]:border-slate-800/70',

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

  /** Crisp hairline right edge of sticky identity columns */
  stickySep: 'border-r border-slate-200/85 dark:border-slate-800/90',

  /** Smooth, restrained body row hover */
  row: 'group hover:bg-slate-50/75 dark:hover:bg-slate-800/35 transition-colors duration-150',

  /** Standard viewport max-height for main docked academic tables */
  dockedMaxHeight:
    'max-h-[max(16rem,calc(100dvh-10.75rem-env(safe-area-inset-top,0px)))] lg:max-h-[max(18rem,calc(100dvh-7.75rem-env(safe-area-inset-top,0px)))]',
} as const;

export interface AcademicTableCardProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * Unified single-elevation card container for SIAKAD academic tables.
 * Houses integrated toolbars, filter panels, flush tables, and footers inside one container.
 */
export const AcademicTableCard: React.FC<AcademicTableCardProps> = ({
  children,
  className = '',
}) => (
  <div className={`${ACADEMIC_TABLE_TOKENS.card} ${className}`}>
    {children}
  </div>
);

export type AcademicTableViewportHeight = 'docked' | 'modal' | 'compact' | 'auto';

export interface AcademicTableViewportProps {
  children: React.ReactNode;
  height?: AcademicTableViewportHeight;
  className?: string;
}

const VIEWPORT_HEIGHT_CLASS: Record<AcademicTableViewportHeight, string> = {
  docked: ACADEMIC_TABLE_TOKENS.dockedMaxHeight,
  modal: 'max-h-[58dvh]',
  compact: 'max-h-[430px]',
  auto: '',
};

/**
 * Scrollable viewport wrapper for SIAKAD academic tables.
 * Applies smooth touch scrolling, minimalist desktop scrollbars, and ref forwarding
 * for SIAKAD's two-phase sticky docking hook (`useStickyTableScroll`).
 */
export const AcademicTableViewport = React.forwardRef<
  HTMLDivElement,
  AcademicTableViewportProps
>(({ children, height = 'auto', className = '' }, ref) => (
  <div
    ref={ref}
    className={`overflow-auto academic-scroll siakad-table-scroll ${VIEWPORT_HEIGHT_CLASS[height]} ${className}`}
  >
    {children}
  </div>
));

AcademicTableViewport.displayName = 'AcademicTableViewport';
