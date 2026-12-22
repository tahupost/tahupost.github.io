import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  Lock,
  RotateCcw,
  Save,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import { GradingPolicySettings, getTodayIsoDate } from '../types/academic';
import { saveGradingPolicySettings } from '../services/academicService';
import {
  DEFAULT_GRADING_POLICY,
  MAX_LATE_SUBMISSION_DAYS,
  validateGradingPolicyInput,
} from '../utils/gradingPolicy';
import { addCalendarDays, formatLongDateWithDayId } from '../utils/remedialSchedule';

interface Props {
  policy: GradingPolicySettings;
  onPolicySaved: (next: GradingPolicySettings) => void;
  onBackToTable: () => void;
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
        return 'Gagal menyimpan kebijakan penilaian: akun Anda tidak memiliki izin Admin di server.';
      }
      if (inner.includes('offline') || inner.includes('unavailable')) {
        return 'Gagal menyimpan kebijakan penilaian karena koneksi ke server sedang terputus. Periksa internet Anda lalu coba lagi.';
      }
      return `Gagal menyimpan kebijakan penilaian: ${parsed.error}`;
    }
  } catch {
    // Plain error message
  }
  return rawMsg || 'Gagal menyimpan kebijakan penilaian. Pastikan akun Anda memiliki hak akses Admin.';
}

export const AdminGradingPolicyPanel: React.FC<Props> = ({
  policy,
  onPolicySaved,
  onBackToTable,
}) => {
  const [lockEnabled, setLockEnabled] = useState<boolean>(policy.lockEnabled);
  const [lateDay1, setLateDay1] = useState<string>(String(policy.lateDay1MaxScore));
  const [lateDay2, setLateDay2] = useState<string>(String(policy.lateDay2MaxScore));
  const [lateDay3, setLateDay3] = useState<string>(String(policy.lateDay3MaxScore));
  const [susulanMin, setSusulanMin] = useState<string>(String(policy.susulanMinScore));
  const [susulanMax, setSusulanMax] = useState<string>(String(policy.susulanMaxScore));
  const [remedialMax, setRemedialMax] = useState<string>(String(policy.remedialMaxScore));

  const [saving, setSaving] = useState(false);
  const [savingToggle, setSavingToggle] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  useEffect(() => {
    setLockEnabled(policy.lockEnabled);
    setLateDay1(String(policy.lateDay1MaxScore));
    setLateDay2(String(policy.lateDay2MaxScore));
    setLateDay3(String(policy.lateDay3MaxScore));
    setSusulanMin(String(policy.susulanMinScore));
    setSusulanMax(String(policy.susulanMaxScore));
    setRemedialMax(String(policy.remedialMaxScore));
  }, [policy]);

  const parsedDraft = useMemo(
    () => ({
      lockEnabled,
      lateDay1MaxScore: parseDraftNumber(lateDay1),
      lateDay2MaxScore: parseDraftNumber(lateDay2),
      lateDay3MaxScore: parseDraftNumber(lateDay3),
      susulanMinScore: parseDraftNumber(susulanMin),
      susulanMaxScore: parseDraftNumber(susulanMax),
      remedialMaxScore: parseDraftNumber(remedialMax),
    }),
    [lockEnabled, lateDay1, lateDay2, lateDay3, susulanMin, susulanMax, remedialMax],
  );

  const validationError = useMemo(
    () => validateGradingPolicyInput(parsedDraft),
    [parsedDraft],
  );

  const nonDescendingHint = useMemo(() => {
    if (validationError) return null;
    if (
      parsedDraft.lateDay1MaxScore < parsedDraft.lateDay2MaxScore ||
      parsedDraft.lateDay2MaxScore < parsedDraft.lateDay3MaxScore
    ) {
      return 'Catatan: Umumnya batas nilai keterlambatan semakin menurun dari H+1 ke H+3 (mis. 90 → 85 → 80). Anda tetap dapat menyimpan konfigurasi ini jika memang sesuai kebijakan sekolah.';
    }
    return null;
  }, [parsedDraft, validationError]);

  const isDirty = useMemo(() => {
    return (
      lockEnabled !== policy.lockEnabled ||
      parsedDraft.lateDay1MaxScore !== policy.lateDay1MaxScore ||
      parsedDraft.lateDay2MaxScore !== policy.lateDay2MaxScore ||
      parsedDraft.lateDay3MaxScore !== policy.lateDay3MaxScore ||
      parsedDraft.susulanMinScore !== policy.susulanMinScore ||
      parsedDraft.susulanMaxScore !== policy.susulanMaxScore ||
      parsedDraft.remedialMaxScore !== policy.remedialMaxScore
    );
  }, [lockEnabled, parsedDraft, policy]);

  const todayIso = getTodayIsoDate();

  const simulationRows = useMemo(() => {
    const d1 = Number.isFinite(parsedDraft.lateDay1MaxScore)
      ? parsedDraft.lateDay1MaxScore
      : policy.lateDay1MaxScore;
    const d2 = Number.isFinite(parsedDraft.lateDay2MaxScore)
      ? parsedDraft.lateDay2MaxScore
      : policy.lateDay2MaxScore;
    const d3 = Number.isFinite(parsedDraft.lateDay3MaxScore)
      ? parsedDraft.lateDay3MaxScore
      : policy.lateDay3MaxScore;

    return [
      {
        label: 'Hari H (Tepat Waktu)',
        sampleDate: todayIso,
        status: 'Dapat Diedit',
        maxScore: '100',
        tone: 'emerald' as const,
      },
      {
        label: 'Terlambat 1 Hari (H+1)',
        sampleDate: addCalendarDays(todayIso, -1),
        status: lockEnabled ? 'Batas Keterlambatan H+1' : 'Kunci Nonaktif',
        maxScore: lockEnabled ? String(d1) : '100',
        tone: lockEnabled ? ('sky' as const) : ('slate' as const),
      },
      {
        label: 'Terlambat 2 Hari (H+2)',
        sampleDate: addCalendarDays(todayIso, -2),
        status: lockEnabled ? 'Batas Keterlambatan H+2' : 'Kunci Nonaktif',
        maxScore: lockEnabled ? String(d2) : '100',
        tone: lockEnabled ? ('amber' as const) : ('slate' as const),
      },
      {
        label: 'Terlambat 3 Hari (H+3)',
        sampleDate: addCalendarDays(todayIso, -3),
        status: lockEnabled ? 'Batas Keterlambatan H+3' : 'Kunci Nonaktif',
        maxScore: lockEnabled ? String(d3) : '100',
        tone: lockEnabled ? ('orange' as const) : ('slate' as const),
      },
      {
        label: `Lewat ${MAX_LATE_SUBMISSION_DAYS} Hari (≥ H+4)`,
        sampleDate: addCalendarDays(todayIso, -4),
        status: lockEnabled
          ? 'Terkunci untuk Guru (Muncul Pemberitahuan)'
          : 'Kunci Nonaktif — Guru Dapat Mengedit',
        maxScore: lockEnabled ? 'Terkunci' : '100',
        tone: lockEnabled ? ('rose' as const) : ('emerald' as const),
      },
    ];
  }, [lockEnabled, parsedDraft, policy, todayIso]);

  const handleResetDefaults = () => {
    setLockEnabled(DEFAULT_GRADING_POLICY.lockEnabled);
    setLateDay1(String(DEFAULT_GRADING_POLICY.lateDay1MaxScore));
    setLateDay2(String(DEFAULT_GRADING_POLICY.lateDay2MaxScore));
    setLateDay3(String(DEFAULT_GRADING_POLICY.lateDay3MaxScore));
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

    // Use current valid numeric draft values if valid; otherwise preserve saved numeric bounds
    // so toggling the master lock is never blocked by an incomplete numeric input.
    const useDraftNumbers = !validationError;
    const payload = {
      lockEnabled: nextLock,
      lateDay1MaxScore: useDraftNumbers
        ? parsedDraft.lateDay1MaxScore
        : policy.lateDay1MaxScore,
      lateDay2MaxScore: useDraftNumbers
        ? parsedDraft.lateDay2MaxScore
        : policy.lateDay2MaxScore,
      lateDay3MaxScore: useDraftNumbers
        ? parsedDraft.lateDay3MaxScore
        : policy.lateDay3MaxScore,
      susulanMinScore: useDraftNumbers
        ? parsedDraft.susulanMinScore
        : policy.susulanMinScore,
      susulanMaxScore: useDraftNumbers
        ? parsedDraft.susulanMaxScore
        : policy.susulanMaxScore,
      remedialMaxScore: useDraftNumbers
        ? parsedDraft.remedialMaxScore
        : policy.remedialMaxScore,
    };

    try {
      const saved = await saveGradingPolicySettings(payload);
      onPolicySaved(saved);
      setFeedback({
        type: 'success',
        text: saved.lockEnabled
          ? 'Kunci asesmen berhasil diaktifkan dan langsung berlaku untuk seluruh asesmen Formatif & Sumatif.'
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
          ? 'Kebijakan penilaian berhasil disimpan. Kunci asesmen dan batas nilai keterlambatan aktif untuk seluruh asesmen Formatif & Sumatif.'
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

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0" />
              Dasbor Kebijakan Penilaian (Khusus Admin)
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
                  Kunci Asesmen Aktif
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
            Atur batas nilai maksimal keterlambatan pengumpulan (H+1 hingga H+3), penguncian pengeditan asesmen Formatif &amp; Sumatif setelah 3 hari, rentang nilai asesmen susulan, serta nilai maksimal remedial UTS &amp; UAS dalam satu panel terpusat.
          </p>
        </div>

        <button
          type="button"
          onClick={onBackToTable}
          className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          Kembali ke Tabel Nilai
        </button>
      </div>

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
                ? 'Saat AKTIF, batas nilai maksimal keterlambatan (H+1, H+2, H+3) dan penguncian pengeditan lewat 3 hari berlaku bagi seluruh guru pada asesmen Formatif maupun Sumatif. Nilai tetap dapat diklik untuk menampilkan pemberitahuan agar guru menghubungi Admin.'
                : 'Saat NONAKTIF, seluruh pembatasan keterlambatan dan kunci pengeditan lewat 3 hari dibuka sementara agar guru dapat kembali mengedit nilai tiap asesmen Formatif maupun Sumatif.'}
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

      {/* Section 2: Late Submission Max Scores (Day 1, 2, 3) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="space-y-1">
          <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Clock className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            Batas Nilai Maksimal Keterlambatan Asesmen (Formatif &amp; Sumatif)
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Dihitung dari tanggal pelaksanaan asesmen hingga maksimal 3 hari setelahnya. Lebih dari 3 hari, pengeditan oleh guru terkunci otomatis selama kunci asesmen aktif.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="policy-late-day-1"
                className="text-xs font-bold text-slate-800 dark:text-slate-200"
              >
                Terlambat 1 Hari (H+1)
              </label>
              <span className="text-[10.5px] font-mono font-semibold text-sky-700 dark:text-sky-400">
                Hari ke-1
              </span>
            </div>
            <input
              id="policy-late-day-1"
              type="number"
              min={0}
              max={100}
              step="0.5"
              value={lateDay1}
              onChange={(e) => {
                setLateDay1(e.target.value);
                setFeedback(null);
              }}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Nilai maksimal saat diinput/diedit 1 hari setelah tanggal asesmen.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="policy-late-day-2"
                className="text-xs font-bold text-slate-800 dark:text-slate-200"
              >
                Terlambat 2 Hari (H+2)
              </label>
              <span className="text-[10.5px] font-mono font-semibold text-amber-700 dark:text-amber-400">
                Hari ke-2
              </span>
            </div>
            <input
              id="policy-late-day-2"
              type="number"
              min={0}
              max={100}
              step="0.5"
              value={lateDay2}
              onChange={(e) => {
                setLateDay2(e.target.value);
                setFeedback(null);
              }}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Nilai maksimal saat diinput/diedit 2 hari setelah tanggal asesmen.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="policy-late-day-3"
                className="text-xs font-bold text-slate-800 dark:text-slate-200"
              >
                Terlambat 3 Hari (H+3)
              </label>
              <span className="text-[10.5px] font-mono font-semibold text-orange-700 dark:text-orange-400">
                Hari ke-3 (Batas Akhir)
              </span>
            </div>
            <input
              id="policy-late-day-3"
              type="number"
              min={0}
              max={100}
              step="0.5"
              value={lateDay3}
              onChange={(e) => {
                setLateDay3(e.target.value);
                setFeedback(null);
              }}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Hari terakhir guru dapat mengedit nilai sebelum terkunci (&gt; 3 hari).
            </p>
          </div>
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
              Pratinjau langsung kebijakan yang akan berlaku bagi guru pada asesmen Formatif &amp; Sumatif.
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

      {/* Inline Validation Error & Sticky Save Footer */}
      {validationError && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{validationError}</span>
        </div>
      )}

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
          className="min-h-[42px] inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Menyimpan Kebijakan...' : 'Simpan Kebijakan Penilaian'}
        </button>
      </div>
    </form>
  );
};
