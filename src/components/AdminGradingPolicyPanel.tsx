import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  KeyRound,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Unlock,
  X,
} from 'lucide-react';
import { GradingPolicySettings, getTodayIsoDate } from '../types/academic';
import { saveGradingPolicySettings } from '../services/academicService';
import { ButtonSpinner } from './SkeletonPrimitives';
import {
  DEFAULT_GRADING_POLICY,
  MAX_CONFIGURABLE_LATE_DAYS,
  MIN_LATE_SUBMISSION_DAYS,
  buildDefaultLateDayScore,
  normalizeGradingPolicy,
  validateGradingPolicyInput,
} from '../utils/gradingPolicy';
import { addCalendarDays, formatLongDateWithDayId } from '../utils/remedialSchedule';

interface Props {
  policy: GradingPolicySettings;
  onPolicySaved: (next: GradingPolicySettings) => void;
  onOpenUnlockPanel?: () => void;
  onBackToTable: () => void;
  asModal?: boolean;
}

function parseDraftNumber(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed === '') return Number.NaN;
  return Number(trimmed);
}

function formatPolicySaveError(err: unknown): string {
  const rawMsg = err instanceof Error ? err.message : String(err || '');
  try {
    const parsed = JSON.parse(rawMsg) as { error?: string };
    if (parsed && typeof parsed.error === 'string') {
      const inner = parsed.error.toLowerCase();
      if (inner.includes('permission') || inner.includes('insufficient')) {
        return 'Gagal menyimpan kebijakan penilaian: akun Anda tidak memiliki izin Admin SIAKAD di server.';
      }
      if (inner.includes('offline') || inner.includes('unavailable')) {
        return 'Gagal menyimpan kebijakan penilaian karena koneksi ke server sedang terputus. Periksa internet Anda lalu coba lagi.';
      }
      return `Gagal menyimpan kebijakan penilaian: ${parsed.error}`;
    }
  } catch {
    // Plain error message
  }
  return rawMsg || 'Gagal menyimpan kebijakan penilaian. Pastikan akun Anda memiliki hak akses Admin SIAKAD.';
}

export const AdminGradingPolicyPanel: React.FC<Props> = ({
  policy,
  onPolicySaved,
  onOpenUnlockPanel,
  onBackToTable,
  asModal = false,
}) => {
  const normalizedPolicy = useMemo(() => normalizeGradingPolicy(policy), [policy]);

  const [lockEnabled, setLockEnabled] = useState<boolean>(normalizedPolicy.lockEnabled);
  const [maxLateDaysInput, setMaxLateDaysInput] = useState<string>(
    String(normalizedPolicy.maxLateDays),
  );
  const [lateDayScoresDraft, setLateDayScoresDraft] = useState<string[]>(
    normalizedPolicy.lateDayMaxScores.map((s) => String(s)),
  );
  const [susulanMin, setSusulanMin] = useState<string>(String(normalizedPolicy.susulanMinScore));
  const [susulanMax, setSusulanMax] = useState<string>(String(normalizedPolicy.susulanMaxScore));
  const [remedialMax, setRemedialMax] = useState<string>(String(normalizedPolicy.remedialMaxScore));

  // Preserve previously typed per-day values so shrinking then re-expanding days restores them smoothly
  const preservedScoresRef = useRef<string[]>(
    normalizedPolicy.lateDayMaxScores.map((s) => String(s)),
  );

  const [saving, setSaving] = useState(false);
  const [savingToggle, setSavingToggle] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  useEffect(() => {
    const nextScores = normalizedPolicy.lateDayMaxScores.map((s) => String(s));
    setLockEnabled(normalizedPolicy.lockEnabled);
    setMaxLateDaysInput(String(normalizedPolicy.maxLateDays));
    setLateDayScoresDraft(nextScores);
    preservedScoresRef.current = [...nextScores];
    setSusulanMin(String(normalizedPolicy.susulanMinScore));
    setSusulanMax(String(normalizedPolicy.susulanMaxScore));
    setRemedialMax(String(normalizedPolicy.remedialMaxScore));
  }, [normalizedPolicy]);

  const applyMaxLateDaysCount = (nextDaysRaw: number) => {
    const clampedDays = Math.min(
      MAX_CONFIGURABLE_LATE_DAYS,
      Math.max(MIN_LATE_SUBMISSION_DAYS, Math.round(nextDaysRaw)),
    );
    setMaxLateDaysInput(String(clampedDays));
    setLateDayScoresDraft((prev) => {
      const updatedCache = [...preservedScoresRef.current];
      prev.forEach((val, idx) => {
        updatedCache[idx] = val;
      });
      const nextArr: string[] = [];
      for (let i = 0; i < clampedDays; i++) {
        if (i < prev.length) {
          nextArr.push(prev[i]);
        } else if (updatedCache[i] !== undefined && updatedCache[i] !== '') {
          nextArr.push(updatedCache[i]);
        } else {
          const prevNumeric =
            i > 0 ? parseDraftNumber(nextArr[i - 1]) : undefined;
          const suggested = buildDefaultLateDayScore(
            i,
            Number.isFinite(prevNumeric) ? prevNumeric : undefined,
          );
          const suggestedStr = String(suggested);
          updatedCache[i] = suggestedStr;
          nextArr.push(suggestedStr);
        }
      }
      preservedScoresRef.current = updatedCache;
      return nextArr;
    });
    setFeedback(null);
  };

  const handleMaxLateDaysInputChange = (rawVal: string) => {
    setMaxLateDaysInput(rawVal);
    setFeedback(null);
    const trimmed = rawVal.trim();
    if (trimmed === '') return;
    const parsed = Number(trimmed);
    if (
      Number.isInteger(parsed) &&
      parsed >= MIN_LATE_SUBMISSION_DAYS &&
      parsed <= MAX_CONFIGURABLE_LATE_DAYS
    ) {
      setLateDayScoresDraft((prev) => {
        const updatedCache = [...preservedScoresRef.current];
        prev.forEach((val, idx) => {
          updatedCache[idx] = val;
        });
        const nextArr: string[] = [];
        for (let i = 0; i < parsed; i++) {
          if (i < prev.length) {
            nextArr.push(prev[i]);
          } else if (updatedCache[i] !== undefined && updatedCache[i] !== '') {
            nextArr.push(updatedCache[i]);
          } else {
            const prevNumeric =
              i > 0 ? parseDraftNumber(nextArr[i - 1]) : undefined;
            const suggested = buildDefaultLateDayScore(
              i,
              Number.isFinite(prevNumeric) ? prevNumeric : undefined,
            );
            const suggestedStr = String(suggested);
            updatedCache[i] = suggestedStr;
            nextArr.push(suggestedStr);
          }
        }
        preservedScoresRef.current = updatedCache;
        return nextArr;
      });
    }
  };

  const handleLateDayScoreChange = (idx: number, val: string) => {
    setLateDayScoresDraft((prev) => {
      const next = [...prev];
      next[idx] = val;
      preservedScoresRef.current[idx] = val;
      return next;
    });
    setFeedback(null);
  };

  const activeDayCount = useMemo(() => {
    const parsed = parseDraftNumber(maxLateDaysInput);
    if (
      Number.isInteger(parsed) &&
      parsed >= MIN_LATE_SUBMISSION_DAYS &&
      parsed <= MAX_CONFIGURABLE_LATE_DAYS
    ) {
      return parsed;
    }
    return lateDayScoresDraft.length || normalizedPolicy.maxLateDays;
  }, [maxLateDaysInput, lateDayScoresDraft.length, normalizedPolicy.maxLateDays]);

  const parsedDraft = useMemo(() => {
    const parsedDays = parseDraftNumber(maxLateDaysInput);
    return {
      lockEnabled,
      maxLateDays: parsedDays,
      lateDayMaxScores: lateDayScoresDraft.map((item) => parseDraftNumber(item)),
      susulanMinScore: parseDraftNumber(susulanMin),
      susulanMaxScore: parseDraftNumber(susulanMax),
      remedialMaxScore: parseDraftNumber(remedialMax),
    };
  }, [
    lockEnabled,
    maxLateDaysInput,
    lateDayScoresDraft,
    susulanMin,
    susulanMax,
    remedialMax,
  ]);

  const validationError = useMemo(
    () => validateGradingPolicyInput(parsedDraft),
    [parsedDraft],
  );

  const nonDescendingHint = useMemo(() => {
    if (validationError) return null;
    for (let i = 0; i < parsedDraft.lateDayMaxScores.length - 1; i++) {
      if (parsedDraft.lateDayMaxScores[i] < parsedDraft.lateDayMaxScores[i + 1]) {
        return `Catatan: Umumnya batas nilai keterlambatan semakin menurun dari H+1 ke H+${parsedDraft.maxLateDays}. Anda tetap dapat menyimpan konfigurasi ini jika memang dibutuhkan.`;
      }
    }
    return null;
  }, [parsedDraft, validationError]);

  const isDirty = useMemo(() => {
    if (lockEnabled !== normalizedPolicy.lockEnabled) return true;
    if (parsedDraft.maxLateDays !== normalizedPolicy.maxLateDays) return true;
    if (parsedDraft.lateDayMaxScores.length !== normalizedPolicy.lateDayMaxScores.length) {
      return true;
    }
    for (let i = 0; i < parsedDraft.lateDayMaxScores.length; i++) {
      if (parsedDraft.lateDayMaxScores[i] !== normalizedPolicy.lateDayMaxScores[i]) {
        return true;
      }
    }
    return (
      parsedDraft.susulanMinScore !== normalizedPolicy.susulanMinScore ||
      parsedDraft.susulanMaxScore !== normalizedPolicy.susulanMaxScore ||
      parsedDraft.remedialMaxScore !== normalizedPolicy.remedialMaxScore
    );
  }, [lockEnabled, parsedDraft, normalizedPolicy]);

  const todayIso = getTodayIsoDate();

  const simulationRows = useMemo(() => {
    const effectiveDays = activeDayCount;
    const rows: {
      label: string;
      sampleDate: string;
      status: string;
      maxScore: string;
      tone: 'emerald' | 'sky' | 'amber' | 'orange' | 'rose' | 'slate';
    }[] = [
      {
        label: 'Hari H (Tepat Waktu)',
        sampleDate: todayIso,
        status: 'Dapat Diedit',
        maxScore: '100',
        tone: 'emerald',
      },
    ];

    for (let day = 1; day <= effectiveDays; day++) {
      const draftScore = parsedDraft.lateDayMaxScores[day - 1];
      const fallbackScore =
        normalizedPolicy.lateDayMaxScores[day - 1] ??
        normalizedPolicy.lateDayMaxScores[normalizedPolicy.lateDayMaxScores.length - 1] ??
        80;
      const resolvedScore = Number.isFinite(draftScore) ? draftScore : fallbackScore;
      const ratio = effectiveDays <= 1 ? 1 : (day - 1) / (effectiveDays - 1);
      const tone = !lockEnabled
        ? 'slate'
        : ratio < 0.4
          ? 'sky'
          : ratio < 0.8
            ? 'amber'
            : 'orange';

      rows.push({
        label: `Terlambat ${day} Hari (H+${day})`,
        sampleDate: addCalendarDays(todayIso, -day),
        status: lockEnabled ? `Batas Keterlambatan H+${day}` : 'Kunci Nonaktif',
        maxScore: lockEnabled ? String(resolvedScore) : '100',
        tone,
      });
    }

    rows.push({
      label: `Lewat ${effectiveDays} Hari (≥ H+${effectiveDays + 1})`,
      sampleDate: addCalendarDays(todayIso, -(effectiveDays + 1)),
      status: lockEnabled
        ? 'Dibatasi Kebijakan Server SIAKAD'
        : 'Kunci Nonaktif — Guru Dapat Mengedit',
      maxScore: lockEnabled ? 'Terkunci' : '100',
      tone: lockEnabled ? 'rose' : 'emerald',
    });

    return rows;
  }, [activeDayCount, lockEnabled, parsedDraft.lateDayMaxScores, normalizedPolicy, todayIso]);

  const handleResetDefaults = () => {
    const defaultScores = DEFAULT_GRADING_POLICY.lateDayMaxScores.map((s) => String(s));
    setLockEnabled(DEFAULT_GRADING_POLICY.lockEnabled);
    setMaxLateDaysInput(String(DEFAULT_GRADING_POLICY.maxLateDays));
    setLateDayScoresDraft(defaultScores);
    preservedScoresRef.current = [...defaultScores];
    setSusulanMin(String(DEFAULT_GRADING_POLICY.susulanMinScore));
    setSusulanMax(String(DEFAULT_GRADING_POLICY.susulanMaxScore));
    setRemedialMax(String(DEFAULT_GRADING_POLICY.remedialMaxScore));
    setFeedback(null);
  };

  const handleToggleLockImmediate = async () => {
    if (saving || savingToggle) return;
    const prevLock = lockEnabled;
    const nextLock = !prevLock;
    setLockEnabled(nextLock);
    setFeedback(null);
    setSavingToggle(true);

    const useDraftNumbers = !validationError;
    const payload = {
      lockEnabled: nextLock,
      maxLateDays: useDraftNumbers
        ? parsedDraft.maxLateDays
        : normalizedPolicy.maxLateDays,
      lateDayMaxScores: useDraftNumbers
        ? parsedDraft.lateDayMaxScores
        : normalizedPolicy.lateDayMaxScores,
      susulanMinScore: useDraftNumbers
        ? parsedDraft.susulanMinScore
        : normalizedPolicy.susulanMinScore,
      susulanMaxScore: useDraftNumbers
        ? parsedDraft.susulanMaxScore
        : normalizedPolicy.susulanMaxScore,
      remedialMaxScore: useDraftNumbers
        ? parsedDraft.remedialMaxScore
        : normalizedPolicy.remedialMaxScore,
    };

    try {
      const saved = await saveGradingPolicySettings(payload);
      onPolicySaved(saved);
      setFeedback({
        type: 'success',
        text: saved.lockEnabled
          ? 'Kunci asesmen berhasil diaktifkan dan langsung berlaku pada server sistem SIAKAD.'
          : 'Kunci asesmen berhasil dinonaktifkan. Pengeditan nilai untuk seluruh asesmen kini terbuka kembali.',
      });
    } catch (err) {
      setLockEnabled(prevLock);
      setFeedback({
        type: 'error',
        text: formatPolicySaveError(err),
      });
    } finally {
      setSavingToggle(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (validationError) {
      setFeedback({ type: 'error', text: validationError });
      return;
    }

    setSaving(true);
    try {
      const saved = await saveGradingPolicySettings(parsedDraft);
      onPolicySaved(saved);
      setFeedback({
        type: 'success',
        text: saved.lockEnabled
          ? `Kebijakan penilaian berhasil disimpan (batas keterlambatan ${saved.maxLateDays} hari aktif untuk asesmen Formatif & Sumatif).`
          : 'Kebijakan penilaian berhasil disimpan. Fitur kunci asesmen sedang dinonaktifkan sehingga guru dapat kembali mengedit seluruh asesmen.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: formatPolicySaveError(err),
      });
    } finally {
      setSaving(false);
    }
  };

  const sectionsContent = (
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
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Section 1: Master Lock Toggle */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              {lockEnabled ? (
                <Lock className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              ) : (
                <Unlock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              )}
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Status Kunci Batas Waktu &amp; Pembatasan Keterlambatan Asesmen
              </h4>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {lockEnabled
                ? `Saat AKTIF, batas nilai keterlambatan (H+1 hingga H+${activeDayCount}) dan penguncian lewat ${activeDayCount} hari berlaku pada server sistem SIAKAD untuk asesmen Formatif maupun Sumatif.`
                : `Saat NONAKTIF, seluruh pembatasan keterlambatan dan kunci pengeditan lewat ${activeDayCount} hari dibuka sementara agar guru dapat kembali mengedit nilai tiap asesmen.`}
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span
              className={`text-xs font-bold ${
                savingToggle
                  ? 'text-slate-500 dark:text-slate-400'
                  : lockEnabled
                    ? 'text-teal-700 dark:text-teal-400'
                    : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {savingToggle ? 'Menyimpan...' : lockEnabled ? 'Aktif' : 'Nonaktif'}
            </span>
            <button
              type="button"
              role="switch"
              disabled={saving || savingToggle}
              aria-checked={lockEnabled}
              aria-label="Aktifkan atau nonaktifkan fitur kunci asesmen"
              onClick={() => void handleToggleLockImmediate()}
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-wait ${
                lockEnabled ? 'bg-teal-700' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  lockEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>
      </div>

      {/* Section 2: Dynamic Late Submission Max Days & Per-Day Max Scores */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-200/80 dark:border-slate-800">
          <div className="space-y-1 min-w-0">
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Clock className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              Batas Hari &amp; Nilai Maksimal Keterlambatan (Formatif &amp; Sumatif)
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tentukan jumlah hari maksimal keterlambatan ({MIN_LATE_SUBMISSION_DAYS}–{MAX_CONFIGURABLE_LATE_DAYS} hari) beserta nilai maksimal tiap harinya. Lewat {activeDayCount} hari, pengeditan terkunci otomatis saat kunci aktif.
            </p>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2">
            <label
              htmlFor="policy-max-late-days"
              className="text-xs font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap"
            >
              Maks. Hari:
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => applyMaxLateDaysCount(activeDayCount - 1)}
                disabled={activeDayCount <= MIN_LATE_SUBMISSION_DAYS || saving || savingToggle}
                aria-label="Kurangi jumlah hari maksimal keterlambatan"
                className="w-8 h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <input
                id="policy-max-late-days"
                type="number"
                min={MIN_LATE_SUBMISSION_DAYS}
                max={MAX_CONFIGURABLE_LATE_DAYS}
                step={1}
                value={maxLateDaysInput}
                onChange={(e) => handleMaxLateDaysInputChange(e.target.value)}
                className="w-16 h-8 px-2 text-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <button
                type="button"
                onClick={() => applyMaxLateDaysCount(activeDayCount + 1)}
                disabled={activeDayCount >= MAX_CONFIGURABLE_LATE_DAYS || saving || savingToggle}
                aria-label="Tambah jumlah hari maksimal keterlambatan"
                className="w-8 h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 pl-0.5">
                hari
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {lateDayScoresDraft.map((scoreVal, idx) => {
            const dayNum = idx + 1;
            const isLastDay = dayNum === lateDayScoresDraft.length;
            const ratio =
              lateDayScoresDraft.length <= 1
                ? 1
                : idx / (lateDayScoresDraft.length - 1);
            const badgeColorClass = isLastDay
              ? 'text-orange-700 dark:text-orange-400'
              : ratio < 0.4
                ? 'text-sky-700 dark:text-sky-400'
                : 'text-amber-700 dark:text-amber-400';

            return (
              <div
                key={`late-day-${dayNum}`}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={`policy-late-day-${dayNum}`}
                    className="text-xs font-bold text-slate-800 dark:text-slate-200"
                  >
                    Terlambat {dayNum} Hari (H+{dayNum})
                  </label>
                  <span className={`text-[10.5px] font-mono font-semibold ${badgeColorClass}`}>
                    {isLastDay ? `Hari ke-${dayNum} (Batas Akhir)` : `Hari ke-${dayNum}`}
                  </span>
                </div>
                <input
                  id={`policy-late-day-${dayNum}`}
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={scoreVal}
                  onChange={(e) => handleLateDayScoreChange(idx, e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isLastDay
                    ? `Hari terakhir guru dapat mengedit sebelum terkunci (> ${lateDayScoresDraft.length} hari).`
                    : `Nilai maksimal saat diinput/diedit ${dayNum} hari setelah tanggal asesmen.`}
                </p>
              </div>
            );
          })}
        </div>

        {nonDescendingHint && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{nonDescendingHint}</span>
          </div>
        )}
      </div>

      {/* Section 3: Susulan Range & Remedial Max Score */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="space-y-1">
          <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            Rentang Nilai Asesmen Susulan &amp; Nilai Maksimal Remedial UTS/UAS
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Pengaturan ini langsung diterapkan pada tab Susulan &amp; Remedial di seluruh kelas dan mata pelajaran.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-3.5 space-y-2">
            <label
              htmlFor="policy-susulan-min"
              className="text-xs font-bold text-slate-800 dark:text-slate-200 block"
            >
              Nilai Minimal Asesmen Susulan
            </label>
            <input
              id="policy-susulan-min"
              type="number"
              min={0}
              max={100}
              step="0.5"
              value={susulanMin}
              onChange={(e) => {
                setSusulanMin(e.target.value);
                setFeedback(null);
              }}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Batas bawah input nilai susulan harian (Sakit/Izin).
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-3.5 space-y-2">
            <label
              htmlFor="policy-susulan-max"
              className="text-xs font-bold text-slate-800 dark:text-slate-200 block"
            >
              Nilai Maksimal Asesmen Susulan
            </label>
            <input
              id="policy-susulan-max"
              type="number"
              min={0}
              max={100}
              step="0.5"
              value={susulanMax}
              onChange={(e) => {
                setSusulanMax(e.target.value);
                setFeedback(null);
              }}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Batas atas input nilai susulan (harus ≥ nilai minimal).
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-3.5 space-y-2">
            <label
              htmlFor="policy-remedial-max"
              className="text-xs font-bold text-slate-800 dark:text-slate-200 block"
            >
              Nilai Maksimal Remedial UTS &amp; UAS
            </label>
            <input
              id="policy-remedial-max"
              type="number"
              min={0}
              max={100}
              step="0.5"
              value={remedialMax}
              onChange={(e) => {
                setRemedialMax(e.target.value);
                setFeedback(null);
              }}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Nilai otomatis yang diberikan saat guru mencentang siswa sudah remedial UTS/UAS.
            </p>
          </div>
        </div>
      </div>

      {/* Section 4: Live Simulation Preview */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Simulasi Penerapan Aturan Hari Ini ({formatLongDateWithDayId(todayIso)})
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Pratinjau langsung kebijakan server sistem SIAKAD pada asesmen Formatif &amp; Sumatif.
            </p>
          </div>
          <span className="text-[11px] font-mono font-semibold text-teal-700 dark:text-teal-400">
            Susulan: {Number.isFinite(parsedDraft.susulanMinScore) ? parsedDraft.susulanMinScore : '-'}–
            {Number.isFinite(parsedDraft.susulanMaxScore) ? parsedDraft.susulanMaxScore : '-'} · Remedial:{' '}
            {Number.isFinite(parsedDraft.remedialMaxScore) ? parsedDraft.remedialMaxScore : '-'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                <th className="py-2.5 px-4">Keterlambatan</th>
                <th className="py-2.5 px-4">Contoh Tanggal Asesmen</th>
                <th className="py-2.5 px-4">Status Pengeditan Guru</th>
                <th className="py-2.5 px-4 text-right">Batas Nilai Maksimal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {simulationRows.map((row) => (
                <tr key={row.label} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <td className="py-2.5 px-4 font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    {row.label}
                  </td>
                  <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {formatLongDateWithDayId(row.sampleDate, true)}
                  </td>
                  <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300">
                    {row.status}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                    <span
                      className={
                        row.tone === 'rose'
                          ? 'text-rose-700 dark:text-rose-400'
                          : row.tone === 'emerald'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : row.tone === 'sky'
                              ? 'text-sky-700 dark:text-sky-400'
                              : row.tone === 'amber'
                                ? 'text-amber-700 dark:text-amber-400'
                                : row.tone === 'orange'
                                  ? 'text-orange-700 dark:text-orange-400'
                                  : 'text-slate-600 dark:text-slate-400'
                      }
                    >
                      {row.maxScore}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inline Validation Error */}
      {validationError && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{validationError}</span>
        </div>
      )}
    </>
  );

  if (asModal) {
    return (
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex flex-col min-h-0 flex-1 overflow-hidden"
      >
        {/* Sticky Modal Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0 bg-white dark:bg-slate-900">
          <div className="flex items-start gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800/70 text-indigo-700 dark:text-indigo-400 flex items-center justify-center shrink-0 mt-0.5">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[15px] sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-snug">
                  Dasbor Kebijakan Penilaian
                </h3>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                    lockEnabled
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                      : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
                  }`}
                >
                  {lockEnabled ? (
                    <>
                      <Lock className="w-3 h-3" />
                      Kunci Aktif · Maks {activeDayCount} Hari
                    </>
                  ) : (
                    <>
                      <Unlock className="w-3 h-3" />
                      Kunci Nonaktif
                    </>
                  )}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Atur batas hari keterlambatan (H+1–H+{activeDayCount}), nilai susulan, serta nilai maksimal remedial UTS &amp; UAS.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenUnlockPanel && (
              <button
                type="button"
                onClick={onOpenUnlockPanel}
                className="min-h-[38px] hidden sm:inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <KeyRound className="w-3.5 h-3.5" />
                Buka Kunci Nilai
              </button>
            )}
            <button
              type="button"
              onClick={onBackToTable}
              disabled={saving || savingToggle}
              aria-label="Tutup Dasbor Kebijakan Penilaian"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Modal Body */}
        <div
          data-popup-scroll="true"
          className="p-4 sm:p-5 overflow-y-auto overscroll-contain space-y-4 flex-1 min-h-0 bg-slate-50/50 dark:bg-slate-950/30"
        >
          {onOpenUnlockPanel && (
            <button
              type="button"
              onClick={onOpenUnlockPanel}
              className="w-full sm:hidden min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 text-xs font-semibold transition-colors cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              Buka Kunci Nilai Asesmen Guru
            </button>
          )}
          {sectionsContent}
        </div>

        {/* Sticky Modal Footer (Uniform Height & Bordered) */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-white dark:bg-slate-900">
          <button
            type="button"
            onClick={handleResetDefaults}
            disabled={saving || savingToggle}
            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>Reset Bawaan</span>
          </button>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onBackToTable}
              disabled={saving || savingToggle}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              Tutup
            </button>
            <button
              type="submit"
              disabled={saving || savingToggle || Boolean(validationError) || !isDirty}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 sm:px-5 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:border-slate-200 dark:disabled:border-slate-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              {saving ? (
                <>
                  <ButtonSpinner />
                  <span>Menyimpan...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4 shrink-0" />
                  <span>Simpan Kebijakan</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0" />
              Dasbor Kebijakan Penilaian (Khusus Admin SIAKAD)
            </h3>
            <span
              className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                lockEnabled
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                  : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
              }`}
            >
              {lockEnabled ? (
                <>
                  <Lock className="w-3 h-3" />
                  Kunci Asesmen Aktif · Maks {activeDayCount} Hari
                </>
              ) : (
                <>
                  <Unlock className="w-3 h-3" />
                  Kunci Asesmen Nonaktif
                </>
              )}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Atur jumlah hari maksimal keterlambatan, batas nilai maksimal tiap hari keterlambatan (H+1 hingga H+{activeDayCount}), rentang nilai asesmen susulan, serta nilai maksimal remedial UTS &amp; UAS dalam satu panel terpusat.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenUnlockPanel && (
            <button
              type="button"
              onClick={onOpenUnlockPanel}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 text-xs font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              <KeyRound className="w-4 h-4" />
              Buka Kunci Nilai Guru
            </button>
          )}
          <button
            type="button"
            onClick={onBackToTable}
            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            Kembali ke Tabel Nilai
          </button>
        </div>
      </div>

      {sectionsContent}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
        <button
          type="button"
          onClick={handleResetDefaults}
          disabled={saving || savingToggle}
          className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Nilai Bawaan
        </button>

        <button
          type="submit"
          disabled={saving || savingToggle || Boolean(validationError) || !isDirty}
          className="min-h-[42px] inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 disabled:border-slate-200 dark:disabled:border-slate-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Menyimpan Kebijakan...' : 'Simpan Kebijakan Penilaian'}
        </button>
      </div>
    </form>
  );
};
