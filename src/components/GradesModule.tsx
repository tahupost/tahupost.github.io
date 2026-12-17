import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Camera,
  CheckCircle2,
  ClipboardList,
  Edit3,
  FileText,
  FolderPlus,
  Info,
  Plus,
  Save,
  Search,
  Share2,
  SlidersHorizontal,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteActivity,
  deleteChapter,
  getActivityDocumentation,
  saveActivity,
  saveChapter,
  saveStudentGradesBatch,
} from '../services/academicService';
import { useDeleteConfirm } from '../context/DeleteConfirmContext';
import {
  getBodyCellCrosshairClass,
  getCrosshairKind,
  getHeaderCrosshairClass,
  getStickyCellBgClass,
  isColumnInCrosshair,
  useAdaptiveNameTier,
  useStickyTableScroll,
  useTableCrosshair,
} from '../hooks/useTableInteractions';
import { SeamlessSelect } from './SeamlessSelect';
import {
  ActivityCategory,
  ActivityDocumentation,
  ActivityType,
  CHAPTER_ACTIVITY_TYPES,
  Chapter,
  FIELD_LIMITS,
  LearningActivity,
  Student,
  Subject,
  compressImageToDataUrl,
  computeAverage,
  computeSemesterAverage,
  formatAdaptiveStudentName,
  formatBabText,
  formatShortDateId,
  getCompletionStatus,
  getIndonesianDayName,
  getTodayIsoDate,
  isDailyActivity,
  isMidSemesterActivity,
  isSemesterExamActivity,
  parseLearningObjectives,
} from '../types/academic';

interface Props {
  classId: string;
  subject: Subject;
  students: Student[];
  chapters: Chapter[];
  activities: LearningActivity[];
  grades: Record<string, Record<string, number | null>>;
  onReload: () => Promise<void>;
  onOpenShareModal?: () => void;
}

export const GradesModule: React.FC<Props> = ({
  classId,
  subject,
  students,
  chapters,
  activities,
  grades,
  onReload,
  onOpenShareModal,
}) => {
  const { requestDelete } = useDeleteConfirm();
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const adaptiveNameTier = useAdaptiveNameTier();
  const { activeCell, setActiveCell, selectCell } = useTableCrosshair();
  const [viewMode, setViewMode] = useState<'table' | 'quick' | 'missing'>('table');
  useStickyTableScroll(
    tableScrollRef,
    `${viewMode}:${students.length > 0}:${activities.length > 0}`,
  );
  const [missingStatusFilter, setMissingStatusFilter] = useState<'all' | 'unsubmitted' | 'below_kkm'>('all');
  const [missingActivityFilter, setMissingActivityFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [draftGrades, setDraftGrades] = useState<Record<string, Record<string, number | null>>>({});
  const [dirtyStudents, setDirtyStudents] = useState<Set<string>>(new Set());
  const [savingGrades, setSavingGrades] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  // Quick mode active column
  const [quickActivityId, setQuickActivityId] = useState<string>('');

  // Chapter modal
  const [chapterModalOpen, setChapterModalOpen] = useState(false);
  const [editingChapter, setEditingChapter] = useState<Chapter | null>(null);
  const [chapterTitle, setChapterTitle] = useState('');
  const [chapterObjective, setChapterObjective] = useState('');
  const [savingChapter, setSavingChapter] = useState(false);

  // Chapter Objective Viewer Modal
  const [objectiveViewerChapter, setObjectiveViewerChapter] = useState<Chapter | null>(null);

  // Activity modal
  const [activityModalOpen, setActivityModalOpen] = useState(false);
  const [editingActivity, setEditingActivity] = useState<LearningActivity | null>(null);
  const [actCategory, setActCategory] = useState<ActivityCategory>('chapter_activity');
  const [actChapterId, setActChapterId] = useState('');
  const [actTitle, setActTitle] = useState('');
  const [actDate, setActDate] = useState(getTodayIsoDate());
  const [actType, setActType] = useState<ActivityType>('Tugas Individu');
  const [actCustomType, setActCustomType] = useState('');
  const [actDocText, setActDocText] = useState('');
  const [actPhotoDataUrl, setActPhotoDataUrl] = useState<string>('');
  const [compressingPhoto, setCompressingPhoto] = useState(false);
  const [savingActivity, setSavingActivity] = useState(false);

  // Documentation viewer modal
  const [docModalActivity, setDocModalActivity] = useState<LearningActivity | null>(null);
  const [docDetails, setDocDetails] = useState<ActivityDocumentation | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);

  // Activity Full Detail modal (separate from Score Editor modal)
  const [detailModalActivity, setDetailModalActivity] = useState<LearningActivity | null>(null);
  const [detailDoc, setDetailDoc] = useState<ActivityDocumentation | null>(null);
  const [loadingDetailDoc, setLoadingDetailDoc] = useState(false);

  // Dedicated Score Editor Modals (outside read-only table)
  const [scoreModalActivity, setScoreModalActivity] = useState<LearningActivity | null>(null);
  const [scoreModalStudent, setScoreModalStudent] = useState<Student | null>(null);
  const [modalScoresDraft, setModalScoresDraft] = useState<Record<string, string>>({});
  const [modalSearch, setModalSearch] = useState('');
  const [savingModalScores, setSavingModalScores] = useState(false);
  const [cellActionPopupOpen, setCellActionPopupOpen] = useState(false);

  const handleSelectTableCell = (row: number, col: number) => {
    selectCell(row, col, false);
    setCellActionPopupOpen(true);
  };

  const closeCellActionPopup = () => {
    setCellActionPopupOpen(false);
    setActiveCell(null);
  };

  useEffect(() => {
    setDraftGrades(grades);
    setDirtyStudents(new Set());
  }, [grades, subject.id]);

  useEffect(() => {
    if (activities.length > 0 && !activities.some((a) => a.id === quickActivityId)) {
      setQuickActivityId(activities[0].id);
    }
  }, [activities, quickActivityId]);

  const kkm = subject.kkm || 75;

  const dailyActivities = useMemo(
    () => activities.filter((a) => isDailyActivity(a)),
    [activities],
  );

  const chapterActivitiesMap = useMemo(() => {
    const map: Record<string, LearningActivity[]> = {};
    chapters.forEach((ch) => {
      map[ch.id] = [];
    });
    dailyActivities.forEach((a) => {
      if (map[a.chapterId]) {
        map[a.chapterId].push(a);
      }
    });
    return map;
  }, [chapters, dailyActivities]);

  const midActivities = useMemo(
    () => activities.filter((a) => isMidSemesterActivity(a)),
    [activities],
  );
  const semesterActivities = useMemo(
    () => activities.filter((a) => isSemesterExamActivity(a)),
    [activities],
  );

  const colRanges = useMemo(() => {
    let cursor = 2;
    const chapterRanges: Record<string, { start: number; end: number }> = {};
    chapters.forEach((ch) => {
      const len = (chapterActivitiesMap[ch.id] || []).length + 2;
      chapterRanges[ch.id] = { start: cursor, end: cursor + len - 1 };
      cursor += len;
    });
    const dailyRecapStart = cursor;
    cursor += 2;
    const midStart = cursor;
    cursor += midActivities.length;
    const semStart = cursor;
    cursor += semesterActivities.length;
    const semRecapStart = cursor;
    return { chapterRanges, dailyRecapStart, midStart, semStart, semRecapStart };
  }, [chapters, chapterActivitiesMap, midActivities.length, semesterActivities.length]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) => s.name.toLowerCase().includes(q) || s.nis.toLowerCase().includes(q),
    );
  }, [students, searchQuery]);

  const orderedActivitiesWithGroup = useMemo(() => {
    const list: { activity: LearningActivity; groupLabel: string }[] = [];
    chapters.forEach((ch) => {
      const chActs = chapterActivitiesMap[ch.id] || [];
      chActs.forEach((act) => {
        list.push({
          activity: act,
          groupLabel: formatBabText(ch.title),
        });
      });
    });
    midActivities.forEach((act) => {
      list.push({ activity: act, groupLabel: 'Mid Semester (UTS)' });
    });
    semesterActivities.forEach((act) => {
      list.push({ activity: act, groupLabel: 'Semester (UAS)' });
    });
    return list;
  }, [chapters, chapterActivitiesMap, midActivities, semesterActivities]);

  const missingTrackerData = useMemo(() => {
    type MissingIssueKind = 'empty' | 'zero' | 'below_kkm';
    interface StudentIssueItem {
      activity: LearningActivity;
      groupLabel: string;
      score: number | null;
      kind: MissingIssueKind;
    }

    const allStudentsWithIssues: {
      student: Student;
      issues: StudentIssueItem[];
      emptyOrZeroCount: number;
      belowKkmCount: number;
    }[] = [];

    let totalUnsubmitted = 0;
    let totalBelowKkm = 0;

    students.forEach((stu) => {
      const stuScores = grades[stu.id] || {};
      const issues: StudentIssueItem[] = [];
      let emptyOrZeroCount = 0;
      let belowKkmCount = 0;

      orderedActivitiesWithGroup.forEach(({ activity, groupLabel }) => {
        const raw = stuScores[activity.id];
        if (raw === null || raw === undefined) {
          issues.push({ activity, groupLabel, score: null, kind: 'empty' });
          emptyOrZeroCount += 1;
          totalUnsubmitted += 1;
        } else if (raw === 0) {
          issues.push({ activity, groupLabel, score: 0, kind: 'zero' });
          emptyOrZeroCount += 1;
          totalUnsubmitted += 1;
        } else if (raw < kkm) {
          issues.push({ activity, groupLabel, score: raw, kind: 'below_kkm' });
          belowKkmCount += 1;
          totalBelowKkm += 1;
        }
      });

      if (issues.length > 0) {
        allStudentsWithIssues.push({
          student: stu,
          issues,
          emptyOrZeroCount,
          belowKkmCount,
        });
      }
    });

    const q = searchQuery.trim().toLowerCase();
    const visibleRows = allStudentsWithIssues
      .filter((entry) => {
        if (!q) return true;
        return (
          entry.student.name.toLowerCase().includes(q) ||
          entry.student.nis.toLowerCase().includes(q)
        );
      })
      .map((entry) => {
        const filteredIssues = entry.issues.filter((item) => {
          const matchAct =
            missingActivityFilter === 'all' || item.activity.id === missingActivityFilter;
          const matchStatus =
            missingStatusFilter === 'all'
              ? true
              : missingStatusFilter === 'unsubmitted'
                ? item.kind === 'empty' || item.kind === 'zero'
                : item.kind === 'below_kkm';
          return matchAct && matchStatus;
        });
        return {
          ...entry,
          filteredIssues,
        };
      })
      .filter((entry) => entry.filteredIssues.length > 0);

    return {
      studentsWithAnyIssueCount: allStudentsWithIssues.length,
      totalUnsubmitted,
      totalBelowKkm,
      visibleRows,
    };
  }, [
    students,
    grades,
    orderedActivitiesWithGroup,
    kkm,
    searchQuery,
    missingActivityFilter,
    missingStatusFilter,
  ]);

  const handleScoreChange = (studentId: string, activityId: string, rawVal: string) => {
    let parsed: number | null = null;
    if (rawVal.trim() !== '') {
      const n = Number(rawVal);
      if (Number.isNaN(n)) return;
      parsed = Math.min(100, Math.max(0, n));
    }

    setDraftGrades((prev) => ({
      ...prev,
      [studentId]: {
        ...(prev[studentId] || {}),
        [activityId]: parsed,
      },
    }));

    setDirtyStudents((prev) => {
      const next = new Set(prev);
      next.add(studentId);
      return next;
    });
    setSaveMessage(null);
  };

  const handleSaveAllGrades = async () => {
    if (dirtyStudents.size === 0) return;
    setSavingGrades(true);
    try {
      const updates = Array.from(dirtyStudents).map((studentId) => ({
        studentId,
        scores: draftGrades[studentId] || {},
        exists: Boolean(grades[studentId]),
      }));
      await saveStudentGradesBatch(classId, subject.id, updates);
      setDirtyStudents(new Set());
      setSaveMessage('Semua perubahan nilai berhasil disimpan.');
      await onReload();
    } finally {
      setSavingGrades(false);
    }
  };

  // Dedicated Activity Score Editor Modal handlers
  const openActivityScoreEditor = (act: LearningActivity) => {
    const initial: Record<string, string> = {};
    students.forEach((stu) => {
      const v = grades[stu.id]?.[act.id];
      initial[stu.id] = typeof v === 'number' ? String(v) : '';
    });
    setModalScoresDraft(initial);
    setModalSearch('');
    setScoreModalStudent(null);
    setScoreModalActivity(act);
  };

  const handleSaveActivityModalScores = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scoreModalActivity) return;
    setSavingModalScores(true);
    try {
      const updates: { studentId: string; scores: Record<string, number | null>; exists: boolean }[] = [];
      students.forEach((stu) => {
        const raw = (modalScoresDraft[stu.id] ?? '').trim();
        let parsed: number | null = null;
        if (raw !== '') {
          const n = Number(raw);
          if (!Number.isNaN(n)) {
            parsed = Math.min(100, Math.max(0, n));
          }
        }
        const prevVal = grades[stu.id]?.[scoreModalActivity.id] ?? null;
        if (prevVal !== parsed) {
          const nextScores: Record<string, number | null> = {
            ...(grades[stu.id] || {}),
          };
          if (parsed === null) {
            delete nextScores[scoreModalActivity.id];
          } else {
            nextScores[scoreModalActivity.id] = parsed;
          }
          updates.push({
            studentId: stu.id,
            scores: nextScores,
            exists: Boolean(grades[stu.id]),
          });
        }
      });

      if (updates.length > 0) {
        await saveStudentGradesBatch(classId, subject.id, updates);
        setSaveMessage(`Nilai kolom "${scoreModalActivity.title}" berhasil diperbarui (${updates.length} siswa).`);
        await onReload();
      }
      setScoreModalActivity(null);
    } finally {
      setSavingModalScores(false);
    }
  };

  // Dedicated Student Score Editor Modal handlers
  const openStudentScoreEditor = (stu: Student) => {
    const initial: Record<string, string> = {};
    activities.forEach((act) => {
      const v = grades[stu.id]?.[act.id];
      initial[act.id] = typeof v === 'number' ? String(v) : '';
    });
    setModalScoresDraft(initial);
    setScoreModalActivity(null);
    setScoreModalStudent(stu);
  };

  const handleSaveStudentModalScores = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scoreModalStudent) return;
    setSavingModalScores(true);
    try {
      const nextScores: Record<string, number | null> = {
        ...(grades[scoreModalStudent.id] || {}),
      };
      activities.forEach((act) => {
        const raw = (modalScoresDraft[act.id] ?? '').trim();
        if (raw === '') {
          delete nextScores[act.id];
        } else {
          const n = Number(raw);
          if (!Number.isNaN(n)) {
            nextScores[act.id] = Math.min(100, Math.max(0, n));
          }
        }
      });
      await saveStudentGradesBatch(classId, subject.id, [
        {
          studentId: scoreModalStudent.id,
          scores: nextScores,
          exists: Boolean(grades[scoreModalStudent.id]),
        },
      ]);
      setSaveMessage(`Nilai siswa ${scoreModalStudent.name} berhasil disimpan.`);
      setScoreModalStudent(null);
      await onReload();
    } finally {
      setSavingModalScores(false);
    }
  };

  // Resolve currently highlighted cell in read-only table for quick action bar
  const selectedTableContext = useMemo(() => {
    if (!activeCell) return null;
    const stu = filteredStudents[activeCell.row] || null;
    if (!stu) return null;
    let act: LearningActivity | null = null;
    for (const ch of chapters) {
      const chActs = chapterActivitiesMap[ch.id] || [];
      const start = colRanges.chapterRanges[ch.id]?.start ?? 2;
      if (activeCell.col >= start && activeCell.col < start + chActs.length) {
        act = chActs[activeCell.col - start] || null;
        break;
      }
    }
    if (!act && activeCell.col >= colRanges.midStart && activeCell.col < colRanges.midStart + midActivities.length) {
      act = midActivities[activeCell.col - colRanges.midStart] || null;
    }
    if (!act && activeCell.col >= colRanges.semStart && activeCell.col < colRanges.semStart + semesterActivities.length) {
      act = semesterActivities[activeCell.col - colRanges.semStart] || null;
    }
    return { student: stu, activity: act };
  }, [activeCell, filteredStudents, chapters, chapterActivitiesMap, colRanges, midActivities, semesterActivities]);

  // Chapter Modal Handlers
  const openAddChapter = () => {
    setEditingChapter(null);
    setChapterTitle(`Bab ${chapters.length + 1}: `);
    setChapterObjective('');
    setChapterModalOpen(true);
  };

  const openEditChapter = (ch: Chapter) => {
    setEditingChapter(ch);
    setChapterTitle(formatBabText(ch.title));
    setChapterObjective(ch.learningObjective || '');
    setChapterModalOpen(true);
  };

  const handleSaveChapter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chapterTitle.trim()) return;
    setSavingChapter(true);
    try {
      await saveChapter(classId, subject.id, {
        id: editingChapter?.id,
        title: formatBabText(chapterTitle),
        learningObjective: chapterObjective,
        orderIndex: editingChapter ? editingChapter.orderIndex : chapters.length + 1,
      });
      setChapterModalOpen(false);
      await onReload();
    } finally {
      setSavingChapter(false);
    }
  };

  const handleDeleteChapter = (ch: Chapter) => {
    const targetClassId = classId;
    const targetSubjectId = subject.id;
    const actCount = chapterActivitiesMap[ch.id]?.length || 0;
    requestDelete({
      key: `chapter:${targetClassId}:${targetSubjectId}:${ch.id}`,
      title: 'Menghapus Bab Pembelajaran',
      targetLabel: formatBabText(ch.title),
      description: `Mata Pelajaran ${subject.name} · ${actCount} aktivitas penilaian di dalam Bab ini ikut terhapus.`,
      onConfirm: async () => {
        await deleteChapter(targetClassId, targetSubjectId, ch.id);
        await onReload();
      },
    });
  };

  // Activity Modal Handlers
  const openAddActivity = (
    category: ActivityCategory,
    defaultChapterId?: string,
  ) => {
    setEditingActivity(null);
    setActCategory(category);
    setActChapterId(defaultChapterId || chapters[0]?.id || '');
    setActTitle(
      category === 'mid_semester'
        ? `Mid Semester ${midActivities.length + 1}`
        : category === 'semester'
          ? `Semester ${semesterActivities.length + 1}`
          : '',
    );
    setActDate(getTodayIsoDate());
    setActType(
      category === 'mid_semester'
        ? 'Mid Semester'
        : category === 'semester'
          ? 'Semester'
          : 'Tugas Individu',
    );
    setActCustomType('');
    setActDocText('');
    setActPhotoDataUrl('');
    setActivityModalOpen(true);
  };

  const openEditActivity = async (act: LearningActivity) => {
    setEditingActivity(act);
    setActCategory(act.category);
    setActChapterId(act.chapterId);
    setActTitle(act.title);
    setActDate(act.date);
    setActType(act.activityType);
    setActCustomType(act.customTypeLabel || '');
    setActDocText(act.docText || '');
    setActPhotoDataUrl('');
    setActivityModalOpen(true);
    if (act.hasPhoto) {
      const docData = await getActivityDocumentation(classId, subject.id, act.id);
      if (docData?.docPhotoDataUrl) {
        setActPhotoDataUrl(docData.docPhotoDataUrl);
      }
      if (docData?.docText) {
        setActDocText(docData.docText);
      }
    }
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCompressingPhoto(true);
    try {
      const compressed = await compressImageToDataUrl(file);
      setActPhotoDataUrl(compressed);
    } finally {
      setCompressingPhoto(false);
    }
  };

  const handleSaveActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actTitle.trim()) return;
    if (actCategory === 'chapter_activity' && !actChapterId) return;

    setSavingActivity(true);
    try {
      const dayName = getIndonesianDayName(actDate);
      const finalType: ActivityType =
        actCategory === 'mid_semester'
          ? 'Mid Semester'
          : actCategory === 'semester'
            ? 'Semester'
            : actType;

      await saveActivity(classId, subject.id, {
        id: editingActivity?.id,
        chapterId: actCategory === 'chapter_activity' ? actChapterId : '',
        category: actCategory,
        title: actTitle,
        date: actDate,
        dayName,
        activityType: finalType,
        customTypeLabel: finalType === 'Lain-lain' ? actCustomType : '',
        docText: actDocText,
        docPhotoDataUrl: actPhotoDataUrl || undefined,
        hasPhoto: Boolean(actPhotoDataUrl) || Boolean(editingActivity?.hasPhoto),
        orderIndex: editingActivity ? editingActivity.orderIndex : activities.length + 1,
      });
      setActivityModalOpen(false);
      await onReload();
    } finally {
      setSavingActivity(false);
    }
  };

  const handleDeleteActivity = (act: LearningActivity) => {
    const targetClassId = classId;
    const targetSubjectId = subject.id;
    const typeLabel =
      act.activityType === 'Lain-lain' && act.customTypeLabel
        ? act.customTypeLabel
        : act.activityType;
    requestDelete({
      key: `activity:${targetClassId}:${targetSubjectId}:${act.id}`,
      title: 'Menghapus Kolom Penilaian',
      targetLabel: act.title,
      description: `${typeLabel} · ${act.dayName}, ${formatShortDateId(act.date)} (${subject.name}).`,
      onConfirm: async () => {
        await deleteActivity(targetClassId, targetSubjectId, act.id);
        await onReload();
      },
    });
  };

  const openDocViewer = async (act: LearningActivity) => {
    setDocModalActivity(act);
    setDocDetails(null);
    setLoadingDoc(true);
    try {
      const data = await getActivityDocumentation(classId, subject.id, act.id);
      setDocDetails(data);
    } finally {
      setLoadingDoc(false);
    }
  };

  const openDetailModal = async (act: LearningActivity) => {
    setDetailModalActivity(act);
    setDetailDoc(null);
    if (act.hasPhoto || act.docText) {
      setLoadingDetailDoc(true);
      try {
        const data = await getActivityDocumentation(classId, subject.id, act.id);
        setDetailDoc(data);
      } finally {
        setLoadingDetailDoc(false);
      }
    } else {
      setLoadingDetailDoc(false);
    }
  };

  const renderKetuntasan = (avg: number | null) => {
    const status = getCompletionStatus(avg, kkm);
    if (status === 'Belum Dinilai') {
      return <span className="text-xs text-slate-400">-</span>;
    }
    if (status === 'Tuntas') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          Tuntas
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400 whitespace-nowrap">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
        Tidak Tuntas
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Header & Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold font-display text-slate-900 dark:text-slate-100">
            Penilaian Pembelajaran · {subject.name}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Ketuntasan otomatis KKM {kkm} (≥ {kkm} Tuntas, &lt; {kkm} Tidak Tuntas)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openAddChapter}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
          >
            <FolderPlus className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            Tambah Bab
          </button>

          <button
            type="button"
            onClick={() => openAddActivity('chapter_activity')}
            disabled={chapters.length === 0}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Tambah Aktivitas
          </button>

          <button
            type="button"
            onClick={() => openAddActivity('mid_semester')}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
          >
            + Mid Semester
          </button>

          <button
            type="button"
            onClick={() => openAddActivity('semester')}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
          >
            + Semester
          </button>

          {onOpenShareModal && (
            <button
              type="button"
              onClick={onOpenShareModal}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-white dark:bg-slate-900 border border-teal-300 dark:border-teal-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-teal-800 dark:text-teal-300 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              title="Bagikan Shortlink Laporan Siswa"
            >
              <Share2 className="w-4 h-4" />
              Bagikan
            </button>
          )}
        </div>
      </div>

      {/* Chapters & Tujuan Pembelajaran Strip */}
      {chapters.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <Target className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              Struktur Bab & Tujuan Pembelajaran ({chapters.length} Bab)
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {chapters.map((ch) => {
              const count = chapterActivitiesMap[ch.id]?.length || 0;
              return (
                <div
                  key={ch.id}
                  className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 flex flex-col justify-between gap-2"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                        {formatBabText(ch.title)}
                      </p>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditChapter(ch)}
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                          title="Edit Bab"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteChapter(ch)}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          title="Hapus Bab"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    {(() => {
                      const tpList = parseLearningObjectives(ch.learningObjective);
                      if (tpList.length === 0) {
                        return (
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            Tujuan pembelajaran belum diisi.
                          </p>
                        );
                      }
                      return (
                        <ol className="mt-1 space-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                          {tpList.slice(0, 2).map((tp, idx) => (
                            <li key={idx} className="flex items-start gap-1.5 min-w-0">
                              <span className="font-mono font-semibold text-teal-700 dark:text-teal-400 shrink-0">
                                {idx + 1}.
                              </span>
                              <span className="truncate">{tp}</span>
                            </li>
                          ))}
                          {tpList.length > 2 && (
                            <li className="text-[11px] text-slate-400 dark:text-slate-500 pl-4">
                              +{tpList.length - 2} poin TP lainnya
                            </li>
                          )}
                        </ol>
                      );
                    })()}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-200/60 dark:border-slate-800 text-xs">
                    <span className="text-slate-500 font-mono">{count} aktivitas</span>
                    <button
                      type="button"
                      onClick={() => openAddActivity('chapter_activity', ch.id)}
                      className="font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      + Tambah Kolom
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Search, View Switch & Save Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama atau NIS siswa..."
              className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'table'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Tabel Rekap Lengkap
            </button>
            <button
              type="button"
              onClick={() => setViewMode('quick')}
              className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'quick'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Input & Edit Nilai
            </button>
            <button
              type="button"
              onClick={() => setViewMode('missing')}
              className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'missing'
                  ? 'bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              Belum Setor &amp; &lt; KKM
              {missingTrackerData.studentsWithAnyIssueCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 tabular-nums">
                  {missingTrackerData.studentsWithAnyIssueCount}
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {saveMessage && (
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
              {saveMessage}
            </span>
          )}
          {viewMode === 'quick' || dirtyStudents.size > 0 ? (
            <button
              type="button"
              disabled={dirtyStudents.size === 0 || savingGrades}
              onClick={() => void handleSaveAllGrades()}
              className={`min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl transition-all cursor-pointer whitespace-nowrap ${
                dirtyStudents.size > 0
                  ? 'bg-teal-700 hover:bg-teal-800 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
              }`}
            >
              <Save className="w-4 h-4" />
              {savingGrades
                ? 'Menyimpan...'
                : dirtyStudents.size > 0
                  ? `Simpan Nilai (${dirtyStudents.size} siswa)`
                  : 'Tersimpan'}
            </button>
          ) : (
            <button
              type="button"
              disabled={activities.length === 0 || students.length === 0}
              onClick={() => setViewMode('quick')}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              <SlidersHorizontal className="w-4 h-4" />
              Ruang Edit Nilai
            </button>
          )}
        </div>
      </div>

      {/* Main Content */}
      {students.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center">
          <BookOpen className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Belum ada siswa di kelas ini
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Tambahkan daftar siswa pada menu "Kelas & Mapel" terlebih dahulu untuk mulai menginput nilai.
          </p>
        </div>
      ) : activities.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center">
          <FolderPlus className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Belum ada kolom penilaian
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-4">
            Mulai dengan menambahkan Bab dan Aktivitas Pembelajaran, atau tambahkan kolom Mid Semester / Semester.
          </p>
          <button
            type="button"
            onClick={openAddChapter}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white text-sm font-semibold rounded-xl cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Buat Bab Pertama
          </button>
        </div>
      ) : viewMode === 'quick' ? (
        /* Mobile-Friendly Quick Grading Mode */
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="flex-1">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Pilih Kolom Penilaian
              </label>
              <SeamlessSelect
                ariaLabel="Pilih Kolom Penilaian"
                variant="subtle"
                value={quickActivityId}
                onChange={setQuickActivityId}
                placeholder="Pilih kolom penilaian"
                options={activities.map((act) => ({
                  value: act.id,
                  label: `${act.title} · ${act.activityType} (${formatShortDateId(act.date)})`,
                }))}
              />
            </div>
            {(() => {
              const activeAct = activities.find((a) => a.id === quickActivityId);
              if (!activeAct) return null;
              return (
                <button
                  type="button"
                  onClick={() => void openDocViewer(activeAct)}
                  className="min-h-[44px] self-end inline-flex items-center gap-2 px-4 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  Cek Dokumentasi
                </button>
              );
            })()}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredStudents.map((stu, idx) => {
              const score = draftGrades[stu.id]?.[quickActivityId] ?? '';
              const numScore = typeof score === 'number' ? score : null;
              return (
                <div
                  key={stu.id}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {idx + 1}. {stu.name}
                    </p>
                    <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-500">
                      <span className="font-mono">{stu.nis || 'Tanpa NIS'}</span>
                      <span>·</span>
                      {renderKetuntasan(numScore)}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      value={score === null ? '' : score}
                      onChange={(e) => handleScoreChange(stu.id, quickActivityId, e.target.value)}
                      placeholder="0-100"
                      className="w-20 min-h-[44px] px-2.5 py-2 text-center font-mono text-sm font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : viewMode === 'missing' ? (
        /* Missing Submissions & Below-KKM Student Task Tracker */
        <div className="space-y-4">
          {/* Summary Strip & Filters */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Siswa Perlu Tindak Lanjut
                </p>
                <p className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100 mt-1">
                  {missingTrackerData.studentsWithAnyIssueCount}
                  <span className="text-xs font-normal text-slate-500 ml-1.5">
                    / {students.length} siswa
                  </span>
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/50">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                  Tugas Kosong / Nilai 0
                </p>
                <p className="text-xl font-bold font-mono text-amber-800 dark:text-amber-300 mt-1">
                  {missingTrackerData.totalUnsubmitted}
                  <span className="text-xs font-normal ml-1.5">item tugas</span>
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-rose-50/60 dark:bg-rose-950/20 border border-rose-200/80 dark:border-rose-900/50">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-800 dark:text-rose-300">
                  Nilai Di Bawah KKM (&lt; {kkm})
                </p>
                <p className="text-xl font-bold font-mono text-rose-700 dark:text-rose-300 mt-1">
                  {missingTrackerData.totalBelowKkm}
                  <span className="text-xs font-normal ml-1.5">item tugas</span>
                </p>
              </div>
            </div>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'all' as const, label: 'Semua Kendala' },
                  { id: 'unsubmitted' as const, label: 'Belum Setor (Kosong / 0)' },
                  { id: 'below_kkm' as const, label: `Nilai < KKM (${kkm})` },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMissingStatusFilter(opt.id)}
                    className={`min-h-[34px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      missingStatusFilter === opt.id
                        ? 'bg-slate-900 dark:bg-teal-700 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="w-full md:w-72">
                <SeamlessSelect
                  ariaLabel="Filter berdasarkan tugas"
                  variant="subtle"
                  value={missingActivityFilter}
                  onChange={setMissingActivityFilter}
                  placeholder="Semua Aktivitas Penilaian"
                  options={[
                    { value: 'all', label: 'Semua Tugas & Penilaian' },
                    ...orderedActivitiesWithGroup.map(({ activity, groupLabel }) => ({
                      value: activity.id,
                      label: `${activity.title} · ${groupLabel}`,
                    })),
                  ]}
                />
              </div>
            </div>
          </div>

          {missingTrackerData.visibleRows.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center">
              <CheckCircle2 className="w-10 h-10 text-emerald-600 dark:text-emerald-400 mx-auto mb-3" />
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Tidak ada tugas kosong atau nilai di bawah KKM pada filter ini
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Semua siswa yang ditampilkan sudah menyetor dan memenuhi ketuntasan KKM {kkm}.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {missingTrackerData.visibleRows.map(({ student, filteredIssues }) => {
                const unsubmittedCount = filteredIssues.filter(
                  (i) => i.kind === 'empty' || i.kind === 'zero',
                ).length;
                const belowCount = filteredIssues.filter((i) => i.kind === 'below_kkm').length;
                return (
                  <div
                    key={student.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                            {student.name}
                          </h3>
                          {student.nis && (
                            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                              NIS: {student.nis}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-1 text-xs">
                          {unsubmittedCount > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                              <AlertTriangle className="w-3 h-3" />
                              {unsubmittedCount} Belum Setor (Kosong / 0)
                            </span>
                          )}
                          {belowCount > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                              <AlertCircle className="w-3 h-3" />
                              {belowCount} Di Bawah KKM (&lt; {kkm})
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => openStudentScoreEditor(student)}
                        className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0 self-start sm:self-center"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Lengkapi Nilai Siswa
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800">
                      {filteredIssues.map(({ activity, groupLabel, score, kind }) => {
                        const isUnsubmitted = kind === 'empty' || kind === 'zero';
                        const typeLabel =
                          activity.activityType === 'Lain-lain' && activity.customTypeLabel
                            ? activity.customTypeLabel
                            : activity.activityType;
                        const hasDocText = Boolean(activity.docText && activity.docText.trim());
                        const hasAnyDoc = hasDocText || Boolean(activity.hasPhoto);
                        return (
                          <div
                            key={activity.id}
                            className={`p-3 rounded-xl border transition-colors flex flex-col justify-between gap-2.5 ${
                              isUnsubmitted
                                ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-200/80 dark:border-amber-900/60'
                                : 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-200/80 dark:border-rose-900/60'
                            }`}
                          >
                            <div className="space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-snug">
                                    {activity.title}
                                  </p>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                                    {groupLabel} · {typeLabel}
                                  </p>
                                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                                    {activity.dayName}, {formatShortDateId(activity.date)}
                                  </p>
                                </div>
                                <span
                                  className={`shrink-0 px-2 py-1 rounded-lg font-mono text-[11px] font-bold ${
                                    kind === 'empty'
                                      ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                      : kind === 'zero'
                                        ? 'bg-amber-200/80 dark:bg-amber-900/70 text-amber-900 dark:text-amber-200'
                                        : 'bg-rose-200/80 dark:bg-rose-900/70 text-rose-900 dark:text-rose-200'
                                  }`}
                                >
                                  {kind === 'empty' ? 'Kosong' : `Nilai ${score}`}
                                </span>
                              </div>

                              {/* Detail Dokumentasi Tugas */}
                              <div className="rounded-lg bg-white/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 px-2.5 py-2 space-y-1">
                                <div className="flex items-center justify-between gap-1.5">
                                  <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">
                                    <FileText className="w-3 h-3 text-teal-700 dark:text-teal-400 shrink-0" />
                                    Dokumentasi Tugas
                                  </span>
                                  {activity.hasPhoto && (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-teal-700 dark:text-teal-400">
                                      <Camera className="w-3 h-3 shrink-0" />
                                      Ada Foto
                                    </span>
                                  )}
                                </div>
                                {hasDocText ? (
                                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-3 whitespace-pre-line">
                                    {activity.docText}
                                  </p>
                                ) : (
                                  <p className="text-[11px] italic text-slate-400 dark:text-slate-500">
                                    {activity.hasPhoto
                                      ? 'Dokumentasi berupa lampiran foto tugas.'
                                      : 'Belum ada catatan dokumentasi pada tugas ini.'}
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 pt-1">
                              <button
                                type="button"
                                onClick={() => void openDetailModal(activity)}
                                className="flex-1 min-h-[32px] inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-teal-500 text-slate-700 dark:text-slate-200 text-[11px] font-semibold transition-colors cursor-pointer"
                                title={
                                  hasAnyDoc
                                    ? 'Buka detail & dokumentasi lengkap tugas ini'
                                    : 'Buka detail tugas ini'
                                }
                              >
                                <Info className="w-3 h-3 text-teal-700 dark:text-teal-400 shrink-0" />
                                {hasAnyDoc ? 'Lihat Dokumentasi' : 'Detail Tugas'}
                              </button>
                              <button
                                type="button"
                                onClick={() => openActivityScoreEditor(activity)}
                                className="min-h-[32px] inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
                                title="Edit nilai pada kolom tugas ini"
                              >
                                <Edit3 className="w-3 h-3 shrink-0" />
                                Edit Nilai
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Full Grouped Spreadsheet Gradebook Table (Read-Only Protected) */
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div
            ref={tableScrollRef}
            className="overflow-auto max-h-[max(16rem,calc(100dvh-10.75rem-env(safe-area-inset-top,0px)))] lg:max-h-[max(18rem,calc(100dvh-7.75rem-env(safe-area-inset-top,0px)))] academic-scroll"
          >
            <table className="w-full border-separate border-spacing-0 text-left text-xs sm:text-sm [&_th]:border-b [&_th]:border-slate-200 dark:[&_th]:border-slate-700 [&_tbody_td]:border-b [&_tbody_td]:border-slate-100 dark:[&_tbody_td]:border-slate-800">
              <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800">
                {/* Row 1: Bab & Exam Groups */}
                <tr className="bg-slate-100 dark:bg-slate-800">
                  <th
                    rowSpan={2}
                    className={`hidden sm:table-cell sticky left-0 z-30 bg-slate-100 dark:bg-slate-800 py-3 px-1.5 font-semibold text-slate-700 dark:text-slate-200 border-r border-slate-200 dark:border-slate-700 w-10 min-w-[40px] max-w-[40px] text-center transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 0))}`}
                  >
                    No
                  </th>
                  <th
                    rowSpan={2}
                    className={`sticky left-0 sm:left-[40px] z-30 bg-slate-100 dark:bg-slate-800 py-3 px-2.5 sm:px-3 font-semibold text-slate-700 dark:text-slate-200 border-r border-slate-200 dark:border-slate-700 w-[124px] min-w-[124px] max-w-[132px] sm:w-[190px] sm:min-w-[190px] sm:max-w-[210px] sticky-col-shadow transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 1))}`}
                  >
                    Nama Siswa
                  </th>

                  {chapters.map((ch) => {
                    const chActs = chapterActivitiesMap[ch.id] || [];
                    const colSpan = chActs.length + 2; // activities + Rata-rata Bab + Ketuntasan
                    const range = colRanges.chapterRanges[ch.id];
                    return (
                      <th
                        key={ch.id}
                        colSpan={colSpan}
                        className={`py-2.5 px-3 text-center font-bold text-slate-900 dark:text-slate-100 border-r border-slate-200 dark:border-slate-700 bg-teal-50 dark:bg-teal-950 transition-colors ${getHeaderCrosshairClass(range ? isColumnInCrosshair(activeCell, range.start, range.end) : false)}`}
                      >
                        <div className="flex items-center justify-center gap-2">
                          <span className="truncate max-w-[240px]">{formatBabText(ch.title)}</span>
                          <button
                            type="button"
                            onClick={() => setObjectiveViewerChapter(ch)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-teal-700 dark:text-teal-300 hover:bg-teal-50 cursor-pointer shrink-0"
                            title="Lihat Tujuan Pembelajaran"
                          >
                            <Target className="w-3 h-3" />
                            TP
                          </button>
                        </div>
                      </th>
                    );
                  })}

                  <th
                    colSpan={2}
                    className={`py-2.5 px-3 text-center font-bold text-slate-900 dark:text-slate-100 border-r border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.dailyRecapStart, colRanges.dailyRecapStart + 1))}`}
                  >
                    Rekap Nilai Harian
                  </th>

                  {midActivities.length > 0 && (
                    <th
                      colSpan={midActivities.length}
                      className={`py-2.5 px-3 text-center font-bold text-slate-900 dark:text-slate-100 border-r border-slate-200 dark:border-slate-700 bg-sky-50 dark:bg-sky-950 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.midStart, colRanges.midStart + midActivities.length - 1))}`}
                    >
                      Mid Semester (UTS)
                    </th>
                  )}

                  {semesterActivities.length > 0 && (
                    <th
                      colSpan={semesterActivities.length}
                      className={`py-2.5 px-3 text-center font-bold text-slate-900 dark:text-slate-100 border-r border-slate-200 dark:border-slate-700 bg-indigo-50 dark:bg-indigo-950 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.semStart, colRanges.semStart + semesterActivities.length - 1))}`}
                    >
                      Semester (UAS)
                    </th>
                  )}

                  <th
                    colSpan={2}
                    className={`py-2.5 px-3 text-center font-bold text-slate-900 dark:text-slate-100 bg-indigo-50/70 dark:bg-indigo-950/60 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.semRecapStart, colRanges.semRecapStart + 1))}`}
                  >
                    Rekap Nilai Semester
                  </th>
                </tr>

                {/* Row 2: Individual Activity Columns */}
                <tr className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300">
                  {chapters.map((ch) => {
                    const chActs = chapterActivitiesMap[ch.id] || [];
                    const chStart = colRanges.chapterRanges[ch.id]?.start ?? 2;
                    return (
                      <React.Fragment key={ch.id}>
                        {chActs.map((act, aIdx) => (
                          <th
                            key={act.id}
                            className={`py-1.5 px-2 min-w-[98px] max-w-[120px] w-[108px] border-r border-slate-200 dark:border-slate-700 align-top transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, chStart + aIdx))}`}
                          >
                            <div className="flex flex-col gap-0.5">
                              <span
                                title={act.title}
                                className="font-semibold text-[11px] text-slate-900 dark:text-slate-100 leading-tight truncate block"
                              >
                                {act.title}
                              </span>
                              <span className="text-[10px] font-medium text-teal-700 dark:text-teal-400 truncate block leading-tight">
                                {act.activityType === 'Lain-lain' && act.customTypeLabel
                                  ? act.customTypeLabel
                                  : act.activityType}
                              </span>
                              <span className="text-[10px] text-slate-500 font-mono truncate block leading-tight">
                                {formatShortDateId(act.date)}
                              </span>
                              <div className="flex items-center gap-1 mt-1">
                                <button
                                  type="button"
                                  onClick={() => void openDetailModal(act)}
                                  title="Lihat detail lengkap & pengaturan kolom"
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                                >
                                  <Info className="w-2.5 h-2.5 text-teal-700 dark:text-teal-400" />
                                  Detail
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openActivityScoreEditor(act)}
                                  title="Edit nilai khusus kolom ini"
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 rounded text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/60 cursor-pointer"
                                >
                                  <SlidersHorizontal className="w-2.5 h-2.5" />
                                  Nilai
                                </button>
                              </div>
                            </div>
                          </th>
                        ))}
                        <th
                          className={`py-2 px-2.5 min-w-[82px] text-center font-semibold border-r border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, chStart + chActs.length))}`}
                        >
                          Rata Bab
                        </th>
                        <th
                          className={`py-2 px-2.5 min-w-[105px] text-center font-semibold border-r border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, chStart + chActs.length + 1))}`}
                        >
                          Ketuntasan
                        </th>
                      </React.Fragment>
                    );
                  })}

                  <th
                    className={`py-2 px-2.5 min-w-[90px] text-center font-semibold border-r border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.dailyRecapStart))}`}
                  >
                    Rata Harian
                  </th>
                  <th
                    className={`py-2 px-2.5 min-w-[110px] text-center font-semibold border-r border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.dailyRecapStart + 1))}`}
                  >
                    Status
                  </th>

                  {midActivities.map((act, mIdx) => (
                    <th
                      key={act.id}
                      className={`py-1.5 px-2 min-w-[98px] max-w-[120px] w-[108px] border-r border-slate-200 dark:border-slate-700 align-top transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.midStart + mIdx))}`}
                    >
                      <div className="flex flex-col gap-0.5">
                        <span
                          title={act.title}
                          className="font-semibold text-[11px] text-slate-900 dark:text-slate-100 leading-tight truncate block"
                        >
                          {act.title}
                        </span>
                        <span className="text-[10px] font-medium text-sky-700 dark:text-sky-400 truncate block leading-tight">
                          UTS
                        </span>
                        <span className="text-[10px] text-slate-500 font-mono truncate block leading-tight">
                          {formatShortDateId(act.date)}
                        </span>
                        <div className="flex items-center gap-1 mt-1">
                          <button
                            type="button"
                            onClick={() => void openDetailModal(act)}
                            title="Lihat detail lengkap & pengaturan kolom"
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                          >
                            <Info className="w-2.5 h-2.5 text-sky-700 dark:text-sky-400" />
                            Detail
                          </button>
                          <button
                            type="button"
                            onClick={() => openActivityScoreEditor(act)}
                            title="Edit nilai khusus kolom ini"
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 rounded text-sky-800 dark:text-sky-300 hover:bg-sky-100 cursor-pointer"
                          >
                            <SlidersHorizontal className="w-2.5 h-2.5" />
                            Nilai
                          </button>
                        </div>
                      </div>
                    </th>
                  ))}

                  {semesterActivities.map((act, sIdx) => (
                    <th
                      key={act.id}
                      className={`py-1.5 px-2 min-w-[98px] max-w-[120px] w-[108px] border-r border-slate-200 dark:border-slate-700 align-top transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.semStart + sIdx))}`}
                    >
                      <div className="flex flex-col gap-0.5">
                        <span
                          title={act.title}
                          className="font-semibold text-[11px] text-slate-900 dark:text-slate-100 leading-tight truncate block"
                        >
                          {act.title}
                        </span>
                        <span className="text-[10px] font-medium text-indigo-700 dark:text-indigo-400 truncate block leading-tight">
                          UAS
                        </span>
                        <span className="text-[10px] text-slate-500 font-mono truncate block leading-tight">
                          {formatShortDateId(act.date)}
                        </span>
                        <div className="flex items-center gap-1 mt-1">
                          <button
                            type="button"
                            onClick={() => void openDetailModal(act)}
                            title="Lihat detail lengkap & pengaturan kolom"
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                          >
                            <Info className="w-2.5 h-2.5 text-indigo-700 dark:text-indigo-400" />
                            Detail
                          </button>
                          <button
                            type="button"
                            onClick={() => openActivityScoreEditor(act)}
                            title="Edit nilai khusus kolom ini"
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded text-indigo-800 dark:text-indigo-300 hover:bg-indigo-100 cursor-pointer"
                          >
                            <SlidersHorizontal className="w-2.5 h-2.5" />
                            Nilai
                          </button>
                        </div>
                      </div>
                    </th>
                  ))}

                  <th
                    className={`py-2 px-2.5 min-w-[96px] text-center font-semibold border-r border-slate-200 dark:border-slate-700 bg-indigo-50/50 dark:bg-indigo-950/40 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.semRecapStart))}`}
                  >
                    Rata Semester
                  </th>
                  <th
                    className={`py-2 px-2.5 min-w-[110px] text-center font-semibold bg-indigo-50/50 dark:bg-indigo-950/40 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.semRecapStart + 1))}`}
                  >
                    Status
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredStudents.map((stu, idx) => {
                  const stuScores = draftGrades[stu.id] || {};
                  const dailyAvg = computeAverage(dailyActivities.map((a) => stuScores[a.id]));
                  const midAvg = computeAverage(midActivities.map((a) => stuScores[a.id]));
                  const semAvg = computeAverage(semesterActivities.map((a) => stuScores[a.id]));
                  const semesterAvg = computeSemesterAverage(midAvg, semAvg);
                  const kind0 = getCrosshairKind(activeCell, idx, 0);
                  const kind1 = getCrosshairKind(activeCell, idx, 1);

                  return (
                    <tr
                      key={stu.id}
                      className="group hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td
                        onClick={() => handleSelectTableCell(idx, 0)}
                        className={`hidden sm:table-cell sticky left-0 z-10 py-2 px-1.5 text-center font-mono text-xs text-slate-500 border-r border-slate-200 dark:border-slate-800 w-10 min-w-[40px] max-w-[40px] cursor-pointer transition-colors ${getStickyCellBgClass(kind0)}`}
                      >
                        {idx + 1}
                      </td>
                      <td
                        onClick={() => handleSelectTableCell(idx, 1)}
                        className={`sticky left-0 sm:left-[40px] z-10 py-2 px-2.5 sm:px-3 border-r border-slate-200 dark:border-slate-800 w-[124px] min-w-[124px] max-w-[132px] sm:w-[190px] sm:min-w-[190px] sm:max-w-[210px] sticky-col-shadow cursor-pointer transition-colors ${getStickyCellBgClass(kind1)}`}
                      >
                        <p
                          title={stu.name}
                          className="font-semibold text-slate-900 dark:text-slate-100 truncate"
                        >
                          {formatAdaptiveStudentName(stu.name, adaptiveNameTier)}
                        </p>
                        {stu.nis?.trim() && (
                          <p className="text-[11px] text-slate-400 font-mono truncate">
                            {stu.nis}
                          </p>
                        )}
                      </td>

                      {chapters.map((ch) => {
                        const chActs = chapterActivitiesMap[ch.id] || [];
                        const chAvg = computeAverage(chActs.map((a) => stuScores[a.id]));
                        const chStart = colRanges.chapterRanges[ch.id]?.start ?? 2;
                        return (
                          <React.Fragment key={ch.id}>
                            {chActs.map((act, aIdx) => {
                              const val = stuScores[act.id];
                              const colIdx = chStart + aIdx;
                              return (
                                <td
                                  key={act.id}
                                  onClick={() => handleSelectTableCell(idx, colIdx)}
                                  className={`py-2 px-2.5 border-r border-slate-100 dark:border-slate-800 text-center cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, colIdx))}`}
                                >
                                  <span
                                    className={`inline-block min-w-[2.25rem] font-mono text-xs font-semibold ${
                                      typeof val === 'number'
                                        ? val >= kkm
                                          ? 'text-slate-900 dark:text-slate-100'
                                          : 'text-rose-700 dark:text-rose-400'
                                        : 'text-slate-400'
                                    }`}
                                  >
                                    {val === null || val === undefined ? '-' : val}
                                  </span>
                                </td>
                              );
                            })}
                            <td
                              onClick={() => handleSelectTableCell(idx, chStart + chActs.length)}
                              className={`py-2 px-2.5 text-center font-mono font-bold text-slate-800 dark:text-slate-200 border-r border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20 cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, chStart + chActs.length))}`}
                            >
                              {chAvg !== null ? chAvg : '-'}
                            </td>
                            <td
                              onClick={() => handleSelectTableCell(idx, chStart + chActs.length + 1)}
                              className={`py-2 px-2.5 text-center border-r border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20 cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, chStart + chActs.length + 1))}`}
                            >
                              {renderKetuntasan(chAvg)}
                            </td>
                          </React.Fragment>
                        );
                      })}

                      <td
                        onClick={() => handleSelectTableCell(idx, colRanges.dailyRecapStart)}
                        className={`py-2 px-2.5 text-center font-mono font-bold text-slate-900 dark:text-slate-100 border-r border-slate-100 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/20 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, colRanges.dailyRecapStart))}`}
                      >
                        {dailyAvg !== null ? dailyAvg : '-'}
                      </td>
                      <td
                        onClick={() => handleSelectTableCell(idx, colRanges.dailyRecapStart + 1)}
                        className={`py-2 px-2.5 text-center border-r border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/20 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, colRanges.dailyRecapStart + 1))}`}
                      >
                        {renderKetuntasan(dailyAvg)}
                      </td>

                      {midActivities.map((act, mIdx) => {
                        const val = stuScores[act.id];
                        const colIdx = colRanges.midStart + mIdx;
                        return (
                          <td
                            key={act.id}
                            onClick={() => handleSelectTableCell(idx, colIdx)}
                            className={`py-2 px-2.5 border-r border-slate-100 dark:border-slate-800 text-center bg-sky-50/20 dark:bg-sky-950/10 cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, colIdx))}`}
                          >
                            <span
                              className={`inline-block min-w-[2.25rem] font-mono text-xs font-semibold ${
                                typeof val === 'number'
                                  ? val >= kkm
                                    ? 'text-slate-900 dark:text-slate-100'
                                    : 'text-rose-700 dark:text-rose-400'
                                  : 'text-slate-400'
                              }`}
                            >
                              {val === null || val === undefined ? '-' : val}
                            </span>
                          </td>
                        );
                      })}

                      {semesterActivities.map((act, sIdx) => {
                        const val = stuScores[act.id];
                        const colIdx = colRanges.semStart + sIdx;
                        return (
                          <td
                            key={act.id}
                            onClick={() => handleSelectTableCell(idx, colIdx)}
                            className={`py-2 px-2.5 border-r border-slate-100 dark:border-slate-800 text-center bg-indigo-50/20 dark:bg-indigo-950/10 cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, colIdx))}`}
                          >
                            <span
                              className={`inline-block min-w-[2.25rem] font-mono text-xs font-semibold ${
                                typeof val === 'number'
                                  ? val >= kkm
                                    ? 'text-slate-900 dark:text-slate-100'
                                    : 'text-rose-700 dark:text-rose-400'
                                  : 'text-slate-400'
                              }`}
                            >
                              {val === null || val === undefined ? '-' : val}
                            </span>
                          </td>
                        );
                      })}

                      <td
                        onClick={() => handleSelectTableCell(idx, colRanges.semRecapStart)}
                        className={`py-2 px-2.5 text-center font-mono font-bold text-indigo-900 dark:text-indigo-200 border-r border-slate-100 dark:border-slate-800 bg-indigo-50/30 dark:bg-indigo-950/20 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, colRanges.semRecapStart))}`}
                      >
                        {semesterAvg !== null ? semesterAvg : '-'}
                      </td>
                      <td
                        onClick={() => handleSelectTableCell(idx, colRanges.semRecapStart + 1)}
                        className={`py-2 px-2.5 text-center bg-indigo-50/30 dark:bg-indigo-950/20 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, colRanges.semRecapStart + 1))}`}
                      >
                        {renderKetuntasan(semesterAvg)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Tambah/Edit Bab */}
      {chapterModalOpen && (
        <div
          data-popup-overlay="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl">
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                  {editingChapter ? 'Edit Bab & Tujuan Pembelajaran' : 'Tambah Bab Baru'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Atur nama Bab dan daftar tujuan pembelajaran mata pelajaran.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setChapterModalOpen(false)}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveChapter} className="flex flex-col min-h-0 flex-1">
              <div
                data-popup-scroll="true"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4"
              >
              <div>
                <label className="block text-xs font-semibold mb-1.5">Nama Bab</label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.chapterTitleMax}
                  value={chapterTitle}
                  onChange={(e) => setChapterTitle(e.target.value)}
                  placeholder="Contoh: Bab 1: Aljabar Linear"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  Tujuan Pembelajaran Bab
                </label>
                <textarea
                  rows={4}
                  maxLength={FIELD_LIMITS.learningObjectiveMax}
                  value={chapterObjective}
                  onChange={(e) => setChapterObjective(e.target.value)}
                  placeholder="Tuliskan tujuan pembelajaran (1 baris = 1 poin TP)..."
                  className="w-full p-3.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Gunakan baris baru (Enter) untuk menambahkan poin tujuan pembelajaran ke-2 dan seterusnya.
                </p>
              </div>
              </div>
              <div className="shrink-0 p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setChapterModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 text-sm rounded-xl hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingChapter}
                  className="min-h-[42px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl cursor-pointer whitespace-nowrap"
                >
                  {savingChapter ? 'Menyimpan...' : 'Simpan Bab'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tambah/Edit Aktivitas */}
      {activityModalOpen && (
        <div
          data-popup-overlay="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl">
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                  {editingActivity
                    ? 'Edit Kolom Penilaian'
                    : actCategory === 'mid_semester'
                      ? 'Tambah Kolom Mid Semester'
                      : actCategory === 'semester'
                        ? 'Tambah Kolom Semester'
                        : 'Tambah Aktivitas Pembelajaran'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Lengkapi detail kolom nilai, tanggal pelaksanaan, catatan, dan dokumentasi.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActivityModalOpen(false)}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveActivity} className="flex flex-col min-h-0 flex-1">
              <div
                data-popup-scroll="true"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4"
              >
              {actCategory === 'chapter_activity' && (
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Pilih Bab</label>
                  <SeamlessSelect
                    ariaLabel="Pilih Bab"
                    value={actChapterId}
                    onChange={setActChapterId}
                    placeholder="Pilih Bab"
                    options={chapters.map((ch) => ({
                      value: ch.id,
                      label: formatBabText(ch.title),
                    }))}
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  Judul Aktivitas / Kolom Nilai
                </label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.activityTitleMax}
                  value={actTitle}
                  onChange={(e) => setActTitle(e.target.value)}
                  placeholder="Misal: Kuis Persamaan, Praktikum Kimia, UTS Ganjil"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1.5">
                    Tanggal ({getIndonesianDayName(actDate)})
                  </label>
                  <input
                    type="date"
                    required
                    value={actDate}
                    onChange={(e) => setActDate(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>

                {actCategory === 'chapter_activity' && (
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Jenis Aktivitas</label>
                    <SeamlessSelect
                      ariaLabel="Jenis Aktivitas"
                      value={actType}
                      onChange={(val) => setActType(val as ActivityType)}
                      options={CHAPTER_ACTIVITY_TYPES.map((type) => ({
                        value: type,
                        label: type,
                      }))}
                    />
                  </div>
                )}
              </div>

              {actCategory === 'chapter_activity' && actType === 'Lain-lain' && (
                <div>
                  <label className="block text-xs font-semibold mb-1.5">
                    Keterangan Jenis Aktivitas Lainnya
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.customTypeMax}
                    value={actCustomType}
                    onChange={(e) => setActCustomType(e.target.value)}
                    placeholder="Contoh: Proyek Portofolio, Presentasi"
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  Dokumentasi Aktivitas (Teks / Catatan)
                </label>
                <textarea
                  rows={3}
                  maxLength={FIELD_LIMITS.docTextBriefMax}
                  value={actDocText}
                  onChange={(e) => setActDocText(e.target.value)}
                  placeholder="Catatan pelaksanaan aktivitas, rubrik singkat, atau deskripsi tugas..."
                  className="w-full p-3.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  Dokumentasi Foto (Opsional)
                </label>
                <div className="flex items-center gap-3">
                  <label className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                    <Camera className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                    {compressingPhoto ? 'Memproses Foto...' : 'Pilih / Ambil Foto'}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoSelect}
                      className="hidden"
                    />
                  </label>
                  {actPhotoDataUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        requestDelete({
                          key: `photo:${editingActivity?.id || 'draft'}`,
                          title: 'Menghapus Foto Dokumentasi',
                          targetLabel: actTitle.trim() || editingActivity?.title || 'Foto Dokumentasi Aktivitas',
                          description: 'Foto lampiran akan dihapus dari aktivitas penilaian ini.',
                          onConfirm: async () => {
                            setActPhotoDataUrl('');
                          },
                        })
                      }
                      className="text-xs font-medium text-rose-600 hover:underline cursor-pointer"
                    >
                      Hapus Foto
                    </button>
                  )}
                </div>
                {actPhotoDataUrl && (
                  <img
                    src={actPhotoDataUrl}
                    alt="Pratinjau dokumentasi aktivitas"
                    className="mt-3 max-h-44 rounded-xl border border-slate-200 dark:border-slate-700 object-contain"
                  />
                )}
              </div>

              </div>

              <div className="shrink-0 p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActivityModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 text-sm rounded-xl hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingActivity || compressingPhoto}
                  className="min-h-[42px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl cursor-pointer whitespace-nowrap"
                >
                  {savingActivity ? 'Menyimpan...' : 'Simpan Kolom'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tujuan Pembelajaran Bab */}
      {objectiveViewerChapter && (
        <div
          data-popup-overlay="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl">
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 break-words">
                  {formatBabText(objectiveViewerChapter.title)}
                </h3>
                <p className="text-xs font-semibold text-teal-700 dark:text-teal-400 mt-0.5">
                  Tujuan Pembelajaran Bab · {subject.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setObjectiveViewerChapter(null)}
                aria-label="Tutup"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div
              data-popup-scroll="true"
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5"
            >
              {(() => {
                const tpList = parseLearningObjectives(
                  objectiveViewerChapter.learningObjective,
                );
                if (tpList.length === 0) {
                  return (
                    <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                      Belum ada tujuan pembelajaran yang dicatat untuk Bab ini.
                    </p>
                  );
                }
                return (
                  <ol className="space-y-2 text-sm text-slate-700 dark:text-slate-200">
                    {tpList.map((tp, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800"
                      >
                        <span className="font-mono text-xs font-bold text-teal-700 dark:text-teal-400 shrink-0 min-w-[1.5rem] pt-0.5">
                          {idx + 1}.
                        </span>
                        <span className="leading-relaxed">{tp}</span>
                      </li>
                    ))}
                  </ol>
                );
              })()}
            </div>
            <div className="shrink-0 p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex justify-end">
              <button
                type="button"
                onClick={() => setObjectiveViewerChapter(null)}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Dokumentasi Aktivitas */}
      {docModalActivity && (
        <div
          data-popup-overlay="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl">
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 break-words">
                  {docModalActivity.title}
                </h3>
                <p className="text-xs font-semibold text-teal-700 dark:text-teal-400 mt-0.5">
                  {docModalActivity.activityType === 'Lain-lain' && docModalActivity.customTypeLabel
                    ? docModalActivity.customTypeLabel
                    : docModalActivity.activityType}{' '}
                  · {docModalActivity.dayName}, {formatShortDateId(docModalActivity.date)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDocModalActivity(null)}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div
              data-popup-scroll="true"
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5"
            >
              {loadingDoc ? (
                <div className="h-40 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
              ) : (
                <div className="space-y-4">
                  {docDetails?.docPhotoDataUrl && (
                    <img
                      src={docDetails.docPhotoDataUrl}
                      alt={`Dokumentasi ${docModalActivity.title}`}
                      className="w-full max-h-80 object-contain rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                    />
                  )}
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <p className="text-xs font-semibold text-slate-500 mb-1">
                      Catatan Dokumentasi
                    </p>
                    <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                      {docDetails?.docText || docModalActivity.docText || 'Tidak ada catatan teks.'}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="shrink-0 p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex justify-end">
              <button
                type="button"
                onClick={() => setDocModalActivity(null)}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Detail Lengkap Aktivitas Pembelajaran (Terpisah dari Edit Nilai) */}
      {detailModalActivity && (() => {
        const parentChapter = detailModalActivity.chapterId
          ? chapters.find((ch) => ch.id === detailModalActivity.chapterId) || null
          : null;
        const tpList = parentChapter
          ? parseLearningObjectives(parentChapter.learningObjective)
          : [];
        const labelText =
          detailModalActivity.activityType === 'Lain-lain' && detailModalActivity.customTypeLabel
            ? detailModalActivity.customTypeLabel
            : detailModalActivity.activityType;
        const categoryText =
          detailModalActivity.category === 'mid_semester'
            ? 'Mid Semester (UTS)'
            : detailModalActivity.category === 'semester'
              ? 'Semester (UAS)'
              : 'Aktivitas Pembelajaran Bab';

        return (
          <div
            data-popup-overlay="true"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
          >
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl">
              <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                    Detail Lengkap Kolom Penilaian · {categoryText}
                  </p>
                  <h3 className="text-lg font-bold font-display mt-0.5 break-words">
                    {detailModalActivity.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailModalActivity(null)}
                  aria-label="Tutup"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div
                data-popup-scroll="true"
                className="p-5 overflow-y-auto overscroll-contain space-y-4 flex-1 min-h-0"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Label / Jenis</p>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {labelText}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Hari &amp; Tanggal</p>
                    <p className="text-sm font-semibold font-mono text-slate-900 dark:text-slate-100 mt-0.5">
                      {detailModalActivity.dayName}, {formatShortDateId(detailModalActivity.date)}
                    </p>
                  </div>
                </div>

                {parentChapter && (
                  <div className="p-3.5 rounded-xl bg-teal-50/50 dark:bg-teal-950/20 border border-teal-200/80 dark:border-teal-800/60 space-y-2">
                    <p className="text-xs font-bold text-teal-900 dark:text-teal-200">
                      {formatBabText(parentChapter.title)}
                    </p>
                    {tpList.length > 0 ? (
                      <ol className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
                        {tpList.map((tp, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <span className="font-mono font-bold text-teal-700 dark:text-teal-400 shrink-0">
                              {idx + 1}.
                            </span>
                            <span className="leading-relaxed">{tp}</span>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Tujuan pembelajaran Bab belum diisi.
                      </p>
                    )}
                  </div>
                )}

                {loadingDetailDoc ? (
                  <div className="h-32 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
                ) : (
                  <div className="space-y-3">
                    {detailDoc?.docPhotoDataUrl && (
                      <img
                        src={detailDoc.docPhotoDataUrl}
                        alt={`Dokumentasi ${detailModalActivity.title}`}
                        className="w-full max-h-64 object-contain rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                      />
                    )}
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                        Catatan Dokumentasi
                      </p>
                      <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                        {detailDoc?.docText || detailModalActivity.docText || 'Tidak ada catatan dokumentasi.'}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-slate-50/70 dark:bg-slate-950/60">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailModalActivity;
                      setDetailModalActivity(null);
                      void openEditActivity(target);
                    }}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit Info Kolom
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailModalActivity;
                      setDetailModalActivity(null);
                      handleDeleteActivity(target);
                    }}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 text-rose-700 dark:text-rose-300 text-xs font-semibold rounded-xl cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Hapus
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const target = detailModalActivity;
                    setDetailModalActivity(null);
                    openActivityScoreEditor(target);
                  }}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Edit Nilai Kolom Ini
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal Khusus Edit Nilai per Kolom / Aktivitas */}
      {scoreModalActivity && (
        <div
          data-popup-overlay="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl">
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                  Ruang Edit Nilai Khusus · {scoreModalActivity.activityType} · {formatShortDateId(scoreModalActivity.date)}
                </p>
                <h3 className="text-lg font-bold font-display mt-0.5 break-words">
                  {scoreModalActivity.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setScoreModalActivity(null)}
                aria-label="Tutup"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveActivityModalScores} className="flex flex-col min-h-0 flex-1">
              <div className="px-5 pt-4 pb-2 shrink-0">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={modalSearch}
                    onChange={(e) => setModalSearch(e.target.value)}
                    placeholder="Cari nama atau NIS siswa..."
                    className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
              </div>

              <div
                data-popup-scroll="true"
                className="p-5 pt-2 overflow-y-auto overscroll-contain space-y-2.5 flex-1 min-h-0"
              >
                {students
                  .filter((stu) => {
                    const q = modalSearch.trim().toLowerCase();
                    if (!q) return true;
                    return stu.name.toLowerCase().includes(q) || stu.nis.toLowerCase().includes(q);
                  })
                  .map((stu, idx) => {
                    const rawVal = modalScoresDraft[stu.id] ?? '';
                    const parsedNum =
                      rawVal.trim() !== '' && !Number.isNaN(Number(rawVal))
                        ? Number(rawVal)
                        : null;
                    return (
                      <div
                        key={stu.id}
                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {idx + 1}. {stu.name}
                          </p>
                          <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5">
                            {stu.nis?.trim() && (
                              <>
                                <span className="font-mono">{stu.nis}</span>
                                <span>·</span>
                              </>
                            )}
                            {renderKetuntasan(parsedNum)}
                          </div>
                        </div>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="0.5"
                          value={rawVal}
                          onChange={(e) =>
                            setModalScoresDraft((prev) => ({
                              ...prev,
                              [stu.id]: e.target.value,
                            }))
                          }
                          placeholder="0-100"
                          className="w-24 min-h-[42px] px-2.5 py-1.5 text-center font-mono text-sm font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 shrink-0"
                        />
                      </div>
                    );
                  })}
              </div>

              <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2 shrink-0 bg-slate-50/70 dark:bg-slate-950/60">
                <button
                  type="button"
                  onClick={() => setScoreModalActivity(null)}
                  className="min-h-[42px] px-4 py-2 text-sm rounded-xl hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingModalScores}
                  className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  {savingModalScores ? 'Menyimpan...' : 'Simpan Perubahan Nilai'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Khusus Edit Semua Nilai Satu Siswa */}
      {scoreModalStudent && (
        <div
          data-popup-overlay="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl">
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                  Ruang Edit Nilai Siswa
                  {scoreModalStudent.nis?.trim() ? ` · NIS ${scoreModalStudent.nis}` : ''}
                </p>
                <h3 className="text-lg font-bold font-display mt-0.5 break-words">
                  {scoreModalStudent.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setScoreModalStudent(null)}
                aria-label="Tutup"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStudentModalScores} className="flex flex-col min-h-0 flex-1">
              <div
                data-popup-scroll="true"
                className="p-5 overflow-y-auto overscroll-contain space-y-5 flex-1 min-h-0"
              >
                {chapters.map((ch) => {
                  const chActs = chapterActivitiesMap[ch.id] || [];
                  if (chActs.length === 0) return null;
                  return (
                    <div key={ch.id} className="space-y-2">
                      <p className="text-xs font-bold text-teal-800 dark:text-teal-300 tracking-wide">
                        {formatBabText(ch.title)}
                      </p>
                      <div className="space-y-2">
                        {chActs.map((act) => (
                          <div
                            key={act.id}
                            className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {act.title}
                              </p>
                              <p className="text-xs text-slate-500">
                                {act.activityType} · {formatShortDateId(act.date)}
                              </p>
                            </div>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.5"
                              value={modalScoresDraft[act.id] ?? ''}
                              onChange={(e) =>
                                setModalScoresDraft((prev) => ({
                                  ...prev,
                                  [act.id]: e.target.value,
                                }))
                              }
                              placeholder="0-100"
                              className="w-24 min-h-[42px] px-2.5 py-1.5 text-center font-mono text-sm font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600 shrink-0"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}

                {midActivities.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-sky-800 dark:text-sky-300 uppercase tracking-wide">
                      Mid Semester (UTS)
                    </p>
                    <div className="space-y-2">
                      {midActivities.map((act) => (
                        <div
                          key={act.id}
                          className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {act.title}
                            </p>
                            <p className="text-xs text-slate-500">{formatShortDateId(act.date)}</p>
                          </div>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step="0.5"
                            value={modalScoresDraft[act.id] ?? ''}
                            onChange={(e) =>
                              setModalScoresDraft((prev) => ({
                                ...prev,
                                [act.id]: e.target.value,
                              }))
                            }
                            placeholder="0-100"
                            className="w-24 min-h-[42px] px-2.5 py-1.5 text-center font-mono text-sm font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600 shrink-0"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {semesterActivities.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-indigo-800 dark:text-indigo-300 uppercase tracking-wide">
                      Semester (UAS)
                    </p>
                    <div className="space-y-2">
                      {semesterActivities.map((act) => (
                        <div
                          key={act.id}
                          className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {act.title}
                            </p>
                            <p className="text-xs text-slate-500">{formatShortDateId(act.date)}</p>
                          </div>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step="0.5"
                            value={modalScoresDraft[act.id] ?? ''}
                            onChange={(e) =>
                              setModalScoresDraft((prev) => ({
                                ...prev,
                                [act.id]: e.target.value,
                              }))
                            }
                            placeholder="0-100"
                            className="w-24 min-h-[42px] px-2.5 py-1.5 text-center font-mono text-sm font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600 shrink-0"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2 shrink-0 bg-slate-50/70 dark:bg-slate-950/60">
                <button
                  type="button"
                  onClick={() => setScoreModalStudent(null)}
                  className="min-h-[42px] px-4 py-2 text-sm rounded-xl hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingModalScores}
                  className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  {savingModalScores ? 'Menyimpan...' : 'Simpan Nilai Siswa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Info & Aksi Sel Nilai Terpilih */}
      {cellActionPopupOpen && selectedTableContext && (
        <div
          data-popup-overlay="true"
          onClick={closeCellActionPopup}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center shrink-0">
                  <Info className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100 truncate">
                    Informasi Sel Penilaian
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {subject.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeCellActionPopup}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                aria-label="Tutup informasi sel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              data-popup-scroll="true"
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5"
            >
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 p-3.5 space-y-2.5 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-500 dark:text-slate-400">Siswa</span>
                  <div className="text-right min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {selectedTableContext.student.name}
                    </p>
                    {selectedTableContext.student.nis?.trim() && (
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        NIS: {selectedTableContext.student.nis}
                      </p>
                    )}
                  </div>
                </div>

                {selectedTableContext.activity ? (
                  <>
                    <div className="border-t border-slate-200/80 dark:border-slate-800 pt-2.5 flex items-start justify-between gap-3">
                      <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Aktivitas</span>
                      <div className="text-right min-w-0">
                        <p className="font-semibold text-teal-700 dark:text-teal-400 break-words">
                          {selectedTableContext.activity.title}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {selectedTableContext.activity.category === 'mid_semester'
                            ? 'Mid Semester (UTS)'
                            : selectedTableContext.activity.category === 'semester'
                              ? 'Semester (UAS)'
                              : selectedTableContext.activity.activityType === 'Lain-lain' &&
                                  selectedTableContext.activity.customTypeLabel
                                ? selectedTableContext.activity.customTypeLabel
                                : selectedTableContext.activity.activityType}{' '}
                          · {formatShortDateId(selectedTableContext.activity.date)}
                        </p>
                      </div>
                    </div>
                    <div className="border-t border-slate-200/80 dark:border-slate-800 pt-2.5 flex items-center justify-between gap-3">
                      <span className="text-xs text-slate-500 dark:text-slate-400">Nilai Tercatat</span>
                      <span className="font-mono text-base font-bold text-slate-900 dark:text-slate-100">
                        {grades[selectedTableContext.student.id]?.[selectedTableContext.activity.id] ?? '-'}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="border-t border-slate-200/80 dark:border-slate-800 pt-2.5 text-xs text-slate-500 dark:text-slate-400">
                    Sel ringkasan atau identitas siswa dipilih. Anda dapat membuka editor untuk memperbarui seluruh nilai siswa ini.
                  </div>
                )}
              </div>
            </div>

            <div className="shrink-0 p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-col sm:flex-row sm:justify-end gap-2">
              {selectedTableContext.activity && (
                <button
                  type="button"
                  onClick={() => {
                    const targetAct = selectedTableContext.activity!;
                    closeCellActionPopup();
                    openActivityScoreEditor(targetAct);
                  }}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <Edit3 className="w-4 h-4" />
                  Edit Nilai Kolom Ini
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const targetStudent = selectedTableContext.student;
                  closeCellActionPopup();
                  openStudentScoreEditor(targetStudent);
                }}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                Edit Semua Nilai Siswa
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
