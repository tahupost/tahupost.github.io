import React from 'react';
import { Loader2 } from 'lucide-react';

interface SkeletonBoxProps {
  className?: string;
}

export const SkeletonBox: React.FC<SkeletonBoxProps> = ({ className = 'h-4 w-full rounded-md' }) => (
  <div aria-hidden="true" className={`siakad-skeleton ${className}`} />
);

interface InlineLoadingIndicatorProps {
  label?: string;
  className?: string;
}

export const InlineLoadingIndicator: React.FC<InlineLoadingIndicatorProps> = ({
  label = 'Memperbarui...',
  className = '',
}) => (
  <span
    role="status"
    aria-live="polite"
    className={`inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap ${className}`}
  >
    <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-600 dark:text-teal-400 shrink-0" />
    {label && <span>{label}</span>}
  </span>
);

export const ButtonSpinner: React.FC<{ className?: string }> = ({
  className = 'w-3.5 h-3.5',
}) => <Loader2 aria-hidden="true" className={`${className} animate-spin shrink-0`} />;

export const KpiCardSkeleton: React.FC<{ className?: string; compact?: boolean }> = ({
  className = '',
  compact = false,
}) => (
  <div
    aria-hidden="true"
    className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl ${
      compact ? 'p-4 space-y-2' : 'p-4 sm:p-5 space-y-2.5'
    } ${className}`}
  >
    <SkeletonBox className="h-3 w-24 rounded" />
    <SkeletonBox className={compact ? 'h-7 w-16 rounded-lg' : 'h-7 sm:h-8 w-20 rounded-lg'} />
    {!compact && <SkeletonBox className="h-3 w-28 rounded" />}
  </div>
);

interface DashboardOverviewSkeletonProps {
  canManageMasterData?: boolean;
  canUseTeachingWorkspace?: boolean;
  quickCardCount?: number;
}

export const DashboardOverviewSkeleton: React.FC<DashboardOverviewSkeletonProps> = ({
  canManageMasterData = false,
  canUseTeachingWorkspace = true,
  quickCardCount = 4,
}) => {
  const safeQuickCount = Math.max(1, Math.min(4, quickCardCount));
  return (
    <div role="status" aria-busy="true" aria-label="Memuat ringkasan akademik" className="space-y-6">
      {/* Hero Banner Card matching App.tsx overview */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0 flex-1">
            <SkeletonBox className="w-11 h-11 rounded-2xl shrink-0 mt-0.5" />
            <div className="space-y-2 flex-1 max-w-md">
              <SkeletonBox className="h-3 w-36 rounded" />
              <SkeletonBox className="h-6 sm:h-7 w-64 max-w-full rounded-lg" />
              <SkeletonBox className="h-3 w-52 max-w-full rounded" />
            </div>
          </div>
          {(canManageMasterData || canUseTeachingWorkspace) && (
            <div className="w-full lg:w-auto flex flex-wrap items-center gap-2 shrink-0">
              {canManageMasterData && (
                <SkeletonBox className="flex-auto lg:flex-none h-10 w-40 rounded-xl" />
              )}
              {canUseTeachingWorkspace && (
                <SkeletonBox className="flex-auto lg:flex-none h-10 w-44 rounded-xl" />
              )}
            </div>
          )}
        </div>
      </div>

      {/* 4-column KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <KpiCardSkeleton />
        <KpiCardSkeleton />
        <KpiCardSkeleton />
        <KpiCardSkeleton />
      </div>

      {/* Quick Module Cards (role-aware count) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: safeQuickCount }).map((_, idx) => (
          <div
            key={idx}
            className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-3"
          >
            <SkeletonBox className="w-6 h-6 rounded-lg" />
            <SkeletonBox className="h-4 w-36 rounded" />
            <div className="space-y-1.5">
              <SkeletonBox className="h-3 w-full rounded" />
              <SkeletonBox className="h-3 w-11/12 rounded" />
              <SkeletonBox className="h-3 w-3/4 rounded" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

interface TableSkeletonProps {
  rows?: number;
  columns?: number;
  variant?: 'default' | 'spreadsheet' | 'gradebook' | 'attendance' | 'evaluation';
  showToolbar?: boolean;
  showKpis?: boolean;
  className?: string;
}

export const TableSkeleton: React.FC<TableSkeletonProps> = ({
  rows = 6,
  columns = 6,
  variant = 'default',
  showToolbar = false,
  showKpis = false,
  className = '',
}) => {
  if (variant === 'spreadsheet') {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label="Memuat tabel spreadsheet"
        className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden ${className}`}
      >
        {/* Toolbar bar */}
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <SkeletonBox className="h-8 w-36 rounded-lg" />
            <SkeletonBox className="h-8 w-24 rounded-lg" />
          </div>
          <div className="flex items-center gap-2">
            <SkeletonBox className="h-8 w-24 rounded-lg" />
            <SkeletonBox className="h-8 w-28 rounded-lg" />
          </div>
        </div>

        {/* Spreadsheet column header strip */}
        <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 px-3 py-2.5 grid grid-cols-6 gap-2">
          <SkeletonBox className="h-4 w-8 rounded" />
          <SkeletonBox className="h-4 w-28 rounded col-span-2" />
          <SkeletonBox className="h-4 w-16 rounded" />
          <SkeletonBox className="h-4 w-16 rounded" />
          <SkeletonBox className="h-4 w-16 rounded" />
        </div>

        {/* Spreadsheet rows */}
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {Array.from({ length: rows }).map((_, rIdx) => (
            <div key={rIdx} className="px-3 py-2.5 grid grid-cols-6 gap-2 items-center">
              <SkeletonBox className="h-3.5 w-6 rounded" />
              <SkeletonBox className="h-3.5 w-4/5 rounded col-span-2" />
              <SkeletonBox className="h-3.5 w-12 rounded" />
              <SkeletonBox className="h-3.5 w-12 rounded" />
              <SkeletonBox className="h-5 w-14 rounded-md" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Memuat data tabel"
      className={`space-y-4 ${className}`}
    >
      {showKpis && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <KpiCardSkeleton />
          <KpiCardSkeleton />
          <KpiCardSkeleton />
          <KpiCardSkeleton />
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        {showToolbar && (
          <div className="px-3.5 sm:px-4 py-3 border-b border-slate-100 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <SkeletonBox className="h-9 w-52 max-w-full rounded-xl" />
              <SkeletonBox className="h-9 w-28 rounded-xl hidden sm:block" />
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <SkeletonBox className="h-8 w-24 rounded-lg" />
              <SkeletonBox className="h-8 w-28 rounded-lg hidden sm:block" />
            </div>
          </div>
        )}

        {/* Unified Responsive Tabular Skeleton (Desktop, Tablet & Mobile) */}
        <div className="overflow-hidden">
          <div className="bg-[#f8fafc] dark:bg-[#111927] border-b border-slate-200/90 dark:border-slate-800 px-3.5 sm:px-4 py-2.5 flex items-center gap-3 sm:gap-4">
            <SkeletonBox className="hidden sm:block h-3 w-7 rounded shrink-0" />
            <SkeletonBox className="h-3 w-32 sm:w-44 rounded shrink-0" />
            {Array.from({ length: Math.max(2, Math.min(4, columns - 2)) }).map((_, cIdx) => (
              <SkeletonBox key={cIdx} className="h-3 flex-1 rounded" />
            ))}
            {columns > 6 && (
              <SkeletonBox className="hidden md:block h-3 flex-1 rounded" />
            )}
          </div>
          <div className="divide-y divide-slate-100/90 dark:divide-slate-800/70">
            {Array.from({ length: rows }).map((_, rIdx) => (
              <div key={rIdx} className="px-3.5 sm:px-4 py-2.5 sm:py-3 flex items-center gap-3 sm:gap-4">
                <SkeletonBox className="hidden sm:block h-3.5 w-7 rounded shrink-0" />
                <div className="w-32 sm:w-44 shrink-0 space-y-1.5">
                  <SkeletonBox className="h-3.5 w-4/5 rounded" />
                  {variant !== 'attendance' && <SkeletonBox className="h-2.5 w-16 rounded" />}
                </div>
                {Array.from({ length: Math.max(2, Math.min(4, columns - 2)) }).map((_, cIdx) => (
                  <SkeletonBox
                    key={cIdx}
                    className={`h-7 flex-1 ${variant === 'evaluation' ? 'rounded-md' : 'rounded-lg'}`}
                  />
                ))}
                {columns > 6 && (
                  <SkeletonBox className="hidden md:block h-7 flex-1 rounded-lg" />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ==================== EXACT MODULE & PAGE SKELETONS ==================== */

/** Matches AttendanceModule's Compact Attendance Summary Chart card (donut + 5 status boxes + bar trend) */
export const AttendanceSummaryChartSkeleton: React.FC = () => (
  <div
    aria-hidden="true"
    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4"
  >
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
      {/* Left: Donut + 5 status counters */}
      <div className="lg:col-span-5 flex items-center gap-4">
        <SkeletonBox className="w-24 h-24 rounded-full shrink-0" />
        <div className="flex-1 min-w-0 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <SkeletonBox className="h-3.5 w-32 rounded" />
            <SkeletonBox className="h-3 w-16 rounded" />
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={idx}
                className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 px-1.5 py-2 flex flex-col items-center gap-1"
              >
                <SkeletonBox className="h-2.5 w-4 rounded" />
                <SkeletonBox className="h-3.5 w-5 rounded" />
                <SkeletonBox className="h-2 w-6 rounded" />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right: Bar trend */}
      <div className="lg:col-span-7 lg:border-l lg:border-slate-200/80 dark:lg:border-slate-800 lg:pl-4 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <SkeletonBox className="h-3 w-44 rounded" />
          <SkeletonBox className="h-3 w-28 rounded" />
        </div>
        <div className="h-[74px] flex items-end gap-1.5 pt-2 pb-1 px-2 rounded-xl bg-slate-50/80 dark:bg-slate-950/70 border border-slate-200/60 dark:border-slate-800/80">
          {[58, 72, 66, 80, 62, 76, 84, 70, 64, 78].map((pct, i) => (
            <div key={i} className="flex-1 h-full flex items-end">
              <div
                style={{ height: `${pct}%` }}
                className="w-full rounded-t-md siakad-skeleton"
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  </div>
);

/** Matches CombinedRecapModule's Master-Detail Card Dashboard (Desktop Student Rail + Identity Card + Chart Card + Conclusion Card) */
export const EvaluationBodySkeleton: React.FC = () => (
  <div
    role="status"
    aria-busy="true"
    aria-label="Memuat evaluasi belajar siswa"
    className="grid grid-cols-1 xl:grid-cols-[236px_minmax(0,1fr)] 2xl:grid-cols-[260px_minmax(0,1fr)] gap-5 items-start"
  >
    {/* Desktop Student Rail */}
    <aside className="hidden xl:flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
        <SkeletonBox className="h-3.5 w-24 rounded" />
        <SkeletonBox className="h-3 w-14 rounded" />
      </div>
      <div className="p-2 space-y-1">
        {Array.from({ length: 7 }).map((_, idx) => (
          <div key={idx} className="px-3 py-2.5 rounded-xl flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <SkeletonBox className="h-3 w-4 rounded shrink-0" />
              <div className="space-y-1.5 flex-1 min-w-0">
                <SkeletonBox className="h-3.5 w-28 max-w-full rounded" />
                <SkeletonBox className="h-2.5 w-16 rounded" />
              </div>
            </div>
            <SkeletonBox className="h-3 w-8 rounded shrink-0" />
          </div>
        ))}
      </div>
    </aside>

    {/* Right Main Single-Student Evaluation Cards */}
    <div className="min-w-0 space-y-5">
      {/* Card 1: Identitas Siswa & Kehadiran */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-3.5">
          <SkeletonBox className="w-12 h-14 rounded-xl shrink-0" />
          <div className="space-y-2 flex-1 min-w-0">
            <SkeletonBox className="h-5 w-52 max-w-full rounded-lg" />
            <SkeletonBox className="h-3.5 w-40 max-w-full rounded" />
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="p-3 rounded-xl bg-slate-50/70 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 space-y-1.5"
            >
              <SkeletonBox className="h-2.5 w-20 rounded" />
              <SkeletonBox className="h-5 w-14 rounded-md" />
            </div>
          ))}
        </div>
      </section>

      {/* Card 2: Grafik Perkembangan Nilai per Bab */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="space-y-1.5">
            <SkeletonBox className="h-4 w-48 rounded" />
            <SkeletonBox className="h-3 w-64 max-w-full rounded" />
          </div>
          <SkeletonBox className="h-9 w-36 rounded-xl shrink-0" />
        </div>
        <div className="h-52 rounded-xl bg-slate-50/70 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 p-4 flex items-end gap-4">
          {[56, 74, 68, 86, 78, 64].map((pct, i) => (
            <div key={i} className="flex-1 h-full flex flex-col justify-end items-center gap-2">
              <div
                style={{ height: `${pct}%` }}
                className="w-full max-w-[44px] rounded-t-lg siakad-skeleton"
              />
              <SkeletonBox className="h-2.5 w-10 rounded" />
            </div>
          ))}
        </div>
      </section>

      {/* Card 3: Kesimpulan Evaluasi */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
        <SkeletonBox className="h-4 w-44 rounded" />
        <div className="space-y-2">
          <SkeletonBox className="h-3.5 w-full rounded" />
          <SkeletonBox className="h-3.5 w-11/12 rounded" />
          <SkeletonBox className="h-3.5 w-3/4 rounded" />
        </div>
      </section>
    </div>
  </div>
);

interface GradesPageSkeletonProps {
  canManageExamSchedule?: boolean;
  canManageGradingPolicy?: boolean;
  canManageGradingLockOverrides?: boolean;
  canShare?: boolean;
}

/** Full-page skeleton matching GradesModule top-to-bottom (role-aware header action bar) */
export const GradesPageSkeleton: React.FC<GradesPageSkeletonProps> = ({
  canManageExamSchedule = false,
  canManageGradingPolicy = false,
  canManageGradingLockOverrides = false,
  canShare = true,
}) => {
  const hasHeaderActions =
    canManageExamSchedule ||
    canManageGradingPolicy ||
    canManageGradingLockOverrides ||
    canShare;

  return (
    <div role="status" aria-busy="true" aria-label="Memuat modul penilaian" className="space-y-5">
      {/* Header Card + 4-col Creation Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3.5">
          <div className="space-y-2 flex-1 min-w-0">
            <SkeletonBox className="h-6 w-64 max-w-full rounded-lg" />
            <SkeletonBox className="h-3.5 w-80 max-w-full rounded" />
          </div>
          {hasHeaderActions && (
            <div className="w-full xl:w-auto flex flex-wrap items-center gap-2 shrink-0">
              {canManageExamSchedule && (
                <SkeletonBox className="flex-auto xl:flex-none h-[38px] w-44 rounded-xl" />
              )}
              {canManageGradingPolicy && (
                <SkeletonBox className="flex-auto xl:flex-none h-[38px] w-56 rounded-xl" />
              )}
              {canManageGradingLockOverrides && (
                <SkeletonBox className="flex-auto xl:flex-none h-[38px] w-36 rounded-xl" />
              )}
              {canShare && (
                <SkeletonBox className="flex-auto xl:flex-none h-[38px] w-24 rounded-xl" />
              )}
            </div>
          )}
        </div>
        <div className="pt-3.5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-2">
          <SkeletonBox className="h-10 w-full rounded-xl" />
          <SkeletonBox className="h-10 w-full rounded-xl" />
          <SkeletonBox className="h-10 w-full rounded-xl" />
          <SkeletonBox className="h-10 w-full rounded-xl" />
        </div>
      </div>

      {/* Compact Bab & TP Summary Strip */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1.5 flex-1 min-w-0">
          <SkeletonBox className="h-3.5 w-64 max-w-full rounded" />
          <SkeletonBox className="h-3 w-80 max-w-full rounded" />
        </div>
        <SkeletonBox className="h-9 w-36 rounded-xl shrink-0" />
      </div>

      {/* Unified Gradebook Card (Integrated Filter Strip + Table) */}
      <TableSkeleton variant="gradebook" rows={7} columns={6} showToolbar />
    </div>
  );
};

interface AttendancePageSkeletonProps {
  canShare?: boolean;
}

/** Full-page skeleton matching AttendanceModule top-to-bottom */
export const AttendancePageSkeleton: React.FC<AttendancePageSkeletonProps> = ({
  canShare = true,
}) => (
  <div role="status" aria-busy="true" aria-label="Memuat daftar hadir" className="space-y-5">
    {/* Header Card */}
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2 flex-1 min-w-0">
          <SkeletonBox className="h-6 w-64 max-w-full rounded-lg" />
          <SkeletonBox className="h-3.5 w-80 max-w-full rounded" />
        </div>
        <div className="w-full lg:w-auto flex flex-wrap items-center gap-2 shrink-0">
          {canShare && <SkeletonBox className="flex-auto lg:flex-none h-10 w-24 rounded-xl" />}
          <SkeletonBox className="flex-auto lg:flex-none h-10 w-44 rounded-xl" />
        </div>
      </div>
    </div>

    {/* Compact Attendance Summary Chart Card */}
    <AttendanceSummaryChartSkeleton />

    {/* Unified Attendance Matrix Card (Integrated Legend + Search + Table) */}
    <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="px-3.5 sm:px-4 py-3 border-b border-slate-100 dark:border-slate-800/80 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex flex-nowrap items-center justify-between sm:justify-start gap-1.5 sm:gap-3.5 w-full lg:w-auto">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="inline-flex items-center gap-1 sm:gap-1.5 shrink-0">
              <SkeletonBox className="w-[18px] h-[18px] sm:w-6 sm:h-6 rounded-md sm:rounded-lg" />
              <SkeletonBox className="h-3 w-7 sm:w-10 rounded" />
            </div>
          ))}
        </div>
        <SkeletonBox className="h-9 w-full lg:w-64 rounded-xl" />
      </div>
      <div className="bg-[#f8fafc] dark:bg-[#111927] border-b border-slate-200/90 dark:border-slate-800 px-3.5 sm:px-4 py-2.5 flex items-center gap-3 sm:gap-4">
        <SkeletonBox className="hidden sm:block h-3 w-7 rounded shrink-0" />
        <SkeletonBox className="h-3 w-32 sm:w-44 rounded shrink-0" />
        {Array.from({ length: 4 }).map((_, cIdx) => (
          <SkeletonBox key={cIdx} className="h-3 flex-1 rounded" />
        ))}
      </div>
      <div className="divide-y divide-slate-100/90 dark:divide-slate-800/70">
        {Array.from({ length: 7 }).map((_, rIdx) => (
          <div key={rIdx} className="px-3.5 sm:px-4 py-2.5 sm:py-3 flex items-center gap-3 sm:gap-4">
            <SkeletonBox className="hidden sm:block h-3.5 w-7 rounded shrink-0" />
            <SkeletonBox className="h-3.5 w-32 sm:w-44 rounded shrink-0" />
            {Array.from({ length: 4 }).map((_, cIdx) => (
              <SkeletonBox key={cIdx} className="h-7 flex-1 rounded-lg" />
            ))}
          </div>
        ))}
      </div>
    </div>
  </div>
);

interface EvaluationPageSkeletonProps {
  canShare?: boolean;
}

/** Full-page skeleton matching CombinedRecapModule (Evaluasi Belajar) top-to-bottom */
export const EvaluationPageSkeleton: React.FC<EvaluationPageSkeletonProps> = ({
  canShare = true,
}) => (
  <div role="status" aria-busy="true" aria-label="Memuat evaluasi belajar" className="space-y-5">
    {/* Header Card */}
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2 flex-1 min-w-0">
          <SkeletonBox className="h-6 w-44 rounded-lg" />
          <SkeletonBox className="h-3.5 w-72 max-w-full rounded" />
        </div>
        <div className="w-full lg:w-auto flex flex-wrap items-center gap-2 shrink-0">
          {canShare && <SkeletonBox className="flex-auto lg:flex-none h-10 w-24 rounded-xl" />}
          <SkeletonBox className="flex-auto lg:flex-none h-10 w-24 rounded-xl" />
          <SkeletonBox className="flex-auto lg:flex-none h-10 w-28 rounded-xl" />
        </div>
      </div>
    </div>

    {/* Search & Student Navigation Toolbar Card */}
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
      <SkeletonBox className="h-[44px] w-full sm:max-w-xs rounded-xl" />
      <div className="flex items-center justify-between lg:justify-end gap-2">
        <SkeletonBox className="xl:hidden h-[44px] flex-1 sm:w-48 rounded-xl" />
        <div className="flex items-center gap-1.5 shrink-0">
          <SkeletonBox className="h-4 w-12 rounded" />
          <SkeletonBox className="h-[44px] w-[44px] rounded-xl" />
          <SkeletonBox className="h-[44px] w-[44px] rounded-xl" />
        </div>
      </div>
    </div>

    {/* Master-Detail Evaluation Cards */}
    <EvaluationBodySkeleton />
  </div>
);

interface ReportCardBodySkeletonProps {
  embedded?: boolean;
  hasSubjectContext?: boolean;
  rows?: number;
}

/**
 * Exact vertical structural skeleton for ReportCardModule body:
 * 1) 4-col KPI Statistics Grid
 * 2) Predicate Distribution Visual Strip
 * 3) Search & Status Filter Bar
 * 4) Flush Report Card Table at the bottom (matching ReportCardDataTableView)
 */
export const ReportCardBodySkeleton: React.FC<ReportCardBodySkeletonProps> = ({
  embedded = false,
  hasSubjectContext = true,
  rows = 7,
}) => {
  if (!hasSubjectContext) {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label="Memuat format nilai rapor"
        className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-8 flex flex-col items-center space-y-2.5"
      >
        <SkeletonBox className="w-8 h-8 rounded-xl" />
        <SkeletonBox className="h-4 w-52 max-w-full rounded" />
        <SkeletonBox className="h-3 w-80 max-w-full rounded" />
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Memuat statistik dan tabel nilai rapor"
      className="space-y-5"
    >
      {/* 1. 4-Column KPI Statistics Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* Card 1: Rata-rata */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <SkeletonBox className="h-3 w-28 max-w-full rounded" />
            <SkeletonBox className="w-4 h-4 rounded shrink-0" />
          </div>
          <SkeletonBox className="h-7 w-16 rounded-lg" />
          <SkeletonBox className="h-3 w-36 max-w-full rounded" />
        </div>

        {/* Card 2: Ketuntasan (with progress bar) */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <SkeletonBox className="h-3 w-28 max-w-full rounded" />
            <SkeletonBox className="w-4 h-4 rounded shrink-0" />
          </div>
          <div className="flex items-baseline gap-2">
            <SkeletonBox className="h-7 w-14 rounded-lg shrink-0" />
            <SkeletonBox className="h-3 w-24 max-w-full rounded" />
          </div>
          <SkeletonBox className="h-1.5 w-full rounded-full" />
        </div>

        {/* Card 3: Nilai Tertinggi */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <SkeletonBox className="h-3 w-24 rounded" />
            <SkeletonBox className="w-4 h-4 rounded shrink-0" />
          </div>
          <SkeletonBox className="h-7 w-16 rounded-lg" />
          <SkeletonBox className="h-3 w-32 max-w-full rounded" />
        </div>

        {/* Card 4: Nilai Terendah */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <SkeletonBox className="h-3 w-24 rounded" />
            <SkeletonBox className="w-4 h-4 rounded shrink-0" />
          </div>
          <SkeletonBox className="h-7 w-16 rounded-lg" />
          <SkeletonBox className="h-3 w-32 max-w-full rounded" />
        </div>
      </div>

      {/* 2. Predicate Distribution Visual Strip */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <SkeletonBox className="w-4 h-4 rounded shrink-0" />
            <SkeletonBox className="h-3.5 w-52 max-w-full rounded" />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="inline-flex items-center gap-1.5">
                <SkeletonBox className="w-2 h-2 rounded-full shrink-0" />
                <SkeletonBox className="h-3 w-12 rounded" />
              </div>
            ))}
          </div>
        </div>
        <SkeletonBox className="h-2.5 w-full rounded-full" />
      </div>

      {/* 3. Unified Report Card Table Card (Integrated Filter & Search Toolbar + Table) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="px-3.5 sm:px-4 py-3 border-b border-slate-100 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
            {!embedded && (
              <SkeletonBox className="h-[44px] w-full sm:flex-1 sm:min-w-[170px] sm:max-w-xs rounded-xl" />
            )}
            <div className="flex items-center gap-1 p-1 rounded-[13px] border border-slate-200/90 dark:border-slate-700/80 bg-slate-100/95 dark:bg-slate-800/85 w-full max-w-full sm:w-[376px]">
              <SkeletonBox className="h-[34px] flex-1 rounded-[8px]" />
              <SkeletonBox className="h-[34px] flex-1 rounded-[8px]" />
              <SkeletonBox className="h-[34px] flex-1 rounded-[8px]" />
              <SkeletonBox className="h-[34px] flex-1 rounded-[8px]" />
            </div>
          </div>
          <SkeletonBox className="h-3.5 w-32 rounded shrink-0" />
        </div>

        {/* Multi-tier table header strip matching ReportCardDataTableView */}
        <div className="border-b border-slate-200/90 dark:border-slate-800 bg-[#f8fafc] dark:bg-[#111927] px-3.5 py-2.5 grid grid-cols-12 gap-2 items-center">
          <SkeletonBox className="h-3 w-6 rounded col-span-1" />
          <SkeletonBox className="h-3 w-28 max-w-full rounded col-span-4 sm:col-span-3" />
          <SkeletonBox className="h-3 w-14 max-w-full rounded col-span-2" />
          <SkeletonBox className="h-3 w-14 max-w-full rounded col-span-2" />
          <SkeletonBox className="hidden sm:block h-3 w-14 max-w-full rounded col-span-2" />
          <SkeletonBox className="h-3 w-14 max-w-full rounded col-span-3 sm:col-span-2 ml-auto" />
        </div>

        {/* Student rows */}
        <div className="divide-y divide-slate-100/90 dark:divide-slate-800/70">
          {Array.from({ length: rows }).map((_, rIdx) => (
            <div key={rIdx} className="px-3.5 py-2.5 grid grid-cols-12 gap-2 items-center">
              <SkeletonBox className="h-3.5 w-5 rounded col-span-1" />
              <div className="col-span-4 sm:col-span-3 space-y-1 min-w-0">
                <SkeletonBox className="h-3.5 w-4/5 rounded" />
                <SkeletonBox className="h-2.5 w-16 rounded" />
              </div>
              <SkeletonBox className="h-4 w-10 rounded col-span-2" />
              <SkeletonBox className="h-4 w-10 rounded col-span-2" />
              <SkeletonBox className="hidden sm:block h-4 w-10 rounded col-span-2" />
              <SkeletonBox className="h-5 w-14 rounded-md col-span-3 sm:col-span-2 ml-auto" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

interface ReportCardPageSkeletonProps {
  canManageFormats?: boolean;
  hasSubjectContext?: boolean;
}

/** Full-page skeleton matching ReportCardModule (Nilai Rapor) top-to-bottom (role-aware) */
export const ReportCardPageSkeleton: React.FC<ReportCardPageSkeletonProps> = ({
  canManageFormats = false,
  hasSubjectContext = true,
}) => (
  <div role="status" aria-busy="true" aria-label="Memuat nilai rapor" className="space-y-5">
    {/* Header & Format Selector Card */}
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2 flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <SkeletonBox className="h-6 w-32 rounded-lg" />
            <SkeletonBox className="h-5 w-28 rounded-md" />
            {!canManageFormats && <SkeletonBox className="h-5 w-36 rounded-md" />}
          </div>
          <SkeletonBox className="h-3.5 w-72 max-w-full rounded" />
        </div>
        <div className="w-full lg:w-auto flex flex-wrap items-center gap-2 shrink-0">
          {canManageFormats && (
            <>
              <SkeletonBox className="flex-auto lg:flex-none h-[38px] w-28 rounded-xl" />
              <SkeletonBox className="flex-auto lg:flex-none h-[38px] w-36 rounded-xl" />
            </>
          )}
          {hasSubjectContext && (
            <>
              <SkeletonBox className="flex-auto lg:flex-none h-[38px] w-20 rounded-xl" />
              <SkeletonBox className="flex-auto lg:flex-none h-[38px] w-16 rounded-xl" />
              <SkeletonBox className="flex-auto lg:flex-none h-[38px] w-20 rounded-xl" />
            </>
          )}
        </div>
      </div>
      <div
        className={`pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 ${
          hasSubjectContext ? 'md:grid-cols-2' : ''
        } gap-3`}
      >
        <div className="space-y-1.5">
          <SkeletonBox className="h-3 w-36 rounded" />
          <SkeletonBox className="h-10 w-full rounded-xl" />
        </div>
        {hasSubjectContext && (
          <div className="space-y-1.5">
            <SkeletonBox className="h-3 w-56 max-w-full rounded" />
            <SkeletonBox className="h-10 w-full rounded-xl" />
          </div>
        )}
      </div>
    </div>

    {/* Body: KPI Grid -> Predicate Distribution Strip -> Filter Bar -> Table at Bottom */}
    <ReportCardBodySkeleton hasSubjectContext={hasSubjectContext} />
  </div>
);

interface ExcelMapperPageSkeletonProps {
  canManageFormats?: boolean;
}

/** Full-page skeleton matching ExcelMapperModule (Ekspor Excel) top-to-bottom (role-aware) */
export const ExcelMapperPageSkeleton: React.FC<ExcelMapperPageSkeletonProps> = ({
  canManageFormats = false,
}) => (
  <div role="status" aria-busy="true" aria-label="Memuat ekspor Excel" className="space-y-6">
    {/* Header Card with 3 action buttons below divider */}
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3.5">
      <div className="space-y-2">
        <SkeletonBox className="h-6 w-72 max-w-full rounded-lg" />
        <SkeletonBox className="h-3.5 w-96 max-w-full rounded" />
      </div>
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
        <SkeletonBox className="flex-1 sm:flex-none h-9 w-36 rounded-xl" />
        <SkeletonBox className="flex-1 sm:flex-none h-9 w-28 rounded-xl" />
        <SkeletonBox className="flex-1 sm:flex-none h-9 w-36 rounded-xl" />
      </div>
    </div>

    {/* Format Patokan Card (Admin / Operator Format Manager includes top 12-col school format toolbar) */}
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
      {canManageFormats && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="md:col-span-5 space-y-1.5">
            <SkeletonBox className="h-3 w-36 rounded" />
            <SkeletonBox className="h-[42px] w-full rounded-xl" />
          </div>
          <div className="md:col-span-4 space-y-1.5">
            <SkeletonBox className="h-3 w-32 rounded" />
            <SkeletonBox className="h-[42px] w-full rounded-xl" />
          </div>
          <div className="md:col-span-3 flex items-center gap-2">
            <SkeletonBox className="h-[42px] flex-1 rounded-xl" />
            <SkeletonBox className="h-[42px] w-10 rounded-xl shrink-0" />
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          <SkeletonBox className="w-11 h-11 rounded-xl shrink-0" />
          <div className="space-y-1.5 flex-1 min-w-0">
            <SkeletonBox className="h-4 w-52 max-w-full rounded" />
            <SkeletonBox className="h-3 w-72 max-w-full rounded" />
          </div>
        </div>
        <div className="w-full sm:w-auto flex flex-nowrap items-center gap-2 shrink-0">
          <SkeletonBox className="h-[40px] sm:h-[42px] w-24 sm:w-28 rounded-xl shrink-0" />
          <SkeletonBox className="h-[40px] sm:h-[42px] flex-1 sm:flex-none sm:w-48 rounded-xl" />
        </div>
      </div>
    </div>

    {/* 12-col Excel Workspace */}
    <DetailSkeleton variant="excelWorkspace" canManageFormats={canManageFormats} />
  </div>
);

interface ClassSubjectPageSkeletonProps {
  isAdmin?: boolean;
  canManageMasterData?: boolean;
  canCreateClass?: boolean;
  canViewTeacherClasses?: boolean;
}

/** Full-page skeleton matching ClassSubjectManager (Kelas & Mapel) 4/8 split card layout (role-aware) */
export const ClassSubjectPageSkeleton: React.FC<ClassSubjectPageSkeletonProps> = ({
  isAdmin = false,
  canManageMasterData = false,
  canCreateClass = true,
  canViewTeacherClasses = false,
}) => (
  <div role="status" aria-busy="true" aria-label="Memuat kelas dan mata pelajaran" className="space-y-6">
    {/* Header Card */}
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="space-y-2 flex-1 min-w-0">
          <SkeletonBox className="h-6 w-60 max-w-full rounded-lg" />
          <SkeletonBox className="h-3.5 w-96 max-w-full rounded" />
        </div>
        {(canManageMasterData || canCreateClass) && (
          <div className="w-full xl:w-auto flex flex-wrap items-center gap-2 shrink-0">
            {canManageMasterData && (
              <SkeletonBox className="flex-auto xl:flex-none h-10 w-44 rounded-xl" />
            )}
            {canCreateClass && (
              <SkeletonBox className="flex-auto xl:flex-none h-10 w-36 rounded-xl" />
            )}
          </div>
        )}
      </div>
    </div>

    {/* 4 / 8 Split Card Directory */}
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Class Directory Card */}
      <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <SkeletonBox className="h-3.5 w-28 rounded" />
          {isAdmin && canViewTeacherClasses && <SkeletonBox className="h-3 w-16 rounded" />}
        </div>
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className="p-3 rounded-xl border border-slate-100 dark:border-slate-800 space-y-1.5"
            >
              <SkeletonBox className="h-4 w-36 rounded" />
              <SkeletonBox className="h-3 w-44 max-w-full rounded" />
            </div>
          ))}
        </div>
      </div>

      {/* Right: Subjects & Students Tabbed Card */}
      <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1.5">
            <SkeletonBox className="h-5 w-44 rounded-md" />
            <SkeletonBox className="h-3 w-56 max-w-full rounded" />
          </div>
          <SkeletonBox className="h-10 w-64 max-w-full rounded-xl" />
        </div>
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <SkeletonBox className="h-3.5 w-48 rounded" />
            <SkeletonBox className="h-10 w-32 rounded-xl" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <SkeletonBox className="h-4 w-36 rounded" />
                    <SkeletonBox className="h-3 w-28 rounded" />
                    <SkeletonBox className="h-3 w-20 rounded" />
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <SkeletonBox className="w-8 h-8 rounded-lg" />
                    <SkeletonBox className="w-8 h-8 rounded-lg" />
                  </div>
                </div>
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                  <SkeletonBox className="h-3 w-28 rounded" />
                  <SkeletonBox className="h-5 w-5 rounded" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  </div>
);

/** Full-page skeleton matching AdminTeacherClassesPanel (Data Kelas Guru) */
export const TeacherClassesPageSkeleton: React.FC = () => (
  <div role="status" aria-busy="true" aria-label="Memuat data kelas guru" className="space-y-5">
    {/* Unified Header Card with embedded 3-col KPIs & Search/Filter */}
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <SkeletonBox className="w-10 h-10 rounded-xl shrink-0" />
          <div className="space-y-1.5 flex-1 min-w-0">
            <SkeletonBox className="h-5 w-56 max-w-full rounded-md" />
            <SkeletonBox className="h-3 w-80 max-w-full rounded" />
          </div>
        </div>
        <SkeletonBox className="h-9 w-full sm:w-28 rounded-xl shrink-0" />
      </div>

      {/* 3-col KPIs inside the Header Card */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
        {Array.from({ length: 3 }).map((_, idx) => (
          <div
            key={idx}
            className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 space-y-1.5"
          >
            <SkeletonBox className="h-2.5 w-20 rounded" />
            <SkeletonBox className="h-6 w-12 rounded-md" />
          </div>
        ))}
      </div>

      {/* Search + Period dropdown */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
        <SkeletonBox className="h-9 flex-1 rounded-xl" />
        <SkeletonBox className="h-9 w-full sm:w-[256px] rounded-xl shrink-0" />
      </div>
    </div>

    {/* Directory Card with class blocks + 3-col subject cards */}
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
      {Array.from({ length: 3 }).map((_, idx) => (
        <div key={idx} className="p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1.5 flex-1 min-w-0">
              <SkeletonBox className="h-4 w-48 rounded" />
              <SkeletonBox className="h-3 w-64 max-w-full rounded" />
            </div>
            <SkeletonBox className="h-8 w-24 rounded-lg shrink-0" />
          </div>
          <CardSkeleton variant="subjectCards" count={3} />
        </div>
      ))}
    </div>
  </div>
);

interface MasterDataPageSkeletonProps {
  tabCount?: number;
}

/** Full-page skeleton matching AdminMasterDataPanel (Data Induk Sekolah, permission-aware tab count) */
export const MasterDataPageSkeleton: React.FC<MasterDataPageSkeletonProps> = ({ tabCount = 4 }) => {
  const safeCount = Math.max(1, Math.min(4, tabCount));
  const kpiGridClass =
    safeCount === 1
      ? 'grid-cols-1 max-w-xs'
      : safeCount === 2
        ? 'grid-cols-2'
        : safeCount === 3
          ? 'grid-cols-2 lg:grid-cols-3'
          : 'grid-cols-2 lg:grid-cols-4';
  const tabTrackWidthClass =
    safeCount === 1
      ? 'w-44'
      : safeCount === 2
        ? 'w-full sm:w-72'
        : safeCount === 3
          ? 'w-full sm:w-96'
          : 'w-full max-w-full sm:w-[510px]';

  return (
    <div role="status" aria-busy="true" aria-label="Memuat data induk sekolah" className="space-y-6">
      {/* Top Title Card (no action buttons on right) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-2">
        <SkeletonBox className="h-6 w-56 max-w-full rounded-lg" />
        <SkeletonBox className="h-3.5 w-96 max-w-full rounded" />
      </div>

      {/* Role-aware Compact Summary KPI Cards */}
      <div className={`grid gap-3 ${kpiGridClass}`}>
        {Array.from({ length: safeCount }).map((_, idx) => (
          <KpiCardSkeleton key={idx} compact />
        ))}
      </div>

      {/* Main Tabbed Table Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div
            className={`flex items-center gap-1 p-1 rounded-[13px] border border-slate-200/90 dark:border-slate-700/80 bg-slate-100/95 dark:bg-slate-800/85 ${tabTrackWidthClass}`}
          >
            {Array.from({ length: safeCount }).map((_, idx) => (
              <SkeletonBox key={idx} className="h-[34px] flex-1 rounded-[8px]" />
            ))}
          </div>
          <SkeletonBox className="h-[44px] w-36 rounded-xl" />
        </div>
        <div className="p-4">
          <TableSkeleton rows={6} columns={5} />
        </div>
      </div>
    </div>
  );
};

/** Full-page skeleton matching ActivityHistoryPanel (Riwayat) */
export const HistoryPageSkeleton: React.FC = () => (
  <div role="status" aria-busy="true" aria-label="Memuat riwayat aktivitas" className="space-y-4">
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <SkeletonBox className="w-10 h-10 rounded-xl shrink-0" />
          <div className="space-y-1.5 flex-1 min-w-0">
            <SkeletonBox className="h-5 w-52 max-w-full rounded-md" />
            <SkeletonBox className="h-3 w-72 max-w-full rounded" />
          </div>
        </div>
        <SkeletonBox className="h-9 w-full sm:w-28 rounded-xl shrink-0" />
      </div>
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <SkeletonBox className="h-[44px] w-full md:w-72 rounded-[13px]" />
        <div className="flex flex-wrap items-center gap-2">
          <SkeletonBox className="h-[44px] w-full sm:w-[196px] rounded-xl" />
          <SkeletonBox className="h-[44px] flex-1 min-w-[200px] sm:w-64 rounded-xl" />
        </div>
      </div>
    </div>
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
      <ListSkeleton variant="activityChanges" rows={5} />
    </div>
  </div>
);

/** Full-page skeleton matching AdminAccountsPanel (Kelola Akun) */
export const AccountsPageSkeleton: React.FC = () => (
  <div role="status" aria-busy="true" aria-label="Memuat daftar akun" className="space-y-6">
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div className="space-y-2 flex-1 min-w-0">
        <SkeletonBox className="h-6 w-72 max-w-full rounded-lg" />
        <SkeletonBox className="h-3.5 w-80 max-w-full rounded" />
      </div>
      <SkeletonBox className="h-10 w-full sm:w-40 rounded-xl shrink-0" />
    </div>
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
      <ListSkeleton variant="accounts" rows={5} />
    </div>
  </div>
);

/** Full-page skeleton matching AdminFirestoreMonitorPanel (Monitor & Efisiensi) */
export const DbMonitorPageSkeleton: React.FC = () => (
  <div role="status" aria-busy="true" aria-label="Memuat monitor database" className="space-y-6">
    {/* Unified Header Card with badge, view switch, 2 action buttons & metadata strip */}
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <SkeletonBox className="w-10 h-10 rounded-xl shrink-0 mt-0.5" />
          <div className="space-y-2 flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <SkeletonBox className="h-6 w-64 max-w-full rounded-lg" />
              <SkeletonBox className="h-5 w-24 rounded-md" />
            </div>
            <SkeletonBox className="h-3 w-80 max-w-full rounded" />
          </div>
        </div>
        <div className="w-full lg:w-auto flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 shrink-0">
          <SkeletonBox className="h-[44px] w-full sm:w-64 rounded-[13px]" />
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <SkeletonBox className="flex-1 sm:flex-none h-[44px] sm:w-28 rounded-xl" />
            <SkeletonBox className="flex-1 sm:flex-none h-[44px] sm:w-20 rounded-xl" />
          </div>
        </div>
      </div>

      {/* Metadata Strip */}
      <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <SkeletonBox className="h-3 w-48 rounded" />
          <SkeletonBox className="h-3 w-40 rounded" />
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <SkeletonBox className="h-3 w-28 rounded" />
          <SkeletonBox className="h-3 w-36 rounded" />
        </div>
      </div>
    </div>

    {/* Section Heading Row + 4 Storage/DB KPI Cards */}
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <SkeletonBox className="h-4 w-72 max-w-full rounded" />
        <SkeletonBox className="h-3 w-64 max-w-full rounded" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <KpiCardSkeleton />
        <KpiCardSkeleton />
        <KpiCardSkeleton />
        <KpiCardSkeleton />
      </div>
    </div>

    {/* 2-column Breakdown Cards */}
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {Array.from({ length: 2 }).map((_, idx) => (
        <div
          key={idx}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
        >
          <SkeletonBox className="h-4 w-44 rounded" />
          <SkeletonBox className="h-32 w-full rounded-xl" />
        </div>
      ))}
    </div>
  </div>
);

interface CardSkeletonProps {
  variant?: 'subjectCards' | 'exportHistory' | 'favorites' | 'kpiGrid';
  count?: number;
  className?: string;
}

export const CardSkeleton: React.FC<CardSkeletonProps> = ({
  variant = 'subjectCards',
  count = 3,
  className = '',
}) => {
  if (variant === 'kpiGrid') {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label="Memuat statistik"
        className={`grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 ${className}`}
      >
        {Array.from({ length: count }).map((_, idx) => (
          <KpiCardSkeleton key={idx} />
        ))}
      </div>
    );
  }

  if (variant === 'subjectCards') {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label="Memuat daftar mata pelajaran"
        className={`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 ${className}`}
      >
        {Array.from({ length: count }).map((_, idx) => (
          <div
            key={idx}
            className="p-2.5 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="space-y-1.5 flex-1 min-w-0">
                <SkeletonBox className="h-3.5 w-3/4 rounded" />
                <SkeletonBox className="h-2.5 w-1/2 rounded" />
              </div>
              <SkeletonBox className="h-7 w-12 rounded-lg shrink-0" />
            </div>
            <div className="pt-1.5 border-t border-slate-200/70 dark:border-slate-800/80 flex items-center justify-between gap-2">
              <SkeletonBox className="h-3 w-28 rounded" />
              <SkeletonBox className="h-5 w-5 rounded-md" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'exportHistory') {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label="Memuat riwayat ekspor"
        className={`space-y-3 ${className}`}
      >
        {Array.from({ length: count }).map((_, idx) => (
          <div
            key={idx}
            className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2.5"
          >
            <div className="flex items-start justify-between gap-2.5">
              <div className="space-y-1.5 flex-1">
                <SkeletonBox className="h-4 w-3/4 rounded" />
                <SkeletonBox className="h-3 w-1/2 rounded" />
              </div>
              <SkeletonBox className="w-7 h-7 rounded-lg shrink-0" />
            </div>
            <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex items-center gap-2">
              <SkeletonBox className="h-5 w-28 rounded-md" />
              <SkeletonBox className="h-5 w-24 rounded-md" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Memuat daftar favorit"
      className={`space-y-2.5 ${className}`}
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between gap-3"
        >
          <div className="space-y-1.5 flex-1 min-w-0">
            <SkeletonBox className="h-4 w-48 max-w-full rounded" />
            <SkeletonBox className="h-3 w-32 rounded" />
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <SkeletonBox className="h-8 w-16 rounded-lg" />
            <SkeletonBox className="h-8 w-8 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
};

interface ListSkeletonProps {
  variant?:
    | 'activityChanges'
    | 'loginHistory'
    | 'accounts'
    | 'attendanceChecklist'
    | 'mergeCandidates';
  rows?: number;
  className?: string;
}

export const ListSkeleton: React.FC<ListSkeletonProps> = ({
  variant = 'activityChanges',
  rows = 5,
  className = '',
}) => {
  if (variant === 'loginHistory') {
    return (
      <div role="status" aria-busy="true" aria-label="Memuat riwayat login" className={className}>
        {/* Mobile Login Cards */}
        <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
          {Array.from({ length: rows }).map((_, idx) => (
            <div key={idx} className="p-3.5 sm:p-4 space-y-3">
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-center gap-2.5 flex-1 min-w-0">
                  <SkeletonBox className="w-9 h-9 rounded-xl shrink-0" />
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <SkeletonBox className="h-3.5 w-36 max-w-full rounded" />
                    <SkeletonBox className="h-3 w-44 max-w-full rounded" />
                  </div>
                </div>
                <SkeletonBox className="h-5 w-16 rounded-md shrink-0" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <SkeletonBox className="h-11 w-full rounded-xl" />
                <SkeletonBox className="h-11 w-full rounded-xl" />
              </div>
              <div className="flex items-center justify-between">
                <SkeletonBox className="h-3 w-32 rounded" />
                <SkeletonBox className="h-4 w-16 rounded-md" />
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Login Table */}
        <div className="hidden md:block">
          <div className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 px-4 py-3 grid grid-cols-12 gap-4">
            <SkeletonBox className="h-3.5 w-24 rounded col-span-2" />
            <SkeletonBox className="h-3.5 w-32 rounded col-span-4" />
            <SkeletonBox className="h-3.5 w-16 rounded col-span-2" />
            <SkeletonBox className="h-3.5 w-28 rounded col-span-4" />
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {Array.from({ length: rows }).map((_, idx) => (
              <div key={idx} className="px-4 py-3 grid grid-cols-12 gap-4 items-center">
                <SkeletonBox className="h-3.5 w-28 rounded col-span-2" />
                <div className="col-span-4 space-y-1.5">
                  <SkeletonBox className="h-3.5 w-36 rounded" />
                  <SkeletonBox className="h-3 w-44 rounded" />
                </div>
                <SkeletonBox className="h-5 w-20 rounded-md col-span-2" />
                <div className="col-span-4 flex items-center gap-1.5">
                  <SkeletonBox className="h-6 w-24 rounded-lg" />
                  <SkeletonBox className="h-6 w-24 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'accounts') {
    return (
      <div role="status" aria-busy="true" aria-label="Memuat daftar akun" className={className}>
        {/* Mobile Account Cards — matches exact 4-section AdminAccountsPanel mobile layout */}
        <div className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800">
          {Array.from({ length: rows }).map((_, idx) => (
            <div key={idx} className="p-4 space-y-3 bg-white dark:bg-slate-900">
              {/* Row 1: Name + NIP on left, Edit + Delete square buttons on right */}
              <div className="flex items-start justify-between gap-2.5">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <SkeletonBox className="h-4 w-40 max-w-full rounded" />
                  <SkeletonBox className="h-3 w-32 max-w-full rounded" />
                </div>
                <div className="inline-flex items-center gap-1 shrink-0">
                  <SkeletonBox className="h-9 w-9 rounded-xl" />
                  <SkeletonBox className="h-9 w-9 rounded-xl" />
                </div>
              </div>

              {/* Row 2: Full-width Email Google pill box */}
              <SkeletonBox className="h-9 w-full rounded-xl" />

              {/* Row 3: Role & Status badges */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SkeletonBox className="h-7 w-28 rounded-lg" />
                <SkeletonBox className="h-7 w-16 rounded-lg" />
              </div>

              {/* Row 4: Divider + Akses Fitur label + 1-line summary */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800/90 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <SkeletonBox className="h-3 w-24 rounded" />
                  <SkeletonBox className="h-3 w-16 rounded" />
                </div>
                <SkeletonBox className="h-8 w-full rounded-lg" />
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Accounts Table — matches exact 6-column AdminAccountsPanel desktop layout */}
        <div className="hidden lg:block">
          <div className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 px-4 py-3 grid grid-cols-12 gap-4">
            <SkeletonBox className="h-3.5 w-24 rounded col-span-2" />
            <SkeletonBox className="h-3.5 w-28 rounded col-span-3" />
            <SkeletonBox className="h-3.5 w-16 rounded col-span-2" />
            <SkeletonBox className="h-3.5 w-24 rounded col-span-2" />
            <SkeletonBox className="h-3.5 w-14 rounded col-span-1" />
            <SkeletonBox className="h-3.5 w-12 rounded col-span-2 ml-auto" />
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {Array.from({ length: rows }).map((_, idx) => (
              <div key={idx} className="px-4 py-3.5 grid grid-cols-12 gap-4 items-center">
                <div className="col-span-2 space-y-1.5 min-w-0">
                  <SkeletonBox className="h-3.5 w-28 max-w-full rounded" />
                  <SkeletonBox className="h-3 w-20 rounded" />
                </div>
                <SkeletonBox className="h-3.5 w-44 max-w-full rounded col-span-3" />
                <SkeletonBox className="h-6 w-24 rounded-lg col-span-2" />
                <SkeletonBox className="h-4 w-32 max-w-full rounded col-span-2" />
                <SkeletonBox className="h-6 w-16 rounded-lg col-span-1" />
                <div className="col-span-2 flex justify-end gap-1.5">
                  <SkeletonBox className="h-8 w-8 rounded-lg" />
                  <SkeletonBox className="h-8 w-8 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'attendanceChecklist') {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label="Memuat daftar siswa kehadiran"
        className={`space-y-2 ${className}`}
      >
        {Array.from({ length: rows }).map((_, idx) => (
          <div
            key={idx}
            className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
          >
            <div className="space-y-1.5 min-w-0 flex-1">
              <SkeletonBox className="h-4 w-44 max-w-full rounded" />
              <SkeletonBox className="h-3 w-24 rounded" />
            </div>
            <div className="grid grid-cols-5 gap-1.5 shrink-0 w-full sm:w-56">
              {Array.from({ length: 5 }).map((_, bIdx) => (
                <SkeletonBox key={bIdx} className="h-9 w-full rounded-lg" />
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'mergeCandidates') {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label="Memeriksa kandidat penggabungan kelas"
        className={`space-y-3 ${className}`}
      >
        <SkeletonBox className="h-10 w-full rounded-xl" />
        {Array.from({ length: Math.min(rows, 3) }).map((_, idx) => (
          <div
            key={idx}
            className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <SkeletonBox className="h-4 w-44 rounded" />
              <SkeletonBox className="h-5 w-20 rounded-md" />
            </div>
            <SkeletonBox className="h-3 w-3/4 rounded" />
          </div>
        ))}
      </div>
    );
  }

  // Default: activityChanges
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Memuat riwayat perubahan data"
      className={`divide-y divide-slate-100 dark:divide-slate-800 ${className}`}
    >
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="space-y-2 flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <SkeletonBox className="h-5 w-14 rounded-md" />
              <SkeletonBox className="h-5 w-24 rounded-md" />
              <SkeletonBox className="h-4 w-40 max-w-full rounded" />
            </div>
            <SkeletonBox className="h-3.5 w-5/6 max-w-lg rounded" />
            <div className="flex items-center gap-3">
              <SkeletonBox className="h-3 w-28 rounded" />
              <SkeletonBox className="h-3 w-40 rounded" />
            </div>
          </div>
          <SkeletonBox className="h-9 w-20 rounded-xl shrink-0" />
        </div>
      ))}
    </div>
  );
};

interface TeacherLockChecklistSkeletonProps {
  count?: number;
  compact?: boolean;
  className?: string;
}

/** Exact structural skeleton for GradingLockOverridePanel Step 1 (search input + 2-col checkbox teacher cards) */
export const TeacherLockChecklistSkeleton: React.FC<TeacherLockChecklistSkeletonProps> = ({
  count = 4,
  compact = false,
  className = '',
}) => (
  <div
    role="status"
    aria-busy="true"
    aria-label="Memuat daftar guru terdaftar"
    className={`${compact ? 'space-y-3' : 'p-4 sm:p-5 space-y-3'} ${className}`}
  >
    {/* Search bar matching min-h-[40px] rounded-xl */}
    <SkeletonBox className="h-10 w-full rounded-xl" />

    {/* 2-column responsive checkbox teacher cards */}
    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40"
        >
          <SkeletonBox className="mt-0.5 h-4 w-4 rounded shrink-0" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <SkeletonBox className="h-4 w-40 max-w-full rounded" />
            <SkeletonBox className="h-3 w-48 max-w-full rounded" />
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <SkeletonBox className="h-5 w-32 rounded-md" />
              {idx % 2 === 0 && <SkeletonBox className="h-5 w-28 rounded-md" />}
            </div>
          </div>
        </div>
      ))}
    </div>
  </div>
);

interface ActiveLockGrantsSkeletonProps {
  rows?: number;
  className?: string;
}

/** Exact structural skeleton for GradingLockOverridePanel Tab 2 (active unlock grant rows + Cabut Akses button) */
export const ActiveLockGrantsSkeleton: React.FC<ActiveLockGrantsSkeletonProps> = ({
  rows = 3,
  className = '',
}) => (
  <div
    role="status"
    aria-busy="true"
    aria-label="Memuat daftar izin buka kunci aktif"
    className={`divide-y divide-slate-100 dark:divide-slate-800 ${className}`}
  >
    {Array.from({ length: rows }).map((_, idx) => (
      <div
        key={idx}
        className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <SkeletonBox className="h-4 w-36 rounded" />
            <SkeletonBox className="h-3 w-40 max-w-full rounded" />
            <SkeletonBox className="h-5 w-24 rounded-md" />
          </div>
          <SkeletonBox className="h-3.5 w-80 max-w-full rounded" />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <SkeletonBox className="h-3 w-36 rounded" />
            <SkeletonBox className="h-3 w-24 rounded" />
            <SkeletonBox className="h-3 w-32 rounded" />
          </div>
        </div>
        <SkeletonBox className="h-[38px] w-full sm:w-28 rounded-xl shrink-0" />
      </div>
    ))}
  </div>
);

interface DetailSkeletonProps {
  variant?: 'shareConfig' | 'documentCanvas' | 'media' | 'excelWorkspace';
  canManageFormats?: boolean;
  className?: string;
}

export const DetailSkeleton: React.FC<DetailSkeletonProps> = ({
  variant = 'media',
  canManageFormats = true,
  className = '',
}) => {
  if (variant === 'shareConfig') {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label="Memuat konfigurasi tautan berbagi"
        className={`space-y-4 ${className}`}
      >
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="space-y-1.5 flex-1">
            <SkeletonBox className="h-4 w-40 rounded" />
            <SkeletonBox className="h-3 w-56 max-w-full rounded" />
          </div>
          <SkeletonBox className="h-6 w-11 rounded-full shrink-0" />
        </div>
        <div className="space-y-2">
          <SkeletonBox className="h-3.5 w-36 rounded" />
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start gap-3"
            >
              <SkeletonBox className="w-4 h-4 rounded mt-0.5 shrink-0" />
              <div className="space-y-1.5 flex-1">
                <SkeletonBox className="h-3.5 w-44 rounded" />
                <SkeletonBox className="h-3 w-full max-w-xs rounded" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (variant === 'documentCanvas') {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label="Menyiapkan pratinjau dokumen"
        className={`p-4 sm:p-6 ${className}`}
      >
        <div className="max-w-3xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-10 space-y-4">
          <div className="pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <SkeletonBox className="h-3.5 w-32 rounded" />
            <InlineLoadingIndicator label="Menyiapkan pratinjau..." />
          </div>
          <SkeletonBox className="h-6 w-2/3 rounded-lg" />
          <div className="space-y-2.5 pt-2">
            <SkeletonBox className="h-3.5 w-full rounded" />
            <SkeletonBox className="h-3.5 w-11/12 rounded" />
            <SkeletonBox className="h-3.5 w-4/5 rounded" />
          </div>
          <SkeletonBox className="h-44 w-full rounded-xl" />
          <div className="space-y-2.5">
            <SkeletonBox className="h-3.5 w-full rounded" />
            <SkeletonBox className="h-3.5 w-5/6 rounded" />
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'excelWorkspace') {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label="Memuat format Excel sekolah"
        className={`grid grid-cols-1 lg:grid-cols-12 gap-6 items-start ${className}`}
      >
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
          <SkeletonBox className="h-5 w-52 max-w-full rounded" />
          {canManageFormats ? (
            <>
              {/* Admin / Format Manager: Mode tabs + Sheet/Cell pickers + Mapping rows */}
              <div className="space-y-1.5">
                <SkeletonBox className="h-3 w-32 rounded" />
                <SkeletonBox className="h-10 w-full rounded-xl" />
              </div>
              <div className="space-y-3">
                <SkeletonBox className="h-10 w-full rounded-xl" />
                <SkeletonBox className="h-10 w-full rounded-xl" />
                <SkeletonBox className="h-24 w-full rounded-xl" />
              </div>
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <SkeletonBox className="h-3 w-36 rounded" />
                <SkeletonBox className="h-10 w-full rounded-xl" />
                <SkeletonBox className="h-10 w-full rounded-xl" />
              </div>
            </>
          ) : (
            <>
              {/* Guru Pengampu: Compact School Format selector + Preset summary */}
              <div className="space-y-1.5">
                <SkeletonBox className="h-3 w-36 rounded" />
                <SkeletonBox className="h-10 w-full rounded-xl" />
              </div>
              <div className="space-y-1.5">
                <SkeletonBox className="h-3 w-40 rounded" />
                <SkeletonBox className="h-10 w-full rounded-xl" />
              </div>
              <SkeletonBox className="h-20 w-full rounded-xl" />
            </>
          )}
          <SkeletonBox className="h-11 w-full rounded-xl" />
        </div>
        <div className="lg:col-span-7">
          <TableSkeleton variant="spreadsheet" rows={7} />
        </div>
      </div>
    );
  }

  // Default: media (documentation photo / attachment box)
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Memuat lampiran dokumentasi"
      className={`space-y-3 ${className}`}
    >
      <SkeletonBox className="h-44 w-full rounded-xl" />
      <div className="flex items-center justify-between gap-2">
        <SkeletonBox className="h-3.5 w-40 rounded" />
        <SkeletonBox className="h-8 w-24 rounded-lg" />
      </div>
    </div>
  );
};

interface SharedStudentPageSkeletonProps {
  activeTab?: 'susulan' | 'combined' | 'reportCard';
}

/** Exact 1-to-1 structural skeleton for SharedStudentView (matches max-w-7xl, Identity card + Search, standalone Tab bar, and active tab layout) */
export const SharedStudentPageSkeleton: React.FC<SharedStudentPageSkeletonProps> = ({
  activeTab = 'susulan',
}) => (
  <div
    role="status"
    aria-live="polite"
    aria-busy="true"
    aria-label="Memuat Laporan Akademik Siswa"
    className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
  >
    {/* Fixed Top Bar matching SharedStudentView (max-w-7xl, h-16) */}
    <header className="fixed top-0 inset-x-0 z-40 pt-[env(safe-area-inset-top,0px)] bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <SkeletonBox className="w-9 h-9 rounded-xl shrink-0" />
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2">
              <SkeletonBox className="h-4 w-28 sm:w-32 rounded" />
              <SkeletonBox className="hidden sm:block h-4 w-36 rounded-md" />
            </div>
            <SkeletonBox className="h-3 w-36 sm:w-44 rounded" />
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <SkeletonBox className="h-[38px] w-[38px] sm:w-32 rounded-xl" />
          <SkeletonBox className="h-[38px] w-[38px] rounded-xl" />
        </div>
      </div>
    </header>
    <div
      aria-hidden="true"
      className="h-[calc(4rem+env(safe-area-inset-top,0px)+1px)] shrink-0"
    />

    <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-[max(1rem,env(safe-area-inset-bottom,0px))] sm:pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] space-y-5">
      {/* Subject Identity Header Card (Left identity + badges, Right search input) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-2 flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <SkeletonBox className="h-6 w-48 max-w-full rounded-lg" />
            <SkeletonBox className="h-5 w-28 rounded-lg" />
            <SkeletonBox className="h-5 w-16 rounded-lg" />
          </div>
          <SkeletonBox className="h-3.5 w-64 max-w-full rounded" />
        </div>
        <SkeletonBox className="h-10 w-full md:w-72 rounded-xl shrink-0" />
      </div>

      {/* Standalone Navigation Tab Bar matching unified AdaptiveTabGroup */}
      <div className="bg-slate-100/95 dark:bg-slate-800/85 border border-slate-200/90 dark:border-slate-700/80 rounded-[13px] p-1 flex items-center gap-1 w-full sm:w-[400px]">
        <SkeletonBox className="h-[34px] flex-1 rounded-[8px]" />
        <SkeletonBox className="h-[34px] flex-1 rounded-[8px]" />
        <SkeletonBox className="h-[34px] flex-1 rounded-[8px]" />
      </div>

      {/* Active Tab Content Skeleton */}
      {activeTab === 'combined' ? (
        <div className="space-y-5">
          {/* Embedded Student Navigation Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 flex items-center justify-between gap-3">
            <SkeletonBox className="xl:hidden h-10 flex-1 max-w-xs rounded-xl" />
            <div className="hidden xl:block">
              <SkeletonBox className="h-4 w-40 rounded" />
            </div>
            <div className="flex items-center gap-1.5 shrink-0 ml-auto">
              <SkeletonBox className="h-4 w-12 rounded" />
              <SkeletonBox className="h-9 w-9 rounded-xl" />
              <SkeletonBox className="h-9 w-9 rounded-xl" />
            </div>
          </div>
          <EvaluationBodySkeleton />
        </div>
      ) : activeTab === 'reportCard' ? (
        <ReportCardBodySkeleton embedded hasSubjectContext />
      ) : (
        /* Default: Asesmen Susulan Card (Header + 4/8 split student list & detail cards) */
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <SkeletonBox className="h-5 w-44 rounded-md" />
              <SkeletonBox className="h-5 w-28 rounded-lg" />
            </div>
            <SkeletonBox className="h-3.5 w-96 max-w-full rounded" />
          </div>

          <div className="p-4 sm:p-5">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Mobile Student Picker */}
              <div className="lg:hidden space-y-2">
                <div className="flex items-center justify-between">
                  <SkeletonBox className="h-3.5 w-28 rounded" />
                  <SkeletonBox className="h-3 w-12 rounded" />
                </div>
                <div className="flex items-center gap-1.5">
                  <SkeletonBox className="h-11 w-11 aspect-square rounded-xl shrink-0" />
                  <SkeletonBox className="h-11 flex-1 rounded-xl" />
                  <SkeletonBox className="h-11 w-11 aspect-square rounded-xl shrink-0" />
                </div>
              </div>

              {/* Desktop Left Student List Sidebar */}
              <div className="hidden lg:block lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 flex items-center justify-between">
                  <SkeletonBox className="h-3.5 w-32 rounded" />
                  <SkeletonBox className="h-3 w-12 rounded" />
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {Array.from({ length: 5 }).map((_, idx) => (
                    <div key={idx} className="px-3.5 py-3 flex items-center justify-between gap-2">
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <SkeletonBox className="h-3.5 w-36 max-w-full rounded" />
                        <SkeletonBox className="h-3 w-28 rounded" />
                      </div>
                      <SkeletonBox className="h-4 w-4 rounded shrink-0" />
                    </div>
                  ))}
                </div>
              </div>

              {/* Right Focused Student Assessments Card */}
              <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between gap-2">
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <SkeletonBox className="h-4 w-44 max-w-full rounded" />
                    <SkeletonBox className="h-3 w-36 rounded" />
                  </div>
                  <div className="hidden lg:flex items-center gap-1.5 shrink-0">
                    <SkeletonBox className="h-3.5 w-10 rounded" />
                    <SkeletonBox className="h-8 w-8 rounded-lg" />
                    <SkeletonBox className="h-8 w-8 rounded-lg" />
                  </div>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {Array.from({ length: 3 }).map((_, idx) => (
                    <div key={idx} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-2 flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <SkeletonBox className="h-4 w-44 max-w-full rounded" />
                          <SkeletonBox className="h-5 w-16 rounded-md" />
                        </div>
                        <SkeletonBox className="h-3 w-56 max-w-full rounded" />
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <SkeletonBox className="h-8 w-20 rounded-lg" />
                        <SkeletonBox className="h-8 w-24 rounded-lg" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  </div>
);

/* ==================== HEADER & ACCOUNT CONTROLS SKELETONS ==================== */

/** Exact 1-to-1 mobile header left skeleton: hamburger (38x38) + app icon (36x36) + 2-line brand & breadcrumb */
export const HeaderMobileBrandSkeleton: React.FC = () => (
  <div
    data-app-mobile-only="true"
    role="status"
    aria-busy="true"
    aria-label="Memuat navigasi header"
    className="lg:hidden flex items-center gap-1.5 sm:gap-2.5 min-w-0"
  >
    <SkeletonBox className="-ml-1 sm:ml-0 w-[38px] h-[38px] aspect-square rounded-xl shrink-0" />
    <div className="inline-flex items-center gap-2.5 min-w-0">
      <SkeletonBox className="w-9 h-9 aspect-square rounded-xl shrink-0" />
      <div className="flex flex-col justify-center min-w-0 gap-1.5">
        <SkeletonBox className="h-[14px] w-[104px] max-w-full rounded" />
        <SkeletonBox className="h-[11px] w-[68px] max-w-full rounded" />
      </div>
    </div>
  </div>
);

/** Exact 1-to-1 desktop header left skeleton matching Kelas / Mapel contextual switchers or active title */
export const HeaderDesktopContextSkeleton: React.FC<{ canUseTeachingWorkspace?: boolean }> = ({
  canUseTeachingWorkspace = true,
}) =>
  canUseTeachingWorkspace ? (
    <div
      data-app-desktop-only="true"
      role="status"
      aria-busy="true"
      aria-label="Memuat pilihan kelas dan mata pelajaran"
      className="hidden lg:flex items-center gap-2"
    >
      <SkeletonBox className="h-[38px] w-[212px] rounded-xl shrink-0" />
      <span aria-hidden="true" className="text-slate-300 dark:text-slate-700 select-none">
        /
      </span>
      <SkeletonBox className="h-[38px] w-[204px] rounded-xl shrink-0" />
    </div>
  ) : (
    <div
      data-app-desktop-only="true"
      role="status"
      aria-busy="true"
      aria-label="Memuat judul halaman"
      className="hidden lg:flex items-center"
    >
      <SkeletonBox className="h-4 w-36 rounded" />
    </div>
  );

/** Exact 1-to-1 skeleton for 38x38 square header icon controls (Fullscreen & Notification Bell) */
export const HeaderIconButtonSkeleton: React.FC<{ label?: string }> = ({
  label = 'Memuat kontrol header',
}) => (
  <div
    role="status"
    aria-busy="true"
    aria-label={label}
    className="w-[38px] h-[38px] aspect-square rounded-xl overflow-hidden shrink-0"
  >
    <SkeletonBox className="w-full h-full rounded-xl" />
  </div>
);

/** Exact 1-to-1 skeleton for rightmost 38x38 circular profile avatar + outer bottom-right connectivity dot */
export const HeaderProfileAvatarSkeleton: React.FC = () => (
  <div
    role="status"
    aria-busy="true"
    aria-label="Memuat profil akun"
    className="relative block w-[38px] h-[38px] aspect-square rounded-full shrink-0"
  >
    <SkeletonBox className="w-full h-full rounded-full" />
    <span
      aria-hidden="true"
      className="pointer-events-none absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full overflow-hidden ring-2 ring-white dark:ring-slate-900 bg-white dark:bg-slate-900"
    >
      <SkeletonBox className="w-full h-full rounded-full" />
    </span>
  </div>
);

/** Exact 1-to-1 skeleton for notification list items inside HeaderAccountControls popover */
export const NotificationListSkeleton: React.FC<{ rows?: number; className?: string }> = ({
  rows = 3,
  className = '',
}) => {
  const titleWidths = ['w-44', 'w-36', 'w-48', 'w-40'];
  const messageWidths = ['w-4/5', 'w-3/5', 'w-11/12', 'w-2/3'];
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Memuat daftar notifikasi"
      className={`divide-y divide-slate-100 dark:divide-slate-800/80 ${className}`}
    >
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="px-4 py-3 flex items-start gap-3">
          <SkeletonBox className="w-8 h-8 rounded-xl shrink-0" />
          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <SkeletonBox
                className={`h-3.5 ${titleWidths[idx % titleWidths.length]} max-w-[85%] rounded`}
              />
              {idx === 0 && <SkeletonBox className="w-2 h-2 mt-1 rounded-full shrink-0" />}
            </div>
            <div className="space-y-1.5">
              <SkeletonBox className="h-3 w-full rounded" />
              <SkeletonBox className={`h-3 ${messageWidths[idx % messageWidths.length]} rounded`} />
            </div>
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <SkeletonBox className="h-2.5 w-32 rounded" />
              {idx === 0 && <SkeletonBox className="h-2.5 w-14 rounded" />}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};

/** Exact 1-to-1 skeleton for identity header inside the profile popover while profile refreshes */
export const ProfilePopoverIdentitySkeleton: React.FC = () => (
  <div
    role="status"
    aria-busy="true"
    aria-label="Memuat informasi profil"
    className="px-4 py-3.5 flex items-center gap-3 bg-slate-50/70 dark:bg-slate-950/50 border-b border-slate-100 dark:border-slate-800/80"
  >
    <div className="relative w-10 h-10 rounded-full shrink-0">
      <SkeletonBox className="w-full h-full rounded-full" />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full overflow-hidden ring-2 ring-white dark:ring-slate-950 bg-white dark:bg-slate-950"
      >
        <SkeletonBox className="w-full h-full rounded-full" />
      </span>
    </div>
    <div className="min-w-0 flex-1 space-y-1.5">
      <SkeletonBox className="h-3.5 w-32 max-w-full rounded" />
      <SkeletonBox className="h-3 w-36 max-w-full rounded" />
      <SkeletonBox className="h-2.5 w-24 rounded" />
    </div>
  </div>
);

