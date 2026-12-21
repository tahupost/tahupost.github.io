import {
  AttendanceLabel,
  AttendanceStatus,
  AttendanceSummary,
  Chapter,
  LearningActivity,
  computeAverage,
  formatBabText,
  isDailyActivity,
  isFormatifActivity,
  isSumatifActivity,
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
}

export interface StudentEvaluationConclusion {
  hasSufficientData: boolean;
  attendanceHeadline: string;
  attendanceSummary: string;
  attendanceDetailPoints: string[];
  learningHeadline: string;
  learningSummary: string;
  learningDetailPoints: string[];
  overallHeadline: string;
  overallSummary: string;
}

export function formatScoreNumber(score: number | null): string {
  if (score === null || Number.isNaN(score)) return 'Belum dinilai';
  return Number.isInteger(score) ? String(score) : score.toFixed(1);
}

/**
 * Computes one aggregate score per chapter using the exact existing system rule:
 * computeAverage(dailyActivitiesOfChapter.map((a) => studentGrades[a.id])).
 * Never replaces ungraded chapters with 0.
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
    const objectiveSet = new Set<string>();
    chActs.forEach((act) => {
      const resolved = resolveActivityObjective(act, ch);
      if (resolved) {
        objectiveSet.add(`TP ${resolved.index + 1}: ${resolved.text}`);
      }
    });
    const cleanTitle = stripBabPrefix(ch.title);
    const shortLabel = `Bab ${idx + 1}`;
    const displayTitle = cleanTitle || formatBabText(ch.title) || shortLabel;
    const fullLabel = cleanTitle ? `${shortLabel} — ${cleanTitle}` : shortLabel;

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
    },
  };
}

/**
 * Generates an objective, data-driven learning progress evaluation from actual
 * attendance summary and per-chapter evaluation statistics.
 */
export function buildStudentEvaluationConclusion(params: {
  studentName: string;
  subjectName: string;
  kkm: number;
  attendance: AttendanceSummary;
  chapterStats: ChapterEvaluationStats;
}): StudentEvaluationConclusion {
  const { studentName, subjectName, kkm, attendance, chapterStats } = params;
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

  // Ringkasan Kesimpulan Terpadu
  let overallHeadline = 'Evaluasi menyeluruh belum dapat disimpulkan';
  let overallSummary =
    'Data kehadiran maupun penilaian bab pada mata pelajaran ini belum mencukupi untuk menyusun kesimpulan perkembangan belajar secara menyeluruh. Evaluasi akan otomatis terbarui seiring pencatatan pertemuan dan penilaian bab.';

  if (hasAttendanceData && !hasGradeData) {
    overallHeadline = 'Evaluasi baru mencakup aspek kehadiran';
    overallSummary = `Catatan kehadiran ${studentName} pada ${subjectName} sudah tersedia (${attendance.score?.toFixed(1)}% dari ${attendance.totalMeetings} pertemuan), namun penilaian bab belum tercatat sehingga evaluasi perkembangan belajar secara menyeluruh belum dapat disimpulkan.`;
  } else if (!hasAttendanceData && hasGradeData) {
    overallHeadline = 'Evaluasi baru mencakup aspek hasil belajar';
    overallSummary = `Hasil penilaian ${chapterStats.gradedCount} bab pada ${subjectName} sudah tersedia (rata-rata evaluasi ${formatScoreNumber(chapterStats.averageScore)}), namun catatan kehadiran belum tersedia sehingga kesimpulan menyeluruh belum dapat disusun.`;
  } else if (hasSufficientData && attendance.score !== null && chapterStats.averageScore !== null) {
    const goodAttendance = attendance.score >= 80 && unexcusedCount === 0;
    const lowAttendanceOrDiscipline = attendance.score < 70 || attendance.bolos > 0 || attendance.alpa >= 3;
    const allChaptersPassing = chapterStats.belowKkmChapters.length === 0;

    if (goodAttendance && allChaptersPassing) {
      overallHeadline = 'Perkembangan belajar berjalan sangat baik';
      overallSummary = `${studentName} menunjukkan kedisiplinan kehadiran yang baik (${attendance.score.toFixed(1)}%) sejalan dengan penguasaan materi per bab pada ${subjectName} (rata-rata evaluasi ${formatScoreNumber(chapterStats.averageScore)} tanpa bab di bawah KKM). Pertahankan konsistensi kehadiran dan belajar untuk bab-bab berikutnya.`;
    } else if (goodAttendance && !allChaptersPassing) {
      overallHeadline = 'Kehadiran baik, perlu penguatan pada bab tertentu';
      overallSummary = `Kedisiplinan kehadiran ${studentName} sudah baik (${attendance.score.toFixed(1)}%), namun pemahaman pada ${chapterStats.belowKkmChapters.map((c) => c.shortLabel).join(', ')} masih perlu diperkuat. Pendampingan materi terarah pada bab tersebut berpotensi cepat meningkatkan capaian belajar.`;
    } else if (lowAttendanceOrDiscipline && !allChaptersPassing) {
      overallHeadline = 'Memerlukan perhatian pada kehadiran dan penguasaan materi';
      overallSummary = `Catatan kehadiran (${attendance.score.toFixed(1)}%${
        unexcusedCount > 0 ? `, dengan ${attendance.alpa} alpa dan ${attendance.bolos} bolos` : ''
      }) serta adanya bab di bawah KKM (${chapterStats.belowKkmChapters.map((c) => c.shortLabel).join(', ')}) menunjukkan perlunya pembinaan kedisiplinan sekaligus pendampingan belajar secara bersamaan.`;
    } else if (lowAttendanceOrDiscipline && allChaptersPassing) {
      overallHeadline = 'Capaian bab baik, namun kedisiplinan kehadiran perlu dibenahi';
      overallSummary = `Secara akademik ${studentName} mampu menuntaskan bab yang dinilai (rata-rata evaluasi ${formatScoreNumber(chapterStats.averageScore)}), namun aspek kehadiran (${attendance.score.toFixed(1)}%${
        unexcusedCount > 0 ? `, ${attendance.alpa} alpa, ${attendance.bolos} bolos` : ''
      }) perlu segera diperbaiki agar tidak menghambat kelanjutan belajar.`;
    } else {
      overallHeadline = 'Perkembangan belajar cukup baik dan masih dapat dioptimalkan';
      overallSummary = `${studentName} mencatat kehadiran ${attendance.score.toFixed(1)}% dan rata-rata evaluasi ${formatScoreNumber(chapterStats.averageScore)} dari ${chapterStats.gradedCount} bab pada ${subjectName}. Peningkatan konsistensi kehadiran dan penguatan pada ${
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
    overallHeadline,
    overallSummary,
  };
}
