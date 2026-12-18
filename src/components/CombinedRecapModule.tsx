import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Search,
  Share2,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { INDICATOR_SPRING, ModalOverlay } from './MotionPrimitives';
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
import {
  AttendanceSession,
  Chapter,
  CombinedWeights,
  LearningActivity,
  Student,
  Subject,
  computeAttendanceSummary,
  computeAverage,
  computeSemesterAverage,
  formatAdaptiveStudentName,
  formatBabText,
  getCompletionStatus,
  isDailyActivity,
  isMidSemesterActivity,
  isSemesterExamActivity,
} from '../types/academic';

interface Props {
  subject: Subject;
  students: Student[];
  chapters: Chapter[];
  activities: LearningActivity[];
  grades: Record<string, Record<string, number | null>>;
  sessions: AttendanceSession[];
  weights: CombinedWeights;
  onChangeWeights: (next: CombinedWeights) => Promise<void> | void;
  onOpenShareModal?: () => void;
}

export const CombinedRecapModule: React.FC<Props> = ({
  subject,
  students,
  chapters,
  activities,
  grades,
  sessions,
  weights,
  onChangeWeights,
  onOpenShareModal,
}) => {
  const tableScrollRef = useRef<HTMLDivElement>(null);
  useStickyTableScroll(tableScrollRef, `${students.length > 0}:${chapters.length}`);
  const adaptiveNameTier = useAdaptiveNameTier();
  const { activeCell, selectCell } = useTableCrosshair();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Tuntas' | 'Tidak Tuntas'>('all');
  const [showWeights, setShowWeights] = useState(false);
  const [savingWeights, setSavingWeights] = useState(false);
  const [weightSaveError, setWeightSaveError] = useState<string | null>(null);
  const [weightDraft, setWeightDraft] = useState<Record<keyof CombinedWeights, string>>({
    attendance: String(weights.attendance),
    daily: String(weights.daily),
    midSemester: String(weights.midSemester),
    semester: String(weights.semester),
  });

  const kkm = subject.kkm || 75;
  const totalWeight = weights.attendance + weights.daily + weights.midSemester + weights.semester;

  const parseDraftWeight = (val: string): number => {
    if (!val.trim()) return 0;
    const n = Number(val);
    return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.floor(n))) : 0;
  };

  const draftTotalWeight =
    parseDraftWeight(weightDraft.attendance) +
    parseDraftWeight(weightDraft.daily) +
    parseDraftWeight(weightDraft.midSemester) +
    parseDraftWeight(weightDraft.semester);
  const isDraftTotalExact100 = draftTotalWeight === 100;

  const openWeightsModal = () => {
    setWeightDraft({
      attendance: String(weights.attendance),
      daily: String(weights.daily),
      midSemester: String(weights.midSemester),
      semester: String(weights.semester),
    });
    setWeightSaveError(null);
    setShowWeights(true);
  };

  const handleDraftWeightChange = (field: keyof CombinedWeights, rawValue: string) => {
    setWeightSaveError(null);
    const digitsOnly = rawValue.replace(/\D/g, '');
    if (digitsOnly === '') {
      setWeightDraft((prev) => ({ ...prev, [field]: '' }));
      return;
    }
    const normalized = digitsOnly.replace(/^0+(?=\d)/, '');
    const clamped = String(Math.min(100, Number(normalized)));
    setWeightDraft((prev) => ({ ...prev, [field]: clamped }));
  };

  const handleSaveWeights = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDraftTotalExact100 || savingWeights) return;
    setSavingWeights(true);
    setWeightSaveError(null);
    try {
      await onChangeWeights({
        attendance: parseDraftWeight(weightDraft.attendance),
        daily: parseDraftWeight(weightDraft.daily),
        midSemester: parseDraftWeight(weightDraft.midSemester),
        semester: parseDraftWeight(weightDraft.semester),
      });
      setShowWeights(false);
    } catch (err) {
      setWeightSaveError(
        err instanceof Error && err.message
          ? err.message
          : 'Gagal menyimpan komposisi bobot. Periksa koneksi lalu coba lagi.',
      );
    } finally {
      setSavingWeights(false);
    }
  };

  const midActs = useMemo(
    () => activities.filter((a) => isMidSemesterActivity(a)),
    [activities],
  );
  const semActs = useMemo(
    () => activities.filter((a) => isSemesterExamActivity(a)),
    [activities],
  );
  const dailyActs = useMemo(
    () => activities.filter((a) => isDailyActivity(a)),
    [activities],
  );

  const rows = useMemo(() => {
    return students.map((stu) => {
      const att = computeAttendanceSummary(stu.id, sessions);
      const stuScores = grades[stu.id] || {};

      const chapterAvgs: Record<string, number | null> = {};
      chapters.forEach((ch) => {
        const chActs = dailyActs.filter((a) => a.chapterId === ch.id);
        chapterAvgs[ch.id] = computeAverage(chActs.map((a) => stuScores[a.id]));
      });

      const dailyAvg = computeAverage(dailyActs.map((a) => stuScores[a.id]));
      const midAvg = computeAverage(midActs.map((a) => stuScores[a.id]));
      const semAvg = computeAverage(semActs.map((a) => stuScores[a.id]));
      const semesterAvg = computeSemesterAverage(midAvg, semAvg);

      // Weighted Final Score using available components normalized by active weight sum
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
  }, [students, sessions, grades, chapters, dailyActs, midActs, semActs, weights, kkm]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      const matchesQ =
        !q || r.student.name.toLowerCase().includes(q) || r.student.nis.toLowerCase().includes(q);
      const matchesStatus = statusFilter === 'all' || r.completion === statusFilter;
      return matchesQ && matchesStatus;
    });
  }, [rows, searchQuery, statusFilter]);

  const kpis = useMemo(() => {
    const tuntasCount = rows.filter((r) => r.completion === 'Tuntas').length;
    const avgClassScore = computeAverage(rows.map((r) => r.finalScore));
    const avgAttScore = computeAverage(rows.map((r) => r.att.score));
    return {
      totalStudents: rows.length,
      tuntasCount,
      avgClassScore,
      avgAttScore,
    };
  }, [rows]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold font-display text-slate-900 dark:text-slate-100">
            Rekap Gabungan Kehadiran & Nilai · {subject.name}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Integrasi skor kehadiran, rata-rata harian per Bab, Mid Semester, sampai nilai Semester.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {onOpenShareModal && (
            <button
              type="button"
              onClick={onOpenShareModal}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-white dark:bg-slate-900 border border-teal-300 dark:border-teal-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-teal-800 dark:text-teal-300 text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
              title="Bagikan Shortlink Laporan Siswa"
            >
              <Share2 className="w-4 h-4" />
              Bagikan
            </button>
          )}
          <button
            type="button"
            onClick={openWeightsModal}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold rounded-xl cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            Atur Bobot Nilai ({totalWeight}%)
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Siswa</p>
          <p className="text-2xl font-bold font-mono mt-1 text-slate-900 dark:text-slate-100">
            {kpis.totalStudents}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Rata-rata Kehadiran</p>
          <p className="text-2xl font-bold font-mono mt-1 text-teal-700 dark:text-teal-400">
            {kpis.avgAttScore !== null ? `${kpis.avgAttScore}%` : '-'}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Rata-rata Nilai Akhir</p>
          <p className="text-2xl font-bold font-mono mt-1 text-slate-900 dark:text-slate-100">
            {kpis.avgClassScore !== null ? kpis.avgClassScore : '-'}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Siswa Tuntas (≥ {kkm})</p>
          <p className="text-2xl font-bold font-mono mt-1 text-emerald-700 dark:text-emerald-400">
            {kpis.tuntasCount} / {kpis.totalStudents}
          </p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3">
        <div className="relative flex-1 max-w-xs">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari siswa..."
            className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
        </div>
        <LayoutGroup id="combined-status-filter">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl self-start">
            {(['all', 'Tuntas', 'Tidak Tuntas'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`relative min-h-[34px] px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  statusFilter === tab
                    ? 'text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {statusFilter === tab && (
                  <motion.span
                    layoutId="combined-status-pill"
                    transition={INDICATOR_SPRING}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-lg bg-white dark:bg-slate-900 shadow-xs"
                  />
                )}
                <span className="relative z-10">{tab === 'all' ? 'Semua' : tab}</span>
              </button>
            ))}
          </div>
        </LayoutGroup>
      </div>

      {/* Combined Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div
          ref={tableScrollRef}
          className="overflow-auto max-h-[max(16rem,calc(100dvh-10.75rem-env(safe-area-inset-top,0px)))] lg:max-h-[max(18rem,calc(100dvh-7.75rem-env(safe-area-inset-top,0px)))] academic-scroll"
        >
          <table className="w-full border-separate border-spacing-0 text-left text-xs sm:text-sm [&_th]:border-b [&_th]:border-slate-200 dark:[&_th]:border-slate-700 [&_tbody_td]:border-b [&_tbody_td]:border-slate-100 dark:[&_tbody_td]:border-slate-800">
            <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800">
              <tr className="bg-slate-100 dark:bg-slate-800">
                <th
                  className={`hidden sm:table-cell sticky left-0 z-30 bg-slate-100 dark:bg-slate-800 py-3 px-1.5 text-center font-semibold border-r border-slate-200 dark:border-slate-700 w-10 min-w-[40px] max-w-[40px] transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 0))}`}
                >
                  No
                </th>
                <th
                  className={`sticky left-0 sm:left-[40px] z-30 bg-slate-100 dark:bg-slate-800 py-3 px-2.5 sm:px-3 font-semibold border-r border-slate-200 dark:border-slate-700 w-[124px] min-w-[124px] max-w-[132px] sm:w-[190px] sm:min-w-[190px] sm:max-w-[210px] sticky-col-shadow transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 1))}`}
                >
                  Nama Siswa
                </th>
                <th
                  className={`py-3 px-2.5 text-center font-semibold border-r border-slate-200 dark:border-slate-700 whitespace-nowrap transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 2))}`}
                >
                  H/I/S/A/B
                </th>
                <th
                  className={`py-3 px-2.5 text-center font-semibold border-r border-slate-200 dark:border-slate-700 whitespace-nowrap transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 3))}`}
                >
                  Skor Hadir
                </th>
                <th
                  className={`py-3 px-2.5 text-center font-semibold border-r border-slate-200 dark:border-slate-700 whitespace-nowrap transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 4))}`}
                >
                  Predikat Hadir
                </th>
                {chapters.map((ch, idx) => (
                  <th
                    key={ch.id}
                    className={`py-3 px-2.5 text-center font-semibold border-r border-slate-200 dark:border-slate-700 whitespace-nowrap transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 5 + idx))}`}
                    title={formatBabText(ch.title)}
                  >
                    Bab {idx + 1}
                  </th>
                ))}
                <th
                  className={`py-3 px-2.5 text-center font-semibold border-r border-slate-200 dark:border-slate-700 whitespace-nowrap transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 5 + chapters.length))}`}
                >
                  Rata Harian
                </th>
                <th
                  className={`py-3 px-2.5 text-center font-semibold border-r border-slate-200 dark:border-slate-700 whitespace-nowrap transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 6 + chapters.length))}`}
                >
                  UTS
                </th>
                <th
                  className={`py-3 px-2.5 text-center font-semibold border-r border-slate-200 dark:border-slate-700 whitespace-nowrap transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 7 + chapters.length))}`}
                >
                  UAS
                </th>
                <th
                  className={`py-3 px-2.5 text-center font-semibold border-r border-slate-200 dark:border-slate-700 whitespace-nowrap bg-indigo-50/60 dark:bg-indigo-950/50 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 8 + chapters.length))}`}
                >
                  Rata Semester
                </th>
                <th
                  className={`py-3 px-3 text-center font-bold border-r border-slate-200 dark:border-slate-700 whitespace-nowrap bg-teal-50 dark:bg-teal-950 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 9 + chapters.length))}`}
                >
                  Nilai Akhir
                </th>
                <th
                  className={`py-3 px-3 text-center font-semibold whitespace-nowrap transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 10 + chapters.length))}`}
                >
                  Ketuntasan
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={11 + chapters.length}
                    className="py-10 text-center text-sm text-slate-500"
                  >
                    Tidak ada data siswa yang cocok.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row, idx) => {
                  const baseCol = 5 + chapters.length;
                  const kind0 = getCrosshairKind(activeCell, idx, 0);
                  const kind1 = getCrosshairKind(activeCell, idx, 1);

                  return (
                    <tr
                      key={row.student.id}
                      className="group hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td
                        onClick={() => selectCell(idx, 0, true)}
                        className={`hidden sm:table-cell sticky left-0 z-10 py-2.5 px-1.5 text-center font-mono text-xs text-slate-500 border-r border-slate-200 dark:border-slate-800 w-10 min-w-[40px] max-w-[40px] cursor-pointer transition-colors ${getStickyCellBgClass(kind0)}`}
                      >
                        {idx + 1}
                      </td>
                      <td
                        onClick={() => selectCell(idx, 1, true)}
                        className={`sticky left-0 sm:left-[40px] z-10 py-2.5 px-2.5 sm:px-3 border-r border-slate-200 dark:border-slate-800 w-[124px] min-w-[124px] max-w-[132px] sm:w-[190px] sm:min-w-[190px] sm:max-w-[210px] sticky-col-shadow cursor-pointer transition-colors ${getStickyCellBgClass(kind1)}`}
                      >
                        <p
                          title={row.student.name}
                          className="font-semibold text-slate-900 dark:text-slate-100 truncate"
                        >
                          {formatAdaptiveStudentName(row.student.name, adaptiveNameTier)}
                        </p>
                        {row.student.nis?.trim() && (
                          <p className="text-[11px] font-mono text-slate-400 truncate">
                            {row.student.nis}
                          </p>
                        )}
                      </td>
                      <td
                        onClick={() => selectCell(idx, 2, true)}
                        className={`py-2 px-2.5 text-center font-mono text-xs text-slate-600 dark:text-slate-300 border-r border-slate-100 dark:border-slate-800 whitespace-nowrap cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 2))}`}
                      >
                        {row.att.hadir}/{row.att.izin}/{row.att.sakit}/{row.att.alpa}/{row.att.bolos}
                      </td>
                      <td
                        onClick={() => selectCell(idx, 3, true)}
                        className={`py-2 px-2.5 text-center font-mono font-semibold border-r border-slate-100 dark:border-slate-800 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 3))}`}
                      >
                        {row.att.score !== null ? `${row.att.score.toFixed(1)}%` : '-'}
                      </td>
                      <td
                        onClick={() => selectCell(idx, 4, true)}
                        className={`py-2 px-2.5 text-center text-xs font-semibold border-r border-slate-100 dark:border-slate-800 whitespace-nowrap cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 4))}`}
                      >
                        {row.att.label}
                      </td>
                      {chapters.map((ch, cIdx) => {
                        const colIdx = 5 + cIdx;
                        return (
                          <td
                            key={ch.id}
                            onClick={() => selectCell(idx, colIdx, true)}
                            className={`py-2 px-2.5 text-center font-mono border-r border-slate-100 dark:border-slate-800 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, colIdx))}`}
                          >
                            {row.chapterAvgs[ch.id] !== null ? row.chapterAvgs[ch.id] : '-'}
                          </td>
                        );
                      })}
                      <td
                        onClick={() => selectCell(idx, baseCol, true)}
                        className={`py-2 px-2.5 text-center font-mono font-semibold border-r border-slate-100 dark:border-slate-800 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol))}`}
                      >
                        {row.dailyAvg !== null ? row.dailyAvg : '-'}
                      </td>
                      <td
                        onClick={() => selectCell(idx, baseCol + 1, true)}
                        className={`py-2 px-2.5 text-center font-mono border-r border-slate-100 dark:border-slate-800 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol + 1))}`}
                      >
                        {row.midAvg !== null ? row.midAvg : '-'}
                      </td>
                      <td
                        onClick={() => selectCell(idx, baseCol + 2, true)}
                        className={`py-2 px-2.5 text-center font-mono border-r border-slate-100 dark:border-slate-800 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol + 2))}`}
                      >
                        {row.semAvg !== null ? row.semAvg : '-'}
                      </td>
                      <td
                        onClick={() => selectCell(idx, baseCol + 3, true)}
                        className={`py-2 px-2.5 text-center font-mono font-semibold text-indigo-800 dark:text-indigo-300 border-r border-slate-100 dark:border-slate-800 bg-indigo-50/30 dark:bg-indigo-950/20 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol + 3))}`}
                      >
                        {row.semesterAvg !== null ? row.semesterAvg : '-'}
                      </td>
                      <td
                        onClick={() => selectCell(idx, baseCol + 4, true)}
                        className={`py-2 px-3 text-center font-mono font-bold text-teal-800 dark:text-teal-300 border-r border-slate-100 dark:border-slate-800 bg-teal-50/40 dark:bg-teal-950/20 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol + 4))}`}
                      >
                        {row.finalScore !== null ? row.finalScore : '-'}
                      </td>
                      <td
                        onClick={() => selectCell(idx, baseCol + 5, true)}
                        className={`py-2 px-3 text-center cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol + 5))}`}
                      >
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
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Pengaturan Komposisi Bobot Nilai Akhir */}
      <AnimatePresence>
        {showWeights && (
          <ModalOverlay
            key="weights-modal"
            onBackdropClick={() => {
              if (!savingWeights) setShowWeights(false);
            }}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
              <div>
                <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                  Komposisi Bobot Nilai Akhir
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Atur persentase tiap komponen hingga total tepat 100%.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowWeights(false)}
                disabled={savingWeights}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0 disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveWeights} className="flex flex-col min-h-0 flex-1">
              <div
                data-popup-scroll="true"
                className="flex-1 min-h-0 p-4 sm:p-5 overflow-y-auto overscroll-contain space-y-3.5"
              >
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Kehadiran (%)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={3}
                      disabled={savingWeights}
                      value={weightDraft.attendance}
                      onChange={(e) => handleDraftWeightChange('attendance', e.target.value)}
                      placeholder="0"
                      className="w-full min-h-[40px] px-3 py-2 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600 disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Nilai Harian (%)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={3}
                      disabled={savingWeights}
                      value={weightDraft.daily}
                      onChange={(e) => handleDraftWeightChange('daily', e.target.value)}
                      placeholder="0"
                      className="w-full min-h-[40px] px-3 py-2 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600 disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Mid Semester (%)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={3}
                      disabled={savingWeights}
                      value={weightDraft.midSemester}
                      onChange={(e) => handleDraftWeightChange('midSemester', e.target.value)}
                      placeholder="0"
                      className="w-full min-h-[40px] px-3 py-2 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600 disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Semester (%)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={3}
                      disabled={savingWeights}
                      value={weightDraft.semester}
                      onChange={(e) => handleDraftWeightChange('semester', e.target.value)}
                      placeholder="0"
                      className="w-full min-h-[40px] px-3 py-2 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600 disabled:opacity-60"
                    />
                  </div>
                </div>

                <div
                  className={`rounded-xl px-3.5 py-2.5 border flex items-center justify-between gap-2 text-xs font-medium ${
                    isDraftTotalExact100
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                      : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  <span>
                    {isDraftTotalExact100
                      ? 'Komposisi bobot sudah pas 100%.'
                      : draftTotalWeight < 100
                        ? `Total bobot masih kurang ${100 - draftTotalWeight}%.`
                        : `Total bobot kelebihan ${draftTotalWeight - 100}%.`}
                  </span>
                  <span className="font-mono font-bold shrink-0">
                    {draftTotalWeight}% / 100%
                  </span>
                </div>

                {weightSaveError && (
                  <div className="rounded-xl px-3.5 py-2.5 border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
                    {weightSaveError}
                  </div>
                )}
              </div>

              <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowWeights(false)}
                  disabled={savingWeights}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={!isDraftTotalExact100 || savingWeights}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:hover:bg-teal-700 disabled:cursor-not-allowed"
                >
                  {savingWeights ? 'Menyimpan...' : 'Simpan Bobot'}
                </button>
              </div>
            </form>
          </ModalOverlay>
        )}
      </AnimatePresence>
    </div>
  );
};
