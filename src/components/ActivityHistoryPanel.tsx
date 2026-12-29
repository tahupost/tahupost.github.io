import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  History,
  LogIn,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  User,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { ModalOverlay, SUBTAB_TRANSITION } from './MotionPrimitives';
import { AdaptiveTabGroup } from './AdaptiveTabGroup';
import {
  BrowserBrandIcon,
  DeviceCategoryIcon,
  OsBrandIcon,
} from './DeviceBrandIcons';
import { SeamlessSelect, SeamlessSelectOption } from './SeamlessSelect';
import { InlineLoadingIndicator, ListSkeleton } from './SkeletonPrimitives';
import { useDelayedLoading } from '../hooks/useDelayedLoading';
import { parseLoginDeviceInfo } from '../utils/deviceInfo';
import {
  listChangeLogs,
  listLoginLogs,
  undoDataChangeLog,
} from '../services/academicService';
import {
  DataChangeAction,
  DataChangeEntityType,
  DataChangeLog,
  UserLoginLog,
} from '../types/academic';

interface Props {
  isAdmin: boolean;
  onReloadAfterUndo: () => Promise<void>;
}

const ACTION_LABELS: Record<DataChangeAction, { label: string; badge: string }> = {
  create: {
    label: 'Tambah',
    badge: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  update: {
    label: 'Ubah',
    badge: 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800',
  },
  delete: {
    label: 'Hapus',
    badge: 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
  },
  batch: {
    label: 'Massal',
    badge: 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  },
};

const ACTION_FILTER_OPTIONS: SeamlessSelectOption[] = [
  { value: 'all', label: 'Semua Aksi' },
  { value: 'create', label: 'Tambah' },
  { value: 'update', label: 'Ubah' },
  { value: 'delete', label: 'Hapus' },
  { value: 'batch', label: 'Massal / Naik Kelas' },
];

const ENTITY_LABELS: Record<DataChangeEntityType, string> = {
  masterClass: 'Kelas Induk',
  masterSubject: 'Mapel Induk',
  masterStudent: 'Siswa Induk',
  masterMajor: 'Jurusan Induk',
  masterMergeRule: 'Gabung Siswa',
  studentPromotion: 'Kenaikan Kelas',
  studentMajorTransfer: 'Pindah Jurusan',
  schoolClass: 'Kelas',
  subject: 'Mata Pelajaran',
  student: 'Siswa Kelas',
  chapter: 'Bab / TP',
  activity: 'Aktivitas Nilai',
  studentGrades: 'Nilai Siswa',
  attendanceSession: 'Kehadiran',
};

function formatTimestampId(ts: unknown): string {
  if (!ts) return '-';
  try {
    let dateObj: Date | null = null;
    if (typeof ts === 'object' && ts !== null && 'toDate' in ts) {
      dateObj = (ts as { toDate: () => Date }).toDate();
    } else if (ts instanceof Date) {
      dateObj = ts;
    } else if (typeof ts === 'number') {
      dateObj = new Date(ts);
    }
    if (!dateObj || Number.isNaN(dateObj.getTime())) return '-';
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(dateObj);
  } catch {
    return '-';
  }
}

const HISTORY_ITEMS_PER_PAGE = 10;
const MAX_CHANGE_LOGS = 50;
const MAX_LOGIN_LOGS = 10;

export const ActivityHistoryPanel: React.FC<Props> = ({
  isAdmin,
  onReloadAfterUndo,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'changes' | 'logins'>(() => {
    try {
      const saved = window.sessionStorage.getItem('siakad_history_subtab');
      if (saved === 'changes' || saved === 'logins') return saved;
    } catch {
      // ignore
    }
    return 'changes';
  });
  useEffect(() => {
    try {
      window.sessionStorage.setItem('siakad_history_subtab', activeSubTab);
    } catch {
      // ignore
    }
  }, [activeSubTab]);
  const [changeLogs, setChangeLogs] = useState<DataChangeLog[]>([]);
  const [loginLogs, setLoginLogs] = useState<UserLoginLog[]>([]);
  const [loadingChanges, setLoadingChanges] = useState(false);
  const [loadingLogins, setLoadingLogins] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [actionFilter, setActionFilter] = useState<'all' | DataChangeAction>('all');
  const [changePage, setChangePage] = useState(1);
  const [loginPage, setLoginPage] = useState(1);
  const [undoingId, setUndoingId] = useState<string | null>(null);
  const [confirmUndoLog, setConfirmUndoLog] = useState<DataChangeLog | null>(null);

  const [loginLogsLoaded, setLoginLogsLoaded] = useState(false);

  const isActiveTabLoading = activeSubTab === 'logins' ? loadingLogins : loadingChanges;
  const isInitialChangesLoading = loadingChanges && changeLogs.length === 0;
  const isInitialLoginsLoading = loadingLogins && loginLogs.length === 0;
  const showChangesSkeleton = useDelayedLoading(isInitialChangesLoading, 160);
  const showLoginsSkeleton = useDelayedLoading(isInitialLoginsLoading, 160);

  const loadChangeLogsOnly = useCallback(
    async (forceRefresh = false) => {
      setLoadingChanges(true);
      setError('');
      try {
        const changes = await listChangeLogs(isAdmin, MAX_CHANGE_LOGS, forceRefresh);
        setChangeLogs(changes.slice(0, MAX_CHANGE_LOGS));
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Gagal memuat riwayat perubahan data.',
        );
      } finally {
        setLoadingChanges(false);
      }
    },
    [isAdmin],
  );

  const loadLoginLogsOnly = useCallback(
    async (forceRefresh = false) => {
      setLoadingLogins(true);
      setError('');
      try {
        const logins = await listLoginLogs(isAdmin, MAX_LOGIN_LOGS, forceRefresh);
        setLoginLogs(logins.slice(0, MAX_LOGIN_LOGS));
        setLoginLogsLoaded(true);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Gagal memuat riwayat login.',
        );
      } finally {
        setLoadingLogins(false);
      }
    },
    [isAdmin],
  );

  useEffect(() => {
    setLoginLogsLoaded(false);
    void loadChangeLogsOnly(false);
  }, [loadChangeLogsOnly]);

  useEffect(() => {
    if (activeSubTab === 'logins' && !loginLogsLoaded) {
      void loadLoginLogsOnly(false);
    }
  }, [activeSubTab, loginLogsLoaded, loadLoginLogsOnly]);

  const handleManualRefresh = async () => {
    if (activeSubTab === 'logins') {
      await loadLoginLogsOnly(true);
    } else {
      await loadChangeLogsOnly(true);
    }
  };

  const filteredChangeLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return changeLogs.filter((log) => {
      if (actionFilter !== 'all' && log.action !== actionFilter) return false;
      if (!q) return true;
      return (
        log.entityLabel.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        log.actorName.toLowerCase().includes(q) ||
        log.actorEmail.toLowerCase().includes(q) ||
        (ENTITY_LABELS[log.entityType] || '').toLowerCase().includes(q)
      );
    });
  }, [changeLogs, actionFilter, searchQuery]);

  const filteredLoginLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return loginLogs;
    return loginLogs.filter((log) => {
      const parsed = parseLoginDeviceInfo(log.deviceInfo);
      const roleLabel =
        log.role === 'admin'
          ? 'admin'
          : log.role === 'operator'
            ? 'operator'
            : 'guru pengampu';
      return (
        log.displayName.toLowerCase().includes(q) ||
        log.email.toLowerCase().includes(q) ||
        log.deviceInfo.toLowerCase().includes(q) ||
        parsed.osLabel.toLowerCase().includes(q) ||
        parsed.browserLabel.toLowerCase().includes(q) ||
        log.role.toLowerCase().includes(q) ||
        roleLabel.includes(q)
      );
    });
  }, [loginLogs, searchQuery]);

  useEffect(() => {
    setChangePage(1);
    setLoginPage(1);
  }, [searchQuery, actionFilter]);

  const changeTotalPages = Math.max(
    1,
    Math.ceil(filteredChangeLogs.length / HISTORY_ITEMS_PER_PAGE),
  );
  const safeChangePage = Math.min(changePage, changeTotalPages);
  const paginatedChangeLogs = useMemo(() => {
    const start = (safeChangePage - 1) * HISTORY_ITEMS_PER_PAGE;
    return filteredChangeLogs.slice(start, start + HISTORY_ITEMS_PER_PAGE);
  }, [filteredChangeLogs, safeChangePage]);

  const loginTotalPages = Math.max(
    1,
    Math.ceil(filteredLoginLogs.length / HISTORY_ITEMS_PER_PAGE),
  );
  const safeLoginPage = Math.min(loginPage, loginTotalPages);
  const paginatedLoginLogs = useMemo(() => {
    const start = (safeLoginPage - 1) * HISTORY_ITEMS_PER_PAGE;
    return filteredLoginLogs.slice(start, start + HISTORY_ITEMS_PER_PAGE);
  }, [filteredLoginLogs, safeLoginPage]);

  const handleConfirmUndo = async () => {
    if (!confirmUndoLog) return;
    const targetLog = confirmUndoLog;
    setUndoingId(targetLog.id);
    setError('');
    setFeedback('');
    try {
      await undoDataChangeLog(targetLog);
      setConfirmUndoLog(null);
      await Promise.all([onReloadAfterUndo(), loadChangeLogsOnly(true)]);
      setFeedback(`Perubahan "${targetLog.entityLabel}" berhasil dikembalikan (Undo).`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal melakukan Undo pada perubahan ini.',
      );
    } finally {
      setUndoingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
              <History className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                Riwayat Perubahan Data &amp; Login
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isAdmin
                  ? 'Pantau perubahan data seluruh akun, kembalikan perubahan (Undo), dan lihat log login pengguna.'
                  : 'Pantau riwayat perubahan data Anda, lakukan Undo bila perlu, dan lihat riwayat login Anda.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleManualRefresh()}
            disabled={isActiveTabLoading}
            className="w-full sm:w-auto min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isActiveTabLoading ? 'animate-spin' : ''}`} />
            {isActiveTabLoading ? 'Memuat...' : 'Muat Ulang'}
          </button>
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <AdaptiveTabGroup
            layoutGroupId="history-subtabs"
            ariaLabel="Jenis riwayat aktivitas"
            variant="surface"
            value={activeSubTab}
            onChange={(next) => setActiveSubTab(next)}
            items={[
              {
                id: 'changes',
                label: `Perubahan Data (${changeLogs.length})`,
                icon: ArrowRightLeft,
                tone: 'indigo',
              },
              {
                id: 'logins',
                label: `Riwayat Login${loginLogsLoaded ? ` (${loginLogs.length})` : ''}`,
                icon: LogIn,
                tone: 'emerald',
              },
            ]}
          />

          <div className="flex flex-wrap items-center gap-2">
            {activeSubTab === 'changes' && (
              <SeamlessSelect
                ariaLabel="Filter aksi perubahan"
                variant="subtle"
                value={actionFilter}
                onChange={(val) => setActionFilter(val as 'all' | DataChangeAction)}
                options={ACTION_FILTER_OPTIONS}
                className="w-full sm:w-[196px] shrink-0"
              />
            )}

            <div className="relative flex-1 min-w-[200px] sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  activeSubTab === 'changes'
                    ? 'Cari data, keterangan, aktor...'
                    : 'Cari nama, email, OS, browser...'
                }
                className="w-full h-[44px] pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/70"
              />
            </div>
          </div>
        </div>

        {error && (
          <div className="mt-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
        {feedback && (
          <div className="mt-3 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300">
            {feedback}
          </div>
        )}
      </div>

      <AnimatePresence mode="wait" initial={false}>
      {activeSubTab === 'changes' ? (
        <motion.div
          key="history-changes"
          initial={SUBTAB_TRANSITION.initial}
          animate={SUBTAB_TRANSITION.animate}
          exit={SUBTAB_TRANSITION.exit}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
        >
          {isInitialChangesLoading ? (
            showChangesSkeleton ? (
              <ListSkeleton variant="activityChanges" rows={5} />
            ) : (
              <div className="min-h-[220px]" aria-hidden="true" />
            )
          ) : filteredChangeLogs.length === 0 ? (
            <div className="p-10 text-center">
              <History className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Belum ada riwayat perubahan data
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Setiap perubahan kelas, siswa, mapel, nilai, dan kehadiran akan tercatat otomatis di sini.
              </p>
            </div>
          ) : (
            <>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedChangeLogs.map((log) => {
                  const actionMeta = ACTION_LABELS[log.action] || ACTION_LABELS.update;
                  const entityLabel = ENTITY_LABELS[log.entityType] || log.entityType;
                  const isBusy = undoingId === log.id;
                  return (
                    <div
                      key={log.id}
                      className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                        log.undone
                          ? 'bg-slate-50/70 dark:bg-slate-950/40 opacity-75'
                          : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/30'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded-md border ${actionMeta.badge}`}
                          >
                            {actionMeta.label}
                          </span>
                          <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {entityLabel}
                          </span>
                          {log.undone && (
                            <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded-md bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                              Sudah Di-undo
                            </span>
                          )}
                          <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                            {log.entityLabel}
                          </span>
                        </div>

                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {log.summary}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {formatTimestampId(log.createdAt)}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            {log.actorRole === 'admin' ? (
                              <Shield className="w-3 h-3 text-teal-600" />
                            ) : (
                              <User className="w-3 h-3" />
                            )}
                            {log.actorName} ({log.actorEmail})
                          </span>
                          {log.batchItems.length > 0 && (
                            <span className="font-mono text-[10px] bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                              {log.batchItems.length} item terdampak
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0 flex items-center gap-2">
                        <button
                          type="button"
                          disabled={log.undone || Boolean(undoingId)}
                          onClick={() => setConfirmUndoLog(log)}
                          className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                            log.undone
                              ? 'border-slate-200 dark:border-slate-800 text-slate-400 cursor-not-allowed'
                              : 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer'
                          }`}
                        >
                          <RotateCcw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                          {log.undone ? 'Sudah Di-undo' : isBusy ? 'Memulihkan...' : 'Undo'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400 tabular-nums inline-flex items-center gap-2">
                  <span>
                    {(safeChangePage - 1) * HISTORY_ITEMS_PER_PAGE + 1}–
                    {Math.min(safeChangePage * HISTORY_ITEMS_PER_PAGE, filteredChangeLogs.length)} dari{' '}
                    <strong className="text-slate-700 dark:text-slate-200">
                      {filteredChangeLogs.length}
                    </strong>{' '}
                    riwayat (maks. {MAX_CHANGE_LOGS})
                  </span>
                  {loadingChanges && changeLogs.length > 0 && (
                    <InlineLoadingIndicator label="Menyegarkan..." />
                  )}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={safeChangePage <= 1}
                    onClick={() => setChangePage((p) => Math.max(1, p - 1))}
                    aria-label="Halaman sebelumnya"
                    className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  {Array.from({ length: changeTotalPages }, (_, i) => i + 1).map((pageNum) => (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => setChangePage(pageNum)}
                      className={`min-h-[30px] min-w-[30px] px-2 inline-flex items-center justify-center rounded-lg text-[11px] font-semibold tabular-nums transition-colors cursor-pointer ${
                        pageNum === safeChangePage
                          ? 'bg-teal-700 text-white shadow-xs'
                          : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {pageNum}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={safeChangePage >= changeTotalPages}
                    onClick={() => setChangePage((p) => Math.min(changeTotalPages, p + 1))}
                    aria-label="Halaman berikutnya"
                    className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </>
          )}
        </motion.div>
      ) : (
        <motion.div
          key="history-logins"
          initial={SUBTAB_TRANSITION.initial}
          animate={SUBTAB_TRANSITION.animate}
          exit={SUBTAB_TRANSITION.exit}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
        >
          {isInitialLoginsLoading ? (
            showLoginsSkeleton ? (
              <ListSkeleton variant="loginHistory" rows={5} />
            ) : (
              <div className="min-h-[220px]" aria-hidden="true" />
            )
          ) : filteredLoginLogs.length === 0 ? (
            <div className="p-10 text-center">
              <LogIn className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Belum ada riwayat login tercatat
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Card List (< md) */}
              <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedLoginLogs.map((log) => {
                  const parsed = parseLoginDeviceInfo(log.deviceInfo);
                  const roleBadgeClass =
                    log.role === 'admin'
                      ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800'
                      : log.role === 'operator'
                        ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
                  const roleLabel =
                    log.role === 'admin'
                      ? 'Admin'
                      : log.role === 'operator'
                        ? 'Operator'
                        : 'Guru Pengampu';
                  const avatarToneClass =
                    log.role === 'admin'
                      ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border-teal-200/80 dark:border-teal-800/80'
                      : log.role === 'operator'
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-800/80'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-700/80';

                  return (
                    <div
                      key={log.id}
                      className="p-3.5 sm:p-4 hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${avatarToneClass}`}
                          >
                            {log.role === 'admin' ? (
                              <Shield className="w-4 h-4" />
                            ) : (
                              <User className="w-4 h-4" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-slate-900 dark:text-slate-100 truncate leading-tight">
                              {log.displayName}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {log.email}
                            </p>
                          </div>
                        </div>

                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border shrink-0 whitespace-nowrap ${roleBadgeClass}`}
                        >
                          {roleLabel}
                        </span>
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <div className="flex items-center gap-2 px-2.5 py-2 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-800/40 min-w-0">
                          <div className="w-7 h-7 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-center shrink-0">
                            <OsBrandIcon
                              brand={parsed.osBrand}
                              deviceCategory={parsed.deviceCategory}
                              className="w-4 h-4"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="text-[10px] font-medium text-slate-400 dark:text-slate-500 leading-none">
                              OS
                            </p>
                            <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate mt-0.5">
                              {parsed.osLabel}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 px-2.5 py-2 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-800/40 min-w-0">
                          <div className="w-7 h-7 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-center shrink-0">
                            <BrowserBrandIcon
                              brand={parsed.browserBrand}
                              className="w-4 h-4"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="text-[10px] font-medium text-slate-400 dark:text-slate-500 leading-none">
                              Browser
                            </p>
                            <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate mt-0.5">
                              {parsed.browserLabel}
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Clock className="w-3 h-3 shrink-0 text-slate-400 dark:text-slate-500" />
                          {formatTimestampId(log.createdAt)}
                        </span>
                        {parsed.resolution && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                            <DeviceCategoryIcon
                              category={parsed.deviceCategory}
                              className="w-3 h-3"
                            />
                            {parsed.resolution}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table (>= md) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Waktu Login</th>
                      <th className="py-3 px-4 font-semibold">Pengguna</th>
                      <th className="py-3 px-4 font-semibold">Peran</th>
                      <th className="py-3 px-4 font-semibold">OS &amp; Browser</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {paginatedLoginLogs.map((log) => {
                      const parsed = parseLoginDeviceInfo(log.deviceInfo);
                      return (
                        <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="py-3 px-4 whitespace-nowrap font-mono text-slate-600 dark:text-slate-300">
                            {formatTimestampId(log.createdAt)}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              {log.displayName}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {log.email}
                            </p>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                                log.role === 'admin'
                                  ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800'
                                  : log.role === 'operator'
                                    ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              {log.role === 'admin'
                                ? 'Admin'
                                : log.role === 'operator'
                                  ? 'Operator'
                                  : 'Guru Pengampu'}
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                title={`Sistem Operasi: ${parsed.osLabel}`}
                                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 text-[11px] font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap"
                              >
                                <OsBrandIcon
                                  brand={parsed.osBrand}
                                  deviceCategory={parsed.deviceCategory}
                                  className="w-3.5 h-3.5 shrink-0"
                                />
                                {parsed.osLabel}
                              </span>
                              <span
                                title={`Browser: ${parsed.browserLabel}`}
                                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 text-[11px] font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap"
                              >
                                <BrowserBrandIcon
                                  brand={parsed.browserBrand}
                                  className="w-3.5 h-3.5 shrink-0"
                                />
                                {parsed.browserLabel}
                              </span>
                              {parsed.resolution && (
                                <span
                                  title={`Resolusi Layar: ${parsed.resolution}`}
                                  className="inline-flex items-center gap-1 px-1.5 py-1 rounded-lg bg-slate-100/80 dark:bg-slate-800/80 text-[10px] font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap"
                                >
                                  <DeviceCategoryIcon
                                    category={parsed.deviceCategory}
                                    className="w-3 h-3 shrink-0"
                                  />
                                  {parsed.resolution}
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                    {(safeLoginPage - 1) * HISTORY_ITEMS_PER_PAGE + 1}–
                    {Math.min(safeLoginPage * HISTORY_ITEMS_PER_PAGE, filteredLoginLogs.length)} dari{' '}
                    <strong className="text-slate-700 dark:text-slate-200">
                      {filteredLoginLogs.length}
                    </strong>{' '}
                    login terbaru (maks. {MAX_LOGIN_LOGS})
                  </span>
                  {loadingLogins && loginLogs.length > 0 && (
                    <InlineLoadingIndicator label="Menyegarkan..." />
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={safeLoginPage <= 1}
                    onClick={() => setLoginPage((p) => Math.max(1, p - 1))}
                    aria-label="Halaman sebelumnya"
                    className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  {Array.from({ length: loginTotalPages }, (_, i) => i + 1).map((pageNum) => (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => setLoginPage(pageNum)}
                      className={`min-h-[30px] min-w-[30px] px-2 inline-flex items-center justify-center rounded-lg text-[11px] font-semibold tabular-nums transition-colors cursor-pointer ${
                        pageNum === safeLoginPage
                          ? 'bg-teal-700 text-white shadow-xs'
                          : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {pageNum}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={safeLoginPage >= loginTotalPages}
                    onClick={() => setLoginPage((p) => Math.min(loginTotalPages, p + 1))}
                    aria-label="Halaman berikutnya"
                    className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </>
          )}
        </motion.div>
      )}
      </AnimatePresence>

      <AnimatePresence>
        {confirmUndoLog && (
          <ModalOverlay
            key="confirm-undo-modal"
            onBackdropClick={undoingId ? undefined : () => setConfirmUndoLog(null)}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="shrink-0 p-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <RotateCcw className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
                    Konfirmasi Undo Perubahan
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    Pemulihan kondisi data sebelum perubahan tercatat.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={Boolean(undoingId)}
                onClick={() => setConfirmUndoLog(null)}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0 disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              data-popup-scroll="true"
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5"
            >
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Anda akan mengembalikan data pada aksi{' '}
                <strong>{confirmUndoLog.entityLabel}</strong> ({confirmUndoLog.summary}) ke kondisi sebelum perubahan ini terjadi.
              </p>
            </div>

            <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(undoingId)}
                onClick={() => setConfirmUndoLog(null)}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={Boolean(undoingId)}
                onClick={() => void handleConfirmUndo()}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl border border-amber-600 dark:border-amber-500 bg-amber-600 hover:bg-amber-700 hover:border-amber-700 text-white disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {undoingId ? 'Mengembalikan...' : 'Ya, Kembalikan (Undo)'}
              </button>
            </div>
          </ModalOverlay>
        )}
      </AnimatePresence>
    </div>
  );
};
