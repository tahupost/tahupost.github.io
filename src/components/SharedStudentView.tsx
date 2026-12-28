import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  CalendarClock,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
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
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { ModalOverlay, SUBTAB_TRANSITION } from './MotionPrimitives';
import { AdaptiveTabGroup } from './AdaptiveTabGroup';
import { SeamlessSelect } from './SeamlessSelect';
import { DocumentPreviewModal, DocumentPreviewPayload } from './DocumentPreviewModal';
import { LinkPreviewCard } from './LinkPreviewCard';
import { CombinedRecapModule } from './CombinedRecapModule';
import { ReportCardModule } from './ReportCardModule';
import { isSafeHttpUrl } from '../lib/linkPreviewClient';
import {
  getPublicSharedAcademicLink,
  listPublicSchoolReportCardFormats,
} from '../services/academicService';
import { fetchSharedActivityAssetBlob } from '../lib/cloudinaryClient';
import { formatBytesId } from '../lib/fileCompression';
import { syncStatusBarWithHeader } from '../utils/statusBarSync';
import { NotFoundView, useLockScrollAndZoom } from './NotFoundView';
import {
  AcademicSemester,
  AttendanceSession,
  AttendanceStatus,
  Chapter,
  LearningActivity,
  SchoolClass,
  SchoolReportCardFormat,
  SharedAcademicLink,
  SharedActivitySnapshot,
  Student,
  Subject,
  formatAcademicYearWithSemester,
  formatAssessmentCategoryLabel,
  formatBabText,
  formatShortDateId,
  getIndonesianDayName,
  isDailyActivity,
  resolveActivityObjective,
} from '../types/academic';

interface Props {
  shortId: string;
}

type StudentTab = 'susulan' | 'combined' | 'reportCard';

interface SharedSusulanItem {
  cellKey: string;
  student: { id: string; name: string; nis: string };
  activity: SharedActivitySnapshot;
  chapterLabel: string;
  currentScore: number | null;
  attendanceStatus: 'S' | 'I';
}

interface SharedSusulanStudentGroup {
  student: { id: string; name: string; nis: string };
  items: SharedSusulanItem[];
}

export const SharedStudentView: React.FC<Props> = ({ shortId }) => {
  const [link, setLink] = useState<SharedAcademicLink | null>(null);
  const [status, setStatus] = useState<'loading' | 'ok' | 'not_found' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [activeTab, setActiveTab] = useState<StudentTab>(() => {
    try {
      const saved = window.sessionStorage.getItem(`siakad_shared_tab_${shortId}`);
      if (saved === 'susulan' || saved === 'combined' || saved === 'reportCard') {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'susulan';
  });
  useEffect(() => {
    try {
      window.sessionStorage.setItem(`siakad_shared_tab_${shortId}`, activeTab);
    } catch {
      // ignore
    }
  }, [shortId, activeTab]);
  const [selectedSusulanStudentId, setSelectedSusulanStudentId] = useState<string>('');
  const [reportCardFormats, setReportCardFormats] = useState<SchoolReportCardFormat[]>([]);
  const [loadingFormats, setLoadingFormats] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [headerShadow, setHeaderShadow] = useState(false);
  const [darkMode, setDarkMode] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
  );

  useEffect(() => {
    const syncHeaderShadow = () => {
      const scrollTop = window.scrollY || document.documentElement?.scrollTop || 0;
      const next = scrollTop > 1;
      setHeaderShadow((prev) => (prev === next ? prev : next));
    };
    const rafId = window.requestAnimationFrame(syncHeaderShadow);
    window.addEventListener('scroll', syncHeaderShadow, { passive: true });
    window.addEventListener('resize', syncHeaderShadow);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', syncHeaderShadow);
      window.removeEventListener('resize', syncHeaderShadow);
    };
  }, [activeTab]);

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
        getPublicSharedAcademicLink(shortId, true),
        listPublicSchoolReportCardFormats(isManualRefresh),
      ]);
      setReportCardFormats(formats);
      setLoadingFormats(false);

      if (res.status === 'ok') {
        setLink(res.data);
        setStatus('ok');
        const vis = res.data.visibility;
        const canShowSusulan = vis.susulan !== false;
        const canShowCombined = vis.combined !== false;
        const canShowReportCard =
          vis.reportCard === true ||
          (vis.reportCard !== false && formats.length > 0);
        setActiveTab((prev) => {
          if (prev === 'susulan' && canShowSusulan) return 'susulan';
          if (prev === 'combined' && canShowCombined) return 'combined';
          if (prev === 'reportCard' && canShowReportCard) return 'reportCard';
          if (canShowSusulan) return 'susulan';
          if (canShowCombined) return 'combined';
          if (canShowReportCard) return 'reportCard';
          return 'susulan';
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
    return loadingFormats || reportCardFormats.length > 0;
  }, [link, loadingFormats, reportCardFormats.length]);

  const showSusulanTab = useMemo(() => {
    if (!link) return false;
    return link.visibility.susulan !== false;
  }, [link]);

  const showCombinedTab = useMemo(() => {
    if (!link) return false;
    return link.visibility.combined !== false;
  }, [link]);

  const availableTabs = useMemo(() => {
    if (!link) return [] as { id: StudentTab; label: string; icon: React.ComponentType<{ className?: string }> }[];
    const tabs: { id: StudentTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [];
    if (showSusulanTab) {
      tabs.push({ id: 'susulan', label: 'Asesmen Susulan', icon: CalendarClock });
    }
    if (showCombinedTab) {
      tabs.push({ id: 'combined', label: 'Evaluasi', icon: Layers });
    }
    if (showReportCardTab) {
      tabs.push({ id: 'reportCard', label: 'Nilai Rapor', icon: Award });
    }
    return tabs;
  }, [link, showSusulanTab, showCombinedTab, showReportCardTab]);

  // Synchronize page title with active shared view section
  useEffect(() => {
    if (!link) return;
    const prevTitle = document.title;
    const activeTabMeta = availableTabs.find((t) => t.id === activeTab);
    const sectionTitle = activeTabMeta?.label || 'Laporan Akademik Siswa';
    document.title = `${sectionTitle} · ${link.meta.subjectName} (${link.meta.className}) — SIAKAD Presisi`;
    return () => {
      document.title = prevTitle;
    };
  }, [link, activeTab, availableTabs]);

  const kkm = link?.meta?.kkm || 75;

  const sortedChapters = useMemo(
    () => [...(link?.chapters || [])].sort((a, b) => a.orderIndex - b.orderIndex),
    [link],
  );

  // Combined Recap source (uses combined snapshots when distinct and non-empty, else main snapshots)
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
    const chaptersList =
      useDistinct && link.combinedChapters && link.combinedChapters.length > 0
        ? link.combinedChapters
        : link.chapters || [];
    const activitiesList =
      useDistinct && link.combinedActivities && link.combinedActivities.length > 0
        ? link.combinedActivities
        : link.activities || [];
    const gradesMap =
      useDistinct && link.combinedGrades && Object.keys(link.combinedGrades).length > 0
        ? link.combinedGrades
        : link.grades || {};
    const sessionsList =
      useDistinct && link.combinedSessions && link.combinedSessions.length > 0
        ? link.combinedSessions
        : link.sessions && link.sessions.length > 0
          ? link.sessions
          : link.combinedSessions || [];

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

  const sharedCombinedData = useMemo(() => {
    if (!link) return null;
    const schoolClass: SchoolClass = {
      id: link.classId,
      name: link.meta.className,
      academicYear: link.meta.academicYear,
      semester: (link.meta.semester === 'Genap' ? 'Genap' : 'Ganjil') as AcademicSemester,
      majorName: link.meta.majorName,
      homeroomTeacher: link.meta.homeroomTeacher || '',
      createdBy: '',
    };
    const subject: Subject = {
      id: link.subjectId,
      classId: link.classId,
      name: link.meta.subjectName,
      teacherEmail: '',
      teacherName: link.meta.teacherName,
      kkm: link.meta.kkm || 75,
      majorName: link.meta.majorName,
      nonTestSource: link.meta.nonTestSource,
      nonTestActivityIds: link.meta.nonTestActivityIds,
      reportFormatId: link.meta.reportFormatId,
      createdBy: '',
    };
    const studentsList: Student[] = combinedSource.students.map((s) => ({
      ...s,
      classId: link.classId,
      createdBy: '',
    }));
    const chaptersList: Chapter[] = combinedSource.chapters.map((c) => ({
      ...c,
      classId: link.classId,
      subjectId: link.subjectId,
      createdBy: '',
    }));
    const activitiesList: LearningActivity[] = combinedSource.activities.map((a) => ({
      ...a,
      classId: link.classId,
      subjectId: link.subjectId,
      docText: a.docText || '',
      hasPhoto: Boolean(a.hasPhoto),
      createdBy: '',
    }));
    return {
      schoolClass,
      subject,
      students: studentsList,
      chapters: chaptersList,
      activities: activitiesList,
      grades: combinedSource.grades,
      sessions: combinedSource.sessions,
    };
  }, [link, combinedSource]);

  // ==================== ASESMEN SUSULAN DATA (STRICT SAKIT / IZIN ONLY) ====================
  const susulanStudentGroups = useMemo<SharedSusulanStudentGroup[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    const studentsList = combinedSource.students.filter(
      (s) => !q || s.name.toLowerCase().includes(q) || s.nis.toLowerCase().includes(q),
    );
    const dailyActs = combinedSource.activities.filter((a) => isDailyActivity(a));
    if (studentsList.length === 0 || dailyActs.length === 0) return [];

    const chapterMap: Record<string, string> = {};
    combinedSource.chapters.forEach((c) => {
      chapterMap[c.id] = formatBabText(c.title);
    });

    const attendanceByDateAndStudent = new Map<string, Map<string, AttendanceStatus>>();
    for (const sess of combinedSource.sessions) {
      const dateKey = (sess.date || '').trim();
      if (!dateKey) continue;
      let studentMap = attendanceByDateAndStudent.get(dateKey);
      if (!studentMap) {
        studentMap = new Map<string, AttendanceStatus>();
        attendanceByDateAndStudent.set(dateKey, studentMap);
      }
      const records = sess.records || {};
      Object.entries(records).forEach(([studentId, st]) => {
        if (st) studentMap!.set(studentId, st);
      });
    }

    const groups: SharedSusulanStudentGroup[] = [];
    for (const stu of studentsList) {
      const stuScores = combinedSource.grades[stu.id] || {};
      const items: SharedSusulanItem[] = [];

      for (const act of dailyActs) {
        const raw = stuScores[act.id] ?? null;
        const needsSusulan = raw === null || raw === undefined || raw === 0 || raw < kkm;
        if (!needsSusulan) continue;

        const actDate = (act.date || '').trim();
        const attStatus: AttendanceStatus | null = actDate
          ? (attendanceByDateAndStudent.get(actDate)?.get(stu.id) ?? null)
          : null;
        if (attStatus !== 'S' && attStatus !== 'I') continue;

        items.push({
          cellKey: `${stu.id}::${act.id}`,
          student: stu,
          activity: act,
          chapterLabel:
            chapterMap[act.chapterId] ||
            (act.assessmentCategory === 'sumatif' && act.sumatifScope === 'akhir_semester'
              ? 'Sumatif Akhir Semester'
              : 'Bab'),
          currentScore: typeof raw === 'number' ? raw : null,
          attendanceStatus: attStatus,
        });
      }

      if (items.length > 0) {
        groups.push({ student: stu, items });
      }
    }

    return groups;
  }, [combinedSource, searchQuery, kkm]);

  const totalSusulanItems = useMemo(
    () => susulanStudentGroups.reduce((acc, g) => acc + g.items.length, 0),
    [susulanStudentGroups],
  );

  const activeSusulanStudentIndex = useMemo(() => {
    if (susulanStudentGroups.length === 0) return -1;
    const idx = susulanStudentGroups.findIndex((g) => g.student.id === selectedSusulanStudentId);
    return idx >= 0 ? idx : 0;
  }, [susulanStudentGroups, selectedSusulanStudentId]);

  const activeSusulanGroup =
    activeSusulanStudentIndex >= 0 ? susulanStudentGroups[activeSusulanStudentIndex] : null;

  useLockScrollAndZoom(status === 'loading');

  if (status === 'loading') {
    const blockInteraction = (e: React.SyntheticEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        onClick={blockInteraction}
        onMouseDown={blockInteraction}
        onPointerDown={blockInteraction}
        onTouchStart={blockInteraction}
        onDoubleClick={blockInteraction}
        onContextMenu={blockInteraction}
        className="fixed inset-0 z-[100] w-screen h-[100dvh] bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6 text-center overflow-hidden overscroll-none touch-none select-none cursor-default"
      >
        <div className="pointer-events-none select-none flex flex-col items-center justify-center">
          <div className="w-12 h-12 rounded-2xl bg-teal-700 text-white flex items-center justify-center shadow-lg mb-4 animate-pulse">
            <GraduationCap className="w-6 h-6" />
          </div>
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            Memuat Laporan Akademik Siswa...
          </p>
        </div>
      </div>
    );
  }

  if (status === 'not_found' || (!link && status !== 'error')) {
    return (
      <NotFoundView
        reason="share_link"
        requestedCode={shortId}
        customDescription="Tautan berbagi asesmen susulan, evaluasi belajar, dan nilai rapor untuk kode ini tidak ditemukan, sudah kedaluwarsa, atau sedang dinonaktifkan oleh guru pengampu."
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
        className={`fixed top-0 inset-x-0 z-40 pt-[env(safe-area-inset-top,0px)] bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 transition-shadow duration-200 ${
          headerShadow
            ? 'shadow-[0_6px_14px_-6px_rgba(15,23,42,0.14)] dark:shadow-[0_8px_18px_-6px_rgba(0,0,0,0.55)]'
            : 'shadow-none'
        }`}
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
          <AdaptiveTabGroup
            layoutGroupId="shared-student-tabs"
            ariaLabel="Navigasi laporan siswa"
            variant="accent-card"
            singleRowForFourAt="sm"
            value={activeTab}
            onChange={(next) => setActiveTab(next)}
            items={availableTabs}
          />
        )}

        {/* No sections visible fallback */}
        {availableTabs.length === 0 && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500">
            Guru pengampu belum menampilkan data bagian apa pun pada tautan ini.
          </div>
        )}

        <AnimatePresence mode="wait" initial={false}>
        {/* ==================== TAB: ASESMEN SUSULAN ==================== */}
        {activeTab === 'susulan' && showSusulanTab && (
          <motion.div
            key="shared-tab-susulan"
            initial={SUBTAB_TRANSITION.initial}
            animate={SUBTAB_TRANSITION.animate}
            exit={SUBTAB_TRANSITION.exit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
          >
            <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm sm:text-base font-bold font-display text-slate-900 dark:text-slate-100">
                    Daftar Asesmen Susulan
                  </h2>
                  {susulanStudentGroups.length > 0 && (
                    <span className="px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                      {susulanStudentGroups.length} siswa · {totalSusulanItems} asesmen
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Menampilkan daftar asesmen harian bagi siswa yang berhalangan hadir dengan keterangan{' '}
                  <strong className="text-slate-700 dark:text-slate-200">Sakit (S)</strong> atau{' '}
                  <strong className="text-slate-700 dark:text-slate-200">Izin (I)</strong> dan belum tuntas (&lt; KKM {kkm}).
                </p>
              </div>
            </div>

            <div className="p-4 sm:p-5">
              {susulanStudentGroups.length === 0 ? (
                <div className="py-10 px-4 text-center space-y-2">
                  <CheckCircle2 className="w-9 h-9 text-emerald-500 mx-auto" />
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    {searchQuery.trim()
                      ? `Tidak ada data asesmen susulan untuk "${searchQuery.trim()}"`
                      : 'Tidak ada siswa yang perlu mengikuti asesmen susulan'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    {searchQuery.trim()
                      ? 'Pastikan ejaan nama atau NIS sesuai, atau Anda tidak memiliki tanggungan asesmen susulan pada mata pelajaran ini.'
                      : 'Seluruh siswa yang berstatus Sakit (S) atau Izin (I) pada tanggal asesmen harian telah menuntaskan penilaiannya.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                  {/* Mobile & Tablet Student Picker + Stepper */}
                  <div className="lg:hidden space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                        Pilih Siswa ({susulanStudentGroups.length})
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {activeSusulanStudentIndex + 1} / {susulanStudentGroups.length}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={activeSusulanStudentIndex <= 0}
                        onClick={() => {
                          const prev = susulanStudentGroups[activeSusulanStudentIndex - 1];
                          if (prev) setSelectedSusulanStudentId(prev.student.id);
                        }}
                        aria-label="Siswa sebelumnya"
                        className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer shrink-0"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <div className="flex-1 min-w-0">
                        <SeamlessSelect
                          ariaLabel="Pilih siswa asesmen susulan"
                          value={activeSusulanGroup?.student.id || ''}
                          onChange={setSelectedSusulanStudentId}
                          options={susulanStudentGroups.map((g) => ({
                            value: g.student.id,
                            label: `${g.student.name} (${g.items.length} asesmen)`,
                          }))}
                        />
                      </div>
                      <button
                        type="button"
                        disabled={activeSusulanStudentIndex >= susulanStudentGroups.length - 1}
                        onClick={() => {
                          const next = susulanStudentGroups[activeSusulanStudentIndex + 1];
                          if (next) setSelectedSusulanStudentId(next.student.id);
                        }}
                        aria-label="Siswa berikutnya"
                        className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer shrink-0"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Desktop Student List Sidebar */}
                  <div className="hidden lg:block lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50/40 dark:bg-slate-950/30">
                    <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                        Daftar Siswa Susulan
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                        {susulanStudentGroups.length} siswa
                      </span>
                    </div>
                    <div className="max-h-[460px] overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800">
                      {susulanStudentGroups.map((grp) => {
                        const isSelected = activeSusulanGroup?.student.id === grp.student.id;
                        return (
                          <button
                            key={grp.student.id}
                            type="button"
                            onClick={() => setSelectedSusulanStudentId(grp.student.id)}
                            className={`w-full text-left px-3.5 py-2.5 transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                              isSelected
                                ? 'bg-teal-50/90 dark:bg-teal-950/40 text-teal-950 dark:text-teal-100'
                                : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            <div className="min-w-0">
                              <p
                                className={`text-xs font-semibold truncate ${
                                  isSelected ? 'text-teal-900 dark:text-teal-200' : ''
                                }`}
                              >
                                {grp.student.name}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                <span className="font-mono">{grp.student.nis || '-'}</span>
                                <span> · </span>
                                <span>{grp.items.length} asesmen susulan</span>
                              </p>
                            </div>
                            <ChevronRight
                              className={`w-4 h-4 shrink-0 ${
                                isSelected
                                  ? 'text-teal-700 dark:text-teal-400'
                                  : 'text-slate-300 dark:text-slate-600'
                              }`}
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Focused Selected Student Assessments */}
                  {activeSusulanGroup && (
                    <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-900">
                      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                            {activeSusulanGroup.student.name}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            <span className="font-mono">NIS: {activeSusulanGroup.student.nis || '-'}</span>
                            <span> · </span>
                            <span>{activeSusulanGroup.items.length} asesmen susulan</span>
                          </p>
                        </div>
                        <div className="hidden lg:flex items-center gap-1.5 shrink-0">
                          <span className="text-[11px] font-mono text-slate-500 tabular-nums mr-1">
                            {activeSusulanStudentIndex + 1} / {susulanStudentGroups.length}
                          </span>
                          <button
                            type="button"
                            disabled={activeSusulanStudentIndex <= 0}
                            onClick={() => {
                              const prev = susulanStudentGroups[activeSusulanStudentIndex - 1];
                              if (prev) setSelectedSusulanStudentId(prev.student.id);
                            }}
                            aria-label="Siswa sebelumnya"
                            className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={activeSusulanStudentIndex >= susulanStudentGroups.length - 1}
                            onClick={() => {
                              const next = susulanStudentGroups[activeSusulanStudentIndex + 1];
                              if (next) setSelectedSusulanStudentId(next.student.id);
                            }}
                            aria-label="Siswa berikutnya"
                            className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Mobile Card Layout */}
                      <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                        {activeSusulanGroup.items.map((row) => {
                          const hasDoc = hasActivityAttachment(row.activity);
                          const meta = link.activityDocsMeta?.[row.activity.id];
                          return (
                            <div key={row.cellKey} className="p-3.5 space-y-2.5">
                              <div className="flex items-start justify-between gap-2.5">
                                <div className="min-w-0">
                                  <p className="text-[13px] font-semibold text-slate-900 dark:text-slate-100 leading-snug break-words">
                                    {row.activity.title}
                                  </p>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                                    {row.chapterLabel} · {getIndonesianDayName(row.activity.date)},{' '}
                                    {formatShortDateId(row.activity.date)}
                                  </p>
                                </div>
                                <span
                                  className={`shrink-0 px-2 py-0.5 rounded-md border text-[10.5px] font-semibold whitespace-nowrap ${
                                    row.attendanceStatus === 'S'
                                      ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                                      : 'bg-sky-50 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-300'
                                  }`}
                                >
                                  {row.attendanceStatus === 'S' ? 'Sakit (S)' : 'Izin (I)'}
                                </span>
                              </div>

                              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                                <div className="text-[11px]">
                                  <span className="text-slate-500 dark:text-slate-400">Nilai Saat Ini: </span>
                                  {row.currentScore === null ? (
                                    <span className="font-semibold text-rose-600 dark:text-rose-400">
                                      Kosong
                                    </span>
                                  ) : (
                                    <span className="font-mono font-bold tabular-nums text-rose-700 dark:text-rose-400">
                                      {row.currentScore}
                                    </span>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => void openActivityDocModal(row.activity)}
                                  className={`min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                                    hasDoc
                                      ? 'border-teal-200 dark:border-teal-800 bg-teal-50/80 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50'
                                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                  }`}
                                  title="Lihat lampiran & catatan dokumentasi asesmen"
                                >
                                  {(row.activity.hasPhoto || meta?.hasPhoto) && (
                                    <Camera className="w-3 h-3 shrink-0" />
                                  )}
                                  {(row.activity.hasDocFile || meta?.hasDocFile) && (
                                    <Paperclip className="w-3 h-3 shrink-0" />
                                  )}
                                  {(row.activity.hasLink || meta?.hasLink || meta?.docLinkUrl) && (
                                    <Link2 className="w-3 h-3 shrink-0" />
                                  )}
                                  {!(
                                    row.activity.hasPhoto ||
                                    meta?.hasPhoto ||
                                    row.activity.hasDocFile ||
                                    meta?.hasDocFile ||
                                    row.activity.hasLink ||
                                    meta?.hasLink ||
                                    meta?.docLinkUrl
                                  ) && <FileText className="w-3 h-3 shrink-0" />}
                                  <span>{hasDoc ? 'Lampiran & Catatan' : 'Detail Asesmen'}</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Desktop Table Layout */}
                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="bg-slate-50/60 dark:bg-slate-950/40 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                              <th className="py-2.5 px-3.5">Asesmen &amp; Bab</th>
                              <th className="py-2.5 px-3 text-center">Kehadiran</th>
                              <th className="py-2.5 px-3 text-center">Nilai Saat Ini</th>
                              <th className="py-2.5 px-3.5 text-center">Lampiran &amp; Catatan</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                            {activeSusulanGroup.items.map((row) => {
                              const hasDoc = hasActivityAttachment(row.activity);
                              const meta = link.activityDocsMeta?.[row.activity.id];
                              return (
                                <tr
                                  key={row.cellKey}
                                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                                >
                                  <td className="py-3 px-3.5 align-middle">
                                    <p className="font-semibold text-slate-800 dark:text-slate-200">
                                      {row.activity.title}
                                    </p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                      {row.chapterLabel} · {getIndonesianDayName(row.activity.date)},{' '}
                                      {formatShortDateId(row.activity.date)}
                                    </p>
                                  </td>
                                  <td className="py-3 px-3 text-center align-middle">
                                    <span
                                      className={`text-[11px] font-semibold whitespace-nowrap ${
                                        row.attendanceStatus === 'S'
                                          ? 'text-amber-700 dark:text-amber-400'
                                          : 'text-sky-700 dark:text-sky-400'
                                      }`}
                                    >
                                      {row.attendanceStatus === 'S' ? 'Sakit (S)' : 'Izin (I)'}
                                    </span>
                                  </td>
                                  <td className="py-3 px-3 text-center align-middle">
                                    {row.currentScore === null ? (
                                      <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                        Kosong
                                      </span>
                                    ) : (
                                      <span className="font-mono font-bold tabular-nums text-rose-700 dark:text-rose-400">
                                        {row.currentScore}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-3 px-3.5 text-center align-middle">
                                    <button
                                      type="button"
                                      onClick={() => void openActivityDocModal(row.activity)}
                                      className={`min-h-[30px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                                        hasDoc
                                          ? 'border-teal-200 dark:border-teal-800 bg-teal-50/80 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50'
                                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                      }`}
                                      title="Lihat lampiran & catatan dokumentasi asesmen"
                                    >
                                      {(row.activity.hasPhoto || meta?.hasPhoto) && (
                                        <Camera className="w-3 h-3 shrink-0" />
                                      )}
                                      {(row.activity.hasDocFile || meta?.hasDocFile) && (
                                        <Paperclip className="w-3 h-3 shrink-0" />
                                      )}
                                      {(row.activity.hasLink || meta?.hasLink || meta?.docLinkUrl) && (
                                        <Link2 className="w-3 h-3 shrink-0" />
                                      )}
                                      {!(
                                        row.activity.hasPhoto ||
                                        meta?.hasPhoto ||
                                        row.activity.hasDocFile ||
                                        meta?.hasDocFile ||
                                        row.activity.hasLink ||
                                        meta?.hasLink ||
                                        meta?.docLinkUrl
                                      ) && <FileText className="w-3 h-3 shrink-0" />}
                                      <span>{hasDoc ? 'Lampiran & Catatan' : 'Detail'}</span>
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        )}

        {/* ==================== TAB: EVALUASI ==================== */}
        {activeTab === 'combined' && showCombinedTab && sharedCombinedData && (
          <motion.div
            key="shared-tab-combined"
            initial={SUBTAB_TRANSITION.initial}
            animate={SUBTAB_TRANSITION.animate}
            exit={SUBTAB_TRANSITION.exit}
          >
            <CombinedRecapModule
              embedded
              externalSearchQuery={searchQuery}
              schoolClass={sharedCombinedData.schoolClass}
              subject={sharedCombinedData.subject}
              students={sharedCombinedData.students}
              chapters={sharedCombinedData.chapters}
              activities={sharedCombinedData.activities}
              grades={sharedCombinedData.grades}
              sessions={sharedCombinedData.sessions}
            />
          </motion.div>
        )}

        {/* ==================== TAB: NILAI RAPOR ==================== */}
        {activeTab === 'reportCard' && showReportCardTab && sharedCombinedData && (
          <motion.div
            key="shared-tab-report-card"
            initial={SUBTAB_TRANSITION.initial}
            animate={SUBTAB_TRANSITION.animate}
            exit={SUBTAB_TRANSITION.exit}
          >
            <ReportCardModule
              isAdmin={false}
              embedded
              externalSearchQuery={searchQuery}
              preloadedFormats={reportCardFormats}
              loadingPreloadedFormats={loadingFormats}
              preferredFormatId={link.meta?.reportFormatId}
              schoolClass={sharedCombinedData.schoolClass}
              subject={sharedCombinedData.subject}
              students={sharedCombinedData.students}
              chapters={sharedCombinedData.chapters}
              activities={sharedCombinedData.activities}
              grades={sharedCombinedData.grades}
              sessions={sharedCombinedData.sessions}
              weights={
                link.meta?.weights || {
                  attendance: 15,
                  daily: 35,
                  midSemester: 25,
                  semester: 25,
                }
              }
              teacherName={link.meta.teacherName}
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
          const docChapter = sortedChapters.find((c) => c.id === selectedDocActivity.chapterId);
          const docResolvedObj = resolveActivityObjective(selectedDocActivity, docChapter);

          return (
            <ModalOverlay
              key="shared-student-doc-modal"
              panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
            >
              <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-tight break-words">
                      {selectedDocActivity.title}
                    </h3>
                    <p className="text-xs font-semibold text-teal-700 dark:text-teal-400 mt-0.5 truncate">
                      {typeLabel}
                      {selectedDocActivity.assessmentCategory
                        ? ` · ${formatAssessmentCategoryLabel(selectedDocActivity.assessmentCategory)}`
                        : ''}
                      {' · '}
                      {getIndonesianDayName(selectedDocActivity.date)}, {formatShortDateId(selectedDocActivity.date)}
                    </p>
                  </div>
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
                {docResolvedObj && (
                  <div className="p-3 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/80 dark:border-teal-800/60">
                    <p className="text-[11px] font-bold text-teal-800 dark:text-teal-300">
                      Tujuan Pembelajaran Terkait (TP {docResolvedObj.index + 1})
                    </p>
                    <p className="text-xs text-slate-700 dark:text-slate-200 mt-1 leading-relaxed">
                      {docResolvedObj.text}
                    </p>
                  </div>
                )}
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

              <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={closeActivityDocModal}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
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
