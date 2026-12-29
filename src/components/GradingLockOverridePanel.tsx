import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  KeyRound,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  GradingLockOverride,
  GradingPolicySettings,
  formatAcademicYearWithSemester,
  formatShortDateId,
} from '../types/academic';
import {
  LockedAssessmentItem,
  LockedTeacherAssessmentsGroup,
  grantGradingLockOverridesBatch,
  listAllGradingLockOverrides,
  listLockedTeacherAssessments,
  revokeGradingLockOverride,
} from '../services/academicService';
import {
  formatOverrideExpiryId,
  formatRemainingDurationId,
  isGradingLockOverrideActive,
} from '../utils/gradingPolicy';
import { AdaptiveTabGroup } from './AdaptiveTabGroup';
import { SeamlessSelect } from './SeamlessSelect';
import {
  ActiveLockGrantsSkeleton,
  ButtonSpinner,
  InlineLoadingIndicator,
  TeacherLockChecklistSkeleton,
} from './SkeletonPrimitives';
import { useDelayedLoading } from '../hooks/useDelayedLoading';
import { useDeleteConfirm } from '../context/DeleteConfirmContext';

interface Props {
  policy: GradingPolicySettings;
  grantedByName: string;
  grantedByEmail: string;
  onOverridesChanged?: () => void;
  onOpenPolicyPanel?: () => void;
  onBackToTable?: () => void;
  asModal?: boolean;
}

interface DurationPresetOption {
  id: string;
  label: string;
  minutes: number;
}

const DURATION_PRESETS: DurationPresetOption[] = [
  { id: '30m', label: '30 Menit', minutes: 30 },
  { id: '1h', label: '1 Jam', minutes: 60 },
  { id: '3h', label: '3 Jam', minutes: 180 },
  { id: '6h', label: '6 Jam', minutes: 360 },
  { id: '12h', label: '12 Jam', minutes: 720 },
  { id: '1d', label: '1 Hari (24 Jam)', minutes: 1440 },
  { id: '2d', label: '2 Hari', minutes: 2880 },
  { id: '3d', label: '3 Hari', minutes: 4320 },
  { id: '7d', label: '7 Hari', minutes: 10080 },
  { id: 'custom', label: 'Durasi Kustom', minutes: 0 },
];

type CustomDurationUnit = 'minutes' | 'hours' | 'days';

function buildCustomDurationLabel(amount: number, unit: CustomDurationUnit): string {
  if (unit === 'minutes') return `${amount} Menit`;
  if (unit === 'hours') return `${amount} Jam`;
  return `${amount} Hari`;
}

export const GradingLockOverridePanel: React.FC<Props> = ({
  policy,
  grantedByName,
  grantedByEmail,
  onOverridesChanged,
  onOpenPolicyPanel,
  onBackToTable,
  asModal = false,
}) => {
  const grantFormId = useId();
  const tabGroupId = useId();
  const { requestDelete } = useDeleteConfirm();
  const [activeTab, setActiveTab] = useState<'grant' | 'active'>('grant');

  const [teacherGroups, setTeacherGroups] = useState<LockedTeacherAssessmentsGroup[]>([]);
  const [overrides, setOverrides] = useState<GradingLockOverride[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [teacherSearch, setTeacherSearch] = useState('');
  const [assessmentSearch, setAssessmentSearch] = useState('');
  const [selectedTeacherEmails, setSelectedTeacherEmails] = useState<string[]>([]);
  const [selectedAssessmentKeys, setSelectedAssessmentKeys] = useState<string[]>([]);

  const [durationPresetId, setDurationPresetId] = useState<string>('3h');
  const [customAmount, setCustomAmount] = useState<string>('2');
  const [customUnit, setCustomUnit] = useState<CustomDurationUnit>('hours');
  const [note, setNote] = useState<string>('');

  const [saving, setSaving] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  const isInitialLoading = loading && !hasLoadedOnce;
  const isRefreshing = loading && hasLoadedOnce;
  const showSkeleton = useDelayedLoading(isInitialLoading, 160);

  // Refresh remaining time text every 30s
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  const loadData = useCallback(
    async (forceRefresh = false) => {
      setLoading(true);
      setLoadError(null);
      try {
        const [groups, allOverrides] = await Promise.all([
          listLockedTeacherAssessments(policy, forceRefresh),
          listAllGradingLockOverrides(forceRefresh),
        ]);
        setTeacherGroups(groups);
        setOverrides(allOverrides);
        setHasLoadedOnce(true);

        // Keep only still-existing selected teachers & assessments
        const validTeacherSet = new Set(groups.map((g) => g.teacherEmail));
        setSelectedTeacherEmails((prev) => prev.filter((em) => validTeacherSet.has(em)));
        const validAssessmentSet = new Set(
          groups.flatMap((g) => g.assessments.map((a) => a.key)),
        );
        setSelectedAssessmentKeys((prev) => prev.filter((k) => validAssessmentSet.has(k)));
      } catch (err) {
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Gagal memuat daftar guru dan asesmen terkunci.',
        );
      } finally {
        setLoading(false);
      }
    },
    [policy],
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const activeOverrides = useMemo(
    () =>
      overrides
        .filter((item) => isGradingLockOverrideActive(item, nowMs))
        .sort((a, b) => a.expiresAtMs - b.expiresAtMs),
    [overrides, nowMs],
  );

  const expiredOverrides = useMemo(
    () =>
      overrides
        .filter((item) => !isGradingLockOverrideActive(item, nowMs))
        .sort((a, b) => b.expiresAtMs - a.expiresAtMs),
    [overrides, nowMs],
  );

  const activeOverrideByKey = useMemo(() => {
    const map: Record<string, GradingLockOverride> = {};
    activeOverrides.forEach((ov) => {
      const key = `${ov.teacherEmail.toLowerCase()}::${ov.classId}::${ov.subjectId}::${ov.activityId}`;
      map[key] = ov;
    });
    return map;
  }, [activeOverrides]);

  const filteredTeachers = useMemo(() => {
    const q = teacherSearch.trim().toLowerCase();
    if (!q) return teacherGroups;
    return teacherGroups.filter(
      (g) =>
        g.teacherName.toLowerCase().includes(q) ||
        g.teacherEmail.toLowerCase().includes(q) ||
        (g.nip && g.nip.toLowerCase().includes(q)),
    );
  }, [teacherGroups, teacherSearch]);

  const checkedTeacherGroups = useMemo(() => {
    const set = new Set(selectedTeacherEmails);
    return teacherGroups.filter((g) => set.has(g.teacherEmail));
  }, [teacherGroups, selectedTeacherEmails]);

  const filteredCheckedTeacherGroups = useMemo(() => {
    const q = assessmentSearch.trim().toLowerCase();
    if (!q) return checkedTeacherGroups;
    return checkedTeacherGroups
      .map((g) => ({
        ...g,
        assessments: g.assessments.filter(
          (a) =>
            a.activity.title.toLowerCase().includes(q) ||
            (a.chapterTitle || '').toLowerCase().includes(q) ||
            a.className.toLowerCase().includes(q) ||
            a.subjectName.toLowerCase().includes(q) ||
            a.assessmentKindLabel.toLowerCase().includes(q) ||
            g.teacherName.toLowerCase().includes(q),
        ),
      }))
      .filter((g) => g.assessments.length > 0);
  }, [checkedTeacherGroups, assessmentSearch]);

  const allCheckedTeacherAssessmentItems = useMemo(() => {
    const map = new Map<string, LockedAssessmentItem>();
    checkedTeacherGroups.forEach((g) => {
      g.assessments.forEach((item) => {
        map.set(item.key, item);
      });
    });
    return map;
  }, [checkedTeacherGroups]);

  const selectedAssessmentItems = useMemo(() => {
    const list: LockedAssessmentItem[] = [];
    selectedAssessmentKeys.forEach((k) => {
      const found = allCheckedTeacherAssessmentItems.get(k);
      if (found) list.push(found);
    });
    return list;
  }, [selectedAssessmentKeys, allCheckedTeacherAssessmentItems]);

  const resolvedDuration = useMemo(() => {
    if (durationPresetId !== 'custom') {
      const found = DURATION_PRESETS.find((p) => p.id === durationPresetId);
      if (found && found.minutes > 0) {
        return {
          valid: true,
          minutes: found.minutes,
          label: found.label,
          error: null as string | null,
        };
      }
    }
    const trimmed = customAmount.trim();
    const num = Number(trimmed);
    if (!trimmed || !Number.isFinite(num) || num <= 0 || !Number.isInteger(num)) {
      return {
        valid: false,
        minutes: 0,
        label: '',
        error: 'Masukkan angka durasi bulat yang valid.',
      };
    }
    const multiplier = customUnit === 'minutes' ? 1 : customUnit === 'hours' ? 60 : 1440;
    const totalMinutes = num * multiplier;
    if (totalMinutes < 15) {
      return {
        valid: false,
        minutes: totalMinutes,
        label: '',
        error: 'Durasi minimal adalah 15 menit.',
      };
    }
    if (totalMinutes > 43200) {
      return {
        valid: false,
        minutes: totalMinutes,
        label: '',
        error: 'Durasi maksimal adalah 30 hari (43.200 menit).',
      };
    }
    return {
      valid: true,
      minutes: totalMinutes,
      label: buildCustomDurationLabel(num, customUnit),
      error: null as string | null,
    };
  }, [durationPresetId, customAmount, customUnit]);

  const previewExpiryMs = useMemo(() => {
    if (!resolvedDuration.valid) return null;
    return nowMs + resolvedDuration.minutes * 60_000;
  }, [nowMs, resolvedDuration]);

  const toggleTeacher = (teacherEmail: string) => {
    setFeedback(null);
    setSelectedTeacherEmails((prev) => {
      if (prev.includes(teacherEmail)) {
        const group = teacherGroups.find((g) => g.teacherEmail === teacherEmail);
        if (group) {
          const removeSet = new Set(group.assessments.map((a) => a.key));
          setSelectedAssessmentKeys((prevActs) => prevActs.filter((k) => !removeSet.has(k)));
        }
        return prev.filter((em) => em !== teacherEmail);
      }
      return [...prev, teacherEmail];
    });
  };

  const toggleAllVisibleTeachers = () => {
    setFeedback(null);
    const visibleEmails = filteredTeachers.map((g) => g.teacherEmail);
    const allChecked =
      visibleEmails.length > 0 &&
      visibleEmails.every((em) => selectedTeacherEmails.includes(em));
    if (allChecked) {
      const visibleSet = new Set(visibleEmails);
      const removedAssessments = new Set(
        filteredTeachers.flatMap((g) => g.assessments.map((a) => a.key)),
      );
      setSelectedTeacherEmails((prev) => prev.filter((em) => !visibleSet.has(em)));
      setSelectedAssessmentKeys((prev) => prev.filter((k) => !removedAssessments.has(k)));
    } else {
      const next = new Set(selectedTeacherEmails);
      visibleEmails.forEach((em) => next.add(em));
      setSelectedTeacherEmails(Array.from(next));
    }
  };

  const toggleAssessment = (key: string) => {
    setFeedback(null);
    setSelectedAssessmentKeys((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  };

  const toggleAllAssessmentsForTeacher = (group: LockedTeacherAssessmentsGroup) => {
    setFeedback(null);
    const keys = group.assessments.map((a) => a.key);
    const allChecked = keys.length > 0 && keys.every((k) => selectedAssessmentKeys.includes(k));
    if (allChecked) {
      const removeSet = new Set(keys);
      setSelectedAssessmentKeys((prev) => prev.filter((k) => !removeSet.has(k)));
    } else {
      const next = new Set(selectedAssessmentKeys);
      keys.forEach((k) => next.add(k));
      setSelectedAssessmentKeys(Array.from(next));
    }
  };

  const handleGrantSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (selectedAssessmentItems.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Centang minimal satu guru dan satu asesmen terkunci yang ingin dibuka aksesnya.',
      });
      return;
    }
    if (!resolvedDuration.valid) {
      setFeedback({
        type: 'error',
        text: resolvedDuration.error || 'Durasi izin belum valid.',
      });
      return;
    }

    setSaving(true);
    try {
      const granted = await grantGradingLockOverridesBatch({
        items: selectedAssessmentItems,
        durationMinutes: resolvedDuration.minutes,
        durationLabel: resolvedDuration.label,
        note,
        grantedByName,
        grantedByEmail,
      });
      const expiryText =
        granted[0]?.expiresAtMs ? formatOverrideExpiryId(granted[0].expiresAtMs) : '';
      const distinctTeachers = new Set(granted.map((g) => g.teacherEmail)).size;
      setSelectedAssessmentKeys([]);
      setNote('');
      await loadData(true);
      onOverridesChanged?.();
      setFeedback({
        type: 'success',
        text: `Berhasil membuka akses edit/input nilai untuk ${granted.length} asesmen (${distinctTeachers} guru) selama ${resolvedDuration.label}${expiryText ? ` hingga ${expiryText}` : ''}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal memberikan izin buka kunci nilai asesmen.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRevoke = (ov: GradingLockOverride) => {
    requestDelete({
      key: `grading-lock-override:${ov.id}`,
      title: 'Cabut Izin Buka Kunci Nilai',
      targetLabel: `${ov.teacherName} — ${ov.activityTitle} (${ov.className} · ${ov.subjectName})`,
      description:
        'Akses edit sementara guru untuk asesmen ini akan segera ditutup dan kembali mengikuti kebijakan kunci penilaian.',
      onConfirm: async () => {
        setRevokingId(ov.id);
        try {
          await revokeGradingLockOverride(ov.id);
          await loadData(true);
          onOverridesChanged?.();
          setFeedback({
            type: 'success',
            text: `Izin buka kunci untuk ${ov.teacherName} pada asesmen "${ov.activityTitle}" berhasil dicabut.`,
          });
        } finally {
          setRevokingId(null);
        }
      },
    });
  };

  const canSubmit =
    !saving &&
    policy.lockEnabled &&
    selectedAssessmentItems.length > 0 &&
    resolvedDuration.valid;

  const selectedTeacherCount = useMemo(
    () => new Set(selectedAssessmentItems.map((i) => i.teacherEmail)).size,
    [selectedAssessmentItems],
  );

  const mainBodyContent = (
    <>
      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-start gap-2.5 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span className="flex-1">{feedback.text}</span>
          {feedback.type === 'success' && activeTab === 'grant' && activeOverrides.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveTab('active')}
              className="font-bold underline underline-offset-2 shrink-0 cursor-pointer"
            >
              Lihat Izin Aktif
            </button>
          )}
        </div>
      )}

      {/* Global Lock Disabled Notice */}
      {!policy.lockEnabled && (
        <div className="rounded-2xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/80 dark:bg-amber-950/35 p-4 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">Kunci Batas Waktu Penilaian Sedang Nonaktif</p>
            <p className="leading-relaxed text-amber-800/90 dark:text-amber-300/90">
              Saat ini seluruh guru dapat menginput dan mengedit nilai asesmen tanpa pembatasan waktu. Fitur buka kunci sementara per asesmen hanya dibutuhkan ketika Kunci Asesmen pada Kebijakan Penilaian dalam kondisi aktif.
            </p>
          </div>
        </div>
      )}

      {/* Load Error */}
      {loadError && (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-5 text-center space-y-2.5">
          <p className="text-sm font-bold text-rose-700 dark:text-rose-300">
            Gagal Memuat Data Asesmen Terkunci
          </p>
          <p className="text-xs text-rose-600 dark:text-rose-400 max-w-lg mx-auto">{loadError}</p>
          <button
            type="button"
            onClick={() => void loadData(true)}
            className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* TAB 1: GRANT NEW TEMPORARY UNLOCK */}
      {activeTab === 'grant' && !loadError && (
        <form
          id={grantFormId}
          onSubmit={(e) => void handleGrantSubmit(e)}
          className={asModal ? 'divide-y divide-slate-200 dark:divide-slate-800' : 'space-y-4'}
        >
          {/* Step 1: Select Registered Teachers with Locked Assessments */}
          <div
            className={
              asModal
                ? 'pb-5 space-y-3'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden'
            }
          >
            <div
              className={
                asModal
                  ? 'flex flex-col sm:flex-row sm:items-center justify-between gap-2'
                  : 'px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5'
              }
            >
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Users className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                  1. Pilih Guru Terdaftar (Memiliki Asesmen Terkunci)
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Hanya menampilkan akun guru terdaftar yang memiliki asesmen melewati batas {policy.maxLateDays} hari.
                </p>
              </div>
              {teacherGroups.length > 0 && (
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {selectedTeacherEmails.length}/{teacherGroups.length} dipilih
                  </span>
                  <button
                    type="button"
                    onClick={toggleAllVisibleTeachers}
                    className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                  >
                    {filteredTeachers.length > 0 &&
                    filteredTeachers.every((g) => selectedTeacherEmails.includes(g.teacherEmail))
                      ? 'Hapus Pilihan'
                      : 'Pilih Semua'}
                  </button>
                </div>
              )}
            </div>

            {isInitialLoading ? (
              showSkeleton ? (
                <TeacherLockChecklistSkeleton
                  count={4}
                  compact={asModal}
                />
              ) : (
                <div className="min-h-[180px]" aria-hidden="true" />
              )
            ) : teacherGroups.length === 0 ? (
              <div className={`${asModal ? 'py-6 px-4 rounded-xl bg-slate-50/70 dark:bg-slate-950/40' : 'p-8'} text-center space-y-2`}>
                <UserCheck className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  {policy.lockEnabled
                    ? 'Tidak ada guru terdaftar yang memiliki asesmen terkunci saat ini.'
                    : 'Tidak ada asesmen terkunci karena kebijakan kunci sedang nonaktif.'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Daftar guru akan muncul otomatis apabila terdapat asesmen milik guru terdaftar yang telah melewati batas waktu H+{policy.maxLateDays}.
                </p>
              </div>
            ) : (
              <div className={asModal ? 'space-y-3' : 'p-4 sm:p-5 space-y-3'}>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={teacherSearch}
                    onChange={(e) => setTeacherSearch(e.target.value)}
                    placeholder="Cari nama guru, email, atau NIP..."
                    className="w-full min-h-[40px] pl-9 pr-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                {filteredTeachers.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                    Tidak ada guru yang cocok dengan pencarian &ldquo;{teacherSearch}&rdquo;.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[260px] overflow-y-auto academic-scroll pr-0.5">
                    {filteredTeachers.map((group) => {
                      const isChecked = selectedTeacherEmails.includes(group.teacherEmail);
                      const activeCountForTeacher = group.assessments.filter((a) =>
                        Boolean(
                          activeOverrideByKey[
                            `${group.teacherEmail}::${a.classId}::${a.subjectId}::${a.activity.id}`
                          ],
                        ),
                      ).length;

                      return (
                        <label
                          key={group.teacherEmail}
                          className={`flex items-start gap-3 p-3 rounded-xl border transition-colors cursor-pointer ${
                            isChecked
                              ? 'bg-teal-50/70 dark:bg-teal-950/35 border-teal-300 dark:border-teal-700'
                              : 'bg-white dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleTeacher(group.teacherEmail)}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-teal-700 focus:ring-teal-600 cursor-pointer shrink-0 accent-teal-700"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug break-words">
                              {group.teacherName}
                            </p>
                            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                              {group.teacherEmail}
                              {group.nip ? ` · NIP ${group.nip}` : ''}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/70 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                                <Lock className="w-3 h-3" />
                                {group.assessments.length} asesmen terkunci
                              </span>
                              {activeCountForTeacher > 0 && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-800/70 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                                  <Unlock className="w-3 h-3" />
                                  {activeCountForTeacher} sedang dibuka
                                </span>
                              )}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Step 2: Select Locked Assessments of Checked Teachers */}
          <div
            className={
              asModal
                ? 'py-5 space-y-3'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden'
            }
          >
            <div
              className={
                asModal
                  ? 'flex flex-col sm:flex-row sm:items-center justify-between gap-2'
                  : 'px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5'
              }
            >
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Lock className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                  2. Pilih Asesmen Terkunci yang Diizinkan Diedit / Diinput
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Centang satu atau lebih asesmen milik guru terpilih yang ingin dibuka akses penilaiannya.
                </p>
              </div>
              {selectedAssessmentItems.length > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 text-xs font-bold text-teal-800 dark:text-teal-300 shrink-0">
                  {selectedAssessmentItems.length} asesmen dipilih
                </span>
              )}
            </div>

            {checkedTeacherGroups.length === 0 ? (
              <div className={`${asModal ? 'py-5 px-4 rounded-xl bg-slate-50/70 dark:bg-slate-950/40' : 'p-6'} text-center text-xs text-slate-500 dark:text-slate-400`}>
                Centang minimal satu nama guru terdaftar pada langkah 1 untuk menampilkan daftar asesmen terkunci miliknya.
              </div>
            ) : (
              <div className={asModal ? 'space-y-3.5' : 'p-4 sm:p-5 space-y-4'}>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={assessmentSearch}
                    onChange={(e) => setAssessmentSearch(e.target.value)}
                    placeholder="Cari judul asesmen, bab, kelas, atau mata pelajaran..."
                    className="w-full min-h-[40px] pl-9 pr-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                {filteredCheckedTeacherGroups.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                    Tidak ada asesmen terkunci yang cocok dengan filter &ldquo;{assessmentSearch}&rdquo;.
                  </p>
                ) : (
                  <div className="space-y-3.5 max-h-[380px] overflow-y-auto academic-scroll pr-0.5">
                    {filteredCheckedTeacherGroups.map((group) => {
                      const allGroupChecked =
                        group.assessments.length > 0 &&
                        group.assessments.every((a) => selectedAssessmentKeys.includes(a.key));
                      return (
                        <div
                          key={group.teacherEmail}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 overflow-hidden"
                        >
                          <div className="px-3.5 py-2.5 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-100/70 dark:bg-slate-900/70">
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                                {group.teacherName}
                              </p>
                              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                {group.teacherEmail} · {group.assessments.length} asesmen terkunci
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleAllAssessmentsForTeacher(group)}
                              className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer shrink-0"
                            >
                              {allGroupChecked ? 'Batal Pilih Semua' : 'Pilih Semua'}
                            </button>
                          </div>

                          <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
                            {group.assessments.map((item) => {
                              const isChecked = selectedAssessmentKeys.includes(item.key);
                              const existingActive =
                                activeOverrideByKey[
                                  `${group.teacherEmail}::${item.classId}::${item.subjectId}::${item.activity.id}`
                                ];
                              const periodLabel = formatAcademicYearWithSemester(
                                item.academicYear,
                                item.semester,
                              );

                              return (
                                <label
                                  key={item.key}
                                  className={`flex items-start gap-3 px-3.5 py-3 transition-colors cursor-pointer ${
                                    isChecked
                                      ? 'bg-teal-50/70 dark:bg-teal-950/35'
                                      : 'bg-white dark:bg-slate-900/60 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => toggleAssessment(item.key)}
                                    className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-teal-700 focus:ring-teal-600 cursor-pointer shrink-0 accent-teal-700"
                                  />
                                  <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                                        {item.activity.title}
                                      </p>
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/50 border border-rose-200/80 dark:border-rose-800/70 text-[11px] font-mono font-semibold text-rose-700 dark:text-rose-300 shrink-0">
                                        H+{item.daysLate} (Lewat {item.maxLateDays} hari)
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                                        {item.className}
                                      </span>
                                      <span>·</span>
                                      <span className="font-medium text-teal-700 dark:text-teal-400">
                                        {item.subjectName}
                                      </span>
                                      {item.chapterTitle && (
                                        <>
                                          <span>·</span>
                                          <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-200">
                                            <BookOpen className="w-3 h-3 text-teal-600 dark:text-teal-400 shrink-0" />
                                            <span>{item.chapterTitle}</span>
                                          </span>
                                        </>
                                      )}
                                      <span>·</span>
                                      <span>{item.assessmentKindLabel}</span>
                                      {periodLabel && (
                                        <>
                                          <span>·</span>
                                          <span>{periodLabel}</span>
                                        </>
                                      )}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                                      <span className="inline-flex items-center gap-1">
                                        <Calendar className="w-3 h-3" />
                                        Tanggal asesmen: {formatShortDateId(item.activity.date)}
                                      </span>
                                      {existingActive && (
                                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                                          <Unlock className="w-3 h-3" />
                                          Sedang dibuka s.d. {formatOverrideExpiryId(existingActive.expiresAtMs)} (pilih untuk perpanjang/ubah durasi)
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Step 3: Duration & Grant Submission */}
          <div
            className={
              asModal
                ? 'pt-5 space-y-4'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4'
            }
          >
            <div className="space-y-0.5">
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Clock className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                3. Tentukan Durasi Batas Waktu Edit / Input Nilai
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Setelah durasi berakhir, asesmen terkait akan otomatis terkunci kembali sesuai kebijakan penilaian.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
              {DURATION_PRESETS.map((preset) => {
                const selected = durationPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setDurationPresetId(preset.id);
                      setFeedback(null);
                    }}
                    className={`min-h-[40px] px-3 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                      selected
                        ? 'bg-teal-700 border-teal-700 text-white'
                        : 'bg-white dark:bg-slate-950/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            {durationPresetId === 'custom' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50/80 dark:bg-slate-950/60">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                    Jumlah Durasi
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={43200}
                    step={1}
                    value={customAmount}
                    onChange={(e) => {
                      setCustomAmount(e.target.value);
                      setFeedback(null);
                    }}
                    placeholder="Contoh: 2"
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                    Satuan Waktu
                  </label>
                  <SeamlessSelect
                    ariaLabel="Satuan durasi kustom"
                    variant="subtle"
                    value={customUnit}
                    onChange={(val) => setCustomUnit(val as CustomDurationUnit)}
                    options={[
                      { value: 'minutes', label: 'Menit (Min. 15 menit)' },
                      { value: 'hours', label: 'Jam' },
                      { value: 'days', label: 'Hari (Maks. 30 hari)' },
                    ]}
                  />
                </div>
                {resolvedDuration.error && (
                  <p className="sm:col-span-2 text-xs font-medium text-rose-600 dark:text-rose-400">
                    {resolvedDuration.error}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-1">
              <label
                htmlFor="grading-unlock-note"
                className="text-xs font-semibold text-slate-700 dark:text-slate-300 block"
              >
                Catatan / Alasan Pembukaan Akses (Opsional)
              </label>
              <input
                id="grading-unlock-note"
                type="text"
                maxLength={240}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Contoh: Koreksi nilai ulangan harian atau input susulan atas izin kurikulum"
                className="w-full min-h-[40px] px-3.5 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            {!asModal && (
              <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 flex flex-row items-center justify-between gap-2.5">
                <div className="text-xs text-slate-600 dark:text-slate-400 min-w-0 flex-1">
                  <p
                    className="truncate"
                    title={
                      `${selectedAssessmentItems.length} asesmen · ${selectedTeacherCount} guru` +
                      (resolvedDuration.valid ? ` · Durasi ${resolvedDuration.label}` : '') +
                      (previewExpiryMs ? ` · s.d. ${formatOverrideExpiryId(previewExpiryMs)}` : '')
                    }
                  >
                    <strong className="text-slate-900 dark:text-slate-100">
                      {selectedAssessmentItems.length} asesmen
                    </strong>
                    <span className="hidden sm:inline">
                      {' '}
                      ·{' '}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {selectedTeacherCount} guru
                      </strong>
                    </span>
                    {resolvedDuration.valid ? (
                      <>
                        {' '}
                        ·{' '}
                        <strong className="text-teal-700 dark:text-teal-400">
                          {resolvedDuration.label}
                        </strong>
                      </>
                    ) : null}
                    {previewExpiryMs && (
                      <span className="hidden md:inline text-[11px] text-slate-500 dark:text-slate-400">
                        {' '}
                        · s.d.{' '}
                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                          {formatOverrideExpiryId(previewExpiryMs)}
                        </span>
                      </span>
                    )}
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={!canSubmit}
                  className="min-h-[38px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-5 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:border-slate-200 dark:disabled:border-slate-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {saving ? (
                    <>
                      <ButtonSpinner />
                      <span>Membuka...</span>
                    </>
                  ) : (
                    <>
                      <Unlock className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                      <span className="sm:hidden">Buka Akses</span>
                      <span className="hidden sm:inline">Berikan Akses Edit Sementara</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </form>
      )}

      {/* TAB 2: ACTIVE UNLOCK GRANTS */}
      {activeTab === 'active' && !loadError && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Izin Buka Kunci Nilai yang Sedang Berlangsung ({activeOverrides.length})
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Guru terkait dapat menginput/mengedit nilai asesmen di bawah ini hingga waktu berakhir atau akses dicabut.
                </p>
              </div>
            </div>

            {isInitialLoading ? (
              showSkeleton ? (
                <ActiveLockGrantsSkeleton rows={3} />
              ) : (
                <div className="min-h-[180px]" aria-hidden="true" />
              )
            ) : activeOverrides.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <Clock className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  Belum ada izin buka kunci nilai yang aktif saat ini.
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Gunakan tab &ldquo;Beri Izin Buka Kunci&rdquo; untuk memberikan batas waktu edit sementara kepada guru terdaftar.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {activeOverrides.map((ov) => (
                  <div
                    key={ov.id}
                    className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {ov.teacherName}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          ({ov.teacherEmail})
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-800/70 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          <Clock className="w-3 h-3" />
                          {formatRemainingDurationId(ov.expiresAtMs, nowMs)}
                        </span>
                      </div>

                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {ov.activityTitle}{' '}
                        <span className="font-normal text-slate-500 dark:text-slate-400">
                          · {ov.className} · {ov.subjectName} · Tanggal {formatShortDateId(ov.activityDate)}
                        </span>
                      </p>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>
                          Berakhir:{' '}
                          <strong className="font-mono text-slate-700 dark:text-slate-300">
                            {formatOverrideExpiryId(ov.expiresAtMs)}
                          </strong>
                        </span>
                        <span>·</span>
                        <span>Durasi: {ov.durationLabel}</span>
                        <span>·</span>
                        <span>Diberikan oleh: {ov.grantedByName}</span>
                      </div>

                      {ov.note && (
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950/60 rounded-lg px-2.5 py-1.5">
                          Catatan: {ov.note}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={revokingId === ov.id}
                      onClick={() => handleRevoke(ov)}
                      className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-800/80 bg-rose-50/70 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 disabled:opacity-60 text-rose-700 dark:text-rose-300 text-xs font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {revokingId === ov.id ? (
                        <ButtonSpinner />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      Cabut Akses
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {expiredOverrides.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800">
                <h5 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Riwayat Izin yang Telah Berakhir ({expiredOverrides.length})
                </h5>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[260px] overflow-y-auto academic-scroll">
                {expiredOverrides.slice(0, 20).map((ov) => (
                  <div
                    key={ov.id}
                    className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-700 dark:text-slate-300 truncate">
                        {ov.teacherName} — {ov.activityTitle}
                      </p>
                      <p className="text-[11px] truncate">
                        {ov.className} · {ov.subjectName} · Berakhir {formatOverrideExpiryId(ov.expiresAtMs)} ({ov.durationLabel})
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={revokingId === ov.id}
                      onClick={() => handleRevoke(ov)}
                      className="min-h-[32px] inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
                      title="Hapus riwayat izin berakhir"
                    >
                      <Trash2 className="w-3 h-3" />
                      Hapus
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );

  if (asModal) {
    return (
      <div className="flex flex-col min-h-0 flex-1 overflow-hidden">
        {/* Sticky Modal Header (Compact 2-line: Title + Subtitle) */}
        <div className="shrink-0 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                Buka Kunci Nilai Guru
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {activeOverrides.length} izin aktif · Akses edit sementara asesmen terkunci
              </p>
            </div>
          </div>

          {onBackToTable && (
            <button
              type="button"
              onClick={onBackToTable}
              disabled={saving}
              aria-label="Tutup Buka Kunci Nilai Asesmen Guru"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Scrollable Modal Body */}
        <div
          data-popup-scroll="true"
          className="p-4 sm:p-5 overflow-y-auto overscroll-contain space-y-4 flex-1 min-h-0 bg-white dark:bg-slate-900"
        >
          {/* Compact Top Controls inside Scrollable Area */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <AdaptiveTabGroup
              layoutGroupId={`grading-lock-override-tabs-${tabGroupId}`}
              ariaLabel="Tab buka kunci nilai asesmen guru"
              variant="surface"
              size="sm"
              value={activeTab}
              onChange={setActiveTab}
              items={[
                {
                  id: 'grant',
                  label: 'Beri Izin Buka Kunci',
                  icon: KeyRound,
                  tone: 'amber',
                },
                {
                  id: 'active',
                  label: `Izin Aktif (${activeOverrides.length})`,
                  icon: Clock,
                  tone: 'emerald',
                },
              ]}
            />

            <div className="flex items-center justify-between sm:justify-end gap-1.5 shrink-0">
              {isRefreshing && <InlineLoadingIndicator label="Menyegarkan..." />}
              <div className="flex items-center gap-1.5 ml-auto">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void loadData(true)}
                  title="Segarkan daftar asesmen terkunci"
                  aria-label="Segarkan daftar asesmen terkunci"
                  className="h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  <span>Segarkan</span>
                </button>
                {onOpenPolicyPanel && (
                  <button
                    type="button"
                    onClick={onOpenPolicyPanel}
                    className="h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>Kebijakan Nilai</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {mainBodyContent}
        </div>

        {/* Sticky Modal Footer (Strictly 1 Row on Desktop, Tablet & Mobile) */}
        <div className="px-3.5 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-row items-center justify-between gap-2 sm:gap-3 shrink-0 bg-white dark:bg-slate-900">
          <div className="text-xs text-slate-600 dark:text-slate-400 min-w-0 flex-1">
            {activeTab === 'grant' ? (
              <p
                className="truncate"
                title={
                  `${selectedAssessmentItems.length} asesmen · ${selectedTeacherCount} guru` +
                  (resolvedDuration.valid ? ` · Durasi ${resolvedDuration.label}` : '') +
                  (previewExpiryMs ? ` · Batas akhir ${formatOverrideExpiryId(previewExpiryMs)}` : '')
                }
              >
                <strong className="text-slate-900 dark:text-slate-100">
                  {selectedAssessmentItems.length} asesmen
                </strong>
                <span className="hidden sm:inline">
                  {' '}
                  ·{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {selectedTeacherCount} guru
                  </strong>
                </span>
                {resolvedDuration.valid ? (
                  <>
                    {' '}
                    ·{' '}
                    <strong className="text-teal-700 dark:text-teal-400">
                      {resolvedDuration.label}
                    </strong>
                  </>
                ) : null}
                {previewExpiryMs && (
                  <span className="hidden md:inline text-[11px] text-slate-500 dark:text-slate-400">
                    {' '}
                    · s.d.{' '}
                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                      {formatOverrideExpiryId(previewExpiryMs)}
                    </span>
                  </span>
                )}
              </p>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                <strong className="text-slate-800 dark:text-slate-200">
                  {activeOverrides.length}
                </strong>{' '}
                izin aktif
                <span className="hidden sm:inline"> saat ini</span>
              </p>
            )}
          </div>

          <div className="flex items-center justify-end gap-1.5 sm:gap-2 shrink-0">
            {onBackToTable && (
              <button
                type="button"
                onClick={onBackToTable}
                disabled={saving}
                className="min-h-[38px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Tutup
              </button>
            )}
            {activeTab === 'grant' && !loadError && (
              <button
                type="submit"
                form={grantFormId}
                disabled={!canSubmit}
                className="min-h-[38px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 sm:px-5 py-1.5 sm:py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:border-slate-200 dark:disabled:border-slate-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {saving ? (
                  <>
                    <ButtonSpinner />
                    <span className="sm:hidden">Membuka...</span>
                    <span className="hidden sm:inline">Membuka Akses...</span>
                  </>
                ) : (
                  <>
                    <Unlock className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                    <span className="sm:hidden">Buka Akses</span>
                    <span className="hidden sm:inline">Berikan Akses Edit</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0" />
              Buka Kunci Nilai Asesmen Guru
            </h3>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800">
              <Unlock className="w-3 h-3" />
              {activeOverrides.length} Izin Aktif
            </span>
            {isRefreshing && <InlineLoadingIndicator label="Menyegarkan..." />}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Centang guru terdaftar yang memiliki asesmen terkunci, pilih asesmen yang boleh diinput atau diedit, lalu tentukan batas waktu akses sementaranya.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadData(true)}
            className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Segarkan Data
          </button>
          {onOpenPolicyPanel && (
            <button
              type="button"
              onClick={onOpenPolicyPanel}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Kebijakan Nilai
            </button>
          )}
          {onBackToTable && (
            <button
              type="button"
              onClick={onBackToTable}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Kembali ke Tabel Nilai
            </button>
          )}
        </div>
      </div>

      {/* Mode Switch Tabs */}
      <div className="flex items-center justify-between gap-3">
        <AdaptiveTabGroup
          layoutGroupId={`grading-lock-override-tabs-${tabGroupId}`}
          ariaLabel="Tab buka kunci nilai asesmen guru"
          variant="surface"
          size="md"
          value={activeTab}
          onChange={setActiveTab}
          items={[
            {
              id: 'grant',
              label: 'Beri Izin Buka Kunci',
              icon: KeyRound,
              tone: 'amber',
            },
            {
              id: 'active',
              label: `Daftar Izin Aktif (${activeOverrides.length})`,
              icon: Clock,
              tone: 'emerald',
            },
          ]}
        />
      </div>

      {mainBodyContent}
    </div>
  );
};
