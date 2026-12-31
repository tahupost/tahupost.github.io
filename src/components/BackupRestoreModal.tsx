import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArchiveRestore,
  Check,
  CheckCircle2,
  Download,
  FileArchive,
  FolderSync,
  Layers,
  Loader2,
  Paperclip,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { emitSyncToast } from '../lib/syncRuntime';
import {
  BackupExecutionResult,
  BackupProgressUpdate,
  RestoreExecutionResult,
  RestoreMode,
  RestoreProgressStage,
  RestoreProgressUpdate,
  VerifiedBackupArchive,
  createAcademicBackupZip,
  filterAccessibleClassesForBackup,
  formatArchiveSize,
  formatBackupDateId,
  inspectAndVerifyBackupZip,
  listAccessibleSubjectsForBackup,
  normalizeClassSemester,
  restoreAcademicBackupArchive,
} from '../services/backupRestoreService';
import { AcademicSemester, SchoolClass, Subject } from '../types/academic';
import { AdaptiveTabGroup, AdaptiveTabItem } from './AdaptiveTabGroup';
import { ModalOverlay } from './MotionPrimitives';
import { SeamlessSelect } from './SeamlessSelect';

type ModalTab = 'backup' | 'restore';

export interface BackupRestoreModalProps {
  isOpen: boolean;
  onClose: () => void;
  classes: SchoolClass[];
  defaultClassId?: string;
  defaultSubjectId?: string;
  currentUserUid: string;
  currentUserEmail: string;
  currentUserName: string;
  isAdmin: boolean;
  isOnline: boolean;
  onRestoreComplete?: (targetClassId: string, targetSubjectId: string) => void;
}

const MODAL_TABS: readonly AdaptiveTabItem<ModalTab>[] = [
  {
    id: 'backup',
    label: 'Cadangkan Data',
    icon: Download,
    tone: 'teal',
  },
  {
    id: 'restore',
    label: 'Pulihkan Data',
    icon: Upload,
    tone: 'indigo',
  },
];

const RESTORE_STEP_ORDER: readonly { id: RestoreProgressStage; label: string }[] = [
  { id: 'extracting', label: 'Ekstraksi' },
  { id: 'uploading_assets', label: 'Upload Aset' },
  { id: 'syncing_db', label: 'Sinkronisasi Database' },
  { id: 'done', label: 'Selesai' },
];

function getRestoreStepIndex(stage: RestoreProgressStage): number {
  const idx = RESTORE_STEP_ORDER.findIndex((item) => item.id === stage);
  return idx >= 0 ? idx : 0;
}

function sortAcademicYearsDesc(years: string[]): string[] {
  return [...years].sort((a, b) => b.localeCompare(a, 'id'));
}

export const BackupRestoreModal: React.FC<BackupRestoreModalProps> = ({
  isOpen,
  onClose,
  classes,
  defaultClassId,
  defaultSubjectId,
  currentUserUid,
  currentUserEmail,
  currentUserName,
  isAdmin,
  isOnline,
  onRestoreComplete,
}) => {
  const [activeTab, setActiveTab] = useState<ModalTab>('backup');

  // Accessible classes strictly filtered by ownership/admin role
  const accessibleClasses = useMemo(
    () => filterAccessibleClassesForBackup(classes, currentUserUid, isAdmin),
    [classes, currentUserUid, isAdmin],
  );

  // ==================== BACKUP STATE ====================
  const [backupYear, setBackupYear] = useState<string>('');
  const [backupSemester, setBackupSemester] = useState<string>('');
  const [backupClassId, setBackupClassId] = useState<string>('');
  const [backupSubjects, setBackupSubjects] = useState<Subject[]>([]);
  const [backupSubjectsLoading, setBackupSubjectsLoading] = useState<boolean>(false);
  const [backupSubjectId, setBackupSubjectId] = useState<string>('');
  const [includeAttachments, setIncludeAttachments] = useState<boolean>(true);

  const [backupRunning, setBackupRunning] = useState<boolean>(false);
  const [backupProgress, setBackupProgress] = useState<BackupProgressUpdate | null>(null);
  const [backupResult, setBackupResult] = useState<BackupExecutionResult | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);

  // ==================== RESTORE STATE ====================
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDraggingZip, setIsDraggingZip] = useState<boolean>(false);
  const [verifyingZip, setVerifyingZip] = useState<boolean>(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifiedArchive, setVerifiedArchive] = useState<VerifiedBackupArchive | null>(null);

  const [restoreYear, setRestoreYear] = useState<string>('');
  const [restoreSemester, setRestoreSemester] = useState<string>('');
  const [restoreClassId, setRestoreClassId] = useState<string>('');
  const [restoreSubjects, setRestoreSubjects] = useState<Subject[]>([]);
  const [restoreSubjectsLoading, setRestoreSubjectsLoading] = useState<boolean>(false);
  const [restoreSubjectId, setRestoreSubjectId] = useState<string>('');
  const [restoreMode, setRestoreMode] = useState<RestoreMode>('merge');

  const [confirmReplaceOpen, setConfirmReplaceOpen] = useState<boolean>(false);
  const [restoreRunning, setRestoreRunning] = useState<boolean>(false);
  const [restoreProgress, setRestoreProgress] = useState<RestoreProgressUpdate | null>(null);
  const [restoreResult, setRestoreResult] = useState<RestoreExecutionResult | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const isBusy = backupRunning || verifyingZip || restoreRunning;

  // ==================== CASCADING OPTIONS (SHARED HELPERS) ====================

  const availableYears = useMemo(() => {
    const set = new Set<string>();
    accessibleClasses.forEach((cls) => {
      if (cls.academicYear?.trim()) {
        set.add(cls.academicYear.trim());
      }
    });
    return sortAcademicYearsDesc(Array.from(set));
  }, [accessibleClasses]);

  const backupAvailableSemesters = useMemo<AcademicSemester[]>(() => {
    if (!backupYear) return [];
    const set = new Set<AcademicSemester>();
    accessibleClasses.forEach((cls) => {
      if (cls.academicYear === backupYear) {
        set.add(normalizeClassSemester(cls));
      }
    });
    const order: AcademicSemester[] = ['Ganjil', 'Genap'];
    return order.filter((sem) => set.has(sem));
  }, [accessibleClasses, backupYear]);

  const backupAvailableClasses = useMemo(() => {
    if (!backupYear || !backupSemester) return [];
    return accessibleClasses
      .filter(
        (cls) => cls.academicYear === backupYear && normalizeClassSemester(cls) === backupSemester,
      )
      .sort((a, b) => a.name.localeCompare(b.name, 'id', { numeric: true }));
  }, [accessibleClasses, backupYear, backupSemester]);

  const selectedBackupClass = useMemo(
    () => backupAvailableClasses.find((cls) => cls.id === backupClassId) || null,
    [backupAvailableClasses, backupClassId],
  );

  const selectedBackupSubject = useMemo(
    () => backupSubjects.find((sub) => sub.id === backupSubjectId) || null,
    [backupSubjects, backupSubjectId],
  );

  const restoreAvailableSemesters = useMemo<AcademicSemester[]>(() => {
    if (!restoreYear) return [];
    const set = new Set<AcademicSemester>();
    accessibleClasses.forEach((cls) => {
      if (cls.academicYear === restoreYear) {
        set.add(normalizeClassSemester(cls));
      }
    });
    const order: AcademicSemester[] = ['Ganjil', 'Genap'];
    return order.filter((sem) => set.has(sem));
  }, [accessibleClasses, restoreYear]);

  const restoreAvailableClasses = useMemo(() => {
    if (!restoreYear || !restoreSemester) return [];
    return accessibleClasses
      .filter(
        (cls) => cls.academicYear === restoreYear && normalizeClassSemester(cls) === restoreSemester,
      )
      .sort((a, b) => a.name.localeCompare(b.name, 'id', { numeric: true }));
  }, [accessibleClasses, restoreYear, restoreSemester]);

  const selectedRestoreClass = useMemo(
    () => restoreAvailableClasses.find((cls) => cls.id === restoreClassId) || null,
    [restoreAvailableClasses, restoreClassId],
  );

  const selectedRestoreSubject = useMemo(
    () => restoreSubjects.find((sub) => sub.id === restoreSubjectId) || null,
    [restoreSubjects, restoreSubjectId],
  );

  // ==================== INITIALIZE DEFAULTS ON OPEN ====================

  useEffect(() => {
    if (!isOpen) return;
    setBackupError(null);
    setBackupResult(null);
    setBackupProgress(null);
    setVerifyError(null);
    setRestoreError(null);
    setRestoreResult(null);
    setRestoreProgress(null);
    setConfirmReplaceOpen(false);

    if (accessibleClasses.length === 0) {
      setBackupYear('');
      setBackupSemester('');
      setBackupClassId('');
      setBackupSubjectId('');
      return;
    }

    const defaultCls =
      accessibleClasses.find((cls) => cls.id === defaultClassId) || accessibleClasses[0];
    if (defaultCls) {
      setBackupYear(defaultCls.academicYear);
      setBackupSemester(normalizeClassSemester(defaultCls));
      setBackupClassId(defaultCls.id);
    }
  }, [isOpen, accessibleClasses, defaultClassId]);

  // Keep Backup cascading values valid when upper filters change
  useEffect(() => {
    if (!isOpen) return;
    if (!backupYear) {
      if (availableYears.length > 0) setBackupYear(availableYears[0]);
      return;
    }
    if (!availableYears.includes(backupYear)) {
      setBackupYear(availableYears[0] || '');
    }
  }, [isOpen, availableYears, backupYear]);

  useEffect(() => {
    if (!isOpen) return;
    if (backupAvailableSemesters.length === 0) {
      if (backupSemester) setBackupSemester('');
      return;
    }
    if (!backupAvailableSemesters.includes(backupSemester as AcademicSemester)) {
      setBackupSemester(backupAvailableSemesters[0]);
    }
  }, [isOpen, backupAvailableSemesters, backupSemester]);

  useEffect(() => {
    if (!isOpen) return;
    if (backupAvailableClasses.length === 0) {
      if (backupClassId) setBackupClassId('');
      return;
    }
    if (!backupAvailableClasses.some((cls) => cls.id === backupClassId)) {
      const preferred =
        backupAvailableClasses.find((cls) => cls.id === defaultClassId) || backupAvailableClasses[0];
      setBackupClassId(preferred?.id || '');
    }
  }, [isOpen, backupAvailableClasses, backupClassId, defaultClassId]);

  // Fetch accessible subjects for selected Backup class
  useEffect(() => {
    if (!isOpen || !selectedBackupClass) {
      setBackupSubjects([]);
      setBackupSubjectId('');
      setBackupSubjectsLoading(false);
      return;
    }

    let cancelled = false;
    setBackupSubjectsLoading(true);
    setBackupError(null);

    void listAccessibleSubjectsForBackup(selectedBackupClass, currentUserUid, isAdmin)
      .then((subs) => {
        if (cancelled) return;
        const sorted = [...subs].sort((a, b) => a.name.localeCompare(b.name, 'id'));
        setBackupSubjects(sorted);
        setBackupSubjectId((prev) => {
          if (prev && sorted.some((s) => s.id === prev)) return prev;
          if (defaultSubjectId && sorted.some((s) => s.id === defaultSubjectId)) {
            return defaultSubjectId;
          }
          return sorted[0]?.id || '';
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setBackupSubjects([]);
        setBackupSubjectId('');
        setBackupError(
          err instanceof Error ? err.message : 'Gagal memuat daftar mata pelajaran.',
        );
      })
      .finally(() => {
        if (!cancelled) setBackupSubjectsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, selectedBackupClass, currentUserUid, isAdmin, defaultSubjectId]);

  // Keep Restore cascading values valid when upper filters change
  useEffect(() => {
    if (!isOpen || !verifiedArchive) return;
    if (availableYears.length === 0) {
      setRestoreYear('');
      return;
    }
    if (!restoreYear || !availableYears.includes(restoreYear)) {
      const manifestYear = verifiedArchive.manifest.tahunAjaran;
      setRestoreYear(availableYears.includes(manifestYear) ? manifestYear : availableYears[0]);
    }
  }, [isOpen, verifiedArchive, availableYears, restoreYear]);

  useEffect(() => {
    if (!isOpen || !verifiedArchive) return;
    if (restoreAvailableSemesters.length === 0) {
      if (restoreSemester) setRestoreSemester('');
      return;
    }
    if (!restoreAvailableSemesters.includes(restoreSemester as AcademicSemester)) {
      const manifestSem = verifiedArchive.manifest.semester;
      setRestoreSemester(
        restoreAvailableSemesters.includes(manifestSem)
          ? manifestSem
          : restoreAvailableSemesters[0],
      );
    }
  }, [isOpen, verifiedArchive, restoreAvailableSemesters, restoreSemester]);

  useEffect(() => {
    if (!isOpen || !verifiedArchive) return;
    if (restoreAvailableClasses.length === 0) {
      if (restoreClassId) setRestoreClassId('');
      return;
    }
    if (!restoreAvailableClasses.some((cls) => cls.id === restoreClassId)) {
      const byId = restoreAvailableClasses.find(
        (cls) => cls.id === verifiedArchive.manifest.kelasId,
      );
      const byName = restoreAvailableClasses.find(
        (cls) =>
          cls.name.trim().toLowerCase() === verifiedArchive.manifest.namaKelas.trim().toLowerCase(),
      );
      setRestoreClassId((byId || byName || restoreAvailableClasses[0])?.id || '');
    }
  }, [isOpen, verifiedArchive, restoreAvailableClasses, restoreClassId]);

  // Fetch accessible subjects for selected Restore target class
  useEffect(() => {
    if (!isOpen || !verifiedArchive || !selectedRestoreClass) {
      setRestoreSubjects([]);
      setRestoreSubjectId('');
      setRestoreSubjectsLoading(false);
      return;
    }

    let cancelled = false;
    setRestoreSubjectsLoading(true);
    setRestoreError(null);

    void listAccessibleSubjectsForBackup(selectedRestoreClass, currentUserUid, isAdmin)
      .then((subs) => {
        if (cancelled) return;
        const sorted = [...subs].sort((a, b) => a.name.localeCompare(b.name, 'id'));
        setRestoreSubjects(sorted);
        setRestoreSubjectId((prev) => {
          if (prev && sorted.some((s) => s.id === prev)) return prev;
          const byId = sorted.find((s) => s.id === verifiedArchive.manifest.mapelId);
          if (byId) return byId.id;
          const byName = sorted.find(
            (s) =>
              s.name.trim().toLowerCase() ===
              verifiedArchive.manifest.namaMapel.trim().toLowerCase(),
          );
          if (byName) return byName.id;
          return sorted[0]?.id || '';
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setRestoreSubjects([]);
        setRestoreSubjectId('');
        setRestoreError(
          err instanceof Error ? err.message : 'Gagal memuat daftar mata pelajaran target.',
        );
      })
      .finally(() => {
        if (!cancelled) setRestoreSubjectsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, verifiedArchive, selectedRestoreClass, currentUserUid, isAdmin]);

  // ==================== HANDLERS ====================

  const handleStartBackup = async () => {
    if (!selectedBackupClass || !selectedBackupSubject || backupRunning) return;
    if (!isOnline) {
      setBackupError(
        'Koneksi internet diperlukan untuk mengambil data terbaru dan menyegel arsip backup.',
      );
      return;
    }

    setBackupRunning(true);
    setBackupError(null);
    setBackupResult(null);
    setBackupProgress({
      stage: 'collecting',
      percent: 5,
      message: 'Menyiapkan pengambilan data akademik...',
    });

    try {
      const result = await createAcademicBackupZip({
        schoolClass: selectedBackupClass,
        subject: selectedBackupSubject,
        includeAttachments,
        guruUid: currentUserUid,
        guruEmail: currentUserEmail,
        guruName: currentUserName,
        isAdmin,
        onProgress: (update) => setBackupProgress(update),
      });
      setBackupResult(result);
      emitSyncToast(
        `Arsip backup ${selectedBackupSubject.name} (${selectedBackupClass.name}) berhasil diunduh.`,
        'synced',
        0,
      );
    } catch (err) {
      setBackupError(
        err instanceof Error ? err.message : 'Terjadi kesalahan saat membuat arsip cadangan.',
      );
    } finally {
      setBackupRunning(false);
    }
  };

  const resetRestoreArchive = useCallback(() => {
    setVerifiedArchive(null);
    setVerifyError(null);
    setRestoreError(null);
    setRestoreResult(null);
    setRestoreProgress(null);
    setRestoreYear('');
    setRestoreSemester('');
    setRestoreClassId('');
    setRestoreSubjectId('');
    setRestoreSubjects([]);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  const handleInspectZipFile = useCallback(
    async (file: File) => {
      if (verifyingZip || restoreRunning) return;
      setVerifyingZip(true);
      setVerifyError(null);
      setRestoreError(null);
      setRestoreResult(null);
      setRestoreProgress(null);
      setVerifiedArchive(null);

      try {
        const verified = await inspectAndVerifyBackupZip({
          file,
          currentUserUid,
          isAdmin,
        });
        setVerifiedArchive(verified);

        // Pre-fill target cascading dropdowns to match manifest when available
        const m = verified.manifest;
        const matchingClass =
          accessibleClasses.find((cls) => cls.id === m.kelasId) ||
          accessibleClasses.find(
            (cls) =>
              cls.academicYear === m.tahunAjaran &&
              normalizeClassSemester(cls) === m.semester &&
              cls.name.trim().toLowerCase() === m.namaKelas.trim().toLowerCase(),
          );
        if (matchingClass) {
          setRestoreYear(matchingClass.academicYear);
          setRestoreSemester(normalizeClassSemester(matchingClass));
          setRestoreClassId(matchingClass.id);
        } else {
          setRestoreYear(availableYears.includes(m.tahunAjaran) ? m.tahunAjaran : availableYears[0] || '');
          setRestoreSemester(m.semester);
          setRestoreClassId('');
        }
      } catch (err) {
        setVerifyError(
          err instanceof Error
            ? err.message
            : 'Arsip cadangan tidak valid atau gagal melewati pemeriksaan integritas.',
        );
      } finally {
        setVerifyingZip(false);
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
      }
    },
    [verifyingZip, restoreRunning, currentUserUid, isAdmin, accessibleClasses, availableYears],
  );

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void handleInspectZipFile(file);
    }
  };

  const handleDropZoneDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingZip(false);
    if (isBusy) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleInspectZipFile(file);
    }
  };

  const executeRestore = async () => {
    if (!verifiedArchive || !selectedRestoreClass || !selectedRestoreSubject || restoreRunning) {
      return;
    }
    if (!isOnline) {
      setRestoreError(
        'Koneksi internet diperlukan untuk mengunggah lampiran dan menyinkronkan data pemulihan ke server.',
      );
      return;
    }

    setConfirmReplaceOpen(false);
    setRestoreRunning(true);
    setRestoreError(null);
    setRestoreResult(null);
    setRestoreProgress({
      stage: 'extracting',
      percent: 5,
      message: 'Mengekstrak arsip cadangan terverifikasi...',
    });

    try {
      const result = await restoreAcademicBackupArchive({
        verifiedArchive,
        targetClass: selectedRestoreClass,
        targetSubject: selectedRestoreSubject,
        mode: restoreMode,
        currentUserUid,
        isAdmin,
        onProgress: (update) => setRestoreProgress(update),
      });
      setRestoreResult(result);
      emitSyncToast(
        `Pemulihan data ${result.targetSubjectName} (${result.targetClassName}) selesai disinkronkan.`,
        'synced',
        0,
      );
      onRestoreComplete?.(selectedRestoreClass.id, selectedRestoreSubject.id);
    } catch (err) {
      setRestoreError(
        err instanceof Error
          ? err.message
          : 'Terjadi kesalahan saat memulihkan data dari arsip.',
      );
    } finally {
      setRestoreRunning(false);
    }
  };

  const handleRequestRestore = () => {
    if (!verifiedArchive || !selectedRestoreClass || !selectedRestoreSubject || restoreRunning) {
      return;
    }
    if (!isOnline) {
      setRestoreError(
        'Koneksi internet diperlukan untuk menjalankan proses pemulihan dan sinkronisasi.',
      );
      return;
    }
    if (restoreMode === 'replace') {
      setConfirmReplaceOpen(true);
      return;
    }
    void executeRestore();
  };

  const canStartBackup = Boolean(
    isOnline &&
      !backupRunning &&
      !backupSubjectsLoading &&
      backupYear &&
      backupSemester &&
      selectedBackupClass &&
      selectedBackupSubject,
  );

  const canStartRestore = Boolean(
    isOnline &&
      !restoreRunning &&
      !verifyingZip &&
      !restoreSubjectsLoading &&
      verifiedArchive &&
      restoreYear &&
      restoreSemester &&
      selectedRestoreClass &&
      selectedRestoreSubject,
  );

  const isTargetDifferentFromSource = Boolean(
    verifiedArchive &&
      selectedRestoreClass &&
      selectedRestoreSubject &&
      (verifiedArchive.manifest.kelasId !== selectedRestoreClass.id ||
        verifiedArchive.manifest.mapelId !== selectedRestoreSubject.id ||
        verifiedArchive.manifest.tahunAjaran !== selectedRestoreClass.academicYear ||
        verifiedArchive.manifest.semester !== normalizeClassSemester(selectedRestoreClass)),
  );

  return (
    <>
      <AnimatePresence>
        {isOpen && (
          <ModalOverlay
            key="backup-restore-modal"
            onBackdropClick={() => !isBusy && onClose()}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl"
          >
            {/* Header */}
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  <ArchiveRestore className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold font-display text-slate-900 dark:text-slate-100 truncate">
                    Cadangkan &amp; Pulihkan Data
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Tahun Ajaran · Semester · Kelas · Mata Pelajaran
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isBusy}
                onClick={onClose}
                aria-label="Tutup modal Cadangkan dan Pulihkan Data"
                className="w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Primary Tab Switcher */}
            <div className="shrink-0 px-5 pt-3.5 pb-3 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/60 dark:bg-slate-950/30">
              <AdaptiveTabGroup<ModalTab>
                items={MODAL_TABS}
                value={activeTab}
                onChange={(nextTab) => {
                  if (!isBusy) setActiveTab(nextTab);
                }}
                ariaLabel="Tab Cadangkan dan Pulihkan Data"
                fullWidth
                layoutGroupId="backup-restore-modal-tabs"
              />
            </div>

            {/* Body */}
            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
              {/* Offline Notice */}
              {!isOnline && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
                  <WifiOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <p className="leading-relaxed">
                    Perangkat sedang offline. Fitur cadangkan &amp; pulihkan memerlukan koneksi
                    internet untuk verifikasi keamanan server dan sinkronisasi data.
                  </p>
                </div>
              )}

              {/* ==================== TAB 1: BACKUP ==================== */}
              {activeTab === 'backup' && (
                <div className="space-y-4">
                  {accessibleClasses.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-6 text-center space-y-1.5">
                      <Layers className="w-7 h-7 text-slate-400 mx-auto" />
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Belum ada kelas yang dapat dicadangkan
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Tambahkan kelas dan mata pelajaran terlebih dahulu pada ruang kerja Anda.
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Cascading Scope Selector */}
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 p-4 space-y-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100">
                            Pilih Cakupan Data Backup
                          </h4>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            Wajib diisi berurutan
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                              1. Tahun Ajaran
                            </label>
                            <SeamlessSelect
                              ariaLabel="Pilih Tahun Ajaran Backup"
                              value={backupYear}
                              onChange={(val) => {
                                setBackupYear(val);
                                setBackupResult(null);
                                setBackupError(null);
                              }}
                              disabled={backupRunning}
                              placeholder="Pilih Tahun Ajaran"
                              options={availableYears.map((yr) => ({
                                value: yr,
                                label: yr,
                              }))}
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                              2. Semester
                            </label>
                            <SeamlessSelect
                              ariaLabel="Pilih Semester Backup"
                              value={backupSemester}
                              onChange={(val) => {
                                setBackupSemester(val);
                                setBackupResult(null);
                                setBackupError(null);
                              }}
                              disabled={backupRunning || !backupYear}
                              placeholder="Pilih Semester"
                              options={backupAvailableSemesters.map((sem) => ({
                                value: sem,
                                label: `Semester ${sem}`,
                              }))}
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                              3. Kelas
                            </label>
                            <SeamlessSelect
                              ariaLabel="Pilih Kelas Backup"
                              value={backupClassId}
                              onChange={(val) => {
                                setBackupClassId(val);
                                setBackupResult(null);
                                setBackupError(null);
                              }}
                              disabled={backupRunning || !backupSemester}
                              placeholder="Pilih Kelas"
                              options={backupAvailableClasses.map((cls) => ({
                                value: cls.id,
                                label: cls.name,
                                sublabel: cls.majorName || cls.homeroomTeacher || undefined,
                              }))}
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                              4. Mata Pelajaran (Mapel)
                            </label>
                            <SeamlessSelect
                              ariaLabel="Pilih Mata Pelajaran Backup"
                              value={backupSubjectId}
                              onChange={(val) => {
                                setBackupSubjectId(val);
                                setBackupResult(null);
                                setBackupError(null);
                              }}
                              disabled={backupRunning || !backupClassId}
                              loading={backupSubjectsLoading}
                              placeholder={
                                backupSubjectsLoading
                                  ? 'Memuat mapel...'
                                  : backupSubjects.length === 0
                                    ? 'Belum ada mapel di kelas ini'
                                    : 'Pilih Mapel'
                              }
                              options={backupSubjects.map((sub) => ({
                                value: sub.id,
                                label: sub.name,
                                sublabel: `KKM ${sub.kkm}`,
                              }))}
                            />
                          </div>
                        </div>

                        <p className="pt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                          Mencakup: Bab &amp; Materi · Aktivitas, Tugas &amp; Bank Soal · Nilai
                          Formatif &amp; Sumatif · Absensi H/S/I/A/B. Arsip disegel secara
                          kriptografis agar tidak dapat dimodifikasi.
                        </p>
                      </div>

                      {/* Attachment Checkbox */}
                      <label className="flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 px-4 py-3 cursor-pointer hover:border-slate-300 dark:hover:border-slate-700 transition-colors">
                        <input
                          type="checkbox"
                          checked={includeAttachments}
                          disabled={backupRunning}
                          onChange={(e) => setIncludeAttachments(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-teal-600 focus:ring-teal-500 cursor-pointer shrink-0"
                        />
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                            <Paperclip className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                            <span>Sertakan file lampiran (gambar/dokumen dari Cloudinary)</span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                            {includeAttachments
                              ? 'Seluruh foto dokumentasi dan dokumen asli akan diunduh ke folder files/ di dalam .zip.'
                              : 'Hanya mencadangkan data teks & nilai (proses lebih cepat dan ukuran file sangat kecil).'}
                          </p>
                        </div>
                      </label>

                      {/* Backup Progress */}
                      {backupRunning && backupProgress && (
                        <div className="rounded-xl border border-teal-200/80 dark:border-teal-800/60 bg-teal-50/50 dark:bg-teal-950/25 p-4 space-y-2.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-teal-800 dark:text-teal-200 flex items-center gap-2 min-w-0">
                              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                              <span className="truncate">{backupProgress.message}</span>
                            </span>
                            <span className="font-bold text-teal-700 dark:text-teal-300 tabular-nums shrink-0">
                              {Math.round(backupProgress.percent)}%
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-teal-100 dark:bg-teal-950/80 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-teal-600 dark:bg-teal-500 transition-all duration-300"
                              style={{ width: `${Math.min(100, Math.max(4, backupProgress.percent))}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {/* Backup Success Summary */}
                      {!backupRunning && backupResult && (
                        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/60 dark:bg-emerald-950/25 p-4 space-y-2">
                          <div className="flex items-start gap-2.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                            <div className="min-w-0 space-y-1 flex-1">
                              <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                                Arsip cadangan berhasil dibuat &amp; diunduh
                              </p>
                              <p className="text-[11px] font-mono text-emerald-800 dark:text-emerald-300 break-all">
                                {backupResult.fileName}
                              </p>
                              <p className="text-[11px] text-emerald-700 dark:text-emerald-300/90 tabular-nums">
                                {formatArchiveSize(backupResult.archiveBytes)} ·{' '}
                                {backupResult.manifest.jumlahDokumen} dokumen (
                                {backupResult.manifest.rincianDokumen.chapters} bab,{' '}
                                {backupResult.manifest.rincianDokumen.activities} aktivitas,{' '}
                                {backupResult.manifest.rincianDokumen.studentGrades} rekaman nilai,{' '}
                                {backupResult.manifest.rincianDokumen.attendanceSessions} sesi absensi)
                                {backupResult.manifest.sertakanLampiran
                                  ? ` · ${backupResult.manifest.jumlahLampiran} lampiran`
                                  : ' · Data teks saja'}
                              </p>
                            </div>
                          </div>
                          {backupResult.attachmentWarnings.length > 0 && (
                            <div className="pt-2 border-t border-emerald-200/70 dark:border-emerald-800/50 text-[11px] text-amber-700 dark:text-amber-300 space-y-0.5">
                              <p className="font-semibold">
                                Catatan lampiran ({backupResult.attachmentWarnings.length}):
                              </p>
                              {backupResult.attachmentWarnings.slice(0, 3).map((warn, idx) => (
                                <p key={idx} className="truncate">
                                  · {warn}
                                </p>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Backup Error */}
                      {backupError && (
                        <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/35 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span className="leading-relaxed">{backupError}</span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* ==================== TAB 2: RESTORE ==================== */}
              {activeTab === 'restore' && (
                <div className="space-y-4">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".zip,application/zip"
                    onChange={handleFileInputChange}
                    className="hidden"
                  />

                  {/* Dropzone when no verified archive is loaded */}
                  {!verifiedArchive && !verifyingZip && (
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (!isBusy) setIsDraggingZip(true);
                      }}
                      onDragLeave={(e) => {
                        e.preventDefault();
                        setIsDraggingZip(false);
                      }}
                      onDrop={handleDropZoneDrop}
                      onClick={() => !isBusy && fileInputRef.current?.click()}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if ((e.key === 'Enter' || e.key === ' ') && !isBusy) {
                          e.preventDefault();
                          fileInputRef.current?.click();
                        }
                      }}
                      className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors cursor-pointer ${
                        isDraggingZip
                          ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30'
                          : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/40 hover:border-indigo-400 dark:hover:border-indigo-600'
                      }`}
                    >
                      <div className="w-11 h-11 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center mx-auto mb-3 text-indigo-600 dark:text-indigo-400">
                        <FileArchive className="w-5 h-5" />
                      </div>
                      <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                        Tarik &amp; lepas file arsip <span className="font-mono">.zip</span> di sini
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        atau klik untuk memilih file backup SIAKAD Presisi (maks. 50 MB)
                      </p>
                      <p className="text-[10.5px] text-slate-400 dark:text-slate-500 mt-2.5">
                        Arsip akan diperiksa keaslian &amp; integritasnya sebelum pemulihan dibuka.
                      </p>
                    </div>
                  )}

                  {/* Verifying Spinner */}
                  {verifyingZip && (
                    <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/50 dark:bg-indigo-950/25 p-5 flex items-center gap-3">
                      <Loader2 className="w-5 h-5 text-indigo-600 dark:text-indigo-400 animate-spin shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
                          Memverifikasi integritas arsip cadangan...
                        </p>
                        <p className="text-[11px] text-indigo-700 dark:text-indigo-300/90 mt-0.5">
                          Memeriksa struktur ZIP, sidik jari SHA-256 seluruh file, dan segel server.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Verification Error */}
                  {verifyError && (
                    <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/35 p-4 flex items-start gap-3">
                      <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-xs font-bold text-rose-800 dark:text-rose-200">
                          Arsip ditolak — Gagal verifikasi
                        </p>
                        <p className="text-[11.5px] text-rose-700 dark:text-rose-300 leading-relaxed">
                          {verifyError}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Verified Archive Summary + Restore Configuration */}
                  {verifiedArchive && (
                    <>
                      {/* Verified Summary Card */}
                      <div className="rounded-xl border border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                                Arsip Terverifikasi Asli &amp; Utuh
                              </p>
                              <p className="text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate mt-0.5">
                                {verifiedArchive.fileName} ·{' '}
                                {formatArchiveSize(verifiedArchive.fileSizeBytes)}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={restoreRunning}
                            onClick={resetRestoreArchive}
                            className="shrink-0 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                          >
                            Ganti File
                          </button>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 pt-2.5 border-t border-emerald-200/70 dark:border-emerald-800/50 text-[11px]">
                          <div>
                            <span className="block text-slate-500 dark:text-slate-400">
                              Tahun Ajaran
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                              {verifiedArchive.manifest.tahunAjaran}
                            </span>
                          </div>
                          <div>
                            <span className="block text-slate-500 dark:text-slate-400">
                              Semester
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {verifiedArchive.manifest.semester}
                            </span>
                          </div>
                          <div>
                            <span className="block text-slate-500 dark:text-slate-400">Kelas</span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {verifiedArchive.manifest.namaKelas}
                            </span>
                          </div>
                          <div>
                            <span className="block text-slate-500 dark:text-slate-400">
                              Mata Pelajaran
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {verifiedArchive.manifest.namaMapel}
                            </span>
                          </div>
                          <div>
                            <span className="block text-slate-500 dark:text-slate-400">
                              Tanggal Backup
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                              {formatBackupDateId(verifiedArchive.manifest.tanggalBackup)}
                            </span>
                          </div>
                          <div>
                            <span className="block text-slate-500 dark:text-slate-400">
                              Dokumen &amp; Lampiran
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                              {verifiedArchive.manifest.jumlahDokumen} dok ·{' '}
                              {verifiedArchive.manifest.sertakanLampiran
                                ? `${verifiedArchive.manifest.jumlahLampiran} file`
                                : 'teks saja'}
                            </span>
                          </div>
                        </div>

                        <p className="text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                          Rincian: {verifiedArchive.manifest.rincianDokumen.chapters} bab ·{' '}
                          {verifiedArchive.manifest.rincianDokumen.activities} aktivitas ·{' '}
                          {verifiedArchive.manifest.rincianDokumen.studentGrades} rekaman nilai ·{' '}
                          {verifiedArchive.manifest.rincianDokumen.attendanceSessions} sesi absensi
                        </p>
                      </div>

                      {/* Target Pemulihan */}
                      {accessibleClasses.length === 0 ? (
                        <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 text-xs text-amber-800 dark:text-amber-200">
                          Anda belum memiliki kelas target yang dapat ditulisi. Buat kelas dan mata
                          pelajaran terlebih dahulu sebelum memulihkan data.
                        </div>
                      ) : (
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 p-4 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100">
                              Target Pemulihan
                            </h4>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              Bisa diarahkan ke kelas/semester lain
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                Tahun Ajaran Target
                              </label>
                              <SeamlessSelect
                                ariaLabel="Pilih Tahun Ajaran Target Pemulihan"
                                value={restoreYear}
                                onChange={(val) => {
                                  setRestoreYear(val);
                                  setRestoreResult(null);
                                  setRestoreError(null);
                                }}
                                disabled={restoreRunning}
                                placeholder="Pilih Tahun Ajaran"
                                options={availableYears.map((yr) => ({
                                  value: yr,
                                  label: yr,
                                }))}
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                Semester Target
                              </label>
                              <SeamlessSelect
                                ariaLabel="Pilih Semester Target Pemulihan"
                                value={restoreSemester}
                                onChange={(val) => {
                                  setRestoreSemester(val);
                                  setRestoreResult(null);
                                  setRestoreError(null);
                                }}
                                disabled={restoreRunning || !restoreYear}
                                placeholder="Pilih Semester"
                                options={restoreAvailableSemesters.map((sem) => ({
                                  value: sem,
                                  label: `Semester ${sem}`,
                                }))}
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                Kelas Target
                              </label>
                              <SeamlessSelect
                                ariaLabel="Pilih Kelas Target Pemulihan"
                                value={restoreClassId}
                                onChange={(val) => {
                                  setRestoreClassId(val);
                                  setRestoreResult(null);
                                  setRestoreError(null);
                                }}
                                disabled={restoreRunning || !restoreSemester}
                                placeholder="Pilih Kelas"
                                options={restoreAvailableClasses.map((cls) => ({
                                  value: cls.id,
                                  label: cls.name,
                                  sublabel: cls.majorName || cls.homeroomTeacher || undefined,
                                }))}
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                Mapel Target
                              </label>
                              <SeamlessSelect
                                ariaLabel="Pilih Mapel Target Pemulihan"
                                value={restoreSubjectId}
                                onChange={(val) => {
                                  setRestoreSubjectId(val);
                                  setRestoreResult(null);
                                  setRestoreError(null);
                                }}
                                disabled={restoreRunning || !restoreClassId}
                                loading={restoreSubjectsLoading}
                                placeholder={
                                  restoreSubjectsLoading
                                    ? 'Memuat mapel...'
                                    : restoreSubjects.length === 0
                                      ? 'Belum ada mapel di kelas ini'
                                      : 'Pilih Mapel'
                                }
                                options={restoreSubjects.map((sub) => ({
                                  value: sub.id,
                                  label: sub.name,
                                  sublabel: `KKM ${sub.kkm}`,
                                }))}
                              />
                            </div>
                          </div>

                          {isTargetDifferentFromSource &&
                            selectedRestoreClass &&
                            selectedRestoreSubject && (
                              <p className="text-[11px] text-indigo-700 dark:text-indigo-300 leading-relaxed pt-0.5">
                                Menyalin data dari{' '}
                                <span className="font-semibold">
                                  {verifiedArchive.manifest.namaMapel} ·{' '}
                                  {verifiedArchive.manifest.namaKelas}
                                </span>{' '}
                                ke{' '}
                                <span className="font-semibold">
                                  {selectedRestoreSubject.name} · {selectedRestoreClass.name} (
                                  {selectedRestoreClass.academicYear}{' '}
                                  {normalizeClassSemester(selectedRestoreClass)})
                                </span>
                                .
                              </p>
                            )}
                        </div>
                      )}

                      {/* Mode Pemulihan */}
                      <div className="space-y-2">
                        <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100">
                          Mode Pemulihan
                        </h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            disabled={restoreRunning}
                            onClick={() => setRestoreMode('merge')}
                            className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer disabled:opacity-50 ${
                              restoreMode === 'merge'
                                ? 'border-teal-600 dark:border-teal-500 bg-teal-50/60 dark:bg-teal-950/30'
                                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 hover:border-slate-300 dark:hover:border-slate-700'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                Gabung (Merge / Upsert)
                              </span>
                              <span
                                className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                                  restoreMode === 'merge'
                                    ? 'border-teal-600 bg-teal-600 text-white'
                                    : 'border-slate-300 dark:border-slate-600'
                                }`}
                              >
                                {restoreMode === 'merge' && <Check className="w-2.5 h-2.5" />}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed mt-1">
                              Menambahkan atau memperbarui data arsip tanpa menghapus data terbaru
                              yang sudah ada di target.
                            </p>
                          </button>

                          <button
                            type="button"
                            disabled={restoreRunning}
                            onClick={() => setRestoreMode('replace')}
                            className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer disabled:opacity-50 ${
                              restoreMode === 'replace'
                                ? 'border-rose-600 dark:border-rose-500 bg-rose-50/60 dark:bg-rose-950/30'
                                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 hover:border-slate-300 dark:hover:border-slate-700'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                Timpa (Replace)
                              </span>
                              <span
                                className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                                  restoreMode === 'replace'
                                    ? 'border-rose-600 bg-rose-600 text-white'
                                    : 'border-slate-300 dark:border-slate-600'
                                }`}
                              >
                                {restoreMode === 'replace' && <Check className="w-2.5 h-2.5" />}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed mt-1">
                              Menghapus data lama pada target lalu menggantinya penuh dengan isi
                              arsip cadangan ini.
                            </p>
                          </button>
                        </div>
                      </div>

                      {/* Step-by-step Progress */}
                      {(restoreRunning || restoreProgress) && (
                        <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-800/60 bg-indigo-50/40 dark:bg-indigo-950/25 p-4 space-y-3">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {RESTORE_STEP_ORDER.map((step, idx) => {
                              const currentIdx = restoreProgress
                                ? getRestoreStepIndex(restoreProgress.stage)
                                : 0;
                              const isCompleted =
                                restoreProgress?.stage === 'done' || idx < currentIdx;
                              const isCurrent =
                                restoreProgress?.stage !== 'done' && idx === currentIdx;
                              return (
                                <div
                                  key={step.id}
                                  className={`flex items-center gap-1.5 text-[11px] font-semibold ${
                                    isCompleted
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : isCurrent
                                        ? 'text-indigo-700 dark:text-indigo-300'
                                        : 'text-slate-400 dark:text-slate-500'
                                  }`}
                                >
                                  {isCompleted ? (
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                  ) : isCurrent ? (
                                    <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                                  ) : (
                                    <span className="w-3.5 h-3.5 rounded-full border border-current flex items-center justify-center text-[9px] shrink-0 tabular-nums">
                                      {idx + 1}
                                    </span>
                                  )}
                                  <span className="truncate">{step.label}</span>
                                </div>
                              );
                            })}
                          </div>

                          {restoreProgress && (
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2 text-[11.5px]">
                                <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                                  {restoreProgress.message}
                                </span>
                                <span className="font-bold text-indigo-700 dark:text-indigo-300 tabular-nums shrink-0">
                                  {Math.round(restoreProgress.percent)}%
                                </span>
                              </div>
                              <div className="h-2 w-full rounded-full bg-indigo-100 dark:bg-indigo-950/80 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    restoreProgress.stage === 'done'
                                      ? 'bg-emerald-600 dark:bg-emerald-500'
                                      : 'bg-indigo-600 dark:bg-indigo-500'
                                  }`}
                                  style={{
                                    width: `${Math.min(100, Math.max(4, restoreProgress.percent))}%`,
                                  }}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Restore Success Result */}
                      {!restoreRunning && restoreResult && (
                        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/60 dark:bg-emerald-950/25 p-4 space-y-1.5">
                          <div className="flex items-start gap-2.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                            <div className="min-w-0 space-y-1 flex-1">
                              <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                                Pemulihan selesai &amp; data telah disinkronkan
                              </p>
                              <p className="text-[11px] text-emerald-800 dark:text-emerald-300">
                                Target: {restoreResult.targetSubjectName} ·{' '}
                                {restoreResult.targetClassName} ({restoreResult.targetAcademicYear}{' '}
                                {restoreResult.targetSemester}) · Mode{' '}
                                {restoreResult.mode === 'replace' ? 'Timpa' : 'Gabung'}
                              </p>
                              <p className="text-[11px] text-emerald-700 dark:text-emerald-300/90 tabular-nums">
                                {restoreResult.restoredCounts.chapters} bab ·{' '}
                                {restoreResult.restoredCounts.activities} aktivitas ·{' '}
                                {restoreResult.restoredCounts.studentGrades} nilai ·{' '}
                                {restoreResult.restoredCounts.attendanceSessions} sesi absensi ·{' '}
                                {restoreResult.restoredCounts.attachmentsUploaded} lampiran terunggah
                              </p>
                            </div>
                          </div>
                          {restoreResult.attachmentWarnings.length > 0 && (
                            <div className="pt-2 border-t border-emerald-200/70 dark:border-emerald-800/50 text-[11px] text-amber-700 dark:text-amber-300 space-y-0.5">
                              <p className="font-semibold">
                                Catatan lampiran ({restoreResult.attachmentWarnings.length}):
                              </p>
                              {restoreResult.attachmentWarnings.slice(0, 3).map((warn, idx) => (
                                <p key={idx} className="truncate">
                                  · {warn}
                                </p>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Restore Error */}
                      {restoreError && (
                        <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/35 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span className="leading-relaxed">{restoreError}</span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="shrink-0 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={onClose}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                Tutup
              </button>

              {activeTab === 'backup' ? (
                <button
                  type="button"
                  disabled={!canStartBackup}
                  onClick={() => void handleStartBackup()}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-45 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {backupRunning ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <Download className="w-4 h-4 shrink-0" />
                  )}
                  <span>{backupRunning ? 'Memproses Backup...' : 'Mulai Backup (.zip)'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!canStartRestore}
                  onClick={handleRequestRestore}
                  className={`min-h-[40px] px-4 py-2 rounded-xl border disabled:opacity-45 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                    restoreMode === 'replace'
                      ? 'border-rose-700 dark:border-rose-600 bg-rose-600 hover:bg-rose-700'
                      : 'border-indigo-700 dark:border-indigo-600 bg-indigo-600 hover:bg-indigo-700'
                  }`}
                >
                  {restoreRunning ? (
                    <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <FolderSync className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {restoreRunning ? 'Memulihkan Data...' : 'Mulai Pulihkan & Sinkronkan'}
                  </span>
                </button>
              )}
            </div>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* Confirmation Modal for Replace Mode */}
      <AnimatePresence>
        {confirmReplaceOpen && selectedRestoreClass && selectedRestoreSubject && (
          <ModalOverlay
            key="confirm-replace-restore-modal"
            onBackdropClick={() => !restoreRunning && setConfirmReplaceOpen(false)}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/70 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h4 className="text-sm font-bold font-display text-slate-900 dark:text-slate-100">
                  Konfirmasi Timpa Data Target
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Tindakan ini mengganti seluruh data lama pada target
                </p>
              </div>
            </div>

            <div className="px-5 py-4 space-y-3 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              <p>
                Mode <strong>Timpa (Replace)</strong> akan menghapus seluruh bab, materi, aktivitas,
                lampiran, nilai, dan catatan absensi yang saat ini ada pada target berikut, lalu
                menggantinya dengan isi arsip cadangan:
              </p>

              <div className="rounded-xl border border-rose-200/80 dark:border-rose-800/60 bg-rose-50/50 dark:bg-rose-950/25 px-3.5 py-3 space-y-1 text-[11.5px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Tahun Ajaran</span>
                  <span className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    {selectedRestoreClass.academicYear}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Semester</span>
                  <span className="font-bold text-slate-900 dark:text-slate-100">
                    {normalizeClassSemester(selectedRestoreClass)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Kelas</span>
                  <span className="font-bold text-slate-900 dark:text-slate-100">
                    {selectedRestoreClass.name}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Mata Pelajaran</span>
                  <span className="font-bold text-slate-900 dark:text-slate-100">
                    {selectedRestoreSubject.name}
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Data kelas atau mata pelajaran lain tidak akan terpengaruh. Pastikan Anda sudah
                memiliki cadangan jika masih membutuhkan data sebelumnya.
              </p>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={restoreRunning}
                onClick={() => setConfirmReplaceOpen(false)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={restoreRunning}
                onClick={() => void executeRestore()}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-rose-700 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Ya, Timpa &amp; Pulihkan</span>
              </button>
            </div>
          </ModalOverlay>
        )}
      </AnimatePresence>
    </>
  );
};
