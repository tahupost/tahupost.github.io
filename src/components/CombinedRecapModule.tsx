import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Printer,
  Search,
  Share2,
  X,
} from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { INDICATOR_SPRING, ModalOverlay } from './MotionPrimitives';
import {
  AttendanceSession,
  AttendanceStatus,
  Chapter,
  CombinedWeights,
  LearningActivity,
  SchoolClass,
  Student,
  Subject,
  computeAttendanceSummary,
  formatAcademicYearWithSemester,
  formatBabText,
  formatShortDateId,
  isDailyActivity,
  isMidSemesterActivity,
  isSemesterExamActivity,
  stripBabPrefix,
} from '../types/academic';
import {
  CombinedRecapExportPayload,
  RecapAssessmentGroupExport,
  exportCombinedRecapPdf,
  triggerDirectBrowserPrint,
} from '../utils/combinedRecapExport';

interface Props {
  schoolClass?: SchoolClass | null;
  subject: Subject;
  students: Student[];
  chapters: Chapter[];
  activities: LearningActivity[];
  grades: Record<string, Record<string, number | null>>;
  sessions: AttendanceSession[];
  weights?: CombinedWeights;
  onChangeWeights?: (next: CombinedWeights) => Promise<void> | void;
  onOpenShareModal?: () => void;
  embedded?: boolean;
  externalSearchQuery?: string;
}

type CompletionFilter = 'all' | 'complete' | 'incomplete';

const ATTENDANCE_STATUS_META: Record<
  AttendanceStatus,
  { label: string; textClass: string }
> = {
  H: {
    label: 'Hadir',
    textClass: 'text-emerald-700 dark:text-emerald-400',
  },
  S: {
    label: 'Sakit',
    textClass: 'text-sky-700 dark:text-sky-400',
  },
  I: {
    label: 'Izin',
    textClass: 'text-amber-700 dark:text-amber-400',
  },
  A: {
    label: 'Alpa',
    textClass: 'text-rose-700 dark:text-rose-400',
  },
  B: {
    label: 'Bolos',
    textClass: 'text-rose-700 dark:text-rose-400',
  },
};

const StudentPassportAvatar: React.FC<{ gender?: 'L' | 'P'; name: string }> = ({
  gender,
  name,
}) => {
  const isFemale = gender === 'P';

  return (
    <div
      role="img"
      aria-label={`Foto pas siswa ${isFemale ? 'perempuan' : 'laki-laki'} ${name}`}
      className="w-12 h-12 aspect-square rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-gradient-to-b from-teal-50 to-slate-100 dark:from-slate-800 dark:to-slate-900 shrink-0 shadow-2xs"
    >
      {isFemale ? (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-full block"
        >
          <rect width="48" height="48" className="fill-teal-50/90 dark:fill-slate-800" />
          <circle cx="24" cy="20" r="16" className="fill-white/55 dark:fill-teal-950/35" />

          {/* Neat back hair silhouette */}
          <path
            d="M12.5 21C12.5 12.8 17.4 8 24 8C30.6 8 35.5 12.8 35.5 21V32.5C35.5 34.4 34.1 35.8 32.2 35.8H15.8C13.9 35.8 12.5 34.4 12.5 32.5V21Z"
            className="fill-slate-700 dark:fill-slate-600"
          />

          {/* Formal school uniform shoulders */}
          <path
            d="M6.5 48C7.4 39.2 13.8 34.8 24 34.8C34.2 34.8 40.6 39.2 41.5 48H6.5Z"
            className="fill-white dark:fill-slate-200"
          />
          <path
            d="M6.5 48C7.4 39.2 13.8 34.8 24 34.8C34.2 34.8 40.6 39.2 41.5 48"
            className="stroke-slate-200 dark:stroke-slate-400"
            strokeWidth="1"
          />

          {/* Collar & school tie */}
          <path
            d="M19 35.1L24 40.2L29 35.1"
            className="fill-slate-100 dark:fill-slate-300 stroke-slate-300 dark:stroke-slate-500"
            strokeWidth="1"
            strokeLinejoin="round"
          />
          <path
            d="M22.7 39L24 40.6L25.3 39L26 48H22L22.7 39Z"
            className="fill-teal-700 dark:fill-teal-600"
          />

          {/* Neck */}
          <rect
            x="21"
            y="29.5"
            width="6"
            height="6.2"
            rx="3"
            className="fill-amber-200/95 dark:fill-amber-300/85"
          />

          {/* Face */}
          <ellipse
            cx="24"
            cy="21.5"
            rx="7.8"
            ry="9"
            className="fill-amber-100 dark:fill-amber-200/90"
          />

          {/* Front neat hair framing face */}
          <path
            d="M16 19.6C16.6 13.5 19.9 10.6 24.4 10.6C28.9 10.6 31.7 13.7 32 19.6C30.2 16.4 27.3 15 23.6 15C20.4 15 17.9 16.6 16 19.6Z"
            className="fill-slate-700 dark:fill-slate-600"
          />

          {/* Facial details */}
          <circle cx="21.2" cy="21.6" r="0.9" className="fill-slate-700" />
          <circle cx="26.8" cy="21.6" r="0.9" className="fill-slate-700" />
          <path
            d="M22 25.4C23 26.3 25 26.3 26 25.4"
            className="stroke-slate-600/80"
            strokeWidth="1"
            strokeLinecap="round"
          />
        </svg>
      ) : (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-full block"
        >
          <rect width="48" height="48" className="fill-teal-50/90 dark:fill-slate-800" />
          <circle cx="24" cy="20" r="16" className="fill-white/55 dark:fill-teal-950/35" />

          {/* Formal school shirt shoulders */}
          <path
            d="M5.5 48C6.6 38.8 13.4 34.4 24 34.4C34.6 34.4 41.4 38.8 42.5 48H5.5Z"
            className="fill-white dark:fill-slate-200"
          />
          <path
            d="M5.5 48C6.6 38.8 13.4 34.4 24 34.4C34.6 34.4 41.4 38.8 42.5 48"
            className="stroke-slate-200 dark:stroke-slate-400"
            strokeWidth="1"
          />

          {/* Shirt collar & school necktie */}
          <path
            d="M18.4 34.8L24 40.4L29.6 34.8"
            className="fill-slate-100 dark:fill-slate-300 stroke-slate-300 dark:stroke-slate-500"
            strokeWidth="1"
            strokeLinejoin="round"
          />
          <path
            d="M22.4 38.8L24 40.7L25.6 38.8L26.3 48H21.7L22.4 38.8Z"
            className="fill-teal-700 dark:fill-teal-600"
          />

          {/* Neck */}
          <rect
            x="20.7"
            y="29.2"
            width="6.6"
            height="6.4"
            rx="3.2"
            className="fill-amber-200/95 dark:fill-amber-300/85"
          />

          {/* Ears */}
          <circle cx="15.8" cy="21.6" r="1.8" className="fill-amber-200/90 dark:fill-amber-300/80" />
          <circle cx="32.2" cy="21.6" r="1.8" className="fill-amber-200/90 dark:fill-amber-300/80" />

          {/* Face */}
          <ellipse
            cx="24"
            cy="21.2"
            rx="8"
            ry="9.2"
            className="fill-amber-100 dark:fill-amber-200/90"
          />

          {/* Neat short male hair */}
          <path
            d="M15.6 19.8C15.6 12.6 19.1 8.8 24.4 8.8C29.8 8.8 32.5 12.4 32.4 19.8C31.6 15.8 29.4 14.2 26.5 13.9C24.2 13.6 22 14.5 19.1 14.8C17.4 15 16.4 16.9 15.6 19.8Z"
            className="fill-slate-800 dark:fill-slate-600"
          />

          {/* Facial details */}
          <circle cx="21.1" cy="21.6" r="0.9" className="fill-slate-700" />
          <circle cx="26.9" cy="21.6" r="0.9" className="fill-slate-700" />
          <path
            d="M22 25.4C23 26.3 25 26.3 26 25.4"
            className="stroke-slate-600/80"
            strokeWidth="1"
            strokeLinecap="round"
          />
        </svg>
      )}
    </div>
  );
};

function getActivityTypeLabel(act: LearningActivity): string {
  if (act.activityType === 'Lain-lain' && act.customTypeLabel?.trim()) {
    return act.customTypeLabel.trim();
  }
  return act.activityType;
}

function formatActivityDate(act: LearningActivity): string {
  const shortDate = formatShortDateId(act.date);
  if (!shortDate) return '';
  return act.dayName ? `${act.dayName}, ${shortDate}` : shortDate;
}

export const CombinedRecapModule: React.FC<Props> = ({
  schoolClass,
  subject,
  students,
  chapters,
  activities,
  grades,
  sessions,
  onOpenShareModal,
  embedded = false,
  externalSearchQuery = '',
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [completionFilter, setCompletionFilter] = useState<CompletionFilter>('all');
  const [originClassFilter, setOriginClassFilter] = useState<string>('all');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [mobileListOpen, setMobileListOpen] = useState(false);

  const [attendanceHistoryOpen, setAttendanceHistoryOpen] = useState(false);
  const [subjectAccordionOpen, setSubjectAccordionOpen] = useState(true);
  // Default: ONLY the very first chapter/group (idx === 0, i.e., Bab 1) is open
  const [groupExpandOverrides, setGroupExpandOverrides] = useState<Record<string, boolean>>({});
  const [exportingPdf, setExportingPdf] = useState(false);
  const [printPreviewPayload, setPrintPreviewPayload] =
    useState<CombinedRecapExportPayload | null>(null);

  useEffect(() => {
    setGroupExpandOverrides({});
  }, [subject.id]);

  const sortedChapters = useMemo(
    () => [...chapters].sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)),
    [chapters],
  );

  const sortedActivities = useMemo(
    () => [...activities].sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)),
    [activities],
  );

  const sortedSessions = useMemo(
    () =>
      [...sessions].sort((a, b) => {
        if ((a.meetingNumber ?? 0) !== (b.meetingNumber ?? 0)) {
          return (a.meetingNumber ?? 0) - (b.meetingNumber ?? 0);
        }
        return (a.date || '').localeCompare(b.date || '');
      }),
    [sessions],
  );

  const availableOriginClasses = useMemo(() => {
    const names = new Set<string>();
    students.forEach((stu) => {
      const clsName = (stu.className || '').trim();
      if (clsName) names.add(clsName);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'id'));
  }, [students]);

  useEffect(() => {
    if (
      originClassFilter !== 'all' &&
      !availableOriginClasses.includes(originClassFilter)
    ) {
      setOriginClassFilter('all');
    }
  }, [availableOriginClasses, originClassFilter]);

  const effectiveSearchQuery = searchQuery.trim() || externalSearchQuery.trim();

  const studentRecaps = useMemo(() => {
    const totalActivities = sortedActivities.length;
    return students.map((stu) => {
      const att = computeAttendanceSummary(stu.id, sortedSessions);
      const stuScores = grades[stu.id] || {};
      let gradedCount = 0;
      for (const act of sortedActivities) {
        const val = stuScores[act.id];
        if (typeof val === 'number' && Number.isFinite(val)) {
          gradedCount += 1;
        }
      }
      const isComplete = totalActivities > 0 && gradedCount === totalActivities;
      return {
        student: stu,
        att,
        stuScores,
        gradedCount,
        totalActivities,
        isComplete,
      };
    });
  }, [students, sortedSessions, sortedActivities, grades]);

  const filteredRecaps = useMemo(() => {
    const q = effectiveSearchQuery.toLowerCase();
    return studentRecaps.filter((entry) => {
      const matchesQuery =
        !q ||
        entry.student.name.toLowerCase().includes(q) ||
        (entry.student.nis || '').toLowerCase().includes(q);
      if (!matchesQuery) return false;

      if (originClassFilter !== 'all') {
        const clsName = (entry.student.className || '').trim();
        if (clsName !== originClassFilter) return false;
      }

      if (completionFilter === 'complete') {
        return entry.totalActivities > 0 && entry.isComplete;
      }
      if (completionFilter === 'incomplete') {
        return entry.totalActivities > 0 && !entry.isComplete;
      }
      return true;
    });
  }, [studentRecaps, effectiveSearchQuery, originClassFilter, completionFilter]);

  useEffect(() => {
    if (filteredRecaps.length === 0) return;
    const stillVisible = filteredRecaps.some((r) => r.student.id === selectedStudentId);
    if (!stillVisible) {
      setSelectedStudentId(filteredRecaps[0].student.id);
    }
  }, [filteredRecaps, selectedStudentId]);

  const activeIndex = useMemo(() => {
    if (filteredRecaps.length === 0) return -1;
    const idx = filteredRecaps.findIndex((r) => r.student.id === selectedStudentId);
    return idx >= 0 ? idx : 0;
  }, [filteredRecaps, selectedStudentId]);

  const activeRecap = activeIndex >= 0 ? filteredRecaps[activeIndex] : null;

  // Group assessments strictly by actual Bab + Mid Semester + Semester
  const assessmentGroups = useMemo<RecapAssessmentGroupExport[]>(() => {
    if (!activeRecap) return [];
    const scores = activeRecap.stuScores;
    const dailyActs = sortedActivities.filter((a) => isDailyActivity(a));
    const midActs = sortedActivities.filter((a) => isMidSemesterActivity(a));
    const semActs = sortedActivities.filter((a) => isSemesterExamActivity(a));

    const chapterIdSet = new Set(sortedChapters.map((c) => c.id));
    const groups: RecapAssessmentGroupExport[] = [];

    const mapItems = (list: LearningActivity[]) =>
      list.map((act) => {
        const raw = scores[act.id];
        const score = typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
        return {
          id: act.id,
          title: act.title,
          typeLabel: getActivityTypeLabel(act),
          dateLabel: formatActivityDate(act),
          score,
        };
      });

    sortedChapters.forEach((ch, idx) => {
      const chActs = dailyActs.filter((a) => a.chapterId === ch.id);
      const items = mapItems(chActs);
      const gradedCount = items.filter((item) => item.score !== null).length;
      const cleanTitle = stripBabPrefix(ch.title);
      const label = cleanTitle
        ? `Bab ${idx + 1} · ${cleanTitle}`
        : formatBabText(ch.title) || `Bab ${idx + 1}`;
      groups.push({
        id: `chapter-${ch.id}`,
        title: label,
        gradedCount,
        totalCount: items.length,
        items,
      });
    });

    const orphanDailyActs = dailyActs.filter((a) => !chapterIdSet.has(a.chapterId));
    if (orphanDailyActs.length > 0) {
      const items = mapItems(orphanDailyActs);
      groups.push({
        id: 'group-daily-other',
        title: 'Aktivitas Harian Lainnya',
        gradedCount: items.filter((item) => item.score !== null).length,
        totalCount: items.length,
        items,
      });
    }

    if (midActs.length > 0) {
      const items = mapItems(midActs);
      groups.push({
        id: 'group-mid-semester',
        title: 'Penilaian Tengah Semester (UTS)',
        gradedCount: items.filter((item) => item.score !== null).length,
        totalCount: items.length,
        items,
      });
    }

    if (semActs.length > 0) {
      const items = mapItems(semActs);
      groups.push({
        id: 'group-semester',
        title: 'Penilaian Akhir Semester (UAS)',
        gradedCount: items.filter((item) => item.score !== null).length,
        totalCount: items.length,
        items,
      });
    }

    return groups;
  }, [activeRecap, sortedActivities, sortedChapters]);

  const periodLabel = formatAcademicYearWithSemester(
    schoolClass?.academicYear,
    schoolClass?.semester,
  );

  const resolvedStudentClassName =
    activeRecap?.student.className?.trim() || schoolClass?.name || '-';
  const resolvedStudentMajorName =
    activeRecap?.student.majorName?.trim() ||
    schoolClass?.majorName?.trim() ||
    subject.majorName?.trim() ||
    '-';

  const buildExportPayload = (): CombinedRecapExportPayload | null => {
    if (!activeRecap) return null;
    return {
      studentId: activeRecap.student.id,
      studentName: activeRecap.student.name,
      studentNis: activeRecap.student.nis?.trim() || '-',
      className: resolvedStudentClassName,
      majorName: resolvedStudentMajorName,
      subjectName: subject.name,
      teacherName: subject.teacherName?.trim() || '',
      periodLabel,
      totalMeetings: sortedSessions.length,
      totalAssessments: activeRecap.totalActivities,
      gradedAssessments: activeRecap.gradedCount,
      attendance: activeRecap.att,
      sessions: sortedSessions,
      groups: assessmentGroups,
    };
  };

  const handleExportPdf = () => {
    const payload = buildExportPayload();
    if (!payload || exportingPdf) return;
    setExportingPdf(true);
    window.setTimeout(() => {
      try {
        exportCombinedRecapPdf(payload);
      } finally {
        setExportingPdf(false);
      }
    }, 50);
  };

  const handlePrintRecap = () => {
    const payload = buildExportPayload();
    if (!payload) return;
    const { triggered } = triggerDirectBrowserPrint(payload);
    if (!triggered) {
      // Sandboxed iframe or mobile WebView blocked window.print() -> open clean in-app Print Preview
      setPrintPreviewPayload(payload);
    }
  };

  const handleSelectPrevStudent = () => {
    if (filteredRecaps.length <= 1 || activeIndex <= 0) return;
    setSelectedStudentId(filteredRecaps[activeIndex - 1].student.id);
  };

  const handleSelectNextStudent = () => {
    if (filteredRecaps.length <= 1 || activeIndex >= filteredRecaps.length - 1) return;
    setSelectedStudentId(filteredRecaps[activeIndex + 1].student.id);
  };

  const isGroupExpanded = (groupId: string, idx: number): boolean =>
    groupExpandOverrides[groupId] ?? idx === 0;

  const toggleGroupExpand = (groupId: string, idx: number) => {
    const current = isGroupExpanded(groupId, idx);
    setGroupExpandOverrides((prev) => ({
      ...prev,
      [groupId]: !current,
    }));
  };

  const allGroupsExpanded =
    assessmentGroups.length > 0 &&
    assessmentGroups.every((g, idx) => isGroupExpanded(g.id, idx));

  const toggleAllGroups = () => {
    const nextState = !allGroupsExpanded;
    const next: Record<string, boolean> = {};
    assessmentGroups.forEach((g) => {
      next[g.id] = nextState;
    });
    setGroupExpandOverrides(next);
  };

  const attendancePct = activeRecap?.att.score ?? null;
  const attendanceBarWidth =
    attendancePct !== null ? Math.min(100, Math.max(0, attendancePct)) : 0;
  const attendanceBarColorClass =
    attendancePct === null
      ? 'bg-slate-300 dark:bg-slate-700'
      : attendancePct >= 80
        ? 'bg-teal-600 dark:bg-teal-500'
        : attendancePct >= 60
          ? 'bg-amber-500 dark:bg-amber-400'
          : 'bg-rose-600 dark:bg-rose-500';

  const completionPct =
    activeRecap && activeRecap.totalActivities > 0
      ? Math.round((activeRecap.gradedCount / activeRecap.totalActivities) * 100)
      : 0;

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    completionFilter !== 'all' ||
    originClassFilter !== 'all';

  const resetFilters = () => {
    setSearchQuery('');
    setCompletionFilter('all');
    setOriginClassFilter('all');
  };

  return (
    <div className="space-y-5">
      {/* A. Page Content Header (Local to Rekap Gabungan — App Header untouched) */}
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100">
              Rekap Gabungan Kehadiran &amp; Penilaian
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Pilih siswa untuk melihat ringkasan kehadiran serta rincian nilai per bab dan tugas.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePrintRecap}
              disabled={!activeRecap}
              title="Cetak lembar rekap kehadiran dan penilaian siswa ini"
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Printer className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
              Cetak
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={!activeRecap || exportingPdf}
              title="Unduh file PDF rekap siswa ini"
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              {exportingPdf ? 'Mengekspor...' : 'Ekspor PDF'}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-xl sm:text-2xl font-bold font-display text-slate-900 dark:text-slate-100 tracking-tight text-balance">
              Rekap Gabungan
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-medium text-slate-700 dark:text-slate-200">
                {subject.name}
              </span>
              {schoolClass?.name && (
                <>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                    ·
                  </span>
                  <span>{schoolClass.name}</span>
                </>
              )}
              {periodLabel && (
                <>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                    ·
                  </span>
                  <span>{periodLabel}</span>
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start md:self-auto shrink-0">
            {onOpenShareModal && (
              <button
                type="button"
                onClick={onOpenShareModal}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-white dark:bg-slate-900 border border-teal-300 dark:border-teal-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-teal-800 dark:text-teal-300 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                title="Bagikan tautan rekap kepada siswa"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                Bagikan
              </button>
            )}
            <button
              type="button"
              onClick={handlePrintRecap}
              disabled={!activeRecap}
              title="Cetak lembar rekap kehadiran dan penilaian siswa ini"
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Printer className="w-4 h-4 shrink-0 text-slate-500 dark:text-slate-400" />
              Cetak
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={!activeRecap || exportingPdf}
              title="Unduh file PDF rekap siswa ini"
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Download className="w-4 h-4 shrink-0" />
              {exportingPdf ? 'Mengekspor...' : 'Ekspor PDF'}
            </button>
          </div>
        </div>
      )}

      {/* Empty State: No Students */}
      {students.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 sm:p-10 text-center space-y-1.5">
          <p className="text-sm sm:text-base font-semibold font-display text-slate-800 dark:text-slate-100">
            Belum ada data siswa pada kelas ini
          </p>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Data siswa diperlukan untuk menampilkan ringkasan kehadiran dan rincian penilaian.
          </p>
        </div>
      ) : (
        <div className="flex flex-col lg:flex-row items-start gap-5">
          {/* Mobile Student Search & Picker (Touch-friendly, zero horizontal overflow) */}
          <div className="lg:hidden w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama atau NIS siswa..."
                className="w-full min-h-[44px] pl-9 pr-9 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Hapus pencarian"
                  className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                {(
                  [
                    { id: 'all', label: 'Semua' },
                    { id: 'complete', label: 'Lengkap' },
                    { id: 'incomplete', label: 'Belum' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCompletionFilter(tab.id)}
                    className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      completionFilter === tab.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {availableOriginClasses.length > 1 && (
                <select
                  aria-label="Filter kelas asal"
                  value={originClassFilter}
                  onChange={(e) => setOriginClassFilter(e.target.value)}
                  className="min-h-[40px] px-3 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                >
                  <option value="all">Semua Kelas ({availableOriginClasses.length})</option>
                  {availableOriginClasses.map((clsName) => (
                    <option key={clsName} value={clsName}>
                      {clsName}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {filteredRecaps.length > 0 && activeRecap && (
              <div className="flex items-center gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setMobileListOpen((prev) => !prev)}
                  className="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {activeRecap.student.name}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      Siswa {activeIndex + 1} dari {filteredRecaps.length}
                    </p>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-150 ${
                      mobileListOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={handleSelectPrevStudent}
                    disabled={activeIndex <= 0}
                    aria-label="Siswa sebelumnya"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleSelectNextStudent}
                    disabled={activeIndex >= filteredRecaps.length - 1}
                    aria-label="Siswa berikutnya"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            <AnimatePresence initial={false}>
              {mobileListOpen && filteredRecaps.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18 }}
                  className="overflow-hidden border-t border-slate-100 dark:border-slate-800 pt-2"
                >
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
                    {filteredRecaps.map((entry, idx) => {
                      const isSelected = activeRecap?.student.id === entry.student.id;
                      return (
                        <button
                          key={entry.student.id}
                          type="button"
                          onClick={() => {
                            setSelectedStudentId(entry.student.id);
                            setMobileListOpen(false);
                          }}
                          className={`w-full min-h-[48px] px-2.5 py-2 text-left flex items-center justify-between gap-2 rounded-lg transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-900 dark:text-teal-200'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold truncate">
                              <span className="font-mono tabular-nums text-slate-400 mr-1.5">
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              {entry.student.name}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                              {[
                                entry.student.nis?.trim() || 'Tanpa NIS',
                                entry.att.score !== null ? `Hadir ${entry.att.score}%` : null,
                                `${entry.gradedCount}/${entry.totalActivities} nilai`,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Desktop Left Rail: Student Directory & Filters */}
          <aside className="hidden lg:flex lg:flex-col w-64 xl:w-72 shrink-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden lg:sticky lg:top-20 max-h-[calc(100dvh-6.5rem)]">
            <div className="p-3.5 border-b border-slate-100 dark:border-slate-800 space-y-2.5 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold font-display text-slate-800 dark:text-slate-100">
                  Daftar Siswa
                </h3>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {filteredRecaps.length} / {students.length}
                </span>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama atau NIS..."
                  className="w-full min-h-[38px] pl-8 pr-8 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Hapus pencarian"
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {availableOriginClasses.length > 1 && (
                <select
                  aria-label="Filter kelas asal"
                  value={originClassFilter}
                  onChange={(e) => setOriginClassFilter(e.target.value)}
                  className="w-full min-h-[36px] px-2.5 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                >
                  <option value="all">Semua Kelas Asal ({availableOriginClasses.length})</option>
                  {availableOriginClasses.map((clsName) => (
                    <option key={clsName} value={clsName}>
                      {clsName}
                    </option>
                  ))}
                </select>
              )}

              <LayoutGroup id={`combined-recap-completion-${embedded ? 'shared' : 'main'}`}>
                <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                  {(
                    [
                      { id: 'all', label: 'Semua' },
                      { id: 'complete', label: 'Lengkap' },
                      { id: 'incomplete', label: 'Belum' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setCompletionFilter(tab.id)}
                      className={`relative min-h-[30px] px-2 py-1 text-[11px] font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                        completionFilter === tab.id
                          ? 'text-slate-900 dark:text-slate-100'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {completionFilter === tab.id && (
                        <motion.span
                          layoutId={`combined-recap-indicator-${embedded ? 'shared' : 'main'}`}
                          transition={INDICATOR_SPRING}
                          aria-hidden="true"
                          className="absolute inset-0 rounded-lg bg-white dark:bg-slate-900 shadow-xs"
                        />
                      )}
                      <span className="relative z-10">{tab.label}</span>
                    </button>
                  ))}
                </div>
              </LayoutGroup>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredRecaps.length === 0 ? (
                <div className="p-6 text-center space-y-2">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Tidak ada siswa yang sesuai pencarian.
                  </p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      Reset filter
                    </button>
                  )}
                </div>
              ) : (
                filteredRecaps.map((entry, idx) => {
                  const isSelected = activeRecap?.student.id === entry.student.id;
                  return (
                    <button
                      key={entry.student.id}
                      type="button"
                      onClick={() => setSelectedStudentId(entry.student.id)}
                      className={`w-full px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-teal-50/90 dark:bg-teal-950/40'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p
                            className={`text-xs font-semibold truncate ${
                              isSelected
                                ? 'text-teal-900 dark:text-teal-200'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            <span className="font-mono tabular-nums text-[11px] text-slate-400 mr-1.5">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            {entry.student.name}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5 font-mono tabular-nums">
                            <span className="truncate">
                              {entry.student.nis?.trim() || '—'}
                            </span>
                            {availableOriginClasses.length > 1 && entry.student.className && (
                              <>
                                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                                  ·
                                </span>
                                <span className="font-sans truncate">
                                  {entry.student.className}
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                        <div className="text-right shrink-0 font-mono tabular-nums">
                          <p className="text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                            {entry.att.score !== null ? `${entry.att.score}%` : '—'}
                          </p>
                          <p className="text-[10.5px] text-slate-400 dark:text-slate-500">
                            {entry.gradedCount}/{entry.totalActivities}
                          </p>
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right Main Dossier Area */}
          <div className="flex-1 min-w-0 w-full space-y-5">
            {!activeRecap ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-3">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  Tidak ada siswa yang cocok dengan filter saat ini
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="min-h-[38px] px-4 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Tampilkan Semua Siswa
                  </button>
                )}
              </div>
            ) : (
              <motion.div
                key={activeRecap.student.id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-5"
              >
                {/* B. Identitas Siswa + E. Ringkasan Aktivitas */}
                <section
                  aria-label="Identitas Siswa"
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
                >
                  <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <StudentPassportAvatar
                        gender={activeRecap.student.gender}
                        name={activeRecap.student.name}
                      />
                      <div className="min-w-0">
                        <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-snug break-words">
                          {activeRecap.student.name}
                        </h3>
                        <dl className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                          <div className="inline-flex items-center gap-1">
                            <dt>NIS</dt>
                            <dd className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-200">
                              {activeRecap.student.nis?.trim() || '—'}
                            </dd>
                          </div>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                            ·
                          </span>
                          <div className="inline-flex items-center gap-1">
                            <dt>Kelas</dt>
                            <dd className="font-medium text-slate-700 dark:text-slate-200">
                              {resolvedStudentClassName}
                            </dd>
                          </div>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                            ·
                          </span>
                          <div className="inline-flex items-center gap-1">
                            <dt>Jurusan</dt>
                            <dd className="font-medium text-slate-700 dark:text-slate-200">
                              {resolvedStudentMajorName}
                            </dd>
                          </div>
                        </dl>
                      </div>
                    </div>

                    {/* Desktop Quick Student Stepper */}
                    <div className="hidden lg:flex items-center gap-1.5 shrink-0">
                      <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500 mr-1">
                        {activeIndex + 1} / {filteredRecaps.length}
                      </span>
                      <button
                        type="button"
                        onClick={handleSelectPrevStudent}
                        disabled={activeIndex <= 0}
                        aria-label="Siswa sebelumnya"
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={handleSelectNextStudent}
                        disabled={activeIndex >= filteredRecaps.length - 1}
                        aria-label="Siswa berikutnya"
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* E. Ringkasan Aktivitas (Compact, hairline-separated strip) */}
                  <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/35 px-4 sm:px-5 py-3 grid grid-cols-3 divide-x divide-slate-200/80 dark:divide-slate-800">
                    <div className="pr-3">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Pertemuan
                      </p>
                      <p className="text-sm sm:text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                        {sortedSessions.length}
                      </p>
                    </div>
                    <div className="px-3">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Penilaian
                      </p>
                      <p className="text-sm sm:text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                        {activeRecap.totalActivities}
                        <span className="text-[11px] font-sans font-normal text-slate-500 dark:text-slate-400 ml-1.5 hidden sm:inline">
                          ({activeRecap.gradedCount} terisi)
                        </span>
                      </p>
                    </div>
                    <div className="pl-3 min-w-0">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Mata Pelajaran
                      </p>
                      <p className="text-sm sm:text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5 truncate">
                        1
                        <span className="text-[11px] font-sans font-normal text-slate-500 dark:text-slate-400 ml-1.5 hidden sm:inline">
                          mapel aktif
                        </span>
                      </p>
                    </div>
                  </div>
                </section>

                {/* Wide Desktop 2-Column Grid: Kehadiran (Left) & Hasil Penilaian (Right), strictly card/list (no tables) */}
                <div className="grid grid-cols-1 xl:grid-cols-2 items-start gap-5">
                  {/* C. Ringkasan Kehadiran + Riwayat Absensi */}
                  <section
                    aria-label="Ringkasan Kehadiran"
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden min-w-0"
                  >
                    <div className="p-4 sm:p-5 space-y-4">
                      <div className="flex flex-wrap items-end justify-between gap-2">
                        <div>
                          <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
                            Ringkasan Kehadiran
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {sortedSessions.length > 0
                              ? `Dari ${sortedSessions.length} pertemuan tercatat`
                              : 'Belum ada pertemuan daftar hadir'}
                          </p>
                        </div>

                        <div className="text-right">
                          <p className="text-2xl font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400 leading-none">
                            {attendancePct !== null ? `${attendancePct.toFixed(1)}%` : '—'}
                          </p>
                          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-1">
                            {activeRecap.att.label}
                          </p>
                        </div>
                      </div>

                      {/* Progress Bar */}
                      <div className="space-y-1.5">
                        <div
                          role="progressbar"
                          aria-label="Persentase kehadiran siswa"
                          aria-valuenow={attendancePct ?? 0}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
                        >
                          <motion.div
                            initial={false}
                            animate={{ width: `${attendanceBarWidth}%` }}
                            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                            className={`h-full rounded-full ${attendanceBarColorClass}`}
                          />
                        </div>
                        {activeRecap.att.bolos > 0 && (
                          <p className="text-[11px] text-rose-700 dark:text-rose-400">
                            Catatan tambahan: {activeRecap.att.bolos} pertemuan tercatat bolos.
                          </p>
                        )}
                      </div>

                      {/* 4 Kartu Statistik Kehadiran (2x2 on mobile & 2-col desktop, 4-col on tablet/medium) */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-3">
                        <div className="rounded-xl p-3.5 bg-emerald-50/55 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/50">
                          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            Hadir
                          </p>
                          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                            {activeRecap.att.hadir}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                            {sortedSessions.length > 0
                              ? `${Math.round((activeRecap.att.hadir / sortedSessions.length) * 100)}% pertemuan`
                              : '0 pertemuan'}
                          </p>
                        </div>

                        <div className="rounded-xl p-3.5 bg-sky-50/55 dark:bg-sky-950/20 border border-sky-200/70 dark:border-sky-900/50">
                          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            Sakit
                          </p>
                          <p className="text-2xl font-bold font-mono tabular-nums text-sky-700 dark:text-sky-400 mt-1">
                            {activeRecap.att.sakit}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                            {sortedSessions.length > 0
                              ? `${Math.round((activeRecap.att.sakit / sortedSessions.length) * 100)}% pertemuan`
                              : '0 pertemuan'}
                          </p>
                        </div>

                        <div className="rounded-xl p-3.5 bg-amber-50/55 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/50">
                          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            Izin
                          </p>
                          <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
                            {activeRecap.att.izin}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                            {sortedSessions.length > 0
                              ? `${Math.round((activeRecap.att.izin / sortedSessions.length) * 100)}% pertemuan`
                              : '0 pertemuan'}
                          </p>
                        </div>

                        <div className="rounded-xl p-3.5 bg-rose-50/55 dark:bg-rose-950/20 border border-rose-200/70 dark:border-rose-900/50">
                          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            Alpa
                          </p>
                          <p className="text-2xl font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400 mt-1">
                            {activeRecap.att.alpa}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                            {activeRecap.att.bolos > 0
                              ? `+${activeRecap.att.bolos} bolos`
                              : sortedSessions.length > 0
                                ? `${Math.round((activeRecap.att.alpa / sortedSessions.length) * 100)}% pertemuan`
                                : '0 pertemuan'}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Expandable Riwayat Absensi (Clean Card List, NOT a table) */}
                    <div className="border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => setAttendanceHistoryOpen((prev) => !prev)}
                        aria-expanded={attendanceHistoryOpen}
                        className="w-full min-h-[48px] px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                      >
                        <span className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200">
                          Riwayat Kehadiran
                          <span className="font-normal text-slate-400 dark:text-slate-500 ml-1.5 font-mono tabular-nums">
                            · {sortedSessions.length} pertemuan
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 shrink-0">
                          <span>{attendanceHistoryOpen ? 'Sembunyikan' : 'Lihat Detail'}</span>
                          <ChevronDown
                            className={`w-4 h-4 transition-transform duration-150 ${
                              attendanceHistoryOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </span>
                      </button>

                      <AnimatePresence initial={false}>
                        {attendanceHistoryOpen && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                            className="overflow-hidden border-t border-slate-100 dark:border-slate-800"
                          >
                            {sortedSessions.length === 0 ? (
                              <p className="px-4 sm:px-5 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                                Belum ada sesi absensi yang tercatat pada mata pelajaran ini.
                              </p>
                            ) : (
                              <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-96 overflow-y-auto">
                                {sortedSessions.map((session) => {
                                  const rawStatus = session.records?.[activeRecap.student.id];
                                  const meta = rawStatus
                                    ? ATTENDANCE_STATUS_META[rawStatus]
                                    : null;
                                  const dateText = `${session.dayName ? `${session.dayName}, ` : ''}${formatShortDateId(session.date)}`;
                                  return (
                                    <div
                                      key={session.id}
                                      className="px-4 sm:px-5 py-3 flex items-start justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/25 transition-colors"
                                    >
                                      <div className="min-w-0">
                                        <p className="text-[11px] font-semibold font-mono tabular-nums text-teal-700 dark:text-teal-400">
                                          Pertemuan ke-{session.meetingNumber}
                                          <span className="font-normal text-slate-400 dark:text-slate-500 mx-1.5">
                                            ·
                                          </span>
                                          <span className="font-normal text-slate-500 dark:text-slate-400">
                                            {dateText}
                                          </span>
                                        </p>
                                        <p className="text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 mt-0.5 break-words">
                                          {session.topic?.trim() || 'Pertemuan pembelajaran'}
                                        </p>
                                      </div>
                                      <span
                                        className={`text-xs font-semibold shrink-0 whitespace-nowrap pt-0.5 ${
                                          meta
                                            ? meta.textClass
                                            : 'text-slate-400 dark:text-slate-500 font-normal italic'
                                        }`}
                                      >
                                        {meta ? meta.label : 'Belum Diisi'}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </section>

                  {/* D. Hasil Penilaian (Expandable Subject Card / Accordion — Bab 1 Open by Default) */}
                  <section aria-label="Hasil Penilaian" className="min-w-0">
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                      <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-baseline justify-between gap-2">
                        <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
                          Hasil Penilaian
                        </h3>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          Rincian nilai per bab
                        </span>
                      </div>

                      {/* Collapsed / Expandable Subject Accordion Trigger */}
                      <button
                        type="button"
                        onClick={() => setSubjectAccordionOpen((prev) => !prev)}
                        aria-expanded={subjectAccordionOpen}
                        className="w-full min-h-[66px] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-sm sm:text-base font-bold font-display text-slate-900 dark:text-slate-100 truncate">
                            {subject.name}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-mono tabular-nums">
                              {activeRecap.totalActivities} penilaian
                            </span>
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                              ·
                            </span>
                            <span
                              className={
                                activeRecap.totalActivities === 0
                                  ? 'text-slate-500 dark:text-slate-400'
                                  : activeRecap.isComplete
                                    ? 'font-medium text-emerald-700 dark:text-emerald-400'
                                    : 'font-medium text-amber-700 dark:text-amber-400'
                              }
                            >
                              {activeRecap.totalActivities === 0
                                ? 'Belum ada penilaian'
                                : activeRecap.isComplete
                                  ? 'Lengkap'
                                  : `${activeRecap.gradedCount} dari ${activeRecap.totalActivities} terisi`}
                            </span>
                          </p>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <div className="hidden sm:flex items-center gap-2">
                            <div className="w-16 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-teal-600 dark:bg-teal-400 transition-all duration-200"
                                style={{ width: `${completionPct}%` }}
                              />
                            </div>
                            <span className="text-xs font-mono tabular-nums font-semibold text-slate-600 dark:text-slate-300">
                              {activeRecap.gradedCount}/{activeRecap.totalActivities}
                            </span>
                          </div>
                          <ChevronDown
                            className={`w-4 h-4 text-slate-400 transition-transform duration-150 ${
                              subjectAccordionOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </div>
                      </button>

                      {/* Expanded Subject Assessment Content (Grouped by Bab & Activities) */}
                      <AnimatePresence initial={false}>
                        {subjectAccordionOpen && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                            className="overflow-hidden border-t border-slate-100 dark:border-slate-800"
                          >
                            {assessmentGroups.length === 0 ? (
                              <div className="px-4 sm:px-5 py-8 text-center">
                                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                                  Belum ada bab atau aktivitas penilaian yang tercatat untuk mata pelajaran ini.
                                </p>
                              </div>
                            ) : (
                              <div>
                                {assessmentGroups.length > 1 && (
                                  <div className="px-4 sm:px-5 py-2 bg-slate-50/40 dark:bg-slate-950/20 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                      {assessmentGroups.length} kelompok penilaian
                                    </span>
                                    <button
                                      type="button"
                                      onClick={toggleAllGroups}
                                      className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                                    >
                                      {allGroupsExpanded ? 'Tutup Semua Bab' : 'Buka Semua Bab'}
                                    </button>
                                  </div>
                                )}

                                <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
                                  {assessmentGroups.map((group, groupIdx) => {
                                    const expanded = isGroupExpanded(group.id, groupIdx);
                                    return (
                                      <div key={group.id}>
                                        <button
                                          type="button"
                                          onClick={() => toggleGroupExpand(group.id, groupIdx)}
                                          aria-expanded={expanded}
                                          className="w-full min-h-[44px] px-4 sm:px-5 py-2.5 bg-slate-50/75 dark:bg-slate-950/45 hover:bg-slate-100/70 dark:hover:bg-slate-800/40 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                                        >
                                          <span className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                                            {group.title}
                                          </span>
                                          <span className="inline-flex items-center gap-2 shrink-0">
                                            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                              {group.gradedCount}/{group.totalCount} dinilai
                                            </span>
                                            <ChevronDown
                                              className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 ${
                                                expanded ? 'rotate-180' : ''
                                              }`}
                                            />
                                          </span>
                                        </button>

                                        <AnimatePresence initial={false}>
                                          {expanded && (
                                            <motion.div
                                              initial={{ opacity: 0, height: 0 }}
                                              animate={{ opacity: 1, height: 'auto' }}
                                              exit={{ opacity: 0, height: 0 }}
                                              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                                              className="overflow-hidden"
                                            >
                                              {group.items.length === 0 ? (
                                                <p className="px-4 sm:px-5 py-3.5 text-xs text-slate-400 dark:text-slate-500 italic">
                                                  Belum ada aktivitas penilaian pada bagian ini.
                                                </p>
                                              ) : (
                                                <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                                                  {group.items.map((item) => (
                                                    <div
                                                      key={item.id}
                                                      className="px-4 sm:px-5 py-3 flex items-center justify-between gap-4 hover:bg-slate-50/60 dark:hover:bg-slate-800/25 transition-colors"
                                                    >
                                                      <div className="min-w-0">
                                                        <p className="text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 break-words">
                                                          {item.title}
                                                        </p>
                                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5">
                                                          <span>{item.typeLabel}</span>
                                                          {item.dateLabel && (
                                                            <>
                                                              <span
                                                                aria-hidden="true"
                                                                className="text-slate-300 dark:text-slate-600"
                                                              >
                                                                ·
                                                              </span>
                                                              <span className="font-mono tabular-nums">
                                                                {item.dateLabel}
                                                              </span>
                                                            </>
                                                          )}
                                                        </p>
                                                      </div>

                                                      <div className="shrink-0 text-right">
                                                        {item.score !== null ? (
                                                          <span className="text-sm sm:text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                                                            {item.score}
                                                          </span>
                                                        ) : (
                                                          <span className="text-xs text-slate-400 dark:text-slate-500 italic whitespace-nowrap">
                                                            Belum dinilai
                                                          </span>
                                                        )}
                                                      </div>
                                                    </div>
                                                  ))}
                                                </div>
                                              )}
                                            </motion.div>
                                          )}
                                        </AnimatePresence>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </section>
                </div>
              </motion.div>
            )}
          </div>
        </div>
      )}

      {/* Fallback Print Preview Modal (opens automatically if browser/iframe blocks window.print) */}
      <AnimatePresence>
        {printPreviewPayload && (
          <ModalOverlay
            key="combined-recap-print-preview"
            onBackdropClick={() => setPrintPreviewPayload(null)}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
              <div>
                <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
                  Pratinjau Cetak Rekap Gabungan
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Browser membatasi dialog cetak langsung pada mode pratinjau ini. Anda dapat mengunduh PDF siap cetak di bawah.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPrintPreviewPayload(null)}
                aria-label="Tutup pratinjau cetak"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              data-popup-scroll="true"
              className="flex-1 min-h-0 overflow-y-auto p-5 bg-slate-50 dark:bg-slate-950"
            >
              <div className="bg-white text-slate-900 border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5 shadow-xs">
                <div className="border-b border-slate-200 pb-3.5 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h4 className="text-base font-bold font-display text-slate-900">
                      Rekap Gabungan Kehadiran &amp; Penilaian
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {[
                        printPreviewPayload.subjectName,
                        printPreviewPayload.periodLabel,
                        printPreviewPayload.teacherName
                          ? `Guru: ${printPreviewPayload.teacherName}`
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <span className="text-xs font-bold text-teal-700">SIAKAD Presisi</span>
                </div>

                <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                  <div>
                    <span className="text-slate-500">Nama Siswa</span>
                    <p className="font-semibold text-slate-900">{printPreviewPayload.studentName}</p>
                  </div>
                  <div>
                    <span className="text-slate-500">Kelas</span>
                    <p className="font-semibold text-slate-900">{printPreviewPayload.className}</p>
                  </div>
                  <div>
                    <span className="text-slate-500">NIS</span>
                    <p className="font-mono font-semibold text-slate-900">
                      {printPreviewPayload.studentNis}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Jurusan</span>
                    <p className="font-semibold text-slate-900">{printPreviewPayload.majorName}</p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <h5 className="text-xs font-bold text-slate-900">Ringkasan Kehadiran</h5>
                    <span className="text-xs font-mono font-bold text-teal-700">
                      {printPreviewPayload.attendance.score !== null
                        ? `${printPreviewPayload.attendance.score.toFixed(1)}% · ${printPreviewPayload.attendance.label}`
                        : 'Belum Ada Data'}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-2 text-center">
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-2">
                      <p className="text-[11px] text-slate-600">Hadir</p>
                      <p className="text-base font-bold font-mono text-emerald-700">
                        {printPreviewPayload.attendance.hadir}
                      </p>
                    </div>
                    <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-2">
                      <p className="text-[11px] text-slate-600">Sakit</p>
                      <p className="text-base font-bold font-mono text-sky-700">
                        {printPreviewPayload.attendance.sakit}
                      </p>
                    </div>
                    <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2">
                      <p className="text-[11px] text-slate-600">Izin</p>
                      <p className="text-base font-bold font-mono text-amber-700">
                        {printPreviewPayload.attendance.izin}
                      </p>
                    </div>
                    <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-2">
                      <p className="text-[11px] text-slate-600">Alpa</p>
                      <p className="text-base font-bold font-mono text-rose-700">
                        {printPreviewPayload.attendance.alpa}
                      </p>
                    </div>
                  </div>
                </div>

                {printPreviewPayload.sessions.length > 0 && (
                  <div className="space-y-1.5">
                    <h5 className="text-xs font-bold text-slate-900">
                      Riwayat Kehadiran ({printPreviewPayload.sessions.length} pertemuan)
                    </h5>
                    <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                      {printPreviewPayload.sessions.map((s) => {
                        const st = s.records?.[printPreviewPayload.studentId];
                        const meta = st ? ATTENDANCE_STATUS_META[st] : null;
                        return (
                          <div
                            key={s.id}
                            className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-mono font-semibold text-teal-700">
                                Pertemuan ke-{s.meetingNumber}
                              </span>
                              <span className="text-slate-400 mx-1.5">·</span>
                              <span className="text-slate-500">
                                {s.dayName ? `${s.dayName}, ` : ''}
                                {formatShortDateId(s.date)}
                              </span>
                              <p className="text-slate-800 truncate">
                                {s.topic?.trim() || 'Pertemuan pembelajaran'}
                              </p>
                            </div>
                            <span
                              className={`font-semibold shrink-0 ${
                                st === 'H'
                                  ? 'text-emerald-700'
                                  : st === 'S'
                                    ? 'text-sky-700'
                                    : st === 'I'
                                      ? 'text-amber-700'
                                      : st === 'A' || st === 'B'
                                        ? 'text-rose-700'
                                        : 'text-slate-400 italic font-normal'
                              }`}
                            >
                              {meta ? meta.label : 'Belum Diisi'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <h5 className="text-xs font-bold text-slate-900">
                    Hasil Penilaian · {printPreviewPayload.subjectName}
                  </h5>
                  {printPreviewPayload.groups.map((g) => (
                    <div
                      key={g.id}
                      className="border border-slate-200 rounded-lg overflow-hidden"
                    >
                      <div className="px-3 py-1.5 bg-slate-100 flex items-center justify-between text-xs font-semibold text-slate-800">
                        <span>{g.title}</span>
                        <span className="font-mono text-[11px] text-slate-500">
                          {g.gradedCount}/{g.totalCount} dinilai
                        </span>
                      </div>
                      <div className="divide-y divide-slate-100">
                        {g.items.length === 0 ? (
                          <p className="px-3 py-2 text-xs text-slate-400 italic">
                            Belum ada aktivitas penilaian.
                          </p>
                        ) : (
                          g.items.map((item) => (
                            <div
                              key={item.id}
                              className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="font-medium text-slate-900">{item.title}</p>
                                <p className="text-[11px] text-slate-500">
                                  {[item.typeLabel, item.dateLabel].filter(Boolean).join(' · ')}
                                </p>
                              </div>
                              <span
                                className={
                                  item.score !== null
                                    ? 'font-mono font-bold text-slate-900'
                                    : 'text-slate-400 italic'
                                }
                              >
                                {item.score !== null ? item.score : 'Belum dinilai'}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPrintPreviewPayload(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => triggerDirectBrowserPrint(printPreviewPayload)}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                Cetak via Browser
              </button>
              <button
                type="button"
                onClick={() => {
                  exportCombinedRecapPdf(printPreviewPayload);
                  setPrintPreviewPayload(null);
                }}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Unduh PDF Siap Cetak
              </button>
            </div>
          </ModalOverlay>
        )}
      </AnimatePresence>
    </div>
  );
};
