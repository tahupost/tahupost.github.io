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

export const KpiCardSkeleton: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div
    aria-hidden="true"
    className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-2.5 ${className}`}
  >
    <SkeletonBox className="h-3 w-24 rounded" />
    <SkeletonBox className="h-7 sm:h-8 w-20 rounded-lg" />
    <SkeletonBox className="h-3 w-28 rounded" />
  </div>
);

export const DashboardOverviewSkeleton: React.FC = () => (
  <div role="status" aria-busy="true" aria-label="Memuat ringkasan akademik" className="space-y-6">
    {/* Hero Banner Skeleton */}
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0 flex-1">
          <SkeletonBox className="w-11 h-11 rounded-2xl shrink-0" />
          <div className="space-y-2 flex-1 max-w-md">
            <SkeletonBox className="h-3 w-36 rounded" />
            <SkeletonBox className="h-6 sm:h-7 w-64 max-w-full rounded-lg" />
            <SkeletonBox className="h-3 w-52 max-w-full rounded" />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <SkeletonBox className="h-10 w-40 rounded-xl" />
          <SkeletonBox className="h-10 w-44 rounded-xl" />
        </div>
      </div>
    </div>

    {/* 4-column KPI Row */}
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      <KpiCardSkeleton />
      <KpiCardSkeleton />
      <KpiCardSkeleton />
      <KpiCardSkeleton />
    </div>

    {/* 4-column Quick Module Cards */}
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {Array.from({ length: 4 }).map((_, idx) => (
        <div
          key={idx}
          className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-3"
        >
          <SkeletonBox className="w-7 h-7 rounded-lg" />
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

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        {showToolbar && (
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <SkeletonBox className="h-9 w-56 max-w-full rounded-xl" />
              <SkeletonBox className="h-9 w-28 rounded-xl hidden sm:block" />
            </div>
            <div className="flex items-center gap-2">
              <SkeletonBox className="h-9 w-28 rounded-xl" />
              <SkeletonBox className="h-9 w-32 rounded-xl" />
            </div>
          </div>
        )}

        {/* Mobile Card Rows */}
        <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
          {Array.from({ length: Math.min(rows, 5) }).map((_, idx) => (
            <div key={idx} className="p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="space-y-1.5 flex-1 min-w-0">
                  <SkeletonBox className="h-4 w-40 max-w-full rounded" />
                  <SkeletonBox className="h-3 w-24 rounded" />
                </div>
                <SkeletonBox className="h-6 w-14 rounded-lg shrink-0" />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <SkeletonBox className="h-8 w-full rounded-lg" />
                <SkeletonBox className="h-8 w-full rounded-lg" />
                <SkeletonBox className="h-8 w-full rounded-lg" />
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Table Rows */}
        <div className="hidden md:block overflow-hidden">
          <div className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 px-4 py-3 flex items-center gap-4">
            <SkeletonBox className="h-3.5 w-8 rounded shrink-0" />
            <SkeletonBox className="h-3.5 w-44 rounded shrink-0" />
            {Array.from({ length: Math.max(2, columns - 2) }).map((_, cIdx) => (
              <SkeletonBox key={cIdx} className="h-3.5 flex-1 rounded" />
            ))}
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {Array.from({ length: rows }).map((_, rIdx) => (
              <div key={rIdx} className="px-4 py-3 flex items-center gap-4">
                <SkeletonBox className="h-3.5 w-8 rounded shrink-0" />
                <div className="w-44 shrink-0 space-y-1.5">
                  <SkeletonBox className="h-3.5 w-36 rounded" />
                  {variant !== 'attendance' && <SkeletonBox className="h-2.5 w-20 rounded" />}
                </div>
                {Array.from({ length: Math.max(2, columns - 2) }).map((_, cIdx) => (
                  <SkeletonBox
                    key={cIdx}
                    className={`h-7 flex-1 ${variant === 'evaluation' ? 'rounded-md' : 'rounded-lg'}`}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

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
        {/* Mobile Account Cards */}
        <div className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800">
          {Array.from({ length: rows }).map((_, idx) => (
            <div key={idx} className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1.5 flex-1 min-w-0">
                  <SkeletonBox className="h-4 w-40 max-w-full rounded" />
                  <SkeletonBox className="h-3 w-48 max-w-full rounded" />
                </div>
                <SkeletonBox className="h-5 w-20 rounded-md shrink-0" />
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <SkeletonBox className="h-5 w-24 rounded-md" />
                <div className="flex items-center gap-1.5">
                  <SkeletonBox className="h-8 w-16 rounded-lg" />
                  <SkeletonBox className="h-8 w-8 rounded-lg" />
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Accounts Table */}
        <div className="hidden lg:block">
          <div className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 px-4 py-3 grid grid-cols-12 gap-4">
            <SkeletonBox className="h-3.5 w-32 rounded col-span-4" />
            <SkeletonBox className="h-3.5 w-20 rounded col-span-2" />
            <SkeletonBox className="h-3.5 w-28 rounded col-span-3" />
            <SkeletonBox className="h-3.5 w-16 rounded col-span-1" />
            <SkeletonBox className="h-3.5 w-16 rounded col-span-2 ml-auto" />
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {Array.from({ length: rows }).map((_, idx) => (
              <div key={idx} className="px-4 py-3.5 grid grid-cols-12 gap-4 items-center">
                <div className="col-span-4 space-y-1.5">
                  <SkeletonBox className="h-3.5 w-40 rounded" />
                  <SkeletonBox className="h-3 w-48 rounded" />
                </div>
                <SkeletonBox className="h-5 w-24 rounded-md col-span-2" />
                <SkeletonBox className="h-4 w-36 rounded col-span-3" />
                <SkeletonBox className="h-5 w-14 rounded-md col-span-1" />
                <div className="col-span-2 flex justify-end gap-1.5">
                  <SkeletonBox className="h-8 w-14 rounded-lg" />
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

interface DetailSkeletonProps {
  variant?: 'shareConfig' | 'documentCanvas' | 'media' | 'excelWorkspace';
  className?: string;
}

export const DetailSkeleton: React.FC<DetailSkeletonProps> = ({
  variant = 'media',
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
          <SkeletonBox className="h-5 w-48 rounded" />
          <div className="space-y-3">
            <SkeletonBox className="h-10 w-full rounded-xl" />
            <SkeletonBox className="h-10 w-full rounded-xl" />
            <SkeletonBox className="h-24 w-full rounded-xl" />
          </div>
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

export const SharedStudentPageSkeleton: React.FC = () => (
  <div
    role="status"
    aria-live="polite"
    aria-busy="true"
    aria-label="Memuat Laporan Akademik Siswa"
    className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-10"
  >
    {/* Top Bar Skeleton matching SharedStudentView fixed header */}
    <header className="fixed top-0 inset-x-0 z-40 pt-[env(safe-area-inset-top,0px)] bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
      <div className="max-w-5xl mx-auto px-3.5 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <SkeletonBox className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl shrink-0" />
          <div className="space-y-1.5 min-w-0">
            <SkeletonBox className="h-3.5 w-28 sm:w-36 rounded" />
            <SkeletonBox className="h-2.5 w-20 sm:w-28 rounded" />
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <SkeletonBox className="h-9 w-9 rounded-xl" />
          <SkeletonBox className="h-9 w-9 rounded-xl" />
        </div>
      </div>
    </header>

    <main className="max-w-5xl mx-auto px-3.5 sm:px-6 pt-[calc(4.5rem+env(safe-area-inset-top,0px))] sm:pt-[calc(5.25rem+env(safe-area-inset-top,0px))] space-y-5">
      {/* Hero Summary Card Skeleton */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-2 flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <SkeletonBox className="h-5 w-24 rounded-md" />
              <SkeletonBox className="h-5 w-32 rounded-md" />
            </div>
            <SkeletonBox className="h-6 sm:h-7 w-72 max-w-full rounded-lg" />
            <SkeletonBox className="h-3.5 w-56 max-w-full rounded" />
          </div>
          <SkeletonBox className="h-9 w-32 rounded-xl shrink-0" />
        </div>

        {/* Tab Switcher + Search Strip */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <SkeletonBox className="h-9 w-28 rounded-xl" />
            <SkeletonBox className="h-9 w-28 rounded-xl" />
            <SkeletonBox className="h-9 w-24 rounded-xl" />
          </div>
          <SkeletonBox className="h-9 w-full sm:w-60 rounded-xl" />
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <KpiCardSkeleton />
        <KpiCardSkeleton />
        <KpiCardSkeleton />
        <KpiCardSkeleton />
      </div>

      {/* Content Area Skeleton */}
      <TableSkeleton rows={6} columns={5} />
    </main>
  </div>
);
