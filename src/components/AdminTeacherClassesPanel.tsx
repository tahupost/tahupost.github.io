import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FolderKanban,
  Layers,
  RefreshCw,
  Search,
  User,
} from 'lucide-react';
import { SeamlessSelect, SeamlessSelectOption } from './SeamlessSelect';
import { CardSkeleton, SkeletonBox } from './SkeletonPrimitives';
import {
  ClassCreatorInfo,
  listAllClassesSubjectsMap,
} from '../services/academicService';
import {
  SchoolClass,
  Subject,
  formatAcademicYearWithSemester,
  resolveSubjectShortId,
} from '../types/academic';

interface Props {
  classes: SchoolClass[];
  creatorDisplayMap: Record<string, ClassCreatorInfo>;
  currentUserUid: string;
  currentUserName: string;
  currentUserEmail: string;
  onOpenWorkspaceClass: (classId: string, subjectId?: string, tab?: 'classes' | 'grades' | 'attendance') => void;
  onReloadClasses: () => Promise<void>;
}

const ITEMS_PER_PAGE = 8;

function getTimestampMs(ts: unknown): number {
  if (!ts) return 0;
  try {
    if (typeof ts === 'object' && ts !== null && 'toMillis' in ts) {
      return (ts as { toMillis: () => number }).toMillis();
    }
    if (typeof ts === 'object' && ts !== null && 'toDate' in ts) {
      return (ts as { toDate: () => Date }).toDate().getTime();
    }
    if (ts instanceof Date) return ts.getTime();
    if (typeof ts === 'number') return ts;
  } catch {
    return 0;
  }
  return 0;
}

function formatDateBrief(ts: unknown): string {
  const ms = getTimestampMs(ts);
  if (!ms) return '-';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return '-';
  }
}

export const AdminTeacherClassesPanel: React.FC<Props> = ({
  classes,
  creatorDisplayMap,
  currentUserUid,
  currentUserName,
  currentUserEmail,
  onOpenWorkspaceClass,
  onReloadClasses,
}) => {
  const [subjectsByClass, setSubjectsByClass] = useState<Record<string, Subject[]>>({});
  const [loadingSubjects, setLoadingSubjects] = useState(false);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [periodFilter, setPeriodFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [revealedShortIds, setRevealedShortIds] = useState<Record<string, boolean>>({});
  const [copiedShortId, setCopiedShortId] = useState<string | null>(null);

  const loadSubjectsForIds = useCallback(async (ids: string[], forceRefresh = false) => {
    const targetIds = Array.from(new Set(ids.filter(Boolean)));
    if (targetIds.length === 0) return;
    setLoadingSubjects(true);
    setError('');
    try {
      const map = await listAllClassesSubjectsMap(targetIds, true, forceRefresh);
      setSubjectsByClass((prev) => ({ ...prev, ...map }));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat mata pelajaran untuk kelas di halaman ini.',
      );
    } finally {
      setLoadingSubjects(false);
    }
  }, []);

  const getCreatorName = useCallback(
    (cls: SchoolClass): string => {
      const info = cls.createdBy ? creatorDisplayMap[cls.createdBy] : undefined;
      if (info?.name) return info.name;
      if (currentUserUid && cls.createdBy === currentUserUid) {
        return currentUserName || currentUserEmail || 'Admin';
      }
      const subs = subjectsByClass[cls.id] || [];
      const matchedSub = subs.find(
        (s) => s.createdBy === cls.createdBy && (s.teacherName || s.teacherEmail),
      );
      if (matchedSub) return matchedSub.teacherName || matchedSub.teacherEmail;
      return cls.createdBy ? `Pengguna (${cls.createdBy.slice(0, 6)}...)` : '-';
    },
    [creatorDisplayMap, currentUserUid, currentUserName, currentUserEmail, subjectsByClass],
  );

  const sortedClasses = useMemo(() => {
    return [...classes].sort((a, b) => {
      const ta = getTimestampMs(a.createdAt) || getTimestampMs(a.updatedAt);
      const tb = getTimestampMs(b.createdAt) || getTimestampMs(b.updatedAt);
      if (tb !== ta) return tb - ta;
      return a.name.localeCompare(b.name, 'id');
    });
  }, [classes]);

  const periodOptions = useMemo(() => {
    const set = new Set<string>();
    sortedClasses.forEach((cls) => {
      const label = formatAcademicYearWithSemester(cls.academicYear, cls.semester);
      if (label) set.add(label);
    });
    return Array.from(set);
  }, [sortedClasses]);

  const periodSelectOptions = useMemo<SeamlessSelectOption[]>(
    () => [
      { value: 'all', label: 'Semua Tahun Ajaran & Semester' },
      ...periodOptions.map((opt) => ({ value: opt, label: opt })),
    ],
    [periodOptions],
  );

  const filteredClasses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedClasses.filter((cls) => {
      const periodLabel = formatAcademicYearWithSemester(cls.academicYear, cls.semester);
      if (periodFilter !== 'all' && periodLabel !== periodFilter) return false;
      if (!q) return true;
      const creatorName = getCreatorName(cls).toLowerCase();
      const subs = subjectsByClass[cls.id] || [];
      const subMatch = subs.some(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          (s.teacherName || '').toLowerCase().includes(q),
      );
      return (
        cls.name.toLowerCase().includes(q) ||
        (cls.majorName || '').toLowerCase().includes(q) ||
        (cls.homeroomTeacher || '').toLowerCase().includes(q) ||
        periodLabel.toLowerCase().includes(q) ||
        creatorName.includes(q) ||
        subMatch
      );
    });
  }, [sortedClasses, periodFilter, searchQuery, getCreatorName, subjectsByClass]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, periodFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredClasses.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedClasses = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredClasses.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredClasses, safePage]);

  const paginatedClassIdsKey = useMemo(
    () => paginatedClasses.map((c) => c.id).join(','),
    [paginatedClasses],
  );

  useEffect(() => {
    if (!paginatedClassIdsKey) return;
    const ids = paginatedClassIdsKey.split(',').filter(Boolean);
    void loadSubjectsForIds(ids, false);
  }, [paginatedClassIdsKey, loadSubjectsForIds]);

  const handleRefreshAll = async () => {
    await onReloadClasses();
    const ids = paginatedClasses.map((c) => c.id);
    await loadSubjectsForIds(ids, true);
  };

  const stats = useMemo(() => {
    const loadedClassCount = Object.keys(subjectsByClass).length;
    const totalSubjects = Object.values(subjectsByClass).reduce(
      (sum, list) => sum + list.length,
      0,
    );
    const uniqueCreators = new Set(classes.map((c) => c.createdBy).filter(Boolean)).size;
    return {
      totalClasses: classes.length,
      totalSubjects,
      loadedClassCount,
      uniqueCreators,
    };
  }, [classes, subjectsByClass]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
              <FolderKanban className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                Seluruh Data Kelas &amp; Mapel Guru
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Direktori lengkap seluruh kelas kerja beserta mata pelajaran yang telah dibuat guru dan admin, diurutkan dari yang paling baru.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleRefreshAll()}
            disabled={loadingSubjects}
            className="w-full sm:w-auto min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingSubjects ? 'animate-spin' : ''}`} />
            Muat Ulang
          </button>
        </div>

        {/* Summary KPIs */}
        <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
          <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Total Kelas</p>
            <p className="text-lg sm:text-xl font-bold font-mono text-slate-900 dark:text-slate-100">
              {stats.totalClasses}
            </p>
          </div>
          <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {stats.loadedClassCount < stats.totalClasses
                ? `Mapel (${stats.loadedClassCount}/${stats.totalClasses} kelas dimuat)`
                : 'Total Mapel'}
            </p>
            {loadingSubjects && stats.loadedClassCount === 0 ? (
              <SkeletonBox className="h-6 sm:h-7 w-12 rounded-md mt-1" />
            ) : (
              <p className="text-lg sm:text-xl font-bold font-mono text-teal-700 dark:text-teal-400">
                {stats.totalSubjects}
              </p>
            )}
          </div>
          <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Guru / Pembuat</p>
            <p className="text-lg sm:text-xl font-bold font-mono text-slate-900 dark:text-slate-100">
              {stats.uniqueCreators}
            </p>
          </div>
        </div>

        {/* Search & Filter */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari kelas, jurusan, guru pembuat, atau nama mapel..."
              className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/70"
            />
          </div>

          <SeamlessSelect
            ariaLabel="Filter periode ajaran"
            size="compact"
            variant="subtle"
            value={periodFilter}
            onChange={(val) => setPeriodFilter(val)}
            options={periodSelectOptions}
            className="w-full sm:w-[256px] shrink-0"
          />
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
      </div>

      {/* List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        {filteredClasses.length === 0 ? (
          <div className="p-10 text-center">
            <Layers className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Tidak ada data kelas yang sesuai
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Belum ada kelas kerja yang dibuat guru atau kata kunci pencarian tidak cocok.
            </p>
          </div>
        ) : (
          <>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {paginatedClasses.map((cls) => {
                const subs = subjectsByClass[cls.id] || [];
                const creatorLabel = getCreatorName(cls);
                const createdLabel = formatDateBrief(cls.createdAt || cls.updatedAt);

                return (
                  <div key={cls.id} className="p-4 sm:p-5 space-y-3 hover:bg-slate-50/50 dark:hover:bg-slate-800/20 transition-colors">
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                            {cls.name}
                          </h3>
                          {cls.majorName && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                              {cls.majorName}
                            </span>
                          )}
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                            {formatAcademicYearWithSemester(cls.academicYear, cls.semester)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <User className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                            Ditambahkan oleh:{' '}
                            <strong className="text-slate-700 dark:text-slate-200">
                              {creatorLabel}
                            </strong>
                          </span>
                          {cls.homeroomTeacher && (
                            <span>Wali Kelas: {cls.homeroomTeacher}</span>
                          )}
                          <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                            <Calendar className="w-3 h-3" />
                            {createdLabel}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onOpenWorkspaceClass(cls.id, subs[0]?.id, 'classes')}
                        className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0 self-start"
                      >
                        Buka di Kelas &amp; Mapel
                        <ArrowUpRight className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                      </button>
                    </div>

                    {/* Subjects List */}
                    <div className="pl-0 sm:pl-3 border-l-0 sm:border-l-2 border-slate-200 dark:border-slate-800">
                      {loadingSubjects && !(cls.id in subjectsByClass) ? (
                        <CardSkeleton variant="subjectCards" count={3} />
                      ) : subs.length === 0 ? (
                        <p className="text-xs text-slate-400 italic">
                          Belum ada mata pelajaran pada kelas ini.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                          {subs.map((sub) => {
                            const shortId = resolveSubjectShortId(sub, cls);
                            const cardKey = `${cls.id}:${sub.id}`;
                            const isRevealed = Boolean(revealedShortIds[cardKey]);
                            const isCopied = copiedShortId === cardKey;
                            return (
                              <div
                                key={sub.id}
                                className="p-2.5 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-col justify-between gap-2"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <BookOpen className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                                        {sub.name}
                                      </p>
                                      {sub.isVocationalB5 && (
                                        <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shrink-0">
                                          B5
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                      Pengampu: {sub.teacherName || '-'} · KKM{' '}
                                      <span className="font-mono font-semibold">{sub.kkm}</span>
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => onOpenWorkspaceClass(cls.id, sub.id, 'grades')}
                                    className="min-h-[30px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-teal-400 dark:hover:border-teal-600 text-[11px] font-semibold text-teal-700 dark:text-teal-400 cursor-pointer shrink-0"
                                    title="Buka Penilaian Mapel Ini"
                                  >
                                    Nilai
                                  </button>
                                </div>

                                <div className="pt-1.5 border-t border-slate-200/70 dark:border-slate-800/80 flex items-center justify-between gap-2 text-[11px]">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-slate-400 dark:text-slate-500 font-medium shrink-0">
                                      ID:
                                    </span>
                                    <code className="font-mono font-semibold text-slate-700 dark:text-slate-200 tracking-wider select-all truncate">
                                      {isRevealed ? shortId : '••••••••••••'}
                                    </code>
                                  </div>
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    {isRevealed && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          void navigator.clipboard?.writeText(shortId);
                                          setCopiedShortId(cardKey);
                                          window.setTimeout(() => {
                                            setCopiedShortId((prev) => (prev === cardKey ? null : prev));
                                          }, 1600);
                                        }}
                                        className="p-1 rounded-md text-slate-500 hover:text-teal-700 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                                        title="Salin ID Mapel"
                                      >
                                        {isCopied ? (
                                          <Check className="w-3 h-3 text-emerald-600" />
                                        ) : (
                                          <Copy className="w-3 h-3" />
                                        )}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setRevealedShortIds((prev) => ({
                                          ...prev,
                                          [cardKey]: !prev[cardKey],
                                        }))
                                      }
                                      className="p-1 rounded-md text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                                      title={isRevealed ? 'Sembunyikan ID' : 'Tampilkan ID'}
                                      aria-label={isRevealed ? 'Sembunyikan ID' : 'Tampilkan ID'}
                                    >
                                      {isRevealed ? (
                                        <EyeOff className="w-3.5 h-3.5" />
                                      ) : (
                                        <Eye className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {totalPages > 1 && (
              <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                  {(safePage - 1) * ITEMS_PER_PAGE + 1}–
                  {Math.min(safePage * ITEMS_PER_PAGE, filteredClasses.length)} dari{' '}
                  <strong className="text-slate-700 dark:text-slate-200">
                    {filteredClasses.length}
                  </strong>{' '}
                  kelas
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    aria-label="Halaman sebelumnya"
                    className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  {Array.from({ length: totalPages }, (_, i) => i + 1)
                    .filter((p) => p === 1 || p === totalPages || Math.abs(p - safePage) <= 1)
                    .map((pageNum, idx, arr) => {
                      const prevNum = arr[idx - 1];
                      const showGap = prevNum !== undefined && pageNum - prevNum > 1;
                      return (
                        <React.Fragment key={pageNum}>
                          {showGap && (
                            <span className="px-1 text-slate-400 select-none">…</span>
                          )}
                          <button
                            type="button"
                            onClick={() => setCurrentPage(pageNum)}
                            className={`min-h-[30px] min-w-[30px] px-2 inline-flex items-center justify-center rounded-lg text-[11px] font-semibold tabular-nums transition-colors cursor-pointer ${
                              pageNum === safePage
                                ? 'bg-teal-700 text-white shadow-xs'
                                : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            {pageNum}
                          </button>
                        </React.Fragment>
                      );
                    })}
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    aria-label="Halaman berikutnya"
                    className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
