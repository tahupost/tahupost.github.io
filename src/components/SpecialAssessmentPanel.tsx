import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  CalendarClock,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  FileText,
  Link2,
  Lock,
  Paperclip,
  Plus,
  Save,
  Settings2,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { ModalOverlay } from './MotionPrimitives';
import { SeamlessSelect } from './SeamlessSelect';
import {
  StudentGradeMetaMap,
  saveExamRemedialSettings,
  saveStudentGradesBatch,
} from '../services/academicService';
import {
  ActivityCategory,
  AttendanceSession,
  AttendanceStatus,
  Chapter,
  ExamRemedialSettings,
  GradingPolicySettings,
  LearningActivity,
  Student,
  StudentGradeSpecialEntry,
  formatBabText,
  formatShortDateId,
  getIndonesianDayName,
  getTodayIsoDate,
  isDailyActivity,
  isMidSemesterActivity,
  isSemesterExamActivity,
} from '../types/academic';
import {
  EvaluatedSpecialAssessmentPackage,
  SpecialWindowStatus,
  computeRemedialWindow,
  computeSusulanWindow,
  formatCompactDateId,
  formatLongDateWithDayId,
  isValidIsoDate,
} from '../utils/remedialSchedule';
import { DEFAULT_GRADING_POLICY } from '../utils/gradingPolicy';

type SpecialSubTab = 'susulan' | 'remedial_mid' | 'remedial_sem';

interface Props {
  classId: string;
  subjectId: string;
  subjectName: string;
  kkm: number;
  students: Student[];
  chapters: Chapter[];
  activities: LearningActivity[];
  sessions?: AttendanceSession[];
  grades: Record<string, Record<string, number | null>>;
  gradeMeta: StudentGradeMetaMap;
  searchQuery: string;
  settings: ExamRemedialSettings;
  gradingPolicy?: GradingPolicySettings;
  scheduleEval: EvaluatedSpecialAssessmentPackage;
  canManageExamSchedule: boolean;
  settingsModalOpen: boolean;
  onOpenSettingsModal: () => void;
  onCloseSettingsModal: () => void;
  onSettingsSaved: (next: ExamRemedialSettings) => void;
  onReloadGrades: () => Promise<void>;
  onQuickAddExamActivity: (category: ActivityCategory) => void;
  onOpenActivityDetail?: (activity: LearningActivity) => void;
}

function getWindowBadge(
  status: SpecialWindowStatus,
  opts?: { daysUntilStart?: number | null; daysRemaining?: number | null; activeDayIndex?: number | null },
): { label: string; className: string } {
  switch (status) {
    case 'active':
      if (opts?.activeDayIndex) {
        return {
          label: `Aktif · Hari ${opts.activeDayIndex}/3`,
          className:
            'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
        };
      }
      return {
        label:
          opts?.daysRemaining && opts.daysRemaining > 1
            ? `Aktif · Sisa ${opts.daysRemaining} hari`
            : 'Aktif Hari Ini',
        className:
          'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
      };
    case 'upcoming':
      return {
        label:
          opts?.daysUntilStart !== null && opts?.daysUntilStart !== undefined
            ? `Dibuka H-${opts.daysUntilStart}`
            : 'Terjadwal',
        className:
          'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
      };
    case 'weekend_pause':
      return {
        label: 'Jeda Akhir Pekan',
        className:
          'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
      };
    case 'ended':
      return {
        label: 'Periode Berakhir',
        className:
          'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
      };
    case 'unscheduled':
      return {
        label: 'Belum Dijadwalkan',
        className:
          'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
      };
    default:
      return {
        label: 'Paket Nonaktif',
        className:
          'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
      };
  }
}

export const SpecialAssessmentPanel: React.FC<Props> = ({
  classId,
  subjectId,
  kkm,
  students,
  chapters,
  activities,
  sessions = [],
  grades,
  gradeMeta,
  searchQuery,
  settings,
  gradingPolicy = DEFAULT_GRADING_POLICY,
  scheduleEval,
  canManageExamSchedule,
  settingsModalOpen,
  onOpenSettingsModal,
  onCloseSettingsModal,
  onSettingsSaved,
  onReloadGrades,
  onQuickAddExamActivity,
  onOpenActivityDetail,
}) => {
  const susulanMin = gradingPolicy.susulanMinScore;
  const susulanMax = gradingPolicy.susulanMaxScore;
  const remedialMaxScore = gradingPolicy.remedialMaxScore;

  const [subTab, setSubTab] = useState<SpecialSubTab>(() => {
    if (scheduleEval.susulan.isActive) return 'susulan';
    if (scheduleEval.remedialMid.isActive) return 'remedial_mid';
    if (scheduleEval.remedialSem.isActive) return 'remedial_sem';
    return 'susulan';
  });

  const [susulanActivityFilter, setSusulanActivityFilter] = useState<string>('all');
  const [susulanDrafts, setSusulanDrafts] = useState<Record<string, string>>({});
  const [savingSusulan, setSavingSusulan] = useState(false);
  const [selectedSusulanStudentId, setSelectedSusulanStudentId] = useState<string>('');

  const [selectedMidActivityId, setSelectedMidActivityId] = useState<string>('');
  const [selectedSemActivityId, setSelectedSemActivityId] = useState<string>('');
  const [remedialDraftChecked, setRemedialDraftChecked] = useState<Record<string, boolean>>({});
  const [savingRemedial, setSavingRemedial] = useState(false);
  const [selectedRemedialMidStudentId, setSelectedRemedialMidStudentId] = useState<string>('');
  const [selectedRemedialSemStudentId, setSelectedRemedialSemStudentId] = useState<string>('');

  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Settings Modal form state (Admin/Operator)
  const [formEnabled, setFormEnabled] = useState(settings.enabled);
  const [formMidStart, setFormMidStart] = useState(settings.midExamStartDate);
  const [formMidEnd, setFormMidEnd] = useState(settings.midExamEndDate);
  const [formSemStart, setFormSemStart] = useState(settings.semExamStartDate);
  const [formSemEnd, setFormSemEnd] = useState(settings.semExamEndDate);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  useEffect(() => {
    if (settingsModalOpen) {
      setFormEnabled(settings.enabled);
      setFormMidStart(settings.midExamStartDate);
      setFormMidEnd(settings.midExamEndDate);
      setFormSemStart(settings.semExamStartDate);
      setFormSemEnd(settings.semExamEndDate);
      setSettingsError(null);
    }
  }, [settingsModalOpen, settings]);

  const dailyActivities = useMemo(
    () => activities.filter((a) => isDailyActivity(a)),
    [activities],
  );
  const midActivities = useMemo(
    () => activities.filter((a) => isMidSemesterActivity(a)),
    [activities],
  );
  const semActivities = useMemo(
    () => activities.filter((a) => isSemesterExamActivity(a)),
    [activities],
  );

  useEffect(() => {
    if (midActivities.length > 0 && !midActivities.some((a) => a.id === selectedMidActivityId)) {
      setSelectedMidActivityId(midActivities[0].id);
    }
  }, [midActivities, selectedMidActivityId]);

  useEffect(() => {
    if (semActivities.length > 0 && !semActivities.some((a) => a.id === selectedSemActivityId)) {
      setSelectedSemActivityId(semActivities[0].id);
    }
  }, [semActivities, selectedSemActivityId]);

  // Clear local drafts when switching subject or after reload
  useEffect(() => {
    setSusulanDrafts({});
    setRemedialDraftChecked({});
    setFeedbackMsg(null);
  }, [subjectId, grades]);

  const chapterMap = useMemo(() => {
    const m: Record<string, string> = {};
    chapters.forEach((c) => {
      m[c.id] = formatBabText(c.title);
    });
    return m;
  }, [chapters]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) => s.name.toLowerCase().includes(q) || s.nis.toLowerCase().includes(q),
    );
  }, [students, searchQuery]);

  // ==================== ATTENDANCE LOOKUP BY DATE & STUDENT ====================
  const attendanceByDateAndStudent = useMemo(() => {
    const byDate = new Map<string, Map<string, AttendanceStatus>>();
    const sorted = [...sessions].sort((a, b) => a.meetingNumber - b.meetingNumber);
    for (const sess of sorted) {
      const dateKey = (sess.date || '').trim();
      if (!dateKey) continue;
      let studentMap = byDate.get(dateKey);
      if (!studentMap) {
        studentMap = new Map<string, AttendanceStatus>();
        byDate.set(dateKey, studentMap);
      }
      const records = sess.records || {};
      Object.entries(records).forEach(([studentId, status]) => {
        if (status) {
          studentMap!.set(studentId, status);
        }
      });
    }
    return byDate;
  }, [sessions]);

  // ==================== ASESMEN SUSULAN ROWS (STRICT SAKIT / IZIN ONLY) ====================
  interface SusulanItemRow {
    cellKey: string;
    student: Student;
    activity: LearningActivity;
    chapterLabel: string;
    currentScore: number | null;
    existingMeta: StudentGradeSpecialEntry | null;
    originalScore: number | null;
    issueKind: 'empty' | 'zero' | 'below_kkm' | 'done_susulan';
    attendanceStatus: 'S' | 'I';
  }

  interface SusulanStudentGroup {
    student: Student;
    items: SusulanItemRow[];
    savedCount: number;
    pendingCount: number;
    dirtyCount: number;
  }

  const susulanRows = useMemo<SusulanItemRow[]>(() => {
    const eligible: SusulanItemRow[] = [];
    const targetActs =
      susulanActivityFilter === 'all'
        ? dailyActivities
        : dailyActivities.filter((a) => a.id === susulanActivityFilter);

    for (const stu of filteredStudents) {
      const stuScores = grades[stu.id] || {};
      const stuMeta = gradeMeta[stu.id] || {};
      for (const act of targetActs) {
        const raw = stuScores[act.id] ?? null;
        const meta = stuMeta[act.id] || null;
        const isExistingSusulan = meta?.kind === 'susulan';
        const needsSusulanScore =
          raw === null || raw === undefined || raw === 0 || raw < kkm || isExistingSusulan;
        if (!needsSusulanScore) continue;

        const actDate = (act.date || '').trim();
        const attendanceStatus: AttendanceStatus | null = actDate
          ? (attendanceByDateAndStudent.get(actDate)?.get(stu.id) ?? null)
          : null;

        // Strictly ONLY students recorded as Sakit (S) or Izin (I) on the assessment date
        if (attendanceStatus !== 'S' && attendanceStatus !== 'I') continue;

        const issueKind: SusulanItemRow['issueKind'] = isExistingSusulan
          ? 'done_susulan'
          : raw === null || raw === undefined
            ? 'empty'
            : raw === 0
              ? 'zero'
              : 'below_kkm';

        eligible.push({
          cellKey: `${stu.id}::${act.id}`,
          student: stu,
          activity: act,
          chapterLabel:
            chapterMap[act.chapterId] ||
            (act.assessmentCategory === 'sumatif' && act.sumatifScope === 'akhir_semester'
              ? 'Sumatif Akhir Semester'
              : 'Bab'),
          currentScore: raw,
          existingMeta: isExistingSusulan ? meta : null,
          originalScore: isExistingSusulan ? meta.originalScore : raw,
          issueKind,
          attendanceStatus,
        });
      }
    }
    return eligible;
  }, [
    filteredStudents,
    dailyActivities,
    susulanActivityFilter,
    grades,
    gradeMeta,
    kkm,
    chapterMap,
    attendanceByDateAndStudent,
  ]);

  const susulanValidationErrors = useMemo(() => {
    const errs: Record<string, string> = {};
    Object.entries(susulanDrafts).forEach(([cellKey, rawStr]) => {
      const trimmed = rawStr.trim();
      if (trimmed === '') return;
      const num = Number(trimmed);
      if (Number.isNaN(num)) {
        errs[cellKey] = 'Masukkan angka valid';
      } else if (num < susulanMin || num > susulanMax) {
        errs[cellKey] = `Rentang nilai susulan ${susulanMin}–${susulanMax}`;
      }
    });
    return errs;
  }, [susulanDrafts, susulanMin, susulanMax]);

  const susulanDirtyKeys = useMemo(() => {
    return Object.keys(susulanDrafts).filter((cellKey) => {
      const row = susulanRows.find((r) => r.cellKey === cellKey);
      if (!row) return false;
      if (row.attendanceStatus !== 'S' && row.attendanceStatus !== 'I') return false;
      const trimmed = (susulanDrafts[cellKey] ?? '').trim();
      const currentDisplay = row.existingMeta ? String(row.currentScore ?? '') : '';
      return trimmed !== currentDisplay;
    });
  }, [susulanDrafts, susulanRows]);

  const susulanDirtyKeySet = useMemo(() => new Set(susulanDirtyKeys), [susulanDirtyKeys]);

  const susulanStudentGroups = useMemo<SusulanStudentGroup[]>(() => {
    const map = new Map<string, SusulanStudentGroup>();
    for (const row of susulanRows) {
      let grp = map.get(row.student.id);
      if (!grp) {
        grp = {
          student: row.student,
          items: [],
          savedCount: 0,
          pendingCount: 0,
          dirtyCount: 0,
        };
        map.set(row.student.id, grp);
      }
      grp.items.push(row);
      if (row.existingMeta) grp.savedCount += 1;
      else grp.pendingCount += 1;
      if (susulanDirtyKeySet.has(row.cellKey)) grp.dirtyCount += 1;
    }
    return Array.from(map.values());
  }, [susulanRows, susulanDirtyKeySet]);

  const activeSusulanStudentIndex = useMemo(() => {
    if (susulanStudentGroups.length === 0) return -1;
    const idx = susulanStudentGroups.findIndex((g) => g.student.id === selectedSusulanStudentId);
    return idx >= 0 ? idx : 0;
  }, [susulanStudentGroups, selectedSusulanStudentId]);

  const activeSusulanGroup =
    activeSusulanStudentIndex >= 0 ? susulanStudentGroups[activeSusulanStudentIndex] : null;

  const handleSaveSusulan = async () => {
    if (!scheduleEval.susulan.isActive) return;
    if (susulanDirtyKeys.length === 0) return;
    if (Object.keys(susulanValidationErrors).length > 0) {
      setFeedbackMsg({
        type: 'error',
        text: `Periksa kembali nilai susulan: hanya diperbolehkan antara ${susulanMin} hingga ${susulanMax}.`,
      });
      return;
    }

    setSavingSusulan(true);
    setFeedbackMsg(null);
    try {
      const todayIso = getTodayIsoDate();
      const affectedStudentIds = new Set<string>();
      const nextScoresByStudent: Record<string, Record<string, number | null>> = {};
      const nextMetaByStudent: Record<string, Record<string, StudentGradeSpecialEntry>> = {};

      for (const cellKey of susulanDirtyKeys) {
        const row = susulanRows.find((r) => r.cellKey === cellKey);
        if (!row) continue;
        // Hard guard: only Sakit (S) or Izin (I) on assessment date are eligible for Asesmen Susulan
        if (row.attendanceStatus !== 'S' && row.attendanceStatus !== 'I') continue;
        const stuId = row.student.id;
        const actId = row.activity.id;
        affectedStudentIds.add(stuId);

        if (!nextScoresByStudent[stuId]) {
          nextScoresByStudent[stuId] = { ...(grades[stuId] || {}) };
          nextMetaByStudent[stuId] = { ...(gradeMeta[stuId] || {}) };
        }

        const trimmed = (susulanDrafts[cellKey] ?? '').trim();
        if (trimmed === '') {
          // Revert back to original pre-susulan score
          if (row.originalScore === null) {
            delete nextScoresByStudent[stuId][actId];
          } else {
            nextScoresByStudent[stuId][actId] = row.originalScore;
          }
          delete nextMetaByStudent[stuId][actId];
        } else {
          const parsed = Math.round(Number(trimmed) * 10) / 10;
          if (parsed < susulanMin || parsed > susulanMax) {
            throw new Error(
              `Nilai asesmen susulan wajib berada di antara ${susulanMin} dan ${susulanMax}.`,
            );
          }
          nextScoresByStudent[stuId][actId] = parsed;
          nextMetaByStudent[stuId][actId] = {
            kind: 'susulan',
            originalScore: row.originalScore,
            appliedScore: parsed,
            updatedAtIso: todayIso,
          };
        }
      }

      if (affectedStudentIds.size === 0) {
        setFeedbackMsg({
          type: 'error',
          text: 'Tidak ada data susulan valid untuk disimpan. Asesmen susulan hanya berlaku bagi siswa berstatus Sakit (S) atau Izin (I).',
        });
        return;
      }

      const updates = Array.from(affectedStudentIds).map((studentId) => ({
        studentId,
        scores: nextScoresByStudent[studentId],
        remedialMeta: nextMetaByStudent[studentId],
        exists: Boolean(grades[studentId]),
      }));

      await saveStudentGradesBatch(classId, subjectId, updates);
      setSusulanDrafts({});
      setFeedbackMsg({
        type: 'success',
        text: `Nilai asesmen susulan berhasil disimpan untuk ${updates.length} siswa.`,
      });
      await onReloadGrades();
    } catch (err) {
      setFeedbackMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan nilai asesmen susulan.',
      });
    } finally {
      setSavingSusulan(false);
    }
  };

  // ==================== REMEDIAL UTS & UAS ROWS (STRICT < KKM ONLY) ====================
  const activeRemedialExamKind: 'remedial_mid' | 'remedial_sem' | null =
    subTab === 'remedial_mid'
      ? 'remedial_mid'
      : subTab === 'remedial_sem'
        ? 'remedial_sem'
        : null;

  const activeExamActivities =
    subTab === 'remedial_mid' ? midActivities : semActivities;
  const activeExamActivityId =
    subTab === 'remedial_mid' ? selectedMidActivityId : selectedSemActivityId;
  const activeExamActivity =
    activeExamActivities.find((a) => a.id === activeExamActivityId) || activeExamActivities[0] || null;
  const activeRemedialWindow =
    subTab === 'remedial_mid' ? scheduleEval.remedialMid : scheduleEval.remedialSem;

  interface RemedialStudentRow {
    student: Student;
    currentScore: number | null;
    originalScore: number | null;
    isSavedChecked: boolean;
    effectiveChecked: boolean;
  }

  const buildRemedialRowsForExam = (
    examActivity: LearningActivity | null,
    examKind: 'remedial_mid' | 'remedial_sem',
  ): RemedialStudentRow[] => {
    if (!examActivity) return [];
    const rows: RemedialStudentRow[] = [];
    const actId = examActivity.id;

    for (const stu of filteredStudents) {
      const raw = grades[stu.id]?.[actId] ?? null;
      const meta = gradeMeta[stu.id]?.[actId] || null;
      const isSavedChecked =
        meta?.kind === examKind && typeof raw === 'number';
      // Strictly ONLY students whose UTS/UAS score is below KKM (or already saved remedial)
      const isBelowKkm = typeof raw === 'number' && raw < kkm;
      if (!isBelowKkm && !isSavedChecked) continue;

      const draftKey = `${stu.id}::${actId}`;
      const effectiveChecked =
        draftKey in remedialDraftChecked ? remedialDraftChecked[draftKey] : isSavedChecked;

      rows.push({
        student: stu,
        currentScore: raw,
        originalScore: isSavedChecked ? meta.originalScore : raw,
        isSavedChecked,
        effectiveChecked,
      });
    }
    return rows;
  };

  const midRemedialRows = useMemo(
    () =>
      buildRemedialRowsForExam(
        midActivities.find((a) => a.id === selectedMidActivityId) || midActivities[0] || null,
        'remedial_mid',
      ),
    [midActivities, selectedMidActivityId, filteredStudents, grades, gradeMeta, kkm, remedialDraftChecked],
  );

  const semRemedialRows = useMemo(
    () =>
      buildRemedialRowsForExam(
        semActivities.find((a) => a.id === selectedSemActivityId) || semActivities[0] || null,
        'remedial_sem',
      ),
    [semActivities, selectedSemActivityId, filteredStudents, grades, gradeMeta, kkm, remedialDraftChecked],
  );

  const remedialRows = useMemo<RemedialStudentRow[]>(() => {
    if (subTab === 'remedial_mid') return midRemedialRows;
    if (subTab === 'remedial_sem') return semRemedialRows;
    return [];
  }, [subTab, midRemedialRows, semRemedialRows]);

  const selectedRemedialStudentId =
    subTab === 'remedial_mid' ? selectedRemedialMidStudentId : selectedRemedialSemStudentId;
  const setSelectedRemedialStudentId =
    subTab === 'remedial_mid' ? setSelectedRemedialMidStudentId : setSelectedRemedialSemStudentId;

  const activeRemedialStudentIndex = useMemo(() => {
    if (remedialRows.length === 0) return -1;
    const idx = remedialRows.findIndex((r) => r.student.id === selectedRemedialStudentId);
    return idx >= 0 ? idx : 0;
  }, [remedialRows, selectedRemedialStudentId]);

  const activeRemedialRow =
    activeRemedialStudentIndex >= 0 ? remedialRows[activeRemedialStudentIndex] : null;

  const remedialDirtyRows = useMemo(
    () => remedialRows.filter((r) => r.effectiveChecked !== r.isSavedChecked),
    [remedialRows],
  );

  const handleToggleRemedialCheckbox = (studentId: string, nextVal: boolean) => {
    if (!activeExamActivity || !activeRemedialWindow.isActive) return;
    const key = `${studentId}::${activeExamActivity.id}`;
    setRemedialDraftChecked((prev) => ({
      ...prev,
      [key]: nextVal,
    }));
    setFeedbackMsg(null);
  };

  const handleSaveRemedial = async () => {
    if (!activeExamActivity || !activeRemedialExamKind || !activeRemedialWindow.isActive) return;
    if (remedialDirtyRows.length === 0) return;

    setSavingRemedial(true);
    setFeedbackMsg(null);
    try {
      const todayIso = getTodayIsoDate();
      const actId = activeExamActivity.id;
      const updates = remedialDirtyRows.map((row) => {
        const stuId = row.student.id;
        const nextScores: Record<string, number | null> = { ...(grades[stuId] || {}) };
        const nextMeta: Record<string, StudentGradeSpecialEntry> = {
          ...(gradeMeta[stuId] || {}),
        };

        if (row.effectiveChecked) {
          nextScores[actId] = remedialMaxScore;
          nextMeta[actId] = {
            kind: activeRemedialExamKind,
            originalScore: row.originalScore,
            appliedScore: remedialMaxScore,
            updatedAtIso: todayIso,
          };
        } else {
          if (row.originalScore === null) {
            delete nextScores[actId];
          } else {
            nextScores[actId] = row.originalScore;
          }
          delete nextMeta[actId];
        }

        return {
          studentId: stuId,
          scores: nextScores,
          remedialMeta: nextMeta,
          exists: Boolean(grades[stuId]),
        };
      });

      await saveStudentGradesBatch(classId, subjectId, updates);
      setRemedialDraftChecked({});
      setFeedbackMsg({
        type: 'success',
        text: `Status remedial ${
          activeRemedialExamKind === 'remedial_mid' ? 'UTS' : 'UAS'
        } berhasil disimpan untuk ${updates.length} siswa (nilai maksimal remedial ${remedialMaxScore}).`,
      });
      await onReloadGrades();
    } catch (err) {
      setFeedbackMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan data remedial.',
      });
    } finally {
      setSavingRemedial(false);
    }
  };

  // ==================== SETTINGS MODAL PREVIEW, VALIDATION & SAVE ====================
  const previewSusulan = useMemo(() => computeSusulanWindow(formSemStart), [formSemStart]);
  const previewRemedialMid = useMemo(() => computeRemedialWindow(formMidEnd), [formMidEnd]);
  const previewRemedialSem = useMemo(() => computeRemedialWindow(formSemEnd), [formSemEnd]);

  const settingsValidation = useMemo(() => {
    const midStart = formMidStart.trim();
    const midEnd = formMidEnd.trim();
    const semStart = formSemStart.trim();
    const semEnd = formSemEnd.trim();

    const midHasStart = midStart.length > 0;
    const midHasEnd = midEnd.length > 0;
    const midComplete = isValidIsoDate(midStart) && isValidIsoDate(midEnd);
    const midIncomplete = (midHasStart && !midHasEnd) || (!midHasStart && midHasEnd);
    const midInverted = midComplete && midEnd < midStart;
    const midValidComplete = midComplete && !midInverted;

    const semHasStart = semStart.length > 0;
    const semHasEnd = semEnd.length > 0;
    const semComplete = isValidIsoDate(semStart) && isValidIsoDate(semEnd);
    const semIncomplete = (semHasStart && !semHasEnd) || (!semHasStart && semHasEnd);
    const semInverted = semComplete && semEnd < semStart;
    const semValidComplete = semComplete && !semInverted;

    const midError = midInverted
      ? 'Tanggal selesai UTS tidak boleh lebih awal dari tanggal mulai UTS.'
      : midIncomplete
        ? 'Lengkapi tanggal mulai dan tanggal selesai UTS, atau kosongkan keduanya.'
        : null;

    const semError = semInverted
      ? 'Tanggal selesai UAS tidak boleh lebih awal dari tanggal mulai UAS.'
      : semIncomplete
        ? 'Lengkapi tanggal mulai dan tanggal selesai UAS, atau kosongkan keduanya.'
        : null;

    const hasAtLeastOneValidRange = midValidComplete || semValidComplete;
    const hasAnyInvalidRange = Boolean(midError || semError);

    const hasChanges =
      formEnabled !== Boolean(settings.enabled) ||
      midStart !== (settings.midExamStartDate || '').trim() ||
      midEnd !== (settings.midExamEndDate || '').trim() ||
      semStart !== (settings.semExamStartDate || '').trim() ||
      semEnd !== (settings.semExamEndDate || '').trim();

    const isValidToSave =
      !hasAnyInvalidRange && (!formEnabled || hasAtLeastOneValidRange);

    return {
      midValidComplete,
      semValidComplete,
      midError,
      semError,
      hasAtLeastOneValidRange,
      hasAnyInvalidRange,
      hasChanges,
      canSave: hasChanges && isValidToSave,
    };
  }, [formEnabled, formMidStart, formMidEnd, formSemStart, formSemEnd, settings]);

  useEffect(() => {
    if (settingsModalOpen && formEnabled && !settingsValidation.hasAtLeastOneValidRange) {
      setFormEnabled(false);
    }
  }, [settingsModalOpen, formEnabled, settingsValidation.hasAtLeastOneValidRange]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsError(null);
    if (settingsValidation.midError) {
      setSettingsError(settingsValidation.midError);
      return;
    }
    if (settingsValidation.semError) {
      setSettingsError(settingsValidation.semError);
      return;
    }
    if (formEnabled && !settingsValidation.hasAtLeastOneValidRange) {
      setSettingsError(
        'Paket hanya dapat diaktifkan jika minimal satu rentang tanggal valid (UTS atau UAS) telah diisi secara lengkap.',
      );
      return;
    }
    if (!settingsValidation.hasChanges) {
      return;
    }
    setSavingSettings(true);
    try {
      const saved = await saveExamRemedialSettings({
        enabled: formEnabled,
        midExamStartDate: formMidStart.trim(),
        midExamEndDate: formMidEnd.trim(),
        semExamStartDate: formSemStart.trim(),
        semExamEndDate: formSemEnd.trim(),
      });
      onSettingsSaved(saved);
      onCloseSettingsModal();
    } catch (err) {
      setSettingsError(
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan jadwal ujian & remedial.',
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const susulanBadge = getWindowBadge(scheduleEval.susulan.status, {
    daysUntilStart: scheduleEval.susulan.daysUntilStart,
    daysRemaining: scheduleEval.susulan.daysRemaining,
  });
  const remedialMidBadge = getWindowBadge(scheduleEval.remedialMid.status, {
    daysUntilStart: scheduleEval.remedialMid.daysUntilStart,
    activeDayIndex: scheduleEval.remedialMid.activeDayIndex,
  });
  const remedialSemBadge = getWindowBadge(scheduleEval.remedialSem.status, {
    daysUntilStart: scheduleEval.remedialSem.daysUntilStart,
    activeDayIndex: scheduleEval.remedialSem.activeDayIndex,
  });

  const susulanFilterOptions = useMemo(
    () => [
      { value: 'all', label: `Semua Asesmen Harian (${dailyActivities.length})` },
      ...dailyActivities.map((act) => ({
        value: act.id,
        label: `${act.title} · ${chapterMap[act.chapterId] || 'Bab'} (${formatShortDateId(act.date)})`,
      })),
    ],
    [dailyActivities, chapterMap],
  );

  return (
    <div className="space-y-4">
      {/* Header & Single Package Control Banner */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm sm:text-base font-bold font-display text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                Paket Asesmen Susulan &amp; Remedial Ujian
              </h3>
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                  scheduleEval.packageEnabled
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                    : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                }`}
              >
                {scheduleEval.packageEnabled ? 'Paket Diaktifkan' : 'Paket Nonaktif'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Satu aktivasi paket untuk tiga jadwal otomatis: Asesmen Susulan (nilai {susulanMin}–{susulanMax}), Remedial UTS, dan Remedial UAS (checkbox nilai {remedialMaxScore}).
            </p>
          </div>

          {canManageExamSchedule && (
            <button
              type="button"
              onClick={onOpenSettingsModal}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Settings2 className="w-4 h-4" />
              Atur Jadwal &amp; Aktivasi
            </button>
          )}
        </div>

        {/* 3 Window Cards (Clickable Sub-Tab Switcher) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {/* Card 1: Asesmen Susulan */}
          <button
            type="button"
            onClick={() => {
              setSubTab('susulan');
              setFeedbackMsg(null);
            }}
            className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer space-y-2 ${
              subTab === 'susulan'
                ? 'border-teal-600 dark:border-teal-500 bg-teal-50/40 dark:bg-teal-950/25 ring-1 ring-teal-600/20'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                1. Asesmen Susulan
              </span>
              <span
                className={`text-[10.5px] font-semibold px-2 py-0.5 rounded-md border shrink-0 ${susulanBadge.className}`}
              >
                {susulanBadge.label}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
              Khusus siswa <strong className="text-slate-800 dark:text-slate-200">Sakit (S) / Izin (I)</strong> pada tanggal asesmen dengan nilai &lt; KKM ({kkm}), 0, atau kosong. Input{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {susulanMin}–{susulanMax}
              </strong>
              .
            </p>
            <div className="pt-1 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] font-mono text-slate-700 dark:text-slate-300">
              <span>
                {scheduleEval.susulan.startDate && scheduleEval.susulan.endDate
                  ? `${formatCompactDateId(scheduleEval.susulan.startDate)} – ${formatCompactDateId(scheduleEval.susulan.endDate)}`
                  : 'Menunggu tanggal mulai UAS'}
              </span>
              <span className="font-sans font-semibold text-teal-700 dark:text-teal-400 tabular-nums shrink-0">
                {susulanStudentGroups.length} siswa
              </span>
            </div>
          </button>

          {/* Card 2: Remedial UTS */}
          <button
            type="button"
            onClick={() => {
              setSubTab('remedial_mid');
              setFeedbackMsg(null);
            }}
            className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer space-y-2 ${
              subTab === 'remedial_mid'
                ? 'border-teal-600 dark:border-teal-500 bg-teal-50/40 dark:bg-teal-950/25 ring-1 ring-teal-600/20'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                2. Remedial UTS (Tengah Semester)
              </span>
              <span
                className={`text-[10.5px] font-semibold px-2 py-0.5 rounded-md border shrink-0 ${remedialMidBadge.className}`}
              >
                {remedialMidBadge.label}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
              Khusus nilai UTS <strong className="text-slate-800 dark:text-slate-200">&lt; KKM ({kkm})</strong>. 3 hari aktif setelah UTS selesai, centang → nilai{' '}
              <strong className="text-slate-800 dark:text-slate-200">{remedialMaxScore}</strong>.
            </p>
            <div className="pt-1 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] font-mono text-slate-700 dark:text-slate-300">
              <span>
                {scheduleEval.remedialMid.activeDays.length === 3
                  ? `${formatCompactDateId(scheduleEval.remedialMid.activeDays[0])} – ${formatCompactDateId(scheduleEval.remedialMid.activeDays[2])}`
                  : 'Menunggu tanggal selesai UTS'}
              </span>
              <span className="font-sans font-semibold text-teal-700 dark:text-teal-400 tabular-nums shrink-0">
                {midRemedialRows.length} siswa
              </span>
            </div>
          </button>

          {/* Card 3: Remedial UAS */}
          <button
            type="button"
            onClick={() => {
              setSubTab('remedial_sem');
              setFeedbackMsg(null);
            }}
            className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer space-y-2 ${
              subTab === 'remedial_sem'
                ? 'border-teal-600 dark:border-teal-500 bg-teal-50/40 dark:bg-teal-950/25 ring-1 ring-teal-600/20'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                3. Remedial UAS (Akhir Semester)
              </span>
              <span
                className={`text-[10.5px] font-semibold px-2 py-0.5 rounded-md border shrink-0 ${remedialSemBadge.className}`}
              >
                {remedialSemBadge.label}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
              Khusus nilai UAS <strong className="text-slate-800 dark:text-slate-200">&lt; KKM ({kkm})</strong>. 3 hari aktif setelah UAS selesai, centang → nilai{' '}
              <strong className="text-slate-800 dark:text-slate-200">{remedialMaxScore}</strong>.
            </p>
            <div className="pt-1 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] font-mono text-slate-700 dark:text-slate-300">
              <span>
                {scheduleEval.remedialSem.activeDays.length === 3
                  ? `${formatCompactDateId(scheduleEval.remedialSem.activeDays[0])} – ${formatCompactDateId(scheduleEval.remedialSem.activeDays[2])}`
                  : 'Menunggu tanggal selesai UAS'}
              </span>
              <span className="font-sans font-semibold text-teal-700 dark:text-teal-400 tabular-nums shrink-0">
                {semRemedialRows.length} siswa
              </span>
            </div>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedbackMsg && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
            feedbackMsg.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          <span className="flex items-center gap-2">
            {feedbackMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            {feedbackMsg.text}
          </span>
          <button
            type="button"
            onClick={() => setFeedbackMsg(null)}
            className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ==================== SUB-TAB 1: ASESMEN SUSULAN ==================== */}
      {subTab === 'susulan' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1">
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Daftar Asesmen Susulan (Nilai Harian / Bab)
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Hanya berlaku untuk siswa yang tercatat <strong className="text-slate-700 dark:text-slate-200">Sakit (S)</strong> atau <strong className="text-slate-700 dark:text-slate-200">Izin (I)</strong> pada Daftar Hadir tanggal asesmen (nilai &lt; KKM ({kkm}), 0, atau kosong). Siswa Alpa, Bolos, atau Hadir tidak dapat memperbaiki nilai melalui susulan. Rentang input{' '}
                <strong className="text-slate-700 dark:text-slate-200">
                  {susulanMin}–{susulanMax}
                </strong>
                .
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="w-full sm:w-64">
                <SeamlessSelect
                  value={susulanActivityFilter}
                  onChange={setSusulanActivityFilter}
                  options={susulanFilterOptions}
                  placeholder="Filter asesmen harian..."
                />
              </div>

              <button
                type="button"
                disabled={
                  !scheduleEval.susulan.isActive ||
                  susulanDirtyKeys.length === 0 ||
                  Object.keys(susulanValidationErrors).length > 0 ||
                  savingSusulan
                }
                onClick={() => void handleSaveSusulan()}
                className="min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                {savingSusulan
                  ? 'Menyimpan...'
                  : susulanDirtyKeys.length > 0
                    ? `Simpan Susulan (${susulanDirtyKeys.length})`
                    : 'Simpan Susulan'}
              </button>
            </div>
          </div>

          {/* Lock Notice when outside active Susulan window */}
          {!scheduleEval.susulan.isActive && (
            <div className="mx-4 sm:mx-5 mt-4 rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
              <Lock className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">
                  {scheduleEval.susulan.status === 'disabled'
                    ? 'Paket Asesmen Susulan & Remedial sedang nonaktif.'
                    : scheduleEval.susulan.status === 'unscheduled'
                      ? 'Tanggal mulai Ujian Akhir Semester (UAS) belum ditentukan oleh Admin/Operator.'
                      : scheduleEval.susulan.status === 'upcoming'
                        ? `Input Asesmen Susulan belum dibuka (H-${scheduleEval.susulan.daysUntilStart}).`
                        : 'Periode input Asesmen Susulan telah berakhir.'}
                </p>
                {scheduleEval.susulan.startDate && scheduleEval.susulan.endDate && (
                  <p className="text-amber-800/90 dark:text-amber-300/90">
                    Jadwal aktif Asesmen Susulan:{' '}
                    <strong>
                      {formatLongDateWithDayId(scheduleEval.susulan.startDate)} s.d.{' '}
                      {formatLongDateWithDayId(scheduleEval.susulan.endDate)}
                    </strong>{' '}
                    (dimulai hari Senin 1 minggu sebelum pekan UAS hingga 1 hari sebelum UAS).
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Per-Student Susulan Workspace */}
          <div className="p-4 sm:p-5">
            {dailyActivities.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada kolom asesmen harian/bab pada mata pelajaran ini.
              </div>
            ) : susulanStudentGroups.length === 0 ? (
              <div className="py-8 text-center space-y-1.5">
                <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Tidak ada siswa yang memenuhi syarat asesmen susulan
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Hanya siswa yang tercatat Sakit (S) atau Izin (I) pada tanggal asesmen dengan nilai &lt; KKM ({kkm}), 0, atau kosong yang ditampilkan di sini.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {/* Mobile & Tablet Student Picker + Stepper */}
                <div className="lg:hidden space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                      Pilih Siswa Susulan ({susulanStudentGroups.length})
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
                          label: `${g.student.name} (${g.items.length} asesmen${g.dirtyCount > 0 ? ' · diubah' : ''})`,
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
                  <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800">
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
                              <span>{grp.items.length} asesmen</span>
                              {grp.savedCount > 0 && (
                                <>
                                  <span> · </span>
                                  <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                    {grp.savedCount} tersimpan
                                  </span>
                                </>
                              )}
                            </p>
                          </div>
                          {grp.dirtyCount > 0 ? (
                            <span className="text-[10.5px] font-semibold text-amber-700 dark:text-amber-400 shrink-0">
                              Diubah
                            </span>
                          ) : (
                            <ChevronRight
                              className={`w-4 h-4 shrink-0 ${
                                isSelected
                                  ? 'text-teal-700 dark:text-teal-400'
                                  : 'text-slate-300 dark:text-slate-600'
                              }`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Focused Selected Student Detail */}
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
                          <span>{activeSusulanGroup.items.length} asesmen susulan (Sakit/Izin)</span>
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
                        const draftVal =
                          row.cellKey in susulanDrafts
                            ? susulanDrafts[row.cellKey]
                            : row.existingMeta
                              ? String(row.currentScore ?? '')
                              : '';
                        const errMsg = susulanValidationErrors[row.cellKey];
                        const hasAttachment = Boolean(
                          row.activity.hasPhoto ||
                            row.activity.hasDocFile ||
                            row.activity.hasLink ||
                            row.activity.docText?.trim(),
                        );

                        return (
                          <div key={row.cellKey} className="p-3.5 space-y-3">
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

                            <div className="flex items-end justify-between gap-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80">
                              <div className="space-y-1.5 min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                                  <span className="text-slate-500 dark:text-slate-400">Nilai Awal:</span>
                                  {row.originalScore === null ? (
                                    <span className="font-semibold text-rose-600 dark:text-rose-400">
                                      Kosong
                                    </span>
                                  ) : (
                                    <span className="font-mono font-bold tabular-nums text-rose-700 dark:text-rose-400">
                                      {row.originalScore}
                                    </span>
                                  )}
                                  {row.existingMeta && (
                                    <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                                      · Tersimpan
                                    </span>
                                  )}
                                </div>

                                {onOpenActivityDetail && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenActivityDetail(row.activity)}
                                    className={`min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                                      hasAttachment
                                        ? 'border-teal-200 dark:border-teal-800 bg-teal-50/80 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50'
                                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                    title="Lihat lampiran file & catatan dokumentasi asesmen"
                                  >
                                    {row.activity.hasPhoto && <Camera className="w-3 h-3 shrink-0" />}
                                    {row.activity.hasDocFile && <Paperclip className="w-3 h-3 shrink-0" />}
                                    {row.activity.hasLink && <Link2 className="w-3 h-3 shrink-0" />}
                                    {!(row.activity.hasPhoto || row.activity.hasDocFile || row.activity.hasLink) && (
                                      <FileText className="w-3 h-3 shrink-0" />
                                    )}
                                    <span>{hasAttachment ? 'Lampiran & Catatan' : 'Catatan Asesmen'}</span>
                                  </button>
                                )}
                              </div>

                              <div className="shrink-0 flex flex-col items-end space-y-1">
                                <label className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                  Susulan ({susulanMin}–{susulanMax})
                                </label>
                                <input
                                  type="number"
                                  min={susulanMin}
                                  max={susulanMax}
                                  step="0.5"
                                  disabled={!scheduleEval.susulan.isActive}
                                  value={draftVal}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setSusulanDrafts((prev) => ({
                                      ...prev,
                                      [row.cellKey]: val,
                                    }));
                                    setFeedbackMsg(null);
                                  }}
                                  placeholder={`${susulanMin}–${susulanMax}`}
                                  className={`w-28 min-h-[38px] px-2.5 py-1.5 rounded-xl border font-mono text-sm font-semibold tabular-nums text-center bg-white dark:bg-slate-950 disabled:opacity-50 disabled:cursor-not-allowed ${
                                    errMsg
                                      ? 'border-rose-500 text-rose-700 dark:text-rose-300 focus:outline-none focus:ring-2 focus:ring-rose-500/30'
                                      : 'border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600'
                                  }`}
                                />
                              </div>
                            </div>
                            {errMsg && (
                              <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                                {errMsg}
                              </p>
                            )}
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
                            {onOpenActivityDetail && (
                              <th className="py-2.5 px-3 text-center">Lampiran</th>
                            )}
                            <th className="py-2.5 px-3 text-center">Kehadiran</th>
                            <th className="py-2.5 px-3 text-center">Nilai Awal</th>
                            <th className="py-2.5 px-3.5 w-44">Nilai Susulan ({susulanMin}–{susulanMax})</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                          {activeSusulanGroup.items.map((row) => {
                            const draftVal =
                              row.cellKey in susulanDrafts
                                ? susulanDrafts[row.cellKey]
                                : row.existingMeta
                                  ? String(row.currentScore ?? '')
                                  : '';
                            const errMsg = susulanValidationErrors[row.cellKey];
                            const hasAttachment = Boolean(
                              row.activity.hasPhoto ||
                                row.activity.hasDocFile ||
                                row.activity.hasLink ||
                                row.activity.docText?.trim(),
                            );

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
                                {onOpenActivityDetail && (
                                  <td className="py-3 px-3 text-center align-middle">
                                    <button
                                      type="button"
                                      onClick={() => onOpenActivityDetail(row.activity)}
                                      className={`min-h-[30px] inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                                        hasAttachment
                                          ? 'border-teal-200 dark:border-teal-800 bg-teal-50/80 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50'
                                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                      }`}
                                      title="Lihat lampiran file & catatan dokumentasi asesmen"
                                    >
                                      {row.activity.hasPhoto && <Camera className="w-3 h-3 shrink-0" />}
                                      {row.activity.hasDocFile && <Paperclip className="w-3 h-3 shrink-0" />}
                                      {row.activity.hasLink && <Link2 className="w-3 h-3 shrink-0" />}
                                      {!(row.activity.hasPhoto || row.activity.hasDocFile || row.activity.hasLink) && (
                                        <FileText className="w-3 h-3 shrink-0" />
                                      )}
                                      <span>{hasAttachment ? 'Lampiran' : 'Catatan'}</span>
                                    </button>
                                  </td>
                                )}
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
                                  {row.originalScore === null ? (
                                    <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                      Kosong
                                    </span>
                                  ) : (
                                    <span className="font-mono font-bold tabular-nums text-rose-700 dark:text-rose-400">
                                      {row.originalScore}
                                    </span>
                                  )}
                                  {row.existingMeta && (
                                    <p className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                                      Susulan tersimpan
                                    </p>
                                  )}
                                </td>
                                <td className="py-3 px-3.5 align-middle">
                                  <div className="space-y-1">
                                    <input
                                      type="number"
                                      min={susulanMin}
                                      max={susulanMax}
                                      step="0.5"
                                      disabled={!scheduleEval.susulan.isActive}
                                      value={draftVal}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setSusulanDrafts((prev) => ({
                                          ...prev,
                                          [row.cellKey]: val,
                                        }));
                                        setFeedbackMsg(null);
                                      }}
                                      placeholder={`${susulanMin}–${susulanMax}`}
                                      className={`w-28 min-h-[36px] px-2.5 py-1 rounded-lg border font-mono text-sm font-semibold tabular-nums bg-white dark:bg-slate-950 disabled:opacity-50 disabled:cursor-not-allowed ${
                                        errMsg
                                          ? 'border-rose-500 text-rose-700 dark:text-rose-300 focus:outline-none focus:ring-2 focus:ring-rose-500/30'
                                          : 'border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600'
                                      }`}
                                    />
                                    {errMsg && (
                                      <p className="text-[10.5px] font-medium text-rose-600 dark:text-rose-400">
                                        {errMsg}
                                      </p>
                                    )}
                                  </div>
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
        </div>
      )}

      {/* ==================== SUB-TAB 2 & 3: REMEDIAL UTS / UAS (CHECKBOX ONLY, PER STUDENT, < KKM ONLY) ==================== */}
      {(subTab === 'remedial_mid' || subTab === 'remedial_sem') && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1">
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {subTab === 'remedial_mid'
                  ? 'Remedial Tengah Semester (UTS)'
                  : 'Remedial Akhir Semester (UAS)'}
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Khusus siswa dengan nilai {subTab === 'remedial_mid' ? 'UTS' : 'UAS'} di bawah KKM (&lt; {kkm}). Tanpa input angka: centang siswa yang telah mengikuti remedial untuk langsung menetapkan nilai{' '}
                <strong className="text-slate-700 dark:text-slate-200">
                  {remedialMaxScore}
                </strong>
                .
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeExamActivities.length > 1 && (
                <div className="w-full sm:w-56">
                  <SeamlessSelect
                    value={activeExamActivity?.id || ''}
                    onChange={(val) => {
                      if (subTab === 'remedial_mid') setSelectedMidActivityId(val);
                      else setSelectedSemActivityId(val);
                    }}
                    options={activeExamActivities.map((a) => ({
                      value: a.id,
                      label: `${a.title} (${formatShortDateId(a.date)})`,
                    }))}
                  />
                </div>
              )}

              <button
                type="button"
                disabled={
                  !activeRemedialWindow.isActive ||
                  remedialDirtyRows.length === 0 ||
                  savingRemedial
                }
                onClick={() => void handleSaveRemedial()}
                className="min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                {savingRemedial
                  ? 'Menyimpan...'
                  : remedialDirtyRows.length > 0
                    ? `Simpan Remedial (${remedialDirtyRows.length})`
                    : 'Simpan Remedial'}
              </button>
            </div>
          </div>

          {/* 3 Active School Days Strip */}
          {activeRemedialWindow.activeDays.length === 3 && (
            <div className="px-4 sm:px-5 pt-4">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                  3 Hari Aktif Sekolah Remedial:
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {activeRemedialWindow.activeDays.map((iso, idx) => {
                    const isToday = iso === scheduleEval.todayIso && activeRemedialWindow.isActive;
                    return (
                      <span
                        key={iso}
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${
                          isToday
                            ? 'bg-emerald-600 text-white border-emerald-600 font-bold'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        H{idx + 1}: {formatLongDateWithDayId(iso, true)}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Lock Notice when outside active 3 school-day window */}
          {!activeRemedialWindow.isActive && (
            <div className="mx-4 sm:mx-5 mt-4 rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
              <Lock className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">
                  {activeRemedialWindow.status === 'disabled'
                    ? 'Paket Asesmen Susulan & Remedial sedang nonaktif.'
                    : activeRemedialWindow.status === 'unscheduled'
                      ? `Tanggal berakhirnya ujian ${
                          subTab === 'remedial_mid' ? 'UTS' : 'UAS'
                        } belum ditentukan oleh Admin/Operator.`
                      : activeRemedialWindow.status === 'weekend_pause'
                        ? 'Hari ini akhir pekan (Sabtu/Minggu) — pelaksanaan remedial dilanjutkan pada hari aktif sekolah berikutnya.'
                        : activeRemedialWindow.status === 'upcoming'
                          ? `Centang remedial belum dibuka (H-${activeRemedialWindow.daysUntilStart}).`
                          : 'Masa 3 hari aktif remedial telah berakhir.'}
                </p>
                <p className="text-amber-800/90 dark:text-amber-300/90">
                  Remedial hanya dapat dicentang selama 3 hari aktif sekolah (Senin–Jumat) setelah seluruh ujian{' '}
                  {subTab === 'remedial_mid' ? 'UTS' : 'UAS'} selesai.
                </p>
              </div>
            </div>
          )}

          {/* Per-Student Remedial Content */}
          <div className="p-4 sm:p-5">
            {!activeExamActivity ? (
              <div className="py-8 text-center space-y-3">
                <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto" />
                <div>
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    Belum ada kolom nilai {subTab === 'remedial_mid' ? 'Mid Semester (UTS)' : 'Semester (UAS)'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Tambahkan kolom penilaian {subTab === 'remedial_mid' ? 'Mid Semester' : 'Semester'} terlebih dahulu agar daftar siswa remedial muncul di sini.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onQuickAddExamActivity(
                      subTab === 'remedial_mid' ? 'mid_semester' : 'semester',
                    )
                  }
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Kolom {subTab === 'remedial_mid' ? 'Mid Semester' : 'Semester'}
                </button>
              </div>
            ) : remedialRows.length === 0 ? (
              <div className="py-8 text-center space-y-1.5">
                <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Tidak ada siswa yang perlu remedial {subTab === 'remedial_mid' ? 'UTS' : 'UAS'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tidak ditemukan siswa dengan nilai di bawah KKM ({kkm}) pada kolom {activeExamActivity.title}.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {/* Mobile & Tablet Student Picker + Stepper */}
                <div className="lg:hidden space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                      Pilih Siswa Remedial ({remedialRows.length})
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {activeRemedialStudentIndex + 1} / {remedialRows.length}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={activeRemedialStudentIndex <= 0}
                      onClick={() => {
                        const prev = remedialRows[activeRemedialStudentIndex - 1];
                        if (prev) setSelectedRemedialStudentId(prev.student.id);
                      }}
                      aria-label="Siswa sebelumnya"
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer shrink-0"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <div className="flex-1 min-w-0">
                      <SeamlessSelect
                        ariaLabel="Pilih siswa remedial"
                        value={activeRemedialRow?.student.id || ''}
                        onChange={setSelectedRemedialStudentId}
                        options={remedialRows.map((r) => ({
                          value: r.student.id,
                          label: `${r.student.name} (Awal: ${r.originalScore ?? '-'}${r.effectiveChecked ? ` → ${r.isSavedChecked && r.currentScore !== null ? r.currentScore : remedialMaxScore}` : ''})`,
                        }))}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={activeRemedialStudentIndex >= remedialRows.length - 1}
                      onClick={() => {
                        const next = remedialRows[activeRemedialStudentIndex + 1];
                        if (next) setSelectedRemedialStudentId(next.student.id);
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
                      Siswa Remedial (&lt; KKM {kkm})
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                      {remedialRows.length} siswa
                    </span>
                  </div>
                  <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800">
                    {remedialRows.map((row) => {
                      const isSelected = activeRemedialRow?.student.id === row.student.id;
                      const isDirty = row.effectiveChecked !== row.isSavedChecked;
                      return (
                        <button
                          key={row.student.id}
                          type="button"
                          onClick={() => setSelectedRemedialStudentId(row.student.id)}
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
                              {row.student.name}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                              <span className="font-mono">{row.student.nis || '-'}</span>
                              <span> · </span>
                              <span className="font-mono font-semibold text-rose-700 dark:text-rose-400">
                                Awal {row.originalScore ?? '-'}
                              </span>
                              {row.effectiveChecked && (
                                <>
                                  <span> → </span>
                                  <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                                    {row.isSavedChecked && row.currentScore !== null
                                      ? row.currentScore
                                      : remedialMaxScore}
                                  </span>
                                </>
                              )}
                            </p>
                          </div>
                          {isDirty ? (
                            <span className="text-[10.5px] font-semibold text-amber-700 dark:text-amber-400 shrink-0">
                              Diubah
                            </span>
                          ) : row.isSavedChecked ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          ) : (
                            <ChevronRight
                              className={`w-4 h-4 shrink-0 ${
                                isSelected
                                  ? 'text-teal-700 dark:text-teal-400'
                                  : 'text-slate-300 dark:text-slate-600'
                              }`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Focused Selected Student Detail */}
                {activeRemedialRow && (() => {
                  const effectiveScore = activeRemedialRow.effectiveChecked
                    ? activeRemedialRow.isSavedChecked && activeRemedialRow.currentScore !== null
                      ? activeRemedialRow.currentScore
                      : remedialMaxScore
                    : activeRemedialRow.originalScore;

                  return (
                    <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-900">
                      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                            {activeRemedialRow.student.name}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            <span className="font-mono">NIS: {activeRemedialRow.student.nis || '-'}</span>
                            <span> · </span>
                            <span>
                              {activeExamActivity.title} ({formatShortDateId(activeExamActivity.date)})
                            </span>
                          </p>
                        </div>
                        <div className="hidden lg:flex items-center gap-1.5 shrink-0">
                          <span className="text-[11px] font-mono text-slate-500 tabular-nums mr-1">
                            {activeRemedialStudentIndex + 1} / {remedialRows.length}
                          </span>
                          <button
                            type="button"
                            disabled={activeRemedialStudentIndex <= 0}
                            onClick={() => {
                              const prev = remedialRows[activeRemedialStudentIndex - 1];
                              if (prev) setSelectedRemedialStudentId(prev.student.id);
                            }}
                            aria-label="Siswa sebelumnya"
                            className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={activeRemedialStudentIndex >= remedialRows.length - 1}
                            onClick={() => {
                              const next = remedialRows[activeRemedialStudentIndex + 1];
                              if (next) setSelectedRemedialStudentId(next.student.id);
                            }}
                            aria-label="Siswa berikutnya"
                            className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="p-4 sm:p-5 space-y-4">
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3">
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">Nilai Awal</p>
                            <p className="text-lg font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400 mt-0.5">
                              {activeRemedialRow.originalScore ?? '—'}
                            </p>
                          </div>
                          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3">
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">KKM Mapel</p>
                            <p className="text-lg font-bold font-mono tabular-nums text-slate-800 dark:text-slate-200 mt-0.5">
                              {kkm}
                            </p>
                          </div>
                          <div className="col-span-2 sm:col-span-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3">
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">Nilai Berlaku</p>
                            <p
                              className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${
                                activeRemedialRow.effectiveChecked
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-700 dark:text-rose-400'
                              }`}
                            >
                              {effectiveScore ?? '—'}
                            </p>
                          </div>
                        </div>

                        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="text-xs text-slate-600 dark:text-slate-400">
                            Centang untuk menetapkan nilai maksimal remedial sebesar{' '}
                            <strong className="font-mono text-slate-900 dark:text-slate-100">
                              {remedialMaxScore}
                            </strong>
                            .
                          </div>
                          <label
                            className={`min-h-[42px] inline-flex items-center justify-center gap-2.5 px-4 py-2 rounded-xl border select-none transition-colors shrink-0 ${
                              activeRemedialWindow.isActive
                                ? 'cursor-pointer'
                                : 'opacity-60 cursor-not-allowed'
                            } ${
                              activeRemedialRow.effectiveChecked
                                ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                            }`}
                          >
                            <input
                              type="checkbox"
                              disabled={!activeRemedialWindow.isActive}
                              checked={activeRemedialRow.effectiveChecked}
                              onChange={(e) =>
                                handleToggleRemedialCheckbox(
                                  activeRemedialRow.student.id,
                                  e.target.checked,
                                )
                              }
                              className="w-4 h-4 rounded accent-teal-700 cursor-pointer disabled:cursor-not-allowed"
                            />
                            <span className="text-xs font-semibold whitespace-nowrap">
                              {activeRemedialRow.effectiveChecked
                                ? `Sudah Remedial (${effectiveScore ?? remedialMaxScore})`
                                : 'Tandai Sudah Remedial'}
                            </span>
                          </label>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== ADMIN / OPERATOR SCHEDULE & ACTIVATION MODAL ==================== */}
      <AnimatePresence>
        {settingsModalOpen && canManageExamSchedule && (
          <ModalOverlay
            onBackdropClick={onCloseSettingsModal}
            panelClassName="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden"
          >
            <form onSubmit={(e) => void handleSaveSettings(e)}>
              <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                      Pengaturan Paket Asesmen Susulan &amp; Remedial
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      Kontrol terpusat Admin / Operator — satu pengaktifan dengan jadwal otomatis per tahap ujian
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onCloseSettingsModal}
                  aria-label="Tutup pengaturan"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div
                data-popup-scroll="true"
                className="p-5 max-h-[70vh] overflow-y-auto overscroll-contain academic-scroll space-y-5"
              >
                {/* Master Package Switch */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-4">
                    <div className="space-y-0.5 min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        Aktifkan Paket Asesmen Susulan &amp; Remedial
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Satu pengaktifan untuk Asesmen Susulan, Remedial UTS, dan Remedial UAS. Waktu aktif masing-masing tetap mengikuti ketentuan tanggal otomatis.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={formEnabled}
                      disabled={savingSettings || !settingsValidation.hasAtLeastOneValidRange}
                      onClick={() => {
                        if (!settingsValidation.hasAtLeastOneValidRange) return;
                        setFormEnabled((v) => !v);
                        setSettingsError(null);
                      }}
                      title={
                        settingsValidation.hasAtLeastOneValidRange
                          ? 'Aktifkan atau nonaktifkan paket Asesmen Susulan & Remedial'
                          : 'Isi lengkap minimal satu rentang tanggal valid (UTS atau UAS) terlebih dahulu'
                      }
                      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                        !settingsValidation.hasAtLeastOneValidRange
                          ? 'bg-slate-200 dark:bg-slate-800 opacity-60 cursor-not-allowed'
                          : formEnabled
                            ? 'bg-teal-700 cursor-pointer'
                            : 'bg-slate-300 dark:bg-slate-700 cursor-pointer'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                          formEnabled ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                  {!settingsValidation.hasAtLeastOneValidRange && (
                    <div className="rounded-lg border border-amber-200/80 dark:border-amber-900/70 bg-amber-50/80 dark:bg-amber-950/35 px-3 py-2 text-[11px] font-medium text-amber-800 dark:text-amber-300 flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        Isi minimal satu rentang tanggal valid (UTS atau UAS) secara lengkap (tanggal mulai dan selesai) untuk dapat mengaktifkan paket.
                      </span>
                    </div>
                  )}
                </div>

                {/* UTS Schedule Inputs */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                        Jadwal Ujian Tengah Semester (UTS / STS)
                      </h4>
                    </div>
                    {settingsValidation.midValidComplete && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Valid
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                        Tanggal Mulai UTS
                      </label>
                      <input
                        type="date"
                        value={formMidStart}
                        onChange={(e) => {
                          setFormMidStart(e.target.value);
                          setSettingsError(null);
                        }}
                        className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                        Tanggal Selesai Semua Ujian UTS
                      </label>
                      <input
                        type="date"
                        value={formMidEnd}
                        min={formMidStart || undefined}
                        onChange={(e) => {
                          setFormMidEnd(e.target.value);
                          setSettingsError(null);
                        }}
                        className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      />
                    </div>
                  </div>
                  {settingsValidation.midError && (
                    <div className="rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50/80 dark:bg-rose-950/35 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-start gap-2">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{settingsValidation.midError}</span>
                    </div>
                  )}
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
                    <span className="font-semibold text-teal-700 dark:text-teal-400">
                      Jadwal Remedial UTS (3 hari aktif Sen–Jum):{' '}
                    </span>
                    {previewRemedialMid && settingsValidation.midValidComplete ? (
                      <span>
                        {previewRemedialMid.activeDays
                          .map((d) => formatLongDateWithDayId(d, true))
                          .join(' · ')}
                      </span>
                    ) : (
                      <span className="italic text-slate-400">
                        Isi rentang tanggal UTS secara lengkap untuk menghitung 3 hari aktif remedial
                      </span>
                    )}
                  </div>
                </div>

                {/* UAS Schedule Inputs */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ClipboardCheck className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                        Jadwal Ujian Akhir Semester (UAS / SAS)
                      </h4>
                    </div>
                    {settingsValidation.semValidComplete && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Valid
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                        Tanggal Mulai UAS
                      </label>
                      <input
                        type="date"
                        value={formSemStart}
                        onChange={(e) => {
                          setFormSemStart(e.target.value);
                          setSettingsError(null);
                        }}
                        className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                        Tanggal Selesai Semua Ujian UAS
                      </label>
                      <input
                        type="date"
                        value={formSemEnd}
                        min={formSemStart || undefined}
                        onChange={(e) => {
                          setFormSemEnd(e.target.value);
                          setSettingsError(null);
                        }}
                        className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      />
                    </div>
                  </div>
                  {settingsValidation.semError && (
                    <div className="rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50/80 dark:bg-rose-950/35 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-start gap-2">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{settingsValidation.semError}</span>
                    </div>
                  )}
                  <div className="space-y-2">
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
                      <span className="font-semibold text-teal-700 dark:text-teal-400">
                        Jadwal Asesmen Susulan (Senin 1 pekan sblm UAS s.d. H-1 UAS):{' '}
                      </span>
                      {previewSusulan && settingsValidation.semValidComplete ? (
                        <span>
                          {formatLongDateWithDayId(previewSusulan.startDate)} s.d.{' '}
                          {formatLongDateWithDayId(previewSusulan.endDate)}
                        </span>
                      ) : (
                        <span className="italic text-slate-400">
                          Isi rentang tanggal UAS secara lengkap untuk menghitung jadwal susulan
                        </span>
                      )}
                    </div>
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
                      <span className="font-semibold text-teal-700 dark:text-teal-400">
                        Jadwal Remedial UAS (3 hari aktif Sen–Jum):{' '}
                      </span>
                      {previewRemedialSem && settingsValidation.semValidComplete ? (
                        <span>
                          {previewRemedialSem.activeDays
                            .map((d) => formatLongDateWithDayId(d, true))
                            .join(' · ')}
                        </span>
                      ) : (
                        <span className="italic text-slate-400">
                          Isi rentang tanggal UAS secara lengkap untuk menghitung 3 hari aktif remedial
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {settingsError && (
                  <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300">
                    {settingsError}
                  </div>
                )}
              </div>

              <div className="shrink-0 flex flex-nowrap items-center justify-end gap-2 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <button
                  type="button"
                  onClick={onCloseSettingsModal}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingSettings || !settingsValidation.canSave}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:border-slate-200 dark:disabled:border-slate-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Save className="w-4 h-4 shrink-0" />
                  {savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan'}
                </button>
              </div>
            </form>
          </ModalOverlay>
        )}
      </AnimatePresence>
    </div>
  );
};
