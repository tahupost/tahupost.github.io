import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Award,
  BookOpen,
  CalendarCheck,
  Camera,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  GraduationCap,
  Layers,
  Link2,
  Lock,
  Maximize2,
  Moon,
  Paperclip,
  RefreshCw,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { INDICATOR_SPRING, ModalOverlay, SUBTAB_TRANSITION } from './MotionPrimitives';
import { DocumentPreviewModal, DocumentPreviewPayload } from './DocumentPreviewModal';
import { LinkPreviewCard } from './LinkPreviewCard';
import { StudentReportCardPreview } from './StudentReportCardPreview';
import { isSafeHttpUrl } from '../lib/linkPreviewClient';
import {
  getPublicSharedAcademicLink,
  listPublicSchoolExcelFormats,
} from '../services/academicService';
import { fetchSharedActivityAssetBlob } from '../lib/cloudinaryClient';
import { formatBytesId } from '../lib/fileCompression';
import { useAdaptiveNameTier, useStickyTableScroll } from '../hooks/useTableInteractions';
import { syncStatusBarWithHeader } from '../utils/statusBarSync';
import { NotFoundView } from './NotFoundView';
import {
  AttendanceSession,
  AttendanceStatus,
  SchoolExcelFormat,
  SharedAcademicLink,
  SharedActivitySnapshot,
  computeAttendanceSummary,
  computeAverage,
  computeSemesterAverage,
  formatAcademicYearWithSemester,
  formatAdaptiveStudentName,
  formatBabText,
  formatShortDateId,
  getCompletionStatus,
  isDailyActivity,
  isMidSemesterActivity,
  isSemesterExamActivity,
} from '../types/academic';

interface Props {
  shortId: string;
}

type StudentTab = 'attendance' | 'grades' | 'combined' | 'reportCard';

const STATUS_BADGE: Record<AttendanceStatus, string> = {
  H: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  I: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
  S: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  A: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
  B: 'bg-fuchsia-50 text-fuchsia-800 border-fuchsia-200 dark:bg-fuchsia-950/50 dark:text-fuchsia-300 dark:border-fuchsia-800',
};

/**
 * Isolated scroll container so each tab under AnimatePresence mode="wait"
 * mounts its own ref + sticky-scroll listeners cleanly (preventing detached
 * exit nodes from locking window scroll or breaking sticky-col-shadow).
 */
const StickyTableScrollContainer: React.FC<{
  reattachKey?: string;
  children: React.ReactNode;
}> = ({ reattachKey, children }) => {
  const localScrollRef = useRef<HTMLDivElement>(null);
  useStickyTableScroll(localScrollRef, reattachKey);
  return (
    <div
      ref={localScrollRef}
      className="overflow-auto max-h-[max(16rem,calc(100dvh-7.75rem-env(safe-area-inset-top,0px)))] academic-scroll"
    >
      {children}
    </div>
  );
};

export const SharedStudentView: React.FC<Props> = ({ shortId }) => {
  const adaptiveNameTier = useAdaptiveNameTier();
  const [link, setLink] = useState<SharedAcademicLink | null>(null);
  const [status, setStatus] = useState<'loading' | 'ok' | 'not_found' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [activeTab, setActiveTab] = useState<StudentTab>('grades');
  const [schoolFormats, setSchoolFormats] = useState<SchoolExcelFormat[]>([]);
  const [loadingFormats, setLoadingFormats] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [darkMode, setDarkMode] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
  );

  // Student Activity Documentation & Private Attachment Modal
  const [selectedDocActivity, setSelectedDocActivity] = useState<SharedActivitySnapshot | null>(null);
  const [sharedPhotoUrl, setSharedPhotoUrl] = useState('');
  const sharedPhotoRevokeRef = useRef<(() => void) | null>(null);
  const [loadingSharedPhoto, setLoadingSharedPhoto] = useState(false);
  const [sharedDocError, setSharedDocError] = useState<string | null>(null);
  const [openingSharedDoc, setOpeningSharedDoc] = useState(false);
  const [downloadingSharedDoc, setDownloadingSharedDoc] = useState(false);
  const [docPreview, setDocPreview] = useState<DocumentPreviewPayload | null>(null);

  useEffect(() => {
    return () => {
      sharedPhotoRevokeRef.current?.();
    };
  }, []);

  const hasActivityAttachment = useCallback(
    (act: SharedActivitySnapshot): boolean => {
      const meta = link?.activityDocsMeta?.[act.id];
      return Boolean(
        act.hasPhoto ||
          act.hasDocFile ||
          act.hasLink ||
          (act.docText && act.docText.trim().length > 0) ||
          meta?.hasPhoto ||
          meta?.hasDocFile ||
          meta?.hasLink ||
          meta?.docLinkUrl ||
          meta?.docText,
      );
    },
    [link],
  );

  const closeActivityDocModal = () => {
    sharedPhotoRevokeRef.current?.();
    sharedPhotoRevokeRef.current = null;
    setSharedPhotoUrl('');
    setSharedDocError(null);
    setSelectedDocActivity(null);
  };

  const openActivityDocModal = async (act: SharedActivitySnapshot) => {
    sharedPhotoRevokeRef.current?.();
    sharedPhotoRevokeRef.current = null;
    setSharedPhotoUrl('');
    setSharedDocError(null);
    setSelectedDocActivity(act);

    const meta = link?.activityDocsMeta?.[act.id];
    if (link && meta?.photoCloudinaryPublicId) {
      setLoadingSharedPhoto(true);
      try {
        const { blob } = await fetchSharedActivityAssetBlob({
          shortId: link.shortId,
          activityId: act.id,
          kind: 'photo',
          disposition: 'inline',
        });
        const objUrl = URL.createObjectURL(blob);
        sharedPhotoRevokeRef.current = () => URL.revokeObjectURL(objUrl);
        setSharedPhotoUrl(objUrl);
      } catch (err) {
        setSharedDocError(
          err instanceof Error ? err.message : 'Gagal memuat foto dokumentasi aktivitas.',
        );
      } finally {
        setLoadingSharedPhoto(false);
      }
    } else {
      setLoadingSharedPhoto(false);
    }
  };

  const handleSharedDocAction = async (
    act: SharedActivitySnapshot,
    mode: 'preview' | 'download',
  ) => {
    if (!link) return;
    const meta = link.activityDocsMeta?.[act.id];
    if (!meta?.docFileCloudinaryPublicId || !meta.docFileName) return;

    setSharedDocError(null);
    if (mode === 'preview') setOpeningSharedDoc(true);
    else setDownloadingSharedDoc(true);

    try {
      const { blob, contentType, decompressedFromGzip } = await fetchSharedActivityAssetBlob({
        shortId: link.shortId,
        activityId: act.id,
        kind: 'document',
        disposition: mode === 'preview' ? 'inline' : 'attachment',
      });

      if (mode === 'preview') {
        setDocPreview({
          fileName: meta.docFileName,
          mimeType: meta.docFileMimeType || contentType || 'application/octet-stream',
          blob,
          originalSize: meta.docFileOriginalSize,
          storedSize: meta.docFileStoredSize,
          decompressedFromGzip,
          storageProvider: 'cloudinary',
        });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = meta.docFileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }
    } catch (err) {
      setSharedDocError(
        err instanceof Error ? err.message : 'Gagal mengambil atau mendekode dokumen lampiran.',
      );
    } finally {
      if (mode === 'preview') setOpeningSharedDoc(false);
      else setDownloadingSharedDoc(false);
    }
  };

  const toggleTheme = () => {
    const next = !darkMode;
    setDarkMode(next);
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', next);
      try {
        localStorage.setItem('siakad_theme', next ? 'dark' : 'light');
      } catch {
        // ignore
      }
      syncStatusBarWithHeader();
    }
  };

  const loadData = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) setRefreshing(true);
      else setStatus('loading');
      setLoadingFormats(true);

      const [res, formats] = await Promise.all([
        getPublicSharedAcademicLink(shortId, isManualRefresh),
        listPublicSchoolExcelFormats(isManualRefresh),
      ]);
      setSchoolFormats(formats);
      setLoadingFormats(false);

      if (res.status === 'ok') {
        setLink(res.data);
        setStatus('ok');
        const vis = res.data.visibility;
        const canShowReportCard =
          vis.reportCard === true ||
          (vis.reportCard !== false && formats.length > 0);
        setActiveTab((prev) => {
          if (prev === 'reportCard' && canShowReportCard) return prev;
          if (prev !== 'reportCard' && vis[prev]) return prev;
          if (vis.attendance) return 'attendance';
          if (vis.grades) return 'grades';
          if (vis.combined) return 'combined';
          if (canShowReportCard) return 'reportCard';
          return 'grades';
        });
      } else if (res.status === 'not_found') {
        setLink(null);
        setStatus('not_found');
      } else {
        setErrorMsg(res.message || 'Gagal memuat laporan.');
        setStatus('error');
      }
      setRefreshing(false);
    },
    [shortId],
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const showReportCardTab = useMemo(() => {
    if (!link) return false;
    if (link.visibility.reportCard === false) return false;
    if (link.visibility.reportCard === true) return true;
    return loadingFormats || schoolFormats.length > 0;
  }, [link, loadingFormats, schoolFormats.length]);

  const availableTabs = useMemo(() => {
    if (!link) return [] as { id: StudentTab; label: string; icon: React.ComponentType<{ className?: string }> }[];
    const tabs: { id: StudentTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [];
    if (link.visibility.attendance) {
      tabs.push({ id: 'attendance', label: 'Daftar Hadir', icon: CalendarCheck });
    }
    if (link.visibility.grades) {
      tabs.push({ id: 'grades', label: 'Penilaian', icon: BookOpen });
    }
    if (link.visibility.combined) {
      tabs.push({ id: 'combined', label: 'Rekap Gabungan', icon: Layers });
    }
    if (showReportCardTab) {
      tabs.push({ id: 'reportCard', label: 'Nilai Rapor', icon: Award });
    }
    return tabs;
  }, [link, showReportCardTab]);

  const kkm = link?.meta?.kkm || 75;

  const filteredStudents = useMemo(() => {
    if (!link) return [];
    const q = searchQuery.trim().toLowerCase();
    return link.students.filter(
      (s) => !q || s.name.toLowerCase().includes(q) || s.nis.toLowerCase().includes(q),
    );
  }, [link, searchQuery]);

  const sortedChapters = useMemo(
    () => [...(link?.chapters || [])].sort((a, b) => a.orderIndex - b.orderIndex),
    [link],
  );

  const sortedActivities = useMemo(
    () =>
      [...(link?.activities || [])].sort(
        (a, b) => a.orderIndex - b.orderIndex || a.date.localeCompare(b.date),
      ),
    [link],
  );

  const dailyActivities = useMemo(
    () => sortedActivities.filter((a) => isDailyActivity(a)),
    [sortedActivities],
  );

  const chapterActsMap = useMemo(() => {
    const map: Record<string, typeof sortedActivities> = {};
    sortedChapters.forEach((c) => {
      map[c.id] = [];
    });
    dailyActivities.forEach((a) => {
      if (map[a.chapterId]) map[a.chapterId].push(a);
    });
    return map;
  }, [sortedChapters, dailyActivities]);

  const midActivities = useMemo(
    () => sortedActivities.filter((a) => isMidSemesterActivity(a)),
    [sortedActivities],
  );
  const semActivities = useMemo(
    () => sortedActivities.filter((a) => isSemesterExamActivity(a)),
    [sortedActivities],
  );

  const sortedSessions = useMemo(
    () =>
      [...(link?.sessions || [])]
        .sort((a, b) => a.meetingNumber - b.meetingNumber || a.date.localeCompare(b.date))
        .map((s) => ({
          ...s,
          classId: link?.classId || '',
          subjectId: link?.subjectId || '',
          createdBy: '',
        })) as AttendanceSession[],
    [link],
  );

  // Combined Recap source (uses combined snapshots when distinct, else main snapshots)
  const combinedSource = useMemo(() => {
    if (!link) {
      return {
        students: [],
        chapters: [],
        activities: [],
        grades: {},
        sessions: [] as AttendanceSession[],
      };
    }
    const useDistinct = Boolean(link.combinedStudents && link.combinedStudents.length > 0);
    const studentsList = useDistinct ? link.combinedStudents! : link.students;
    const chaptersList = useDistinct ? link.combinedChapters || [] : link.chapters;
    const activitiesList = useDistinct ? link.combinedActivities || [] : link.activities;
    const gradesMap = useDistinct ? link.combinedGrades || {} : link.grades;
    const sessionsList = useDistinct ? link.combinedSessions || [] : link.sessions;

    return {
      students: studentsList,
      chapters: [...chaptersList].sort((a, b) => a.orderIndex - b.orderIndex),
      activities: [...activitiesList].sort(
        (a, b) => a.orderIndex - b.orderIndex || a.date.localeCompare(b.date),
      ),
      grades: gradesMap,
      sessions: [...sessionsList]
        .sort((a, b) => a.meetingNumber - b.meetingNumber || a.date.localeCompare(b.date))
        .map((s) => ({
          ...s,
          classId: link.classId,
          subjectId: link.subjectId,
          createdBy: '',
        })) as AttendanceSession[],
    };
  }, [link]);

  const combinedRows = useMemo(() => {
    if (!link) return [];
    const weights = link.meta.weights || {
      attendance: 15,
      daily: 35,
      midSemester: 25,
      semester: 25,
    };
    const dailyActs = combinedSource.activities.filter((a) => isDailyActivity(a));
    const midActs = combinedSource.activities.filter((a) => isMidSemesterActivity(a));
    const semActs = combinedSource.activities.filter((a) => isSemesterExamActivity(a));
    const q = searchQuery.trim().toLowerCase();

    return combinedSource.students
      .filter((stu) => !q || stu.name.toLowerCase().includes(q) || stu.nis.toLowerCase().includes(q))
      .map((stu) => {
        const att = computeAttendanceSummary(stu.id, combinedSource.sessions);
        const stuScores = combinedSource.grades[stu.id] || {};
        const chapterAvgs: Record<string, number | null> = {};
        combinedSource.chapters.forEach((ch) => {
          const chActs = dailyActs.filter((a) => a.chapterId === ch.id);
          chapterAvgs[ch.id] = computeAverage(chActs.map((a) => stuScores[a.id]));
        });
        const dailyAvg = computeAverage(dailyActs.map((a) => stuScores[a.id]));
        const midAvg = computeAverage(midActs.map((a) => stuScores[a.id]));
        const semAvg = computeAverage(semActs.map((a) => stuScores[a.id]));
        const semesterAvg = computeSemesterAverage(midAvg, semAvg);

        let weightedSum = 0;
        let activeWeight = 0;
        if (att.score !== null && weights.attendance > 0) {
          weightedSum += att.score * weights.attendance;
          activeWeight += weights.attendance;
        }
        if (dailyAvg !== null && weights.daily > 0) {
          weightedSum += dailyAvg * weights.daily;
          activeWeight += weights.daily;
        }
        if (midAvg !== null && weights.midSemester > 0) {
          weightedSum += midAvg * weights.midSemester;
          activeWeight += weights.midSemester;
        }
        if (semAvg !== null && weights.semester > 0) {
          weightedSum += semAvg * weights.semester;
          activeWeight += weights.semester;
        }

        const finalScore =
          activeWeight > 0 ? Math.round((weightedSum / activeWeight) * 10) / 10 : null;
        const completion = getCompletionStatus(finalScore, kkm);

        return {
          student: stu,
          att,
          chapterAvgs,
          dailyAvg,
          midAvg,
          semAvg,
          semesterAvg,
          finalScore,
          completion,
        };
      });
  }, [link, combinedSource, searchQuery, kkm]);

  if (status === 'loading') {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-6 text-center">
        <div className="w-12 h-12 rounded-2xl bg-teal-700 text-white flex items-center justify-center shadow-lg mb-4 animate-pulse">
          <GraduationCap className="w-6 h-6" />
        </div>
        <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          Memuat Laporan Akademik Siswa...
        </p>
      </div>
    );
  }

  if (status === 'not_found' || (!link && status !== 'error')) {
    return (
      <NotFoundView
        reason="share_link"
        requestedCode={shortId}
        customDescription="Tautan berbagi nilai, daftar hadir, dan rekap gabungan untuk kode ini tidak ditemukan, sudah kedaluwarsa, atau sedang dinonaktifkan oleh guru pengampu."
        onRetry={() => void loadData(true)}
        retrying={refreshing}
      />
    );
  }

  if (status === 'error' || !link) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
              Gagal Memuat Laporan
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              {errorMsg || 'Terjadi kendala saat mengambil data laporan akademik.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => void loadData(true)}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Coba Lagi
            </button>
            <a
              href="/"
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
            >
              Halaman Utama
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-10">
      {/* Top Bar */}
      <header
        data-app-header="true"
        className="fixed top-0 inset-x-0 z-40 pt-[env(safe-area-inset-top,0px)] bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-bold font-display text-sm sm:text-base tracking-tight truncate">
                  SIAKAD Presisi
                </span>
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                  <Eye className="w-3 h-3" />
                  Tampilan Siswa (Hanya Baca)
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {link.meta.subjectName} · {link.meta.className}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadData(true)}
              disabled={refreshing}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer"
              title="Perbarui data terbaru"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-teal-700 dark:text-teal-400 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Perbarui Data</span>
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
              aria-label="Ubah Tema"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>
      <div
        aria-hidden="true"
        className="h-[calc(4rem+env(safe-area-inset-top,0px)+1px)] shrink-0"
      />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-5">
        {/* Subject Identity Header Card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold font-display text-slate-900 dark:text-slate-100">
                {link.meta.subjectName}
              </h1>
              <span className="px-2.5 py-0.5 rounded-lg text-xs font-semibold bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                {link.meta.className}
                {link.meta.majorName ? ` · ${link.meta.majorName}` : ''}
              </span>
              <span className="px-2.5 py-0.5 rounded-lg text-xs font-mono font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                KKM {kkm}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Guru Pengampu:{' '}
              <strong className="text-slate-700 dark:text-slate-200">
                {link.meta.teacherName || '-'}
              </strong>
              {' · '}
              {formatAcademicYearWithSemester(link.meta.academicYear, link.meta.semester)}
            </p>
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama atau NIS Anda..."
              className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
        </div>

        {/* Navigation Tabs */}
        {availableTabs.length > 0 && (
          <LayoutGroup id="shared-student-tabs">
            <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-fit">
              {availableTabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative min-h-[38px] inline-flex items-center gap-2 px-4 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      isActive
                        ? 'text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="shared-student-tab-pill"
                        transition={INDICATOR_SPRING}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-xl bg-teal-700 shadow-xs"
                      />
                    )}
                    <Icon className="relative z-10 w-3.5 h-3.5" />
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
        )}

        {/* No sections visible fallback */}
        {availableTabs.length === 0 && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500">
            Guru pengampu belum menampilkan data bagian apa pun pada tautan ini.
          </div>
        )}

        <AnimatePresence mode="wait" initial={false}>
        {/* ==================== TAB: DAFTAR HADIR ==================== */}
        {activeTab === 'attendance' && link.visibility.attendance && (
          <motion.div
            key="shared-tab-attendance"
            initial={SUBTAB_TRANSITION.initial}
            animate={SUBTAB_TRANSITION.animate}
            exit={SUBTAB_TRANSITION.exit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
          >
            {sortedSessions.length === 0 ? (
              <div className="p-10 text-center text-xs sm:text-sm text-slate-500">
                Belum ada catatan pertemuan daftar hadir.
              </div>
            ) : (
              <StickyTableScrollContainer reattachKey={`att:${sortedSessions.length}:${filteredStudents.length}`}>
                <table className="w-full border-separate border-spacing-0 text-left text-xs sm:text-sm [&_th]:border-b [&_th]:border-slate-200 dark:[&_th]:border-slate-700 [&_tbody_td]:border-b [&_tbody_td]:border-slate-100 dark:[&_tbody_td]:border-slate-800">
                  <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800">
                    <tr>
                      <th className="hidden sm:table-cell sticky left-0 z-30 bg-slate-100 dark:bg-slate-800 py-2.5 px-2 text-center font-semibold border-r border-slate-200 dark:border-slate-700 w-10">
                        No
                      </th>
                      <th className="sticky left-0 sm:left-[40px] z-30 bg-slate-100 dark:bg-slate-800 py-2.5 px-3 font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[130px] sm:min-w-[190px] sticky-col-shadow">
                        Nama Siswa
                      </th>
                      {sortedSessions.map((sess) => (
                        <th
                          key={sess.id}
                          className="py-2 px-2 text-center font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[68px]"
                        >
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            P{sess.meetingNumber}
                          </div>
                          <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                            {sess.dayName.slice(0, 3)}, {formatShortDateId(sess.date).slice(0, 5)}
                          </div>
                        </th>
                      ))}
                      <th className="py-2 px-2 text-center font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[40px]">H</th>
                      <th className="py-2 px-2 text-center font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[40px]">S</th>
                      <th className="py-2 px-2 text-center font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[40px]">I</th>
                      <th className="py-2 px-2 text-center font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[40px]">A</th>
                      <th className="py-2 px-2 text-center font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[40px]">B</th>
                      <th className="py-2 px-2.5 text-center font-bold border-r border-slate-200 dark:border-slate-700 bg-teal-50 dark:bg-teal-950/50 min-w-[78px]">
                        Skor Hadir
                      </th>
                      <th className="py-2 px-3 text-center font-bold bg-teal-50 dark:bg-teal-950/50 min-w-[110px]">
                        Predikat
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredStudents.map((stu, idx) => {
                      const att = computeAttendanceSummary(stu.id, sortedSessions);
                      return (
                        <tr key={stu.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="hidden sm:table-cell sticky left-0 z-10 bg-white dark:bg-slate-900 py-2.5 px-2 text-center font-mono text-xs text-slate-400 border-r border-slate-100 dark:border-slate-800">
                            {idx + 1}
                          </td>
                          <td className="sticky left-0 sm:left-[40px] z-10 bg-white dark:bg-slate-900 py-2.5 px-3 border-r border-slate-100 dark:border-slate-800 sticky-col-shadow">
                            <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {formatAdaptiveStudentName(stu.name, adaptiveNameTier)}
                            </p>
                            {stu.nis && (
                              <p className="text-[10px] font-mono text-slate-400">{stu.nis}</p>
                            )}
                          </td>
                          {sortedSessions.map((sess) => {
                            const st = sess.records?.[stu.id];
                            return (
                              <td
                                key={sess.id}
                                className="py-2 px-1.5 text-center border-r border-slate-100 dark:border-slate-800"
                              >
                                {st ? (
                                  <span
                                    className={`inline-flex items-center justify-center w-6 h-6 rounded-md border font-mono text-[11px] font-bold ${STATUS_BADGE[st]}`}
                                  >
                                    {st}
                                  </span>
                                ) : (
                                  <span className="text-slate-300">-</span>
                                )}
                              </td>
                            );
                          })}
                          <td className="py-2 px-2 text-center font-mono text-xs border-r border-slate-100 dark:border-slate-800">{att.hadir}</td>
                          <td className="py-2 px-2 text-center font-mono text-xs border-r border-slate-100 dark:border-slate-800">{att.sakit}</td>
                          <td className="py-2 px-2 text-center font-mono text-xs border-r border-slate-100 dark:border-slate-800">{att.izin}</td>
                          <td className="py-2 px-2 text-center font-mono text-xs border-r border-slate-100 dark:border-slate-800">{att.alpa}</td>
                          <td className="py-2 px-2 text-center font-mono text-xs border-r border-slate-100 dark:border-slate-800">{att.bolos}</td>
                          <td className="py-2 px-2.5 text-center font-mono font-bold text-teal-700 dark:text-teal-400 border-r border-slate-100 dark:border-slate-800">
                            {att.score !== null ? `${att.score}%` : '-'}
                          </td>
                          <td className="py-2 px-3 text-center text-xs font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {att.label}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </StickyTableScrollContainer>
            )}
          </motion.div>
        )}

        {/* ==================== TAB: PENILAIAN ==================== */}
        {activeTab === 'grades' && link.visibility.grades && (
          <motion.div
            key="shared-tab-grades"
            initial={SUBTAB_TRANSITION.initial}
            animate={SUBTAB_TRANSITION.animate}
            exit={SUBTAB_TRANSITION.exit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
          >
            {sortedActivities.length === 0 ? (
              <div className="p-10 text-center text-xs sm:text-sm text-slate-500">
                Belum ada kolom penilaian pada mata pelajaran ini.
              </div>
            ) : (
              <StickyTableScrollContainer reattachKey={`grades:${sortedActivities.length}:${filteredStudents.length}`}>
                <table className="w-full border-separate border-spacing-0 text-left text-xs sm:text-sm [&_th]:border-b [&_th]:border-slate-200 dark:[&_th]:border-slate-700 [&_tbody_td]:border-b [&_tbody_td]:border-slate-100 dark:[&_tbody_td]:border-slate-800">
                  <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800">
                    <tr>
                      <th
                        rowSpan={2}
                        className="hidden sm:table-cell sticky left-0 z-30 bg-slate-100 dark:bg-slate-800 py-3 px-2 text-center font-semibold border-r border-slate-200 dark:border-slate-700 w-10"
                      >
                        No
                      </th>
                      <th
                        rowSpan={2}
                        className="sticky left-0 sm:left-[40px] z-30 bg-slate-100 dark:bg-slate-800 py-3 px-3 font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[130px] sm:min-w-[190px] sticky-col-shadow"
                      >
                        Nama Siswa
                      </th>
                      {sortedChapters.map((ch) => {
                        const chActs = chapterActsMap[ch.id] || [];
                        return (
                          <th
                            key={ch.id}
                            colSpan={chActs.length + 2}
                            className="py-2.5 px-3 text-center font-bold bg-teal-50 dark:bg-teal-950/50 border-r border-slate-200 dark:border-slate-700"
                          >
                            {formatBabText(ch.title)}
                          </th>
                        );
                      })}
                      <th
                        colSpan={2}
                        className="py-2.5 px-3 text-center font-bold bg-slate-200/70 dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700"
                      >
                        Rekap Harian
                      </th>
                      {midActivities.length > 0 && (
                        <th
                          colSpan={midActivities.length}
                          className="py-2.5 px-3 text-center font-bold bg-amber-50 dark:bg-amber-950/40 border-r border-slate-200 dark:border-slate-700"
                        >
                          Mid Semester
                        </th>
                      )}
                      {semActivities.length > 0 && (
                        <th
                          colSpan={semActivities.length}
                          className="py-2.5 px-3 text-center font-bold bg-indigo-50 dark:bg-indigo-950/40 border-r border-slate-200 dark:border-slate-700"
                        >
                          Semester
                        </th>
                      )}
                      <th
                        colSpan={2}
                        className="py-2.5 px-3 text-center font-bold bg-indigo-50/70 dark:bg-indigo-950/50"
                      >
                        Rekap Semester
                      </th>
                    </tr>
                    <tr className="bg-slate-50 dark:bg-slate-900">
                      {sortedChapters.map((ch) => {
                        const chActs = chapterActsMap[ch.id] || [];
                        return (
                          <React.Fragment key={ch.id}>
                            {chActs.map((act) => {
                              const hasDoc = hasActivityAttachment(act);
                              const meta = link.activityDocsMeta?.[act.id];
                              return (
                                <th
                                  key={act.id}
                                  className="py-2 px-2.5 text-center font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[104px]"
                                >
                                  <div className="truncate max-w-[125px] mx-auto">{act.title}</div>
                                  <div className="text-[10px] font-normal text-slate-400">
                                    {formatShortDateId(act.date)}
                                  </div>
                                  {hasDoc && (
                                    <button
                                      type="button"
                                      onClick={() => void openActivityDocModal(act)}
                                      title="Lihat dokumentasi & lampiran aktivitas"
                                      className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-[10px] font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/60 cursor-pointer"
                                    >
                                      {(act.hasPhoto || meta?.hasPhoto) && <Camera className="w-2.5 h-2.5" />}
                                      {(act.hasDocFile || meta?.hasDocFile) && <Paperclip className="w-2.5 h-2.5" />}
                                      {(act.hasLink || meta?.hasLink || meta?.docLinkUrl) && (
                                        <Link2 className="w-2.5 h-2.5" />
                                      )}
                                      {!(
                                        act.hasPhoto ||
                                        meta?.hasPhoto ||
                                        act.hasDocFile ||
                                        meta?.hasDocFile ||
                                        act.hasLink ||
                                        meta?.hasLink ||
                                        meta?.docLinkUrl
                                      ) && <FileText className="w-2.5 h-2.5" />}
                                      <span>Lampiran</span>
                                    </button>
                                  )}
                                </th>
                              );
                            })}
                            <th className="py-2 px-2.5 text-center font-bold bg-teal-50/60 dark:bg-teal-950/30 border-r border-slate-200 dark:border-slate-700 min-w-[78px]">
                              Rata Bab
                            </th>
                            <th className="py-2 px-2.5 text-center font-bold bg-teal-50/60 dark:bg-teal-950/30 border-r border-slate-200 dark:border-slate-700 min-w-[96px]">
                              Status
                            </th>
                          </React.Fragment>
                        );
                      })}
                      <th className="py-2 px-2.5 text-center font-bold border-r border-slate-200 dark:border-slate-700 min-w-[82px]">
                        Rata Harian
                      </th>
                      <th className="py-2 px-2.5 text-center font-bold border-r border-slate-200 dark:border-slate-700 min-w-[96px]">
                        Ketuntasan
                      </th>
                      {midActivities.map((act) => {
                        const hasDoc = hasActivityAttachment(act);
                        const meta = link.activityDocsMeta?.[act.id];
                        return (
                          <th
                            key={act.id}
                            className="py-2 px-2.5 text-center font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[96px]"
                          >
                            <div>{act.title}</div>
                            {hasDoc && (
                              <button
                                type="button"
                                onClick={() => void openActivityDocModal(act)}
                                title="Lihat dokumentasi & lampiran"
                                className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[10px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60 cursor-pointer"
                              >
                                {(act.hasPhoto || meta?.hasPhoto) && <Camera className="w-2.5 h-2.5" />}
                                {(act.hasDocFile || meta?.hasDocFile) && <Paperclip className="w-2.5 h-2.5" />}
                                {(act.hasLink || meta?.hasLink || meta?.docLinkUrl) && (
                                  <Link2 className="w-2.5 h-2.5" />
                                )}
                                {!(
                                  act.hasPhoto ||
                                  meta?.hasPhoto ||
                                  act.hasDocFile ||
                                  meta?.hasDocFile ||
                                  act.hasLink ||
                                  meta?.hasLink ||
                                  meta?.docLinkUrl
                                ) && <FileText className="w-2.5 h-2.5" />}
                                <span>Lampiran</span>
                              </button>
                            )}
                          </th>
                        );
                      })}
                      {semActivities.map((act) => {
                        const hasDoc = hasActivityAttachment(act);
                        const meta = link.activityDocsMeta?.[act.id];
                        return (
                          <th
                            key={act.id}
                            className="py-2 px-2.5 text-center font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[96px]"
                          >
                            <div>{act.title}</div>
                            {hasDoc && (
                              <button
                                type="button"
                                onClick={() => void openActivityDocModal(act)}
                                title="Lihat dokumentasi & lampiran"
                                className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-[10px] font-semibold text-indigo-800 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 cursor-pointer"
                              >
                                {(act.hasPhoto || meta?.hasPhoto) && <Camera className="w-2.5 h-2.5" />}
                                {(act.hasDocFile || meta?.hasDocFile) && <Paperclip className="w-2.5 h-2.5" />}
                                {(act.hasLink || meta?.hasLink || meta?.docLinkUrl) && (
                                  <Link2 className="w-2.5 h-2.5" />
                                )}
                                {!(
                                  act.hasPhoto ||
                                  meta?.hasPhoto ||
                                  act.hasDocFile ||
                                  meta?.hasDocFile ||
                                  act.hasLink ||
                                  meta?.hasLink ||
                                  meta?.docLinkUrl
                                ) && <FileText className="w-2.5 h-2.5" />}
                                <span>Lampiran</span>
                              </button>
                            )}
                          </th>
                        );
                      })}
                      <th className="py-2 px-2.5 text-center font-bold border-r border-slate-200 dark:border-slate-700 min-w-[92px] bg-indigo-50/40 dark:bg-indigo-950/30">
                        Rata Semester
                      </th>
                      <th className="py-2 px-2.5 text-center font-bold min-w-[96px] bg-indigo-50/40 dark:bg-indigo-950/30">
                        Ketuntasan
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredStudents.map((stu, idx) => {
                      const stuScores = link.grades[stu.id] || {};
                      const dailyAvg = computeAverage(dailyActivities.map((a) => stuScores[a.id]));
                      const dailyStatus = getCompletionStatus(dailyAvg, kkm);
                      const midAvg = computeAverage(midActivities.map((a) => stuScores[a.id]));
                      const semAvg = computeAverage(semActivities.map((a) => stuScores[a.id]));
                      const semesterAvg = computeSemesterAverage(midAvg, semAvg);
                      const semesterStatus = getCompletionStatus(semesterAvg, kkm);

                      return (
                        <tr key={stu.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="hidden sm:table-cell sticky left-0 z-10 bg-white dark:bg-slate-900 py-2.5 px-2 text-center font-mono text-xs text-slate-400 border-r border-slate-100 dark:border-slate-800">
                            {idx + 1}
                          </td>
                          <td className="sticky left-0 sm:left-[40px] z-10 bg-white dark:bg-slate-900 py-2.5 px-3 border-r border-slate-100 dark:border-slate-800 sticky-col-shadow">
                            <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {formatAdaptiveStudentName(stu.name, adaptiveNameTier)}
                            </p>
                            {stu.nis?.trim() && (
                              <p className="text-[10px] font-mono text-slate-400">{stu.nis}</p>
                            )}
                          </td>
                          {sortedChapters.map((ch) => {
                            const chActs = chapterActsMap[ch.id] || [];
                            const chAvg = computeAverage(chActs.map((a) => stuScores[a.id]));
                            const chStatus = getCompletionStatus(chAvg, kkm);
                            return (
                              <React.Fragment key={ch.id}>
                                {chActs.map((act) => {
                                  const val = stuScores[act.id];
                                  const hasVal = typeof val === 'number';
                                  const isBelow = hasVal && val < kkm;
                                  return (
                                    <td
                                      key={act.id}
                                      className={`py-2 px-2.5 text-center font-mono font-semibold border-r border-slate-100 dark:border-slate-800 ${
                                        !hasVal
                                          ? 'text-slate-400'
                                          : isBelow
                                            ? 'text-rose-700 dark:text-rose-400'
                                            : 'text-slate-800 dark:text-slate-100'
                                      }`}
                                    >
                                      {hasVal ? val : '-'}
                                    </td>
                                  );
                                })}
                                <td className="py-2 px-2.5 text-center font-mono font-bold border-r border-slate-100 dark:border-slate-800 bg-teal-50/30 dark:bg-teal-950/20">
                                  {chAvg !== null ? chAvg : '-'}
                                </td>
                                <td className="py-2 px-2.5 text-center border-r border-slate-100 dark:border-slate-800 bg-teal-50/30 dark:bg-teal-950/20">
                                  {chStatus === 'Belum Dinilai' ? (
                                    <span className="text-xs text-slate-400">-</span>
                                  ) : chStatus === 'Tuntas' ? (
                                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      Tuntas
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400 whitespace-nowrap">
                                      <AlertCircle className="w-3.5 h-3.5" />
                                      Tidak Tuntas
                                    </span>
                                  )}
                                </td>
                              </React.Fragment>
                            );
                          })}
                          <td className="py-2 px-2.5 text-center font-mono font-bold border-r border-slate-100 dark:border-slate-800">
                            {dailyAvg !== null ? dailyAvg : '-'}
                          </td>
                          <td className="py-2 px-2.5 text-center border-r border-slate-100 dark:border-slate-800">
                            {dailyStatus === 'Belum Dinilai' ? (
                              <span className="text-xs text-slate-400">-</span>
                            ) : dailyStatus === 'Tuntas' ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Tuntas
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400 whitespace-nowrap">
                                <AlertCircle className="w-3.5 h-3.5" />
                                Tidak Tuntas
                              </span>
                            )}
                          </td>
                          {midActivities.map((act) => {
                            const val = stuScores[act.id];
                            return (
                              <td
                                key={act.id}
                                className={`py-2 px-2.5 text-center font-mono font-semibold border-r border-slate-100 dark:border-slate-800 ${
                                  typeof val === 'number' && val < kkm
                                    ? 'text-rose-700 dark:text-rose-400'
                                    : ''
                                }`}
                              >
                                {typeof val === 'number' ? val : '-'}
                              </td>
                            );
                          })}
                          {semActivities.map((act) => {
                            const val = stuScores[act.id];
                            return (
                              <td
                                key={act.id}
                                className={`py-2 px-2.5 text-center font-mono font-semibold border-r border-slate-100 dark:border-slate-800 ${
                                  typeof val === 'number' && val < kkm
                                    ? 'text-rose-700 dark:text-rose-400'
                                    : ''
                                }`}
                              >
                                {typeof val === 'number' ? val : '-'}
                              </td>
                            );
                          })}
                          <td className="py-2 px-2.5 text-center font-mono font-bold text-indigo-800 dark:text-indigo-300 border-r border-slate-100 dark:border-slate-800 bg-indigo-50/30 dark:bg-indigo-950/20">
                            {semesterAvg !== null ? semesterAvg : '-'}
                          </td>
                          <td className="py-2 px-2.5 text-center bg-indigo-50/30 dark:bg-indigo-950/20">
                            {semesterStatus === 'Belum Dinilai' ? (
                              <span className="text-xs text-slate-400">-</span>
                            ) : semesterStatus === 'Tuntas' ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Tuntas
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400 whitespace-nowrap">
                                <AlertCircle className="w-3.5 h-3.5" />
                                Tidak Tuntas
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </StickyTableScrollContainer>
            )}
          </motion.div>
        )}

        {/* ==================== TAB: REKAP GABUNGAN ==================== */}
        {activeTab === 'combined' && link.visibility.combined && (
          <motion.div
            key="shared-tab-combined"
            initial={SUBTAB_TRANSITION.initial}
            animate={SUBTAB_TRANSITION.animate}
            exit={SUBTAB_TRANSITION.exit}
            className="space-y-3"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5">
              <span className="font-semibold">Bobot Nilai Akhir:</span>
              <span className="font-mono">Kehadiran {link.meta.weights?.attendance ?? 15}%</span>
              <span>·</span>
              <span className="font-mono">Harian {link.meta.weights?.daily ?? 35}%</span>
              <span>·</span>
              <span className="font-mono">UTS {link.meta.weights?.midSemester ?? 25}%</span>
              <span>·</span>
              <span className="font-mono">UAS {link.meta.weights?.semester ?? 25}%</span>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <StickyTableScrollContainer reattachKey={`combined:${combinedRows.length}:${combinedSource.chapters.length}`}>
                <table className="w-full border-separate border-spacing-0 text-left text-xs sm:text-sm [&_th]:border-b [&_th]:border-slate-200 dark:[&_th]:border-slate-700 [&_tbody_td]:border-b [&_tbody_td]:border-slate-100 dark:[&_tbody_td]:border-slate-800">
                  <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800">
                    <tr>
                      <th className="hidden sm:table-cell sticky left-0 z-30 bg-slate-100 dark:bg-slate-800 py-3 px-2 text-center font-semibold border-r border-slate-200 dark:border-slate-700 w-10">
                        No
                      </th>
                      <th className="sticky left-0 sm:left-[40px] z-30 bg-slate-100 dark:bg-slate-800 py-3 px-3 font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[130px] sm:min-w-[190px] sticky-col-shadow">
                        Nama Siswa
                      </th>
                      <th className="py-3 px-2.5 text-center font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[92px]">
                        Skor Hadir
                      </th>
                      {combinedSource.chapters.map((ch) => (
                        <th
                          key={ch.id}
                          className="py-3 px-2.5 text-center font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[90px]"
                        >
                          <div className="truncate max-w-[120px]">{formatBabText(ch.title)}</div>
                        </th>
                      ))}
                      <th className="py-3 px-2.5 text-center font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[85px]">
                        Rata Harian
                      </th>
                      <th className="py-3 px-2.5 text-center font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[78px]">
                        UTS
                      </th>
                      <th className="py-3 px-2.5 text-center font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[78px]">
                        UAS
                      </th>
                      <th className="py-3 px-2.5 text-center font-semibold bg-indigo-50/60 dark:bg-indigo-950/50 border-r border-slate-200 dark:border-slate-700 min-w-[95px]">
                        Rata Semester
                      </th>
                      <th className="py-3 px-3 text-center font-bold bg-teal-50 dark:bg-teal-950/50 border-r border-slate-200 dark:border-slate-700 min-w-[95px]">
                        Nilai Akhir
                      </th>
                      <th className="py-3 px-3 text-center font-bold bg-teal-50 dark:bg-teal-950/50 min-w-[115px]">
                        Ketuntasan
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {combinedRows.map((row, idx) => (
                      <tr key={row.student.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="hidden sm:table-cell sticky left-0 z-10 bg-white dark:bg-slate-900 py-2.5 px-2 text-center font-mono text-xs text-slate-400 border-r border-slate-100 dark:border-slate-800">
                          {idx + 1}
                        </td>
                        <td className="sticky left-0 sm:left-[40px] z-10 bg-white dark:bg-slate-900 py-2.5 px-3 border-r border-slate-100 dark:border-slate-800 sticky-col-shadow">
                          <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {formatAdaptiveStudentName(row.student.name, adaptiveNameTier)}
                          </p>
                          {(row.student.nis || row.student.className) && (
                            <p className="text-[10px] font-mono text-slate-400 truncate">
                              {[row.student.nis, row.student.className].filter(Boolean).join(' · ')}
                            </p>
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 text-center font-mono font-semibold text-teal-700 dark:text-teal-400 border-r border-slate-100 dark:border-slate-800">
                          {row.att.score !== null ? `${row.att.score}%` : '-'}
                        </td>
                        {combinedSource.chapters.map((ch) => (
                          <td
                            key={ch.id}
                            className="py-2.5 px-2.5 text-center font-mono border-r border-slate-100 dark:border-slate-800"
                          >
                            {row.chapterAvgs[ch.id] !== null && row.chapterAvgs[ch.id] !== undefined
                              ? row.chapterAvgs[ch.id]
                              : '-'}
                          </td>
                        ))}
                        <td className="py-2.5 px-2.5 text-center font-mono font-semibold border-r border-slate-100 dark:border-slate-800">
                          {row.dailyAvg !== null ? row.dailyAvg : '-'}
                        </td>
                        <td className="py-2.5 px-2.5 text-center font-mono font-semibold border-r border-slate-100 dark:border-slate-800">
                          {row.midAvg !== null ? row.midAvg : '-'}
                        </td>
                        <td className="py-2.5 px-2.5 text-center font-mono font-semibold border-r border-slate-100 dark:border-slate-800">
                          {row.semAvg !== null ? row.semAvg : '-'}
                        </td>
                        <td className="py-2.5 px-2.5 text-center font-mono font-semibold text-indigo-800 dark:text-indigo-300 border-r border-slate-100 dark:border-slate-800 bg-indigo-50/30 dark:bg-indigo-950/20">
                          {row.semesterAvg !== null ? row.semesterAvg : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-900 dark:text-slate-100 border-r border-slate-100 dark:border-slate-800 bg-teal-50/30 dark:bg-teal-950/20">
                          {row.finalScore !== null ? row.finalScore : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-center bg-teal-50/30 dark:bg-teal-950/20">
                          {row.completion === 'Belum Dinilai' ? (
                            <span className="text-xs text-slate-400">-</span>
                          ) : row.completion === 'Tuntas' ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Tuntas
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400 whitespace-nowrap">
                              <AlertCircle className="w-3.5 h-3.5" />
                              Tidak Tuntas
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </StickyTableScrollContainer>
            </div>
          </motion.div>
        )}

        {/* ==================== TAB: NILAI RAPOR ==================== */}
        {activeTab === 'reportCard' && showReportCardTab && (
          <motion.div
            key="shared-tab-report-card"
            initial={SUBTAB_TRANSITION.initial}
            animate={SUBTAB_TRANSITION.animate}
            exit={SUBTAB_TRANSITION.exit}
          >
            <StudentReportCardPreview
              link={link}
              source={combinedSource}
              formats={schoolFormats}
              loadingFormats={loadingFormats}
              searchQuery={searchQuery}
            />
          </motion.div>
        )}
        </AnimatePresence>
      </main>

      {/* Modal Dokumentasi & Lampiran Aktivitas (Tampilan Siswa) */}
      <AnimatePresence>
        {selectedDocActivity && (() => {
          const meta = link.activityDocsMeta?.[selectedDocActivity.id];
          const typeLabel =
            selectedDocActivity.activityType === 'Lain-lain' && selectedDocActivity.customTypeLabel
              ? selectedDocActivity.customTypeLabel
              : selectedDocActivity.activityType;
          const noteText = meta?.docText || selectedDocActivity.docText || '';

          return (
            <ModalOverlay
              key="shared-student-doc-modal"
              panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
            >
              <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 break-words">
                    {selectedDocActivity.title}
                  </h3>
                  <p className="text-xs font-semibold text-teal-700 dark:text-teal-400 mt-0.5">
                    {typeLabel} · {selectedDocActivity.dayName}, {formatShortDateId(selectedDocActivity.date)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeActivityDocModal}
                  aria-label="Tutup"
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div
                data-popup-scroll="true"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4"
              >
                {loadingSharedPhoto ? (
                  <div className="h-44 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
                ) : sharedPhotoUrl ? (
                  <div className="space-y-1.5">
                    <div className="relative group">
                      <img
                        src={sharedPhotoUrl}
                        alt={`Dokumentasi ${selectedDocActivity.title}`}
                        onClick={() =>
                          setDocPreview({
                            kind: 'image',
                            fileName: `Foto · ${selectedDocActivity.title}`,
                            mimeType: meta?.photoMimeType || 'image/webp',
                            imageUrl: sharedPhotoUrl,
                            storageProvider: 'cloudinary',
                            subtitle: 'Dibagikan oleh guru pengampu',
                          })
                        }
                        className="w-full max-h-80 object-contain rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 cursor-zoom-in"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setDocPreview({
                            kind: 'image',
                            fileName: `Foto · ${selectedDocActivity.title}`,
                            mimeType: meta?.photoMimeType || 'image/webp',
                            imageUrl: sharedPhotoUrl,
                            storageProvider: 'cloudinary',
                            subtitle: 'Dibagikan oleh guru pengampu',
                          })
                        }
                        className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900/80 hover:bg-slate-900 text-white text-[11px] font-semibold shadow-sm backdrop-blur-xs cursor-pointer"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                        Perbesar Foto
                      </button>
                    </div>
                    <p className="text-[11px] text-teal-700 dark:text-teal-400 font-semibold flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      Foto dokumentasi privat · Klik foto untuk pratinjau penuh
                    </p>
                  </div>
                ) : (meta?.hasPhoto || selectedDocActivity.hasPhoto) && !meta?.photoCloudinaryPublicId ? (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    Foto dokumentasi lama tersimpan di arsip internal guru.
                  </div>
                ) : null}

                {meta?.docFileCloudinaryPublicId && meta.docFileName ? (
                  <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/70 space-y-2.5">
                    <div className="min-w-0">
                      <button
                        type="button"
                        disabled={openingSharedDoc || downloadingSharedDoc}
                        onClick={() => void handleSharedDocAction(selectedDocActivity, 'preview')}
                        className="text-left text-xs font-bold text-slate-900 dark:text-slate-100 hover:text-indigo-700 dark:hover:text-indigo-300 flex items-center gap-1.5 max-w-full cursor-pointer"
                      >
                        <Paperclip className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span className="truncate underline-offset-2 hover:underline">{meta.docFileName}</span>
                      </button>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-mono">
                          Ukuran: {formatBytesId(meta.docFileOriginalSize || meta.docFileStoredSize || 0)}
                        </span>
                        <span className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-semibold">
                          <Lock className="w-3 h-3" />
                          Dokumen Privat
                        </span>
                        {meta.docFileEncoding === 'gzip' && (
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                            Dekompresi GZIP otomatis
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={openingSharedDoc || downloadingSharedDoc}
                        onClick={() => void handleSharedDocAction(selectedDocActivity, 'preview')}
                        className="min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {openingSharedDoc ? 'Membuka Pratinjau...' : 'Buka Pratinjau'}
                      </button>
                      <button
                        type="button"
                        disabled={downloadingSharedDoc || openingSharedDoc}
                        onClick={() => void handleSharedDocAction(selectedDocActivity, 'download')}
                        className="min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 hover:bg-indigo-100/70 dark:hover:bg-indigo-950/60 disabled:opacity-50 text-indigo-700 dark:text-indigo-300 text-xs font-semibold cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {downloadingSharedDoc ? 'Mengunduh...' : 'Unduh'}
                      </button>
                    </div>
                  </div>
                ) : (meta?.hasDocFile || selectedDocActivity.hasDocFile) ? (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    File dokumen lama ({meta?.docFileName || 'lampiran'}) belum dipindahkan ke penyimpanan privat Cloudinary.
                  </div>
                ) : null}

                {meta?.docLinkUrl && isSafeHttpUrl(meta.docLinkUrl) && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                      <Link2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                      Tautan Halaman Web
                    </p>
                    <LinkPreviewCard
                      url={meta.docLinkUrl}
                      title={meta.docLinkTitle}
                      description={meta.docLinkDescription}
                      image={meta.docLinkImage}
                      siteName={meta.docLinkSiteName}
                    />
                  </div>
                )}

                {sharedDocError && (
                  <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                    {sharedDocError}
                  </p>
                )}

                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                    Catatan Aktivitas Pembelajaran
                  </p>
                  <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                    {noteText || 'Tidak ada catatan tambahan dari guru.'}
                  </p>
                </div>
              </div>

              <div className="shrink-0 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex justify-end">
                <button
                  type="button"
                  onClick={closeActivityDocModal}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </ModalOverlay>
          );
        })()}
      </AnimatePresence>

      {/* Modal Pratinjau Dokumen Privat Siswa (Dekompresi GZIP Otomatis) */}
      <DocumentPreviewModal
        preview={docPreview}
        onClose={() => setDocPreview(null)}
      />
    </div>
  );
};
