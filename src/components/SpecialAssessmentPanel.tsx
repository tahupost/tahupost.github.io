import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Lock,
  Plus,
  Save,
  Settings2,
  ShieldCheck,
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
  Chapter,
  ExamRemedialSettings,
  LearningActivity,
  Student,
  StudentGradeSpecialEntry,
  formatBabText,
  formatShortDateId,
  getTodayIsoDate,
  isDailyActivity,
  isMidSemesterActivity,
  isSemesterExamActivity,
} from '../types/academic';
import {
  EvaluatedSpecialAssessmentPackage,
  REMEDIAL_FIXED_SCORE,
  SUSULAN_MAX_SCORE,
  SUSULAN_MIN_SCORE,
  SpecialWindowStatus,
  computeRemedialWindow,
  computeSusulanWindow,
  formatCompactDateId,
  formatLongDateWithDayId,
} from '../utils/remedialSchedule';

type SpecialSubTab = 'susulan' | 'remedial_mid' | 'remedial_sem';

interface Props {
  classId: string;
  subjectId: string;
  subjectName: string;
  kkm: number;
  students: Student[];
  chapters: Chapter[];
  activities: LearningActivity[];
  grades: Record<string, Record<string, number | null>>;
  gradeMeta: StudentGradeMetaMap;
  searchQuery: string;
  settings: ExamRemedialSettings;
  scheduleEval: EvaluatedSpecialAssessmentPackage;
  canManageExamSchedule: boolean;
  settingsModalOpen: boolean;
  onOpenSettingsModal: () => void;
  onCloseSettingsModal: () => void;
  onSettingsSaved: (next: ExamRemedialSettings) => void;
  onReloadGrades: () => Promise<void>;
  onQuickAddExamActivity: (category: ActivityCategory) => void;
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
  grades,
  gradeMeta,
  searchQuery,
  settings,
  scheduleEval,
  canManageExamSchedule,
  settingsModalOpen,
  onOpenSettingsModal,
  onCloseSettingsModal,
  onSettingsSaved,
  onReloadGrades,
  onQuickAddExamActivity,
}) => {
  const [subTab, setSubTab] = useState<SpecialSubTab>(() => {
    if (scheduleEval.susulan.isActive) return 'susulan';
    if (scheduleEval.remedialMid.isActive) return 'remedial_mid';
    if (scheduleEval.remedialSem.isActive) return 'remedial_sem';
    return 'susulan';
  });

  const [susulanActivityFilter, setSusulanActivityFilter] = useState<string>('all');
  const [susulanDrafts, setSusulanDrafts] = useState<Record<string, string>>({});
  const [savingSusulan, setSavingSusulan] = useState(false);

  const [selectedMidActivityId, setSelectedMidActivityId] = useState<string>('');
  const [selectedSemActivityId, setSelectedSemActivityId] = useState<string>('');
  const [remedialDraftChecked, setRemedialDraftChecked] = useState<Record<string, boolean>>({});
  const [savingRemedial, setSavingRemedial] = useState(false);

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

  // ==================== ASESMEN SUSULAN ROWS ====================
  interface SusulanItemRow {
    cellKey: string;
    student: Student;
    activity: LearningActivity;
    chapterLabel: string;
    currentScore: number | null;
    existingMeta: StudentGradeSpecialEntry | null;
    originalScore: number | null;
    issueKind: 'empty' | 'zero' | 'below_kkm' | 'done_susulan';
  }

  const susulanRows = useMemo<SusulanItemRow[]>(() => {
    const rows: SusulanItemRow[] = [];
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
        const isEligible =
          raw === null || raw === undefined || raw === 0 || raw < kkm || isExistingSusulan;
        if (!isEligible) continue;

        const issueKind: SusulanItemRow['issueKind'] = isExistingSusulan
          ? 'done_susulan'
          : raw === null || raw === undefined
            ? 'empty'
            : raw === 0
              ? 'zero'
              : 'below_kkm';

        rows.push({
          cellKey: `${stu.id}::${act.id}`,
          student: stu,
          activity: act,
          chapterLabel: chapterMap[act.chapterId] || 'Bab',
          currentScore: raw,
          existingMeta: isExistingSusulan ? meta : null,
          originalScore: isExistingSusulan ? meta.originalScore : raw,
          issueKind,
        });
      }
    }
    return rows;
  }, [filteredStudents, dailyActivities, susulanActivityFilter, grades, gradeMeta, kkm, chapterMap]);

  const susulanValidationErrors = useMemo(() => {
    const errs: Record<string, string> = {};
    Object.entries(susulanDrafts).forEach(([cellKey, rawStr]) => {
      const trimmed = rawStr.trim();
      if (trimmed === '') return;
      const num = Number(trimmed);
      if (Number.isNaN(num)) {
        errs[cellKey] = 'Masukkan angka valid';
      } else if (num < SUSULAN_MIN_SCORE || num > SUSULAN_MAX_SCORE) {
        errs[cellKey] = `Rentang nilai susulan ${SUSULAN_MIN_SCORE}–${SUSULAN_MAX_SCORE}`;
      }
    });
    return errs;
  }, [susulanDrafts]);

  const susulanDirtyKeys = useMemo(() => {
    return Object.keys(susulanDrafts).filter((cellKey) => {
      const row = susulanRows.find((r) => r.cellKey === cellKey);
      if (!row) return false;
      const trimmed = (susulanDrafts[cellKey] ?? '').trim();
      const currentDisplay = row.existingMeta ? String(row.currentScore ?? '') : '';
      return trimmed !== currentDisplay;
    });
  }, [susulanDrafts, susulanRows]);

  const handleSaveSusulan = async () => {
    if (!scheduleEval.susulan.isActive) return;
    if (susulanDirtyKeys.length === 0) return;
    if (Object.keys(susulanValidationErrors).length > 0) {
      setFeedbackMsg({
        type: 'error',
        text: `Periksa kembali nilai susulan: hanya diperbolehkan antara ${SUSULAN_MIN_SCORE} hingga ${SUSULAN_MAX_SCORE}.`,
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
          if (parsed < SUSULAN_MIN_SCORE || parsed > SUSULAN_MAX_SCORE) {
            throw new Error(
              `Nilai asesmen susulan wajib berada di antara ${SUSULAN_MIN_SCORE} dan ${SUSULAN_MAX_SCORE}.`,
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

  // ==================== REMEDIAL UTS & UAS ROWS ====================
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

  const remedialRows = useMemo<RemedialStudentRow[]>(() => {
    if (!activeExamActivity || !activeRemedialExamKind) return [];
    const rows: RemedialStudentRow[] = [];
    const actId = activeExamActivity.id;

    for (const stu of filteredStudents) {
      const raw = grades[stu.id]?.[actId] ?? null;
      const meta = gradeMeta[stu.id]?.[actId] || null;
      const isSavedChecked =
        meta?.kind === activeRemedialExamKind && raw === REMEDIAL_FIXED_SCORE;
      const isEligible =
        raw === null ||
        raw === undefined ||
        raw === 0 ||
        raw < REMEDIAL_FIXED_SCORE ||
        isSavedChecked;
      if (!isEligible) continue;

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
  }, [
    activeExamActivity,
    activeRemedialExamKind,
    filteredStudents,
    grades,
    gradeMeta,
    remedialDraftChecked,
  ]);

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
          nextScores[actId] = REMEDIAL_FIXED_SCORE;
          nextMeta[actId] = {
            kind: activeRemedialExamKind,
            originalScore: row.originalScore,
            appliedScore: REMEDIAL_FIXED_SCORE,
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
        } berhasil disimpan untuk ${updates.length} siswa (nilai tetap ${REMEDIAL_FIXED_SCORE}).`,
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

  // ==================== SETTINGS MODAL PREVIEW & SAVE ====================
  const previewSusulan = useMemo(() => computeSusulanWindow(formSemStart), [formSemStart]);
  const previewRemedialMid = useMemo(() => computeRemedialWindow(formMidEnd), [formMidEnd]);
  const previewRemedialSem = useMemo(() => computeRemedialWindow(formSemEnd), [formSemEnd]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsError(null);
    if (formMidStart && formMidEnd && formMidEnd < formMidStart) {
      setSettingsError('Tanggal selesai UTS tidak boleh lebih awal dari tanggal mulai UTS.');
      return;
    }
    if (formSemStart && formSemEnd && formSemEnd < formSemStart) {
      setSettingsError('Tanggal selesai UAS tidak boleh lebih awal dari tanggal mulai UAS.');
      return;
    }
    setSavingSettings(true);
    try {
      const saved = await saveExamRemedialSettings({
        enabled: formEnabled,
        midExamStartDate: formMidStart,
        midExamEndDate: formMidEnd,
        semExamStartDate: formSemStart,
        semExamEndDate: formSemEnd,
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
              Satu aktivasi paket untuk tiga jadwal otomatis: Asesmen Susulan (nilai {SUSULAN_MIN_SCORE}–{SUSULAN_MAX_SCORE}), Remedial UTS, dan Remedial UAS (checkbox nilai tetap {REMEDIAL_FIXED_SCORE}).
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
              Nilai harian/bab &lt; KKM ({kkm}), 0, atau kosong. Rentang input{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {SUSULAN_MIN_SCORE}–{SUSULAN_MAX_SCORE}
              </strong>
              .
            </p>
            <div className="pt-1 border-t border-slate-200/70 dark:border-slate-800 text-[11px] font-mono text-slate-700 dark:text-slate-300">
              {scheduleEval.susulan.startDate && scheduleEval.susulan.endDate
                ? `${formatCompactDateId(scheduleEval.susulan.startDate)} – ${formatCompactDateId(scheduleEval.susulan.endDate)}`
                : 'Menunggu tanggal mulai UAS'}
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
              3 hari aktif sekolah (Sen–Jum) setelah UTS selesai. Centang siswa → nilai{' '}
              <strong className="text-slate-800 dark:text-slate-200">{REMEDIAL_FIXED_SCORE}</strong>.
            </p>
            <div className="pt-1 border-t border-slate-200/70 dark:border-slate-800 text-[11px] font-mono text-slate-700 dark:text-slate-300">
              {scheduleEval.remedialMid.activeDays.length === 3
                ? `${formatCompactDateId(scheduleEval.remedialMid.activeDays[0])} – ${formatCompactDateId(scheduleEval.remedialMid.activeDays[2])}`
                : 'Menunggu tanggal selesai UTS'}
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
              3 hari aktif sekolah (Sen–Jum) setelah UAS selesai. Centang siswa → nilai{' '}
              <strong className="text-slate-800 dark:text-slate-200">{REMEDIAL_FIXED_SCORE}</strong>.
            </p>
            <div className="pt-1 border-t border-slate-200/70 dark:border-slate-800 text-[11px] font-mono text-slate-700 dark:text-slate-300">
              {scheduleEval.remedialSem.activeDays.length === 3
                ? `${formatCompactDateId(scheduleEval.remedialSem.activeDays[0])} – ${formatCompactDateId(scheduleEval.remedialSem.activeDays[2])}`
                : 'Menunggu tanggal selesai UAS'}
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
                Hanya mencakup asesmen harian siswa dengan nilai &lt; KKM ({kkm}), 0, atau kosong. Nilai susulan wajib antara{' '}
                <strong className="text-slate-700 dark:text-slate-200">
                  {SUSULAN_MIN_SCORE} hingga {SUSULAN_MAX_SCORE}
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

          {/* Table / List */}
          <div className="p-4 sm:p-5">
            {dailyActivities.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada kolom asesmen harian/bab pada mata pelajaran ini.
              </div>
            ) : susulanRows.length === 0 ? (
              <div className="py-8 text-center space-y-1.5">
                <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Tidak ada siswa yang memerlukan asesmen susulan
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Seluruh asesmen harian siswa yang tampil sudah memenuhi KKM ({kkm}).
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      <th className="py-2.5 px-3">Siswa</th>
                      <th className="py-2.5 px-3">Asesmen &amp; Bab</th>
                      <th className="py-2.5 px-3 text-center">Nilai Awal</th>
                      <th className="py-2.5 px-3 w-44">Nilai Susulan ({SUSULAN_MIN_SCORE}–{SUSULAN_MAX_SCORE})</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {susulanRows.map((row) => {
                      const draftVal =
                        row.cellKey in susulanDrafts
                          ? susulanDrafts[row.cellKey]
                          : row.existingMeta
                            ? String(row.currentScore ?? '')
                            : '';
                      const errMsg = susulanValidationErrors[row.cellKey];

                      return (
                        <tr
                          key={row.cellKey}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                        >
                          <td className="py-2.5 px-3 align-middle">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              {row.student.name}
                            </p>
                            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {row.student.nis || '-'}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 align-middle">
                            <p className="font-semibold text-slate-800 dark:text-slate-200">
                              {row.activity.title}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {row.chapterLabel} · {formatShortDateId(row.activity.date)}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 text-center align-middle">
                            {row.originalScore === null ? (
                              <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                Kosong
                              </span>
                            ) : (
                              <span className="font-mono font-bold text-rose-700 dark:text-rose-400">
                                {row.originalScore}
                              </span>
                            )}
                            {row.existingMeta && (
                              <p className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                                Susulan tersimpan
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-3 align-middle">
                            <div className="space-y-1">
                              <input
                                type="number"
                                min={SUSULAN_MIN_SCORE}
                                max={SUSULAN_MAX_SCORE}
                                step="1"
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
                                placeholder={`${SUSULAN_MIN_SCORE}–${SUSULAN_MAX_SCORE}`}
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
            )}
          </div>
        </div>
      )}

      {/* ==================== SUB-TAB 2 & 3: REMEDIAL UTS / UAS (CHECKBOX ONLY) ==================== */}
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
                Tanpa input angka: cukup centang siswa yang telah mengikuti remedial untuk langsung menetapkan nilai{' '}
                <strong className="text-slate-700 dark:text-slate-200">
                  {REMEDIAL_FIXED_SCORE}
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

          {/* Content */}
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
                  Seluruh siswa sudah tuntas {subTab === 'remedial_mid' ? 'UTS' : 'UAS'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tidak ditemukan siswa dengan nilai di bawah {REMEDIAL_FIXED_SCORE} atau kosong pada kolom {activeExamActivity.title}.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      <th className="py-2.5 px-3">Siswa</th>
                      <th className="py-2.5 px-3 text-center">Nilai Awal</th>
                      <th className="py-2.5 px-3 text-center">Nilai Berlaku</th>
                      <th className="py-2.5 px-3 text-right">Status Remedial</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {remedialRows.map((row) => {
                      const effectiveScore = row.effectiveChecked
                        ? REMEDIAL_FIXED_SCORE
                        : row.originalScore;

                      return (
                        <tr
                          key={row.student.id}
                          className={`transition-colors ${
                            row.effectiveChecked
                              ? 'bg-emerald-50/40 dark:bg-emerald-950/15'
                              : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                          }`}
                        >
                          <td className="py-2.5 px-3 align-middle">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              {row.student.name}
                            </p>
                            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {row.student.nis || '-'}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 text-center align-middle">
                            {row.originalScore === null ? (
                              <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                Kosong
                              </span>
                            ) : (
                              <span className="font-mono font-bold text-rose-700 dark:text-rose-400">
                                {row.originalScore}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-center align-middle">
                            {effectiveScore === null ? (
                              <span className="text-slate-400">—</span>
                            ) : (
                              <span
                                className={`font-mono font-bold ${
                                  row.effectiveChecked
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-rose-700 dark:text-rose-400'
                                }`}
                              >
                                {effectiveScore}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 align-middle">
                            <div className="flex justify-end">
                              <label
                                className={`inline-flex items-center gap-2.5 px-3 py-1.5 rounded-lg border select-none transition-colors ${
                                  activeRemedialWindow.isActive
                                    ? 'cursor-pointer'
                                    : 'opacity-60 cursor-not-allowed'
                                } ${
                                  row.effectiveChecked
                                    ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  disabled={!activeRemedialWindow.isActive}
                                  checked={row.effectiveChecked}
                                  onChange={(e) =>
                                    handleToggleRemedialCheckbox(row.student.id, e.target.checked)
                                  }
                                  className="w-4 h-4 rounded accent-teal-700 cursor-pointer disabled:cursor-not-allowed"
                                />
                                <span className="text-xs font-semibold whitespace-nowrap">
                                  {row.effectiveChecked
                                    ? `Sudah Remedial (${REMEDIAL_FIXED_SCORE})`
                                    : 'Tandai Sudah Remedial'}
                                </span>
                              </label>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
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
              <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <div className="min-w-0">
                  <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                    Pengaturan Paket Asesmen Susulan &amp; Remedial
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Kontrol terpusat Admin / Operator — satu pengaktifan dengan jadwal otomatis per tahap ujian
                  </p>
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
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 flex items-center justify-between gap-4">
                  <div className="space-y-0.5">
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
                    onClick={() => setFormEnabled((v) => !v)}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      formEnabled ? 'bg-teal-700' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        formEnabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {/* UTS Schedule Inputs */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                      Jadwal Ujian Tengah Semester (UTS / STS)
                    </h4>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                        Tanggal Mulai UTS
                      </label>
                      <input
                        type="date"
                        value={formMidStart}
                        onChange={(e) => setFormMidStart(e.target.value)}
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
                        onChange={(e) => setFormMidEnd(e.target.value)}
                        className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      />
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
                    <span className="font-semibold text-teal-700 dark:text-teal-400">
                      Jadwal Remedial UTS (3 hari aktif Sen–Jum):{' '}
                    </span>
                    {previewRemedialMid ? (
                      <span>
                        {previewRemedialMid.activeDays
                          .map((d) => formatLongDateWithDayId(d, true))
                          .join(' · ')}
                      </span>
                    ) : (
                      <span className="italic text-slate-400">
                        Isi tanggal selesai UTS untuk menghitung 3 hari aktif remedial
                      </span>
                    )}
                  </div>
                </div>

                {/* UAS Schedule Inputs */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <ClipboardCheck className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                      Jadwal Ujian Akhir Semester (UAS / SAS)
                    </h4>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                        Tanggal Mulai UAS
                      </label>
                      <input
                        type="date"
                        value={formSemStart}
                        onChange={(e) => setFormSemStart(e.target.value)}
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
                        onChange={(e) => setFormSemEnd(e.target.value)}
                        className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
                      <span className="font-semibold text-teal-700 dark:text-teal-400">
                        Jadwal Asesmen Susulan (Senin 1 pekan sblm UAS s.d. H-1 UAS):{' '}
                      </span>
                      {previewSusulan ? (
                        <span>
                          {formatLongDateWithDayId(previewSusulan.startDate)} s.d.{' '}
                          {formatLongDateWithDayId(previewSusulan.endDate)}
                        </span>
                      ) : (
                        <span className="italic text-slate-400">
                          Isi tanggal mulai UAS untuk menghitung jadwal susulan
                        </span>
                      )}
                    </div>
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
                      <span className="font-semibold text-teal-700 dark:text-teal-400">
                        Jadwal Remedial UAS (3 hari aktif Sen–Jum):{' '}
                      </span>
                      {previewRemedialSem ? (
                        <span>
                          {previewRemedialSem.activeDays
                            .map((d) => formatLongDateWithDayId(d, true))
                            .join(' · ')}
                        </span>
                      ) : (
                        <span className="italic text-slate-400">
                          Isi tanggal selesai UAS untuk menghitung 3 hari aktif remedial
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

              <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <button
                  type="button"
                  onClick={onCloseSettingsModal}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  <Save className="w-4 h-4" />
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
