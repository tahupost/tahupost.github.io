import {
  GradingPolicySettings,
  LearningActivity,
  getTodayIsoDate,
  isMidSemesterActivity,
  isSemesterExamActivity,
} from '../types/academic';
import {
  addCalendarDays,
  diffCalendarDays,
  formatLongDateWithDayId,
  isValidIsoDate,
} from './remedialSchedule';

export const GRADING_POLICY_DOC_ID = 'grading_policy';

export const MAX_LATE_SUBMISSION_DAYS = 3;

export const DEFAULT_GRADING_POLICY: GradingPolicySettings = {
  id: GRADING_POLICY_DOC_ID,
  lockEnabled: true,
  lateDay1MaxScore: 90,
  lateDay2MaxScore: 85,
  lateDay3MaxScore: 80,
  susulanMinScore: 75,
  susulanMaxScore: 80,
  remedialMaxScore: 75,
  updatedBy: '',
};

export type ActivityPolicyTier =
  | 'unlocked_by_admin'
  | 'on_time'
  | 'late_1'
  | 'late_2'
  | 'late_3'
  | 'locked';

export interface ActivityGradingPolicyStatus {
  daysLate: number;
  assessmentKindLabel: string;
  lockEnabled: boolean;
  isPastDeadline: boolean;
  isLockedForTeacher: boolean;
  maxAllowedScore: number | null; // null when locked (> 3 days & lockEnabled)
  tier: ActivityPolicyTier;
  shortBadge: string;
  deadlineDateIso: string;
  lockReasonTitle: string;
  lockReasonSummary: string;
  lockReasonDetail: string;
  lockContactHint: string;
}

export function clampScoreBound(value: unknown, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(Math.min(100, Math.max(0, num)) * 10) / 10;
}

export function normalizeGradingPolicy(
  raw?: Partial<GradingPolicySettings> | null,
): GradingPolicySettings {
  const susulanMin = clampScoreBound(
    raw?.susulanMinScore,
    DEFAULT_GRADING_POLICY.susulanMinScore,
  );
  const rawSusulanMax = clampScoreBound(
    raw?.susulanMaxScore,
    DEFAULT_GRADING_POLICY.susulanMaxScore,
  );
  const susulanMax = Math.max(susulanMin, rawSusulanMax);

  return {
    id: GRADING_POLICY_DOC_ID,
    lockEnabled:
      typeof raw?.lockEnabled === 'boolean'
        ? raw.lockEnabled
        : DEFAULT_GRADING_POLICY.lockEnabled,
    lateDay1MaxScore: clampScoreBound(
      raw?.lateDay1MaxScore,
      DEFAULT_GRADING_POLICY.lateDay1MaxScore,
    ),
    lateDay2MaxScore: clampScoreBound(
      raw?.lateDay2MaxScore,
      DEFAULT_GRADING_POLICY.lateDay2MaxScore,
    ),
    lateDay3MaxScore: clampScoreBound(
      raw?.lateDay3MaxScore,
      DEFAULT_GRADING_POLICY.lateDay3MaxScore,
    ),
    susulanMinScore: susulanMin,
    susulanMaxScore: susulanMax,
    remedialMaxScore: clampScoreBound(
      raw?.remedialMaxScore,
      DEFAULT_GRADING_POLICY.remedialMaxScore,
    ),
    updatedBy: typeof raw?.updatedBy === 'string' ? raw.updatedBy : '',
    createdAt: raw?.createdAt,
    updatedAt: raw?.updatedAt,
  };
}

export function resolveActivityAssessmentKindLabel(activity: LearningActivity): string {
  if (isMidSemesterActivity(activity)) {
    return 'Sumatif Tengah Semester (UTS)';
  }
  if (isSemesterExamActivity(activity)) {
    return 'Sumatif Akhir Semester (UAS)';
  }
  if (activity.assessmentCategory === 'sumatif') {
    return 'Asesmen Sumatif';
  }
  return 'Asesmen Formatif';
}

export function evaluateActivityGradingPolicy(
  activity: LearningActivity,
  policy: GradingPolicySettings,
  todayIso: string = getTodayIsoDate(),
): ActivityGradingPolicyStatus {
  const assessmentKindLabel = resolveActivityAssessmentKindLabel(activity);
  const hasValidDate = isValidIsoDate(activity.date);
  const rawDiff = hasValidDate ? diffCalendarDays(activity.date, todayIso) : 0;
  const daysLate = Math.max(0, rawDiff);
  const deadlineDateIso = hasValidDate
    ? addCalendarDays(activity.date, MAX_LATE_SUBMISSION_DAYS)
    : '';
  const isPastDeadline = daysLate > MAX_LATE_SUBMISSION_DAYS;

  const formattedActivityDate = hasValidDate
    ? formatLongDateWithDayId(activity.date)
    : activity.date || '-';
  const formattedDeadlineDate = deadlineDateIso
    ? formatLongDateWithDayId(deadlineDateIso)
    : '-';

  const lockReasonTitle = 'Perubahan Nilai Asesmen Terkunci';
  const lockReasonSummary = `Pengeditan nilai untuk "${activity.title}" (${assessmentKindLabel}) tidak dapat dilakukan karena telah melewati batas maksimal keterlambatan ${MAX_LATE_SUBMISSION_DAYS} hari dari tanggal asesmen.`;
  const lockReasonDetail = `Asesmen ini tercatat pada ${formattedActivityDate} (${daysLate} hari yang lalu), dengan batas akhir penginputan/pengeditan nilai keterlambatan pada ${formattedDeadlineDate}. Aturan penguncian ini berlaku untuk seluruh asesmen formatif maupun sumatif sesuai kebijakan penilaian sekolah.`;
  const lockContactHint =
    'Hubungi Admin Sekolah untuk menonaktifkan sementara fitur Kunci Asesmen pada Dasbor Kebijakan Nilai apabila diperlukan pembukaan akses pengeditan yang telah melewati batas waktu.';

  if (!policy.lockEnabled) {
    return {
      daysLate,
      assessmentKindLabel,
      lockEnabled: false,
      isPastDeadline,
      isLockedForTeacher: false,
      maxAllowedScore: 100,
      tier: 'unlocked_by_admin',
      shortBadge: 'Kunci Nonaktif · Maks 100',
      deadlineDateIso,
      lockReasonTitle,
      lockReasonSummary,
      lockReasonDetail,
      lockContactHint,
    };
  }

  if (daysLate <= 0) {
    return {
      daysLate: 0,
      assessmentKindLabel,
      lockEnabled: true,
      isPastDeadline: false,
      isLockedForTeacher: false,
      maxAllowedScore: 100,
      tier: 'on_time',
      shortBadge: 'Tepat Waktu · Maks 100',
      deadlineDateIso,
      lockReasonTitle,
      lockReasonSummary,
      lockReasonDetail,
      lockContactHint,
    };
  }

  if (daysLate === 1) {
    return {
      daysLate,
      assessmentKindLabel,
      lockEnabled: true,
      isPastDeadline: false,
      isLockedForTeacher: false,
      maxAllowedScore: policy.lateDay1MaxScore,
      tier: 'late_1',
      shortBadge: `H+1 · Maks ${policy.lateDay1MaxScore}`,
      deadlineDateIso,
      lockReasonTitle,
      lockReasonSummary,
      lockReasonDetail,
      lockContactHint,
    };
  }

  if (daysLate === 2) {
    return {
      daysLate,
      assessmentKindLabel,
      lockEnabled: true,
      isPastDeadline: false,
      isLockedForTeacher: false,
      maxAllowedScore: policy.lateDay2MaxScore,
      tier: 'late_2',
      shortBadge: `H+2 · Maks ${policy.lateDay2MaxScore}`,
      deadlineDateIso,
      lockReasonTitle,
      lockReasonSummary,
      lockReasonDetail,
      lockContactHint,
    };
  }

  if (daysLate === 3) {
    return {
      daysLate,
      assessmentKindLabel,
      lockEnabled: true,
      isPastDeadline: false,
      isLockedForTeacher: false,
      maxAllowedScore: policy.lateDay3MaxScore,
      tier: 'late_3',
      shortBadge: `H+3 · Maks ${policy.lateDay3MaxScore}`,
      deadlineDateIso,
      lockReasonTitle,
      lockReasonSummary,
      lockReasonDetail,
      lockContactHint,
    };
  }

  return {
    daysLate,
    assessmentKindLabel,
    lockEnabled: true,
    isPastDeadline: true,
    isLockedForTeacher: true,
    maxAllowedScore: null,
    tier: 'locked',
    shortBadge: `Terkunci (H+${daysLate})`,
    deadlineDateIso,
    lockReasonTitle,
    lockReasonSummary,
    lockReasonDetail,
    lockContactHint,
  };
}

export function validateGradingPolicyInput(input: {
  lateDay1MaxScore: number;
  lateDay2MaxScore: number;
  lateDay3MaxScore: number;
  susulanMinScore: number;
  susulanMaxScore: number;
  remedialMaxScore: number;
}): string | null {
  const fields: { label: string; value: number }[] = [
    { label: 'Batas nilai maksimal terlambat 1 hari', value: input.lateDay1MaxScore },
    { label: 'Batas nilai maksimal terlambat 2 hari', value: input.lateDay2MaxScore },
    { label: 'Batas nilai maksimal terlambat 3 hari', value: input.lateDay3MaxScore },
    { label: 'Nilai minimal asesmen susulan', value: input.susulanMinScore },
    { label: 'Nilai maksimal asesmen susulan', value: input.susulanMaxScore },
    { label: 'Nilai maksimal remedial UTS/UAS', value: input.remedialMaxScore },
  ];

  for (const field of fields) {
    if (!Number.isFinite(field.value) || field.value < 0 || field.value > 100) {
      return `${field.label} harus berupa angka antara 0 hingga 100.`;
    }
  }

  if (input.susulanMinScore > input.susulanMaxScore) {
    return 'Nilai minimal asesmen susulan tidak boleh lebih besar dari nilai maksimal asesmen susulan.';
  }

  return null;
}
