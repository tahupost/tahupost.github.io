import {
  AttendanceLabel,
  AttendanceSession,
  AttendanceStatus,
  AttendanceSummary,
  Chapter,
  LearningActivity,
  computeAverage,
  formatBabText,
  formatShortDateId,
  isDailyActivity,
  isFormatifActivity,
  isSumatifActivity,
  parseLearningObjectives,
  resolveActivityObjective,
  stripBabPrefix,
} from '../types/academic';

/**
 * Exact status colors copied verbatim from AttendanceModule.tsx (STATUS_CONFIG & LABEL_BADGE_STYLE)
 * so every attendance category badge/card matches Daftar Hadir identically in light and dark mode.
 */
export interface AttendanceStatusVisual {
  code: AttendanceStatus;
  label: string;
  countKey: 'hadir' | 'sakit' | 'izin' | 'alpa' | 'bolos';
  /** Exact cellClass from AttendanceModule.tsx */
  badgeClass: string;
  /** Exact active badge color from AttendanceModule.tsx */
  solidClass: string;
  /** Subtle bar / indicator color for PDF/Print & chart visuals */
  hexLightBg: string;
  hexText: string;
  hexBorder: string;
}

export const ATTENDANCE_STATUS_VISUALS: AttendanceStatusVisual[] = [
  {
    code: 'H',
    label: 'Hadir',
    countKey: 'hadir',
    badgeClass:
      'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
    solidClass: 'bg-emerald-600 text-white border-emerald-600',
    hexLightBg: '#ecfdf5',
    hexText: '#065f46',
    hexBorder: '#a7f3d0',
  },
  {
    code: 'S',
    label: 'Sakit',
    countKey: 'sakit',
    badgeClass:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
    solidClass: 'bg-amber-500 text-white border-amber-500',
    hexLightBg: '#fffbeb',
    hexText: '#92400e',
    hexBorder: '#fde68a',
  },
  {
    code: 'I',
    label: 'Izin',
    countKey: 'izin',
    badgeClass:
      'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
    solidClass: 'bg-sky-600 text-white border-sky-600',
    hexLightBg: '#f0f9ff',
    hexText: '#075985',
    hexBorder: '#bae6fd',
  },
  {
    code: 'A',
    label: 'Alpa',
    countKey: 'alpa',
    badgeClass:
      'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
    solidClass: 'bg-rose-600 text-white border-rose-600',
    hexLightBg: '#fff1f2',
    hexText: '#9f1239',
    hexBorder: '#fecdd3',
  },
  {
    code: 'B',
    label: 'Bolos',
    countKey: 'bolos',
    badgeClass:
      'bg-fuchsia-50 text-fuchsia-800 border-fuchsia-200 dark:bg-fuchsia-950/50 dark:text-fuchsia-300 dark:border-fuchsia-800',
    solidClass: 'bg-fuchsia-600 text-white border-fuchsia-600',
    hexLightBg: '#fdf4ff',
    hexText: '#86198f',
    hexBorder: '#f5d0fe',
  },
];

export const ATTENDANCE_LABEL_TEXT_CLASS: Record<AttendanceLabel, string> = {
  'Sangat Rajin': 'text-emerald-700 dark:text-emerald-400',
  Rajin: 'text-teal-700 dark:text-teal-400',
  Cukup: 'text-amber-700 dark:text-amber-400',
  Malas: 'text-orange-700 dark:text-orange-400',
  'Sangat Malas': 'text-rose-700 dark:text-rose-400',
  'Belum Ada Data': 'text-slate-400 dark:text-slate-500',
};

export type ObjectiveMasteryLevel =
  | 'sangat_baik'
  | 'baik'
  | 'cukup'
  | 'perlu_bimbingan'
  | 'belum_dinilai';

export interface ChapterObjectiveEvaluation {
  index: number;
  label: string;
  text: string;
  /** Direct average score of activities linked to this TP; null if no linked activity has a grade */
  score: number | null;
  /** Direct TP score when available, otherwise falls back to parent chapter aggregate score */
  effectiveScore: number | null;
  /** True when score comes directly from activities tagged to this TP; false when inferred from chapter aggregate */
  isDirectScore: boolean;
  formatifScore: number | null;
  sumatifScore: number | null;
  linkedActivityCount: number;
  gradedActivityCount: number;
  belowKkm: boolean;
  masteryLevel: ObjectiveMasteryLevel;
  statusLabel: string;
}

export interface ChapterEvaluationPoint {
  chapterId: string;
  orderNumber: number;
  shortLabel: string;
  title: string;
  fullLabel: string;
  /** Aggregate score computed via existing computeAverage over chapter daily activities; null = Belum dinilai */
  score: number | null;
  formatifScore: number | null;
  sumatifScore: number | null;
  linkedObjectives: string[];
  /** Structured per-TP evaluation synchronized with this chapter (lingkup materi) */
  objectives: ChapterObjectiveEvaluation[];
  /** Concise narrative connecting this chapter's TP(s) with its lingkup materi & score */
  chapterTpDescription: string;
  belowKkm: boolean;
  isHighest: boolean;
  isLowest: boolean;
}

export type ChapterTrendDirection =
  | 'meningkat'
  | 'menurun'
  | 'stabil'
  | 'fluktuatif'
  | 'belum_cukup';

export interface ChapterEvaluationStats {
  totalChapters: number;
  gradedCount: number;
  ungradedCount: number;
  averageScore: number | null;
  formatifAverage: number | null;
  sumatifAverage: number | null;
  highest: ChapterEvaluationPoint | null;
  lowest: ChapterEvaluationPoint | null;
  belowKkmChapters: ChapterEvaluationPoint[];
  spread: number | null;
  trend: ChapterTrendDirection;
  totalObjectives: number;
  evaluatedObjectives: number;
  masteredObjectives: number;
  belowKkmObjectivesCount: number;
}

export interface ChapterTpNarrativeLink {
  chapterId: string;
  shortLabel: string;
  title: string;
  fullLabel: string;
  chapterScore: number | null;
  belowKkm: boolean;
  objectives: ChapterObjectiveEvaluation[];
  chapterNarrative: string;
}

export interface StudentEvaluationConclusion {
  hasSufficientData: boolean;
  attendanceHeadline: string;
  attendanceSummary: string;
  attendanceDetailPoints: string[];
  learningHeadline: string;
  learningSummary: string;
  learningDetailPoints: string[];
  /** Synchronized TP (Tujuan Pembelajaran) & Bab (Lingkup Materi) narrative evaluation */
  hasTpData: boolean;
  tpNarrativeHeadline: string;
  tpNarrativeSummary: string;
  tpDetailPoints: string[];
  tpChapterLinks: ChapterTpNarrativeLink[];
  overallHeadline: string;
  overallSummary: string;
}

export function formatScoreNumber(score: number | null): string {
  if (score === null || Number.isNaN(score)) return 'Belum dinilai';
  return Number.isInteger(score) ? String(score) : score.toFixed(1);
}

function classifyObjectiveMastery(
  score: number | null,
  kkm: number,
): { level: ObjectiveMasteryLevel; label: string } {
  if (score === null || Number.isNaN(score)) {
    return { level: 'belum_dinilai', label: 'Belum dinilai' };
  }
  if (score < kkm) {
    return { level: 'perlu_bimbingan', label: 'Perlu penguatan' };
  }
  const span = Math.max(1, 100 - kkm);
  if (score >= kkm + span * 0.65) {
    return { level: 'sangat_baik', label: 'Sangat baik' };
  }
  if (score >= kkm + span * 0.3) {
    return { level: 'baik', label: 'Tercapai baik' };
  }
  return { level: 'cukup', label: 'Tercapai' };
}

/**
 * Normalizes a TP string so it embeds naturally into an Indonesian pedagogical sentence
 * (strips redundant leading numbering / "Peserta didik mampu" and trailing punctuation).
 */
export function formatObjectivePhraseForNarrative(rawText: string): string {
  let clean = rawText
    .trim()
    .replace(/^TP\s*\d+\s*[:.)\-–—]\s*/i, '')
    .replace(/^(?:[-•*]\s+|\d+[.)]\s+)/, '')
    .replace(/^(?:peserta\s+didik|siswa|murid)\s+(?:mampu|dapat|diharapkan\s+mampu|diharapkan\s+dapat)\s+/i, '')
    .replace(/[.;,\s]+$/g, '')
    .trim();
  if (!clean) return rawText.trim();
  // Lowercase first letter unless it looks like an acronym (e.g. SQL, HTML, P5)
  if (clean.length >= 2 && /[A-Z]/.test(clean[0]) && /[a-z]/.test(clean[1])) {
    clean = clean[0].toLowerCase() + clean.slice(1);
  }
  return clean;
}

function formatChapterScopePhrase(pt: Pick<ChapterEvaluationPoint, 'shortLabel' | 'title' | 'fullLabel'>): string {
  if (pt.title && pt.title.toLowerCase() !== pt.shortLabel.toLowerCase()) {
    return `${pt.shortLabel} (${pt.title})`;
  }
  return pt.shortLabel;
}

function joinIndonesianList(items: string[], maxItems = 3): string {
  if (items.length === 0) return '';
  const sliced = items.slice(0, maxItems);
  const extra = items.length - sliced.length;
  if (sliced.length === 1) {
    return extra > 0 ? `${sliced[0]} serta ${extra} TP lainnya` : sliced[0];
  }
  if (extra > 0) {
    return `${sliced.join(', ')}, serta ${extra} TP lainnya`;
  }
  const head = sliced.slice(0, -1).join(', ');
  const tail = sliced[sliced.length - 1];
  return `${head} dan ${tail}`;
}

function buildChapterTpDescription(params: {
  shortLabel: string;
  title: string;
  fullLabel: string;
  chapterScore: number | null;
  objectives: ChapterObjectiveEvaluation[];
  kkm: number;
}): string {
  const { shortLabel, title, fullLabel, chapterScore, objectives, kkm } = params;
  const scopeLabel = formatChapterScopePhrase({ shortLabel, title, fullLabel });

  if (objectives.length === 0) {
    if (chapterScore === null) {
      return `Lingkup materi ${scopeLabel} belum memiliki catatan Tujuan Pembelajaran (TP) maupun hasil penilaian.`;
    }
    return chapterScore >= kkm
      ? `Pada lingkup materi ${scopeLabel}, capaian nilai bab telah memenuhi KKM (${formatScoreNumber(chapterScore)}); tambahkan daftar TP pada modul Penilaian agar keterkaitan kompetensi tampil lebih spesifik.`
      : `Pada lingkup materi ${scopeLabel}, nilai bab (${formatScoreNumber(chapterScore)}) masih di bawah KKM (${kkm}) sehingga memerlukan penguatan materi.`;
  }

  if (chapterScore === null && objectives.every((o) => o.effectiveScore === null)) {
    const tpPhrases = joinIndonesianList(
      objectives.map((o) => formatObjectivePhraseForNarrative(o.text)),
      2,
    );
    return `Lingkup materi ${scopeLabel} memuat ${objectives.length} TP (${tpPhrases}) dan menunggu hasil penilaian asesmen.`;
  }

  const directEvaluated = objectives.filter((o) => o.isDirectScore && o.score !== null);
  const belowDirect = directEvaluated.filter((o) => o.belowKkm);
  const passedDirect = directEvaluated.filter((o) => !o.belowKkm);
  const ungradedDirect = objectives.filter((o) => !o.isDirectScore && o.effectiveScore === null);

  if (directEvaluated.length > 0) {
    if (belowDirect.length === 0 && ungradedDirect.length === 0) {
      const topObj = [...passedDirect].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
      const topPhrase = formatObjectivePhraseForNarrative(topObj.text);
      const levelWord =
        topObj.masteryLevel === 'sangat_baik'
          ? 'sangat baik'
          : topObj.masteryLevel === 'baik'
            ? 'baik'
            : 'tuntas';
      if (passedDirect.length === 1) {
        return `Pada lingkup materi ${scopeLabel} (nilai bab ${formatScoreNumber(chapterScore)}), siswa menunjukkan penguasaan ${levelWord} dalam ${topPhrase} (${topObj.label}: ${formatScoreNumber(topObj.score)}).`;
      }
      return `Seluruh ${passedDirect.length} TP pada lingkup materi ${scopeLabel} (nilai bab ${formatScoreNumber(chapterScore)}) telah tercapai, menonjol dalam ${topPhrase} (${topObj.label}: ${formatScoreNumber(topObj.score)}).`;
    }

    if (belowDirect.length > 0 && passedDirect.length > 0) {
      const passedStr = joinIndonesianList(
        passedDirect.map((o) => `${o.label} (${formatObjectivePhraseForNarrative(o.text)})`),
        2,
      );
      const weakStr = joinIndonesianList(
        belowDirect.map(
          (o) => `${o.label}: ${formatObjectivePhraseForNarrative(o.text)} [${formatScoreNumber(o.score)}]`,
        ),
        2,
      );
      return `Pada lingkup materi ${scopeLabel} (nilai bab ${formatScoreNumber(chapterScore)}), siswa telah menguasai ${passedStr}, namun masih perlu penguatan pada ${weakStr} (di bawah KKM ${kkm}).`;
    }

    if (belowDirect.length > 0) {
      const weakStr = joinIndonesianList(
        belowDirect.map(
          (o) => `${o.label}: ${formatObjectivePhraseForNarrative(o.text)} [${formatScoreNumber(o.score)}]`,
        ),
        2,
      );
      return `Pada lingkup materi ${scopeLabel} (nilai bab ${formatScoreNumber(chapterScore)}), siswa memerlukan pendampingan khusus untuk mencapai ${weakStr} agar memenuhi KKM ${kkm}.`;
    }
  }

  // Fallback: chapter has a grade and defined TPs, evaluated at chapter scope level
  const tpPhrases = joinIndonesianList(
    objectives.map((o) => formatObjectivePhraseForNarrative(o.text)),
    2,
  );
  if (chapterScore !== null && chapterScore >= kkm) {
    const { level } = classifyObjectiveMastery(chapterScore, kkm);
    const levelWord = level === 'sangat_baik' ? 'sangat baik' : level === 'baik' ? 'baik' : 'cukup baik';
    return `Pada lingkup materi ${scopeLabel} (nilai bab ${formatScoreNumber(chapterScore)}), capaian belajar menunjukkan penguasaan ${levelWord} terhadap tujuan pembelajaran ${tpPhrases}.`;
  }
  return `Pada lingkup materi ${scopeLabel} (nilai bab ${formatScoreNumber(chapterScore)}), siswa masih membutuhkan penguatan untuk menuntaskan tujuan pembelajaran ${tpPhrases}.`;
}

/**
 * Computes one aggregate score per chapter using the exact existing system rule:
 * computeAverage(dailyActivitiesOfChapter.map((a) => studentGrades[a.id])),
 * plus per-TP (Tujuan Pembelajaran) breakdown synchronized with each chapter (lingkup materi).
 * Never replaces ungraded chapters or TPs with 0.
 */
export function buildChapterEvaluationSeries(
  chapters: Chapter[],
  activities: LearningActivity[],
  studentGrades: Record<string, number | null> | undefined,
  kkm: number,
): { points: ChapterEvaluationPoint[]; stats: ChapterEvaluationStats } {
  const sortedChapters = [...chapters].sort(
    (a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0),
  );
  const dailyActs = activities.filter((a) => isDailyActivity(a));
  const scoresMap = studentGrades || {};

  const rawPoints: ChapterEvaluationPoint[] = sortedChapters.map((ch, idx) => {
    const chActs = dailyActs.filter((a) => a.chapterId === ch.id);
    const chFmtActs = chActs.filter((a) => isFormatifActivity(a));
    const chSumActs = chActs.filter((a) => isSumatifActivity(a));
    const aggScore = computeAverage(chActs.map((a) => scoresMap[a.id]));
    const formatifScore = computeAverage(chFmtActs.map((a) => scoresMap[a.id]));
    const sumatifScore = computeAverage(chSumActs.map((a) => scoresMap[a.id]));

    const parsedChapterObjectives = parseLearningObjectives(ch.learningObjective);
    const objectiveBuckets = new Map<
      number,
      { index: number; label: string; text: string; acts: LearningActivity[] }
    >();

    parsedChapterObjectives.forEach((tpText, tpIdx) => {
      objectiveBuckets.set(tpIdx, {
        index: tpIdx,
        label: `TP ${tpIdx + 1}`,
        text: tpText,
        acts: [],
      });
    });

    const objectiveSet = new Set<string>();
    chActs.forEach((act) => {
      const resolved = resolveActivityObjective(act, ch);
      if (resolved) {
        objectiveSet.add(`TP ${resolved.index + 1}: ${resolved.text}`);
        const existing = objectiveBuckets.get(resolved.index);
        if (existing) {
          existing.acts.push(act);
        } else {
          objectiveBuckets.set(resolved.index, {
            index: resolved.index,
            label: resolved.label,
            text: resolved.text,
            acts: [act],
          });
        }
      }
    });

    const objectives: ChapterObjectiveEvaluation[] = Array.from(objectiveBuckets.values())
      .sort((a, b) => a.index - b.index)
      .map((bucket) => {
        const directScore = computeAverage(bucket.acts.map((a) => scoresMap[a.id]));
        const tpFmtScore = computeAverage(
          bucket.acts.filter((a) => isFormatifActivity(a)).map((a) => scoresMap[a.id]),
        );
        const tpSumScore = computeAverage(
          bucket.acts.filter((a) => isSumatifActivity(a)).map((a) => scoresMap[a.id]),
        );
        const gradedActivityCount = bucket.acts.filter((a) => {
          const val = scoresMap[a.id];
          return val !== null && val !== undefined && !Number.isNaN(val);
        }).length;

        const isDirectScore = directScore !== null;
        // Fall back to chapter aggregate ONLY when chapter has grades & no activities were individually tagged to this TP
        const effectiveScore = isDirectScore
          ? directScore
          : bucket.acts.length === 0
            ? aggScore
            : null;
        const { level, label } = classifyObjectiveMastery(effectiveScore, kkm);

        return {
          index: bucket.index,
          label: bucket.label,
          text: bucket.text,
          score: directScore,
          effectiveScore,
          isDirectScore,
          formatifScore: tpFmtScore,
          sumatifScore: tpSumScore,
          linkedActivityCount: bucket.acts.length,
          gradedActivityCount,
          belowKkm: effectiveScore !== null && effectiveScore < kkm,
          masteryLevel: level,
          statusLabel: label,
        };
      });

    // Ensure linkedObjectives includes defined TPs if activities didn't tag them
    if (objectiveSet.size === 0 && objectives.length > 0) {
      objectives.forEach((o) => objectiveSet.add(`${o.label}: ${o.text}`));
    }

    const cleanTitle = stripBabPrefix(ch.title);
    const shortLabel = `Bab ${idx + 1}`;
    const displayTitle = cleanTitle || formatBabText(ch.title) || shortLabel;
    const fullLabel = cleanTitle ? `${shortLabel} — ${cleanTitle}` : shortLabel;
    const chapterTpDescription = buildChapterTpDescription({
      shortLabel,
      title: displayTitle,
      fullLabel,
      chapterScore: aggScore,
      objectives,
      kkm,
    });

    return {
      chapterId: ch.id,
      orderNumber: idx + 1,
      shortLabel,
      title: displayTitle,
      fullLabel,
      score: aggScore,
      formatifScore,
      sumatifScore,
      linkedObjectives: Array.from(objectiveSet),
      objectives,
      chapterTpDescription,
      belowKkm: aggScore !== null && aggScore < kkm,
      isHighest: false,
      isLowest: false,
    };
  });

  const gradedPoints = rawPoints.filter(
    (p): p is ChapterEvaluationPoint & { score: number } => p.score !== null,
  );

  let highest: ChapterEvaluationPoint | null = null;
  let lowest: ChapterEvaluationPoint | null = null;
  let maxScore = -Infinity;
  let minScore = Infinity;

  for (const pt of gradedPoints) {
    if (pt.score > maxScore) {
      maxScore = pt.score;
      highest = pt;
    }
    if (pt.score < minScore) {
      minScore = pt.score;
      lowest = pt;
    }
  }

  const points = rawPoints.map((pt) => ({
    ...pt,
    isHighest:
      gradedPoints.length >= 2 && pt.score !== null && pt.score === maxScore && maxScore !== minScore,
    isLowest:
      gradedPoints.length >= 2 && pt.score !== null && pt.score === minScore && maxScore !== minScore,
  }));

  const averageScore = computeAverage(gradedPoints.map((p) => p.score));
  const spread =
    gradedPoints.length >= 2 ? Math.round((maxScore - minScore) * 10) / 10 : null;
  const belowKkmChapters = points.filter((p) => p.belowKkm);

  // Trend analysis across chronologically graded chapters
  let trend: ChapterTrendDirection = 'belum_cukup';
  if (gradedPoints.length >= 2) {
    const first = gradedPoints[0].score;
    const last = gradedPoints[gradedPoints.length - 1].score;
    const netDelta = last - first;

    let upSteps = 0;
    let downSteps = 0;
    for (let i = 1; i < gradedPoints.length; i += 1) {
      const diff = gradedPoints[i].score - gradedPoints[i - 1].score;
      if (diff >= 3) upSteps += 1;
      else if (diff <= -3) downSteps += 1;
    }

    if (spread !== null && spread <= 5) {
      trend = 'stabil';
    } else if (upSteps > 0 && downSteps > 0 && Math.abs(netDelta) < 6) {
      trend = 'fluktuatif';
    } else if (netDelta >= 4) {
      trend = 'meningkat';
    } else if (netDelta <= -4) {
      trend = 'menurun';
    } else if (spread !== null && spread > 10) {
      trend = 'fluktuatif';
    } else {
      trend = 'stabil';
    }
  }

  const formatifAverage = computeAverage(
    dailyActs.filter((a) => isFormatifActivity(a)).map((a) => scoresMap[a.id]),
  );
  const sumatifAverage = computeAverage(
    dailyActs.filter((a) => isSumatifActivity(a)).map((a) => scoresMap[a.id]),
  );

  const allObjectives = points.flatMap((pt) => pt.objectives);
  const evaluatedObjectives = allObjectives.filter((o) => o.effectiveScore !== null);
  const masteredObjectives = evaluatedObjectives.filter((o) => !o.belowKkm);
  const belowKkmObjectivesCount = evaluatedObjectives.filter((o) => o.belowKkm).length;

  return {
    points,
    stats: {
      totalChapters: points.length,
      gradedCount: gradedPoints.length,
      ungradedCount: points.length - gradedPoints.length,
      averageScore,
      formatifAverage,
      sumatifAverage,
      highest,
      lowest,
      belowKkmChapters,
      spread,
      trend,
      totalObjectives: allObjectives.length,
      evaluatedObjectives: evaluatedObjectives.length,
      masteredObjectives: masteredObjectives.length,
      belowKkmObjectivesCount,
    },
  };
}

/**
 * Generates an objective, data-driven learning progress evaluation from actual
 * attendance summary, per-chapter evaluation statistics, and synchronized TP (Tujuan Pembelajaran)
 * mapping against each Bab (Lingkup Materi).
 */
export function buildStudentEvaluationConclusion(params: {
  studentName: string;
  subjectName: string;
  kkm: number;
  attendance: AttendanceSummary;
  chapterStats: ChapterEvaluationStats;
  chapterPoints?: ChapterEvaluationPoint[];
}): StudentEvaluationConclusion {
  const { studentName, subjectName, kkm, attendance, chapterStats, chapterPoints = [] } = params;
  const hasAttendanceData = attendance.totalMeetings > 0 && attendance.score !== null;
  const hasGradeData = chapterStats.gradedCount > 0 && chapterStats.averageScore !== null;
  const hasSufficientData = hasAttendanceData && hasGradeData;

  const excusedCount = attendance.sakit + attendance.izin;
  const unexcusedCount = attendance.alpa + attendance.bolos;

  // A. Evaluasi Kehadiran
  let attendanceHeadline = 'Data kehadiran belum tercatat';
  let attendanceSummary =
    'Belum ada catatan pertemuan pada mata pelajaran ini, sehingga tingkat kehadiran dan kedisiplinan siswa belum dapat dievaluasi.';
  const attendanceDetailPoints: string[] = [];

  if (hasAttendanceData && attendance.score !== null) {
    const pctStr = `${attendance.score.toFixed(1)}%`;
    attendanceDetailPoints.push(
      `Tercatat hadir pada ${attendance.hadir} dari ${attendance.totalMeetings} pertemuan (persentase kehadiran ${pctStr} · kategori ${attendance.label}).`,
    );

    if (excusedCount > 0) {
      const parts: string[] = [];
      if (attendance.sakit > 0) parts.push(`${attendance.sakit} kali sakit`);
      if (attendance.izin > 0) parts.push(`${attendance.izin} kali izin`);
      attendanceDetailPoints.push(
        `Ketidakhadiran dengan keterangan tercatat sebanyak ${excusedCount} kali (${parts.join(' dan ')}).`,
      );
    } else {
      attendanceDetailPoints.push('Tidak terdapat catatan ketidakhadiran karena sakit maupun izin.');
    }

    if (unexcusedCount > 0) {
      const parts: string[] = [];
      if (attendance.alpa > 0) parts.push(`${attendance.alpa} kali alpa`);
      if (attendance.bolos > 0) parts.push(`${attendance.bolos} kali bolos`);
      attendanceDetailPoints.push(
        `Ketidakhadiran tanpa keterangan tercatat ${parts.join(' dan ')} — memerlukan perhatian khusus terkait kedisiplinan mengikuti pelajaran.`,
      );
    } else {
      attendanceDetailPoints.push(
        'Tidak ada catatan alpa maupun bolos, menunjukkan kedisiplinan kehadiran yang baik.',
      );
    }

    if (attendance.bolos > 0) {
      attendanceHeadline = 'Kedisiplinan kehadiran perlu pembinaan';
      attendanceSummary = `Persentase kehadiran berada di angka ${pctStr} dari ${attendance.totalMeetings} pertemuan, namun terdapat ${attendance.bolos} catatan bolos${
        attendance.alpa > 0 ? ` dan ${attendance.alpa} kali alpa` : ''
      }. Pembinaan kedisiplinan diperlukan agar siswa tidak tertinggal materi pembelajaran.`;
    } else if (attendance.alpa >= 3 || attendance.score < 70) {
      attendanceHeadline = 'Tingkat kehadiran perlu ditingkatkan';
      attendanceSummary = `Persentase kehadiran sebesar ${pctStr} (${attendance.label}) dari ${attendance.totalMeetings} pertemuan${
        attendance.alpa > 0 ? ` dengan ${attendance.alpa} catatan alpa` : ''
      }. Kehadiran yang lebih konsisten sangat dianjurkan untuk mendukung penguasaan materi.`;
    } else if (attendance.alpa > 0 || attendance.score < 85) {
      attendanceHeadline = 'Kehadiran cukup baik dengan catatan';
      attendanceSummary = `Siswa mencatat persentase kehadiran ${pctStr} (${attendance.label}) dari ${attendance.totalMeetings} pertemuan${
        attendance.alpa > 0
          ? `, dengan ${attendance.alpa} kali alpa yang perlu dihindari pada pertemuan berikutnya.`
          : excusedCount > 0
            ? `, dengan ketidakhadiran hanya karena alasan resmi (${excusedCount} kali sakit/izin).`
            : '.'
      }`;
    } else {
      attendanceHeadline = 'Kehadiran sangat baik dan disiplin';
      attendanceSummary = `Siswa mengikuti pembelajaran secara konsisten dengan persentase kehadiran ${pctStr} (${attendance.label}) dari ${attendance.totalMeetings} pertemuan dan tanpa catatan alpa maupun bolos.`;
    }
  }

  // B. Evaluasi Perkembangan Hasil Pembelajaran
  let learningHeadline = 'Data penilaian bab belum tersedia';
  let learningSummary =
    'Belum ada bab yang memiliki nilai penilaian pada mata pelajaran ini, sehingga perkembangan hasil belajar per bab belum dapat dievaluasi.';
  const learningDetailPoints: string[] = [];

  if (hasGradeData && chapterStats.averageScore !== null) {
    const avgStr = formatScoreNumber(chapterStats.averageScore);
    const { gradedCount, totalChapters, ungradedCount, highest, lowest, belowKkmChapters, spread, trend } =
      chapterStats;

    learningDetailPoints.push(
      `Sebanyak ${gradedCount} dari ${totalChapters} bab telah dinilai dengan rata-rata evaluasi bab sebesar ${avgStr}${
        ungradedCount > 0 ? ` (${ungradedCount} bab lainnya belum dinilai).` : '.'
      }`,
    );

    if (gradedCount === 1 && highest) {
      learningHeadline =
        highest.score !== null && highest.score >= kkm
          ? 'Capaian awal bab sudah memenuhi target belajar'
          : 'Capaian awal bab masih perlu pendampingan';
      learningSummary = `Baru 1 bab yang dinilai (${highest.shortLabel}: ${formatScoreNumber(highest.score)}). Tren perkembangan antarbab belum dapat diamati hingga penilaian bab berikutnya tersedia.`;
      if (highest.belowKkm) {
        learningDetailPoints.push(
          `${highest.fullLabel} memperoleh nilai ${formatScoreNumber(highest.score)}, masih di bawah batas ketuntasan (${kkm}) sehingga perlu penguatan materi.`,
        );
      } else {
        learningDetailPoints.push(
          `${highest.fullLabel} memperoleh nilai ${formatScoreNumber(highest.score)} dan sudah melampaui batas ketuntasan belajar (${kkm}).`,
        );
      }
    } else if (highest && lowest) {
      const trendMap: Record<ChapterTrendDirection, string> = {
        meningkat: 'menunjukkan tren meningkat dari bab awal ke bab terbaru',
        menurun: 'menunjukkan tren menurun pada bab-bab terbaru',
        stabil: 'relatif stabil dan konsisten antarbab',
        fluktuatif: 'cenderung fluktuatif antarbab',
        belum_cukup: 'belum cukup data untuk melihat tren',
      };

      const consistencyDesc =
        spread !== null && spread <= 6
          ? `Konsistensi belajar sangat baik (selisih tertinggi dan terendah hanya ${formatScoreNumber(spread)} poin).`
          : spread !== null && spread <= 15
            ? `Konsistensi hasil belajar cukup terjaga dengan rentang nilai ${formatScoreNumber(spread)} poin antarbab.`
            : spread !== null
              ? `Terdapat variasi capaian yang cukup lebar antarbab (rentang ${formatScoreNumber(spread)} poin).`
              : '';

      if (highest.chapterId === lowest.chapterId || highest.score === lowest.score) {
        learningDetailPoints.push(
          `Seluruh bab yang dinilai memperoleh capaian merata pada angka ${formatScoreNumber(highest.score)}.`,
        );
      } else {
        learningDetailPoints.push(
          `Pencapaian terbaik diraih pada ${highest.fullLabel} (${formatScoreNumber(highest.score)}), sedangkan capaian terendah pada ${lowest.fullLabel} (${formatScoreNumber(lowest.score)}).`,
        );
      }

      if (consistencyDesc) {
        learningDetailPoints.push(consistencyDesc);
      }

      if (belowKkmChapters.length > 0) {
        const names = belowKkmChapters
          .map((c) => `${c.shortLabel} (${formatScoreNumber(c.score)})`)
          .join(', ');
        learningDetailPoints.push(
          `Bab yang perlu ditingkatkan (di bawah KKM ${kkm}): ${names}.`,
        );
      } else {
        learningDetailPoints.push(
          `Seluruh bab yang sudah dinilai telah mencapai atau melampaui batas ketuntasan (${kkm}).`,
        );
      }

      if (belowKkmChapters.length === 0 && (trend === 'meningkat' || trend === 'stabil')) {
        learningHeadline =
          trend === 'meningkat'
            ? 'Perkembangan nilai meningkat dan seluruh bab tuntas'
            : 'Hasil belajar stabil dan konsisten di atas KKM';
      } else if (belowKkmChapters.length === 0 && trend === 'menurun') {
        learningHeadline = 'Seluruh bab tuntas, namun tren nilai sedikit menurun';
      } else if (belowKkmChapters.length > 0 && trend === 'meningkat') {
        learningHeadline = 'Ada peningkatan nilai, sebagian bab masih perlu penguatan';
      } else if (belowKkmChapters.length > 0) {
        learningHeadline = 'Beberapa bab masih membutuhkan penguatan materi';
      } else {
        learningHeadline = 'Capaian belajar cukup baik namun bervariasi antarbab';
      }

      learningSummary = `Perkembangan nilai per bab ${trendMap[trend]} dengan rata-rata evaluasi ${avgStr} dari ${gradedCount} bab yang dinilai. ${
        belowKkmChapters.length > 0
          ? `Fokus pendampingan disarankan pada ${belowKkmChapters.map((c) => c.shortLabel).join(', ')}.`
          : `Pertahankan ritme belajar yang sudah terbangun pada ${highest.shortLabel}.`
      }`;
    }
  }

  // C. Deskripsi Capaian Tujuan Pembelajaran (TP) & Keterkaitan Bab (Lingkup Materi)
  const tpChapterLinks: ChapterTpNarrativeLink[] = chapterPoints.map((pt) => ({
    chapterId: pt.chapterId,
    shortLabel: pt.shortLabel,
    title: pt.title,
    fullLabel: pt.fullLabel,
    chapterScore: pt.score,
    belowKkm: pt.belowKkm,
    objectives: pt.objectives,
    chapterNarrative: pt.chapterTpDescription,
  }));

  interface FlatTpItem {
    chapter: ChapterEvaluationPoint;
    objective: ChapterObjectiveEvaluation;
    score: number;
  }

  const allDefinedTps = chapterPoints.flatMap((ch) =>
    ch.objectives.map((objective) => ({ chapter: ch, objective })),
  );
  const evaluatedTps: FlatTpItem[] = allDefinedTps
    .filter(
      (item): item is { chapter: ChapterEvaluationPoint; objective: ChapterObjectiveEvaluation & { effectiveScore: number } } =>
        item.objective.effectiveScore !== null,
    )
    .map((item) => ({
      chapter: item.chapter,
      objective: item.objective,
      score: item.objective.effectiveScore,
    }));
  const passedTps = evaluatedTps.filter((item) => !item.objective.belowKkm);
  const weakTps = evaluatedTps.filter((item) => item.objective.belowKkm);
  const ungradedTps = allDefinedTps.filter((item) => item.objective.effectiveScore === null);
  const hasTpData = allDefinedTps.length > 0;

  let tpNarrativeHeadline = 'Belum ada Tujuan Pembelajaran (TP) yang tercatat';
  let tpNarrativeSummary =
    chapterPoints.length > 0
      ? `Belum ada rumusan Tujuan Pembelajaran (TP) pada bab-bab mata pelajaran ${subjectName}. Tambahkan TP pada setiap bab di modul Penilaian agar deskripsi capaian kompetensi tersusun otomatis dan sinkron dengan lingkup materi.`
      : `Belum ada bab (lingkup materi) maupun Tujuan Pembelajaran (TP) yang tercatat pada mata pelajaran ${subjectName}.`;
  const tpDetailPoints: string[] = [];

  if (hasTpData && evaluatedTps.length === 0) {
    tpNarrativeHeadline = 'Tujuan Pembelajaran siap dievaluasi setelah penilaian diinput';
    const chapterScopeSample = joinIndonesianList(
      chapterPoints.filter((c) => c.objectives.length > 0).map((c) => formatChapterScopePhrase(c)),
      3,
    );
    tpNarrativeSummary = `Tercatat ${allDefinedTps.length} Tujuan Pembelajaran (TP) yang tersebar pada lingkup materi ${chapterScopeSample}. Deskripsi penguasaan TP untuk ${studentName} akan terisi otomatis begitu nilai asesmen pada bab terkait diinput.`;
    tpDetailPoints.push(
      `Total ${allDefinedTps.length} TP pada ${chapterPoints.filter((c) => c.objectives.length > 0).length} bab masih berstatus belum dinilai.`,
    );
  } else if (hasTpData && evaluatedTps.length > 0) {
    const sortedBest = [...evaluatedTps].sort((a, b) => b.score - a.score);
    const sortedWeak = [...weakTps].sort((a, b) => a.score - b.score);
    const topItem = sortedBest[0];
    const secondBest = sortedBest.find(
      (item) =>
        !item.objective.belowKkm &&
        (item.chapter.chapterId !== topItem.chapter.chapterId ||
          item.objective.index !== topItem.objective.index),
    );

    const chaptersWithEvalTp = new Set(evaluatedTps.map((item) => item.chapter.chapterId)).size;

    if (weakTps.length === 0) {
      const topMastery = topItem.objective.masteryLevel;
      tpNarrativeHeadline =
        topMastery === 'sangat_baik'
          ? 'Penguasaan Tujuan Pembelajaran sangat baik dan selaras dengan lingkup materi'
          : 'Seluruh Tujuan Pembelajaran yang dinilai telah tercapai';

      const topPhrase = formatObjectivePhraseForNarrative(topItem.objective.text);
      const topScope = formatChapterScopePhrase(topItem.chapter);
      const masteryAdj =
        topMastery === 'sangat_baik'
          ? 'sangat baik'
          : topMastery === 'baik'
            ? 'baik'
            : 'tuntas';

      let secondarySentence = '';
      if (secondBest) {
        const secondPhrase = formatObjectivePhraseForNarrative(secondBest.objective.text);
        const secondScope = formatChapterScopePhrase(secondBest.chapter);
        if (secondBest.chapter.chapterId === topItem.chapter.chapterId) {
          secondarySentence = ` Penguasaan tersebut juga terdukung pada ${secondBest.objective.label} dalam ${secondPhrase} (${formatScoreNumber(secondBest.score)}).`;
        } else {
          secondarySentence = ` Pencapaian positif ini berlanjut pada lingkup materi ${secondScope}, khususnya dalam ${secondPhrase} (${formatScoreNumber(secondBest.score)}).`;
        }
      }

      const pendingNote =
        ungradedTps.length > 0
          ? ` Sebanyak ${ungradedTps.length} TP lainnya menunggu penilaian pada pertemuan berikutnya.`
          : '';

      tpNarrativeSummary = `Pada mata pelajaran ${subjectName}, ${studentName} menunjukkan penguasaan ${masteryAdj} dalam ${topPhrase} pada lingkup materi ${topScope} (nilai ${formatScoreNumber(topItem.score)}).${secondarySentence} Secara keseluruhan, ${passedTps.length} dari ${evaluatedTps.length} TP yang telah dievaluasi pada ${chaptersWithEvalTp} bab sudah memenuhi KKM (${kkm}).${pendingNote}`;
    } else if (passedTps.length > 0) {
      tpNarrativeHeadline = 'Sebagian Tujuan Pembelajaran tercapai, sebagian memerlukan penguatan';
      const bestPassed = [...passedTps].sort((a, b) => b.score - a.score)[0];
      const weakestItem = sortedWeak[0];

      const bestPhrase = formatObjectivePhraseForNarrative(bestPassed.objective.text);
      const bestScope = formatChapterScopePhrase(bestPassed.chapter);
      const weakPhrase = formatObjectivePhraseForNarrative(weakestItem.objective.text);
      const weakScope = formatChapterScopePhrase(weakestItem.chapter);

      const bestAdj =
        bestPassed.objective.masteryLevel === 'sangat_baik'
          ? 'sangat baik'
          : bestPassed.objective.masteryLevel === 'baik'
            ? 'baik'
            : 'cukup baik';

      const extraWeakNote =
        sortedWeak.length > 1
          ? ` Selain itu, terdapat ${sortedWeak.length - 1} TP lain yang juga perlu pendampingan lanjutan.`
          : '';

      tpNarrativeSummary = `Pada mata pelajaran ${subjectName}, ${studentName} menunjukkan penguasaan ${bestAdj} dalam ${bestPhrase} pada lingkup materi ${bestScope} (nilai ${formatScoreNumber(bestPassed.score)}). Namun demikian, siswa masih memerlukan bimbingan terarah dalam ${weakPhrase} pada lingkup materi ${weakScope} (nilai ${formatScoreNumber(weakestItem.score)}, di bawah KKM ${kkm}).${extraWeakNote} Hingga saat ini, ${passedTps.length} dari ${evaluatedTps.length} TP yang dinilai pada ${chaptersWithEvalTp} bab telah tuntas.`;
    } else {
      tpNarrativeHeadline = 'Tujuan Pembelajaran pada lingkup materi yang dinilai perlu pendampingan';
      const weakestItem = sortedWeak[0];
      const weakPhrase = formatObjectivePhraseForNarrative(weakestItem.objective.text);
      const weakScope = formatChapterScopePhrase(weakestItem.chapter);
      tpNarrativeSummary = `Pada mata pelajaran ${subjectName}, ${studentName} masih memerlukan pendampingan dan penguatan konsep, terutama dalam ${weakPhrase} pada lingkup materi ${weakScope} (nilai ${formatScoreNumber(weakestItem.score)}, di bawah KKM ${kkm}). Pengulangan latihan formatif secara bertahap pada ${chaptersWithEvalTp} bab terkait disarankan untuk membantu mencapai seluruh ${evaluatedTps.length} TP yang ditargetkan.`;
    }

    // Build structured TP-to-Bab detail points
    tpDetailPoints.push(
      `Ketercapaian TP: ${passedTps.length} dari ${evaluatedTps.length} TP yang dinilai tuntas (${allDefinedTps.length} TP tercatat pada ${chapterPoints.filter((c) => c.objectives.length > 0).length} bab)${
        ungradedTps.length > 0 ? `, dengan ${ungradedTps.length} TP belum dinilai.` : '.'
      }`,
    );

    if (passedTps.length > 0) {
      const topPassed = [...passedTps].sort((a, b) => b.score - a.score).slice(0, 2);
      const strengthLabels = topPassed.map(
        (item) =>
          `${item.chapter.shortLabel} (${item.chapter.title}) — ${item.objective.label}: ${formatObjectivePhraseForNarrative(item.objective.text)} (${formatScoreNumber(item.score)})`,
      );
      tpDetailPoints.push(`Kompetensi TP yang menonjol: ${strengthLabels.join('; ')}.`);
    }

    if (weakTps.length > 0) {
      const weakLabels = sortedWeak.slice(0, 3).map(
        (item) =>
          `${item.chapter.shortLabel} (${item.chapter.title}) — ${item.objective.label}: ${formatObjectivePhraseForNarrative(item.objective.text)} (${formatScoreNumber(item.score)})`,
      );
      tpDetailPoints.push(
        `TP yang perlu penguatan (di bawah KKM ${kkm}): ${weakLabels.join('; ')}.`,
      );
    }

    // Catch hidden TP gap inside a passing chapter!
    const hiddenGapChapters = chapterPoints.filter(
      (ch) =>
        ch.score !== null &&
        !ch.belowKkm &&
        ch.objectives.some((o) => o.isDirectScore && o.belowKkm),
    );
    if (hiddenGapChapters.length > 0) {
      const gapNotes = hiddenGapChapters.map((ch) => {
        const weakInCh = ch.objectives
          .filter((o) => o.isDirectScore && o.belowKkm)
          .map((o) => `${o.label} (${formatScoreNumber(o.score)})`)
          .join(', ');
        return `${ch.shortLabel} [nilai bab ${formatScoreNumber(ch.score)}, namun ${weakInCh} di bawah KKM]`;
      });
      tpDetailPoints.push(
        `Catatan sinkronisasi Bab–TP: meskipun rata-rata bab sudah tuntas, pendampingan spesifik tetap dibutuhkan pada ${gapNotes.join('; ')}.`,
      );
    }

    if (
      chapterStats.formatifAverage !== null &&
      chapterStats.sumatifAverage !== null
    ) {
      const diff = Math.round((chapterStats.sumatifAverage - chapterStats.formatifAverage) * 10) / 10;
      if (diff >= 3) {
        tpDetailPoints.push(
          `Sinkronisasi Formatif → Sumatif: peningkatan dari rata-rata Formatif (${formatScoreNumber(chapterStats.formatifAverage)}) ke Sumatif (${formatScoreNumber(chapterStats.sumatifAverage)}) menunjukkan proses penguasaan TP berjalan efektif.`,
        );
      } else if (diff <= -5) {
        tpDetailPoints.push(
          `Sinkronisasi Formatif → Sumatif: rata-rata Sumatif (${formatScoreNumber(chapterStats.sumatifAverage)}) lebih rendah dibanding Formatif (${formatScoreNumber(chapterStats.formatifAverage)}), sehingga perlu penguatan pemahaman konsep TP saat asesmen sumatif.`,
        );
      }
    }
  } else if (!hasTpData && hasGradeData && chapterStats.highest) {
    // Graceful fallback when chapters exist & are graded, but no TP has been written yet
    tpDetailPoints.push(
      `Belum ada teks TP yang diinput pada bab; pencapaian saat ini direkam pada tingkat lingkup materi (tertinggi ${chapterStats.highest.fullLabel}: ${formatScoreNumber(chapterStats.highest.score)}).`,
    );
  }

  // Ringkasan Kesimpulan Terpadu
  let overallHeadline = 'Evaluasi menyeluruh belum dapat disimpulkan';
  let overallSummary =
    'Data kehadiran maupun penilaian bab pada mata pelajaran ini belum mencukupi untuk menyusun kesimpulan perkembangan belajar secara menyeluruh. Evaluasi akan otomatis terbarui seiring pencatatan pertemuan dan penilaian bab.';

  const tpSyncClause =
    hasTpData && evaluatedTps.length > 0
      ? weakTps.length === 0
        ? ` Seluruh ${passedTps.length} TP pada lingkup materi yang dinilai telah tercapai.`
        : ` Dari ${evaluatedTps.length} TP yang dinilai, ${passedTps.length} TP telah tercapai dan ${weakTps.length} TP perlu penguatan pada bab terkait.`
      : '';

  if (hasAttendanceData && !hasGradeData) {
    overallHeadline = 'Evaluasi baru mencakup aspek kehadiran';
    overallSummary = `Catatan kehadiran ${studentName} pada ${subjectName} sudah tersedia (${attendance.score?.toFixed(1)}% dari ${attendance.totalMeetings} pertemuan), namun penilaian bab belum tercatat sehingga evaluasi perkembangan belajar secara menyeluruh belum dapat disimpulkan.`;
  } else if (!hasAttendanceData && hasGradeData) {
    overallHeadline = 'Evaluasi baru mencakup aspek hasil belajar';
    overallSummary = `Hasil penilaian ${chapterStats.gradedCount} bab pada ${subjectName} sudah tersedia (rata-rata evaluasi ${formatScoreNumber(chapterStats.averageScore)}), namun catatan kehadiran belum tersedia sehingga kesimpulan menyeluruh belum dapat disusun.${tpSyncClause}`;
  } else if (hasSufficientData && attendance.score !== null && chapterStats.averageScore !== null) {
    const goodAttendance = attendance.score >= 80 && unexcusedCount === 0;
    const lowAttendanceOrDiscipline = attendance.score < 70 || attendance.bolos > 0 || attendance.alpa >= 3;
    const allChaptersPassing = chapterStats.belowKkmChapters.length === 0;

    if (goodAttendance && allChaptersPassing) {
      overallHeadline = 'Perkembangan belajar berjalan sangat baik';
      overallSummary = `${studentName} menunjukkan kedisiplinan kehadiran yang baik (${attendance.score.toFixed(1)}%) sejalan dengan penguasaan materi per bab pada ${subjectName} (rata-rata evaluasi ${formatScoreNumber(chapterStats.averageScore)} tanpa bab di bawah KKM).${tpSyncClause} Pertahankan konsistensi kehadiran dan belajar untuk bab-bab berikutnya.`;
    } else if (goodAttendance && !allChaptersPassing) {
      overallHeadline = 'Kehadiran baik, perlu penguatan pada bab tertentu';
      overallSummary = `Kedisiplinan kehadiran ${studentName} sudah baik (${attendance.score.toFixed(1)}%), namun pemahaman pada ${chapterStats.belowKkmChapters.map((c) => c.shortLabel).join(', ')} masih perlu diperkuat.${tpSyncClause} Pendampingan materi terarah pada bab dan TP terkait berpotensi cepat meningkatkan capaian belajar.`;
    } else if (lowAttendanceOrDiscipline && !allChaptersPassing) {
      overallHeadline = 'Memerlukan perhatian pada kehadiran dan penguasaan materi';
      overallSummary = `Catatan kehadiran (${attendance.score.toFixed(1)}%${
        unexcusedCount > 0 ? `, dengan ${attendance.alpa} alpa dan ${attendance.bolos} bolos` : ''
      }) serta adanya bab di bawah KKM (${chapterStats.belowKkmChapters.map((c) => c.shortLabel).join(', ')}) menunjukkan perlunya pembinaan kedisiplinan sekaligus pendampingan belajar secara bersamaan.${tpSyncClause}`;
    } else if (lowAttendanceOrDiscipline && allChaptersPassing) {
      overallHeadline = 'Capaian bab baik, namun kedisiplinan kehadiran perlu dibenahi';
      overallSummary = `Secara akademik ${studentName} mampu menuntaskan bab yang dinilai (rata-rata evaluasi ${formatScoreNumber(chapterStats.averageScore)}), namun aspek kehadiran (${attendance.score.toFixed(1)}%${
        unexcusedCount > 0 ? `, ${attendance.alpa} alpa, ${attendance.bolos} bolos` : ''
      }) perlu segera diperbaiki agar tidak menghambat kelanjutan belajar.${tpSyncClause}`;
    } else {
      overallHeadline = 'Perkembangan belajar cukup baik dan masih dapat dioptimalkan';
      overallSummary = `${studentName} mencatat kehadiran ${attendance.score.toFixed(1)}% dan rata-rata evaluasi ${formatScoreNumber(chapterStats.averageScore)} dari ${chapterStats.gradedCount} bab pada ${subjectName}.${tpSyncClause} Peningkatan konsistensi kehadiran dan penguatan pada ${
        chapterStats.lowest ? chapterStats.lowest.shortLabel : 'bab berjalan'
      } akan membantu mencapai hasil belajar yang lebih optimal.`;
    }
  }

  return {
    hasSufficientData,
    attendanceHeadline,
    attendanceSummary,
    attendanceDetailPoints,
    learningHeadline,
    learningSummary,
    learningDetailPoints,
    hasTpData,
    tpNarrativeHeadline,
    tpNarrativeSummary,
    tpDetailPoints,
    tpChapterLinks,
    overallHeadline,
    overallSummary,
  };
}

export type AssessmentDisciplineLabel =
  | 'Sangat Disiplin'
  | 'Disiplin'
  | 'Cukup'
  | 'Perlu Pembinaan'
  | 'Belum Ada Data';

export interface PresentWithoutAssessmentItem {
  activityId: string;
  title: string;
  date: string;
  dateFormatted: string;
  dayName: string;
  activityTypeLabel: string;
  meetingNumber: number | null;
  reason: 'empty' | 'zero';
}

export interface ActivityTypeSubDetailItem {
  label: string;
  totalCount: number;
  completedCount: number;
  completionRate: number;
  averageScore: number | null;
  presentMissedCount: number;
}

export interface ActivityTypeRateItem {
  typeKey: string;
  label: string;
  totalCount: number;
  completedCount: number;
  missingCount: number;
  completionRate: number;
  averageScore: number | null;
  presentMissedCount: number;
  subDetails?: ActivityTypeSubDetailItem[];
}

export interface AssessmentDisciplineSummary {
  totalAssessments: number;
  completedAssessments: number;
  missingAssessments: number;
  belowKkmAssessments: number;
  participationRate: number | null;
  disciplineLabel: AssessmentDisciplineLabel;
  syncedAssessmentCount: number;
  presentFollowedCount: number;
  presentWithoutAssessmentCount: number;
  presentComplianceRate: number | null;
  presentWithoutAssessmentItems: PresentWithoutAssessmentItem[];
  activityTypeRates: ActivityTypeRateItem[];
}

export const ASSESSMENT_DISCIPLINE_TEXT_CLASS: Record<AssessmentDisciplineLabel, string> = {
  'Sangat Disiplin': 'text-emerald-700 dark:text-emerald-400',
  Disiplin: 'text-teal-700 dark:text-teal-400',
  Cukup: 'text-amber-700 dark:text-amber-400',
  'Perlu Pembinaan': 'text-rose-700 dark:text-rose-400',
  'Belum Ada Data': 'text-slate-400 dark:text-slate-500',
};

const ACTIVITY_TYPE_ORDER: Record<string, number> = {
  'Ulangan Harian': 0,
  'Tugas Individu': 1,
  'Tugas Praktik': 2,
  'Tanya Jawab': 3,
  'Tugas Kelompok': 4,
  'Lain-lain': 5,
  'Mid & Semester': 90,
  'Mid Semester': 90,
  Semester: 91,
};

function resolveActivityTypeDisplayLabel(act: LearningActivity): string {
  if (act.activityType === 'Lain-lain' && act.customTypeLabel?.trim()) {
    return act.customTypeLabel.trim();
  }
  return act.activityType;
}

function resolveActivityTypeRateBucket(act: LearningActivity): {
  key: string;
  label: string;
  subDetailLabel?: string;
} {
  if (
    act.category === 'mid_semester' ||
    act.activityType === 'Mid Semester' ||
    act.category === 'semester' ||
    act.activityType === 'Semester'
  ) {
    return { key: 'Mid & Semester', label: 'Mid & Semester' };
  }
  if (act.activityType === 'Lain-lain') {
    const customLabel = act.customTypeLabel?.trim();
    return {
      key: 'Lain-lain',
      label: 'Lain-lain',
      subDetailLabel: customLabel || act.title?.trim() || 'Tanpa keterangan khusus',
    };
  }
  return { key: act.activityType, label: act.activityType };
}

/**
 * Synchronizes attendance sessions ('H' / Hadir) with learning activities on the exact same date
 * (YYYY-MM-DD) to measure assessment discipline, detect students who were present in class yet
 * did not participate in an assessment on that date, and calculate completion rates per activity type.
 */
export function buildAssessmentDisciplineSummary(params: {
  studentId: string;
  sessions: AttendanceSession[];
  activities: LearningActivity[];
  studentGrades: Record<string, number | null> | undefined;
  kkm: number;
}): AssessmentDisciplineSummary {
  const { studentId, sessions, activities, studentGrades, kkm } = params;
  const scoresMap = studentGrades || {};

  // Build map of dates where the student was marked Hadir ('H')
  const presentMeetingByDate = new Map<string, number | null>();
  for (const sess of sessions) {
    if (!sess.date) continue;
    const status = sess.records?.[studentId];
    if (status === 'H') {
      if (!presentMeetingByDate.has(sess.date)) {
        presentMeetingByDate.set(sess.date, sess.meetingNumber ?? null);
      }
    }
  }

  const sortedActivities = [...activities].sort((a, b) => {
    const dateCmp = (a.date || '').localeCompare(b.date || '');
    if (dateCmp !== 0) return dateCmp;
    return (a.orderIndex ?? 0) - (b.orderIndex ?? 0);
  });

  let completedAssessments = 0;
  let belowKkmAssessments = 0;
  let syncedAssessmentCount = 0;
  const presentWithoutAssessmentItems: PresentWithoutAssessmentItem[] = [];

  type SubBucket = {
    label: string;
    totalCount: number;
    completedCount: number;
    scores: (number | null | undefined)[];
    presentMissedCount: number;
  };

  const typeBuckets = new Map<
    string,
    {
      label: string;
      totalCount: number;
      completedCount: number;
      scores: (number | null | undefined)[];
      presentMissedCount: number;
      subBuckets: Map<string, SubBucket>;
    }
  >();

  for (const act of sortedActivities) {
    const rawScore = scoresMap[act.id];
    const isCompleted =
      typeof rawScore === 'number' && !Number.isNaN(rawScore) && rawScore > 0;
    const isBelowKkm = isCompleted && rawScore < kkm;

    if (isCompleted) {
      completedAssessments += 1;
      if (isBelowKkm) belowKkmAssessments += 1;
    }

    const typeLabel = resolveActivityTypeDisplayLabel(act);
    const rateBucketInfo = resolveActivityTypeRateBucket(act);
    const bucket = typeBuckets.get(rateBucketInfo.key) || {
      label: rateBucketInfo.label,
      totalCount: 0,
      completedCount: 0,
      scores: [],
      presentMissedCount: 0,
      subBuckets: new Map<string, SubBucket>(),
    };
    bucket.totalCount += 1;
    if (isCompleted) {
      bucket.completedCount += 1;
      bucket.scores.push(rawScore);
    }

    let subBucket: SubBucket | null = null;
    if (rateBucketInfo.subDetailLabel) {
      subBucket = bucket.subBuckets.get(rateBucketInfo.subDetailLabel) || {
        label: rateBucketInfo.subDetailLabel,
        totalCount: 0,
        completedCount: 0,
        scores: [],
        presentMissedCount: 0,
      };
      subBucket.totalCount += 1;
      if (isCompleted) {
        subBucket.completedCount += 1;
        subBucket.scores.push(rawScore);
      }
      bucket.subBuckets.set(rateBucketInfo.subDetailLabel, subBucket);
    }

    const wasPresentSameDate = Boolean(act.date && presentMeetingByDate.has(act.date));
    if (wasPresentSameDate) {
      syncedAssessmentCount += 1;
      if (!isCompleted) {
        bucket.presentMissedCount += 1;
        if (subBucket) {
          subBucket.presentMissedCount += 1;
        }
        presentWithoutAssessmentItems.push({
          activityId: act.id,
          title: act.title,
          date: act.date,
          dateFormatted: formatShortDateId(act.date),
          dayName: act.dayName || '',
          activityTypeLabel: typeLabel,
          meetingNumber: presentMeetingByDate.get(act.date) ?? null,
          reason: rawScore === 0 ? 'zero' : 'empty',
        });
      }
    }

    typeBuckets.set(rateBucketInfo.key, bucket);
  }

  const totalAssessments = sortedActivities.length;
  const missingAssessments = Math.max(0, totalAssessments - completedAssessments);
  const participationRate =
    totalAssessments > 0
      ? Math.round((completedAssessments / totalAssessments) * 1000) / 10
      : null;

  const presentWithoutAssessmentCount = presentWithoutAssessmentItems.length;
  const presentFollowedCount = Math.max(
    0,
    syncedAssessmentCount - presentWithoutAssessmentCount,
  );
  const presentComplianceRate =
    syncedAssessmentCount > 0
      ? Math.round((presentFollowedCount / syncedAssessmentCount) * 1000) / 10
      : null;

  let disciplineLabel: AssessmentDisciplineLabel = 'Belum Ada Data';
  if (participationRate !== null) {
    if (participationRate >= 90 && presentWithoutAssessmentCount === 0) {
      disciplineLabel = 'Sangat Disiplin';
    } else if (participationRate >= 80 && presentWithoutAssessmentCount <= 1) {
      disciplineLabel = 'Disiplin';
    } else if (participationRate >= 65) {
      disciplineLabel = 'Cukup';
    } else {
      disciplineLabel = 'Perlu Pembinaan';
    }
  }

  const activityTypeRates: ActivityTypeRateItem[] = Array.from(typeBuckets.entries())
    .map(([typeKey, b]) => {
      const subDetails: ActivityTypeSubDetailItem[] | undefined =
        b.subBuckets.size > 0
          ? Array.from(b.subBuckets.values())
              .map((sb) => ({
                label: sb.label,
                totalCount: sb.totalCount,
                completedCount: sb.completedCount,
                completionRate:
                  sb.totalCount > 0
                    ? Math.round((sb.completedCount / sb.totalCount) * 1000) / 10
                    : 0,
                averageScore: computeAverage(sb.scores),
                presentMissedCount: sb.presentMissedCount,
              }))
              .sort((a, c) => a.label.localeCompare(c.label, 'id'))
          : undefined;

      return {
        typeKey,
        label: b.label,
        totalCount: b.totalCount,
        completedCount: b.completedCount,
        missingCount: Math.max(0, b.totalCount - b.completedCount),
        completionRate:
          b.totalCount > 0 ? Math.round((b.completedCount / b.totalCount) * 1000) / 10 : 0,
        averageScore: computeAverage(b.scores),
        presentMissedCount: b.presentMissedCount,
        ...(subDetails ? { subDetails } : {}),
      };
    })
    .sort((a, b) => {
      const orderA = ACTIVITY_TYPE_ORDER[a.label] ?? 50;
      const orderB = ACTIVITY_TYPE_ORDER[b.label] ?? 50;
      if (orderA !== orderB) return orderA - orderB;
      return a.label.localeCompare(b.label, 'id');
    });

  return {
    totalAssessments,
    completedAssessments,
    missingAssessments,
    belowKkmAssessments,
    participationRate,
    disciplineLabel,
    syncedAssessmentCount,
    presentFollowedCount,
    presentWithoutAssessmentCount,
    presentComplianceRate,
    presentWithoutAssessmentItems,
    activityTypeRates,
  };
}
