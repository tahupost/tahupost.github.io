import {
  GradingLockOverride,
  GradingPolicySettings,
  LearningActivity,
  getTodayIsoDate,
  isMidSemesterActivity,
  isSemesterExamActivity,
  resolveSumatifScope,
} from '../types/academic';
import {
  addCalendarDays,
  diffCalendarDays,
  formatLongDateWithDayId,
  isValidIsoDate,
} from './remedialSchedule';

export const GRADING_POLICY_DOC_ID = 'grading_policy';

export const MIN_LATE_SUBMISSION_DAYS = 1;
export const MAX_CONFIGURABLE_LATE_DAYS = 30;
export const DEFAULT_MAX_LATE_DAYS = 3;
export const MAX_LATE_SUBMISSION_DAYS = DEFAULT_MAX_LATE_DAYS;

export const DEFAULT_LATE_DAY_MAX_SCORES = [90, 85, 80];

export const DEFAULT_GRADING_POLICY: GradingPolicySettings = {
  id: GRADING_POLICY_DOC_ID,
  lockEnabled: true,
  maxLateDays: DEFAULT_MAX_LATE_DAYS,
  lateDayMaxScores: [...DEFAULT_LATE_DAY_MAX_SCORES],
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
  | 'temporary_unlock'
  | 'on_time'
  | 'late'
  | 'locked';

export interface ActivityGradingPolicyStatus {
  daysLate: number;
  maxLateDays: number;
  assessmentKindLabel: string;
  lockEnabled: boolean;
  isPastDeadline: boolean;
  isLockedForTeacher: boolean;
  hasTemporaryUnlock: boolean;
  temporaryUnlockExpiresAtMs: number | null;
  temporaryUnlockGrantedByName: string;
  temporaryUnlockDurationLabel: string;
  temporaryUnlockNote: string;
  maxAllowedScore: number | null; // null when locked (> maxLateDays & lockEnabled & no active override)
  tier: ActivityPolicyTier;
  shortBadge: string;
  deadlineDateIso: string;
  lockReasonTitle: string;
  lockReasonSummary: string;
  lockReasonDetail: string;
  lockContactHint: string;
}

export function isGradingLockOverrideActive(
  override?: Pick<GradingLockOverride, 'active' | 'expiresAtMs'> | null,
  nowMs: number = Date.now(),
): boolean {
  if (!override) return false;
  return Boolean(override.active) && typeof override.expiresAtMs === 'number' && override.expiresAtMs > nowMs;
}

export function formatOverrideExpiryId(expiresAtMs: number): string {
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= 0) return '-';
  const d = new Date(expiresAtMs);
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function formatRemainingDurationId(
  expiresAtMs: number,
  nowMs: number = Date.now(),
): string {
  const diffMs = expiresAtMs - nowMs;
  if (diffMs <= 0) return 'Berakhir';
  const totalMinutes = Math.ceil(diffMs / 60000);
  if (totalMinutes < 60) {
    return `${totalMinutes} menit lagi`;
  }
  const totalHours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;
  if (totalHours < 24) {
    return remMinutes > 0 ? `${totalHours} jam ${remMinutes} menit lagi` : `${totalHours} jam lagi`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `${days} hari ${remHours} jam lagi` : `${days} hari lagi`;
}

export function clampScoreBound(value: unknown, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(Math.min(100, Math.max(0, num)) * 10) / 10;
}

export function clampLateDays(value: unknown, fallback: number = DEFAULT_MAX_LATE_DAYS): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(MAX_CONFIGURABLE_LATE_DAYS, Math.max(MIN_LATE_SUBMISSION_DAYS, Math.round(num)));
}

export function buildDefaultLateDayScore(dayIndex: number, prevScore?: number): number {
  if (dayIndex < DEFAULT_LATE_DAY_MAX_SCORES.length && prevScore === undefined) {
    return DEFAULT_LATE_DAY_MAX_SCORES[dayIndex];
  }
  const base =
    typeof prevScore === 'number' && Number.isFinite(prevScore)
      ? prevScore
      : DEFAULT_LATE_DAY_MAX_SCORES[DEFAULT_LATE_DAY_MAX_SCORES.length - 1];
  return Math.max(0, Math.round((base - 5) * 10) / 10);
}

export function resolveLateDayMaxScores(
  raw?: Partial<GradingPolicySettings> | null,
): { maxLateDays: number; lateDayMaxScores: number[] } {
  const legacyDefaults = [
    clampScoreBound(raw?.lateDay1MaxScore, DEFAULT_GRADING_POLICY.lateDay1MaxScore),
    clampScoreBound(raw?.lateDay2MaxScore, DEFAULT_GRADING_POLICY.lateDay2MaxScore),
    clampScoreBound(raw?.lateDay3MaxScore, DEFAULT_GRADING_POLICY.lateDay3MaxScore),
  ];

  const hasRawArray =
    Array.isArray(raw?.lateDayMaxScores) && raw.lateDayMaxScores.length > 0;

  const inferredMaxDays = hasRawArray
    ? raw!.lateDayMaxScores!.length
    : DEFAULT_MAX_LATE_DAYS;

  const maxLateDays = clampLateDays(
    raw?.maxLateDays !== undefined ? raw.maxLateDays : inferredMaxDays,
    DEFAULT_MAX_LATE_DAYS,
  );

  const lateDayMaxScores: number[] = [];
  for (let idx = 0; idx < maxLateDays; idx++) {
    const rawFromArray = hasRawArray ? raw!.lateDayMaxScores![idx] : undefined;
    if (rawFromArray !== undefined && Number.isFinite(Number(rawFromArray))) {
      lateDayMaxScores.push(clampScoreBound(rawFromArray, legacyDefaults[idx] ?? 75));
    } else if (idx < legacyDefaults.length) {
      lateDayMaxScores.push(legacyDefaults[idx]);
    } else {
      const prev = lateDayMaxScores[idx - 1];
      lateDayMaxScores.push(buildDefaultLateDayScore(idx, prev));
    }
  }

  return { maxLateDays, lateDayMaxScores };
}

export function normalizeGradingPolicy(
  raw?: Partial<GradingPolicySettings> | null,
): GradingPolicySettings {
  const { maxLateDays, lateDayMaxScores } = resolveLateDayMaxScores(raw);
  const susulanMin = clampScoreBound(
    raw?.susulanMinScore,
    DEFAULT_GRADING_POLICY.susulanMinScore,
  );
  const rawSusulanMax = clampScoreBound(
    raw?.susulanMaxScore,
    DEFAULT_GRADING_POLICY.susulanMaxScore,
  );
  const susulanMax = Math.max(susulanMin, rawSusulanMax);

  const lastScore = lateDayMaxScores[lateDayMaxScores.length - 1] ?? 80;

  return {
    id: GRADING_POLICY_DOC_ID,
    lockEnabled:
      typeof raw?.lockEnabled === 'boolean'
        ? raw.lockEnabled
        : DEFAULT_GRADING_POLICY.lockEnabled,
    maxLateDays,
    lateDayMaxScores,
    lateDay1MaxScore: lateDayMaxScores[0] ?? DEFAULT_GRADING_POLICY.lateDay1MaxScore,
    lateDay2MaxScore: lateDayMaxScores[1] ?? lastScore,
    lateDay3MaxScore: lateDayMaxScores[2] ?? lastScore,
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
  const scope = resolveSumatifScope(activity);
  if (isMidSemesterActivity(activity)) {
    if (scope === 'akhir_semester') {
      return 'Sumatif Akhir Semester (UTS)';
    }
    return 'Sumatif Lingkup Materi (UTS)';
  }
  if (isSemesterExamActivity(activity)) {
    if (scope === 'lingkup_materi') {
      return 'Sumatif Lingkup Materi (UAS)';
    }
    return 'Sumatif Akhir Semester (UAS)';
  }
  if (activity.assessmentCategory === 'sumatif') {
    if (scope === 'akhir_semester') {
      return 'Sumatif Akhir Semester';
    }
    if (scope === 'lingkup_materi') {
      return 'Sumatif Lingkup Materi';
    }
    return 'Asesmen Sumatif';
  }
  return 'Asesmen Formatif';
}

export function evaluateActivityGradingPolicy(
  activity: LearningActivity,
  policy: GradingPolicySettings,
  todayIso: string = getTodayIsoDate(),
  activeOverride?: GradingLockOverride | null,
  nowMs: number = Date.now(),
): ActivityGradingPolicyStatus {
  const normalized = normalizeGradingPolicy(policy);
  const { maxLateDays, lateDayMaxScores } = normalized;
  const assessmentKindLabel = resolveActivityAssessmentKindLabel(activity);
  const hasValidDate = isValidIsoDate(activity.date);
  const rawDiff = hasValidDate ? diffCalendarDays(activity.date, todayIso) : 0;
  const daysLate = Math.max(0, rawDiff);
  const deadlineDateIso = hasValidDate
    ? addCalendarDays(activity.date, maxLateDays)
    : '';
  const isPastDeadline = daysLate > maxLateDays;

  const formattedActivityDate = hasValidDate
    ? formatLongDateWithDayId(activity.date)
    : activity.date || '-';
  const formattedDeadlineDate = deadlineDateIso
    ? formatLongDateWithDayId(deadlineDateIso)
    : '-';

  const lockReasonTitle = 'Batas Waktu Perubahan Nilai Terlewati';
  const lockReasonSummary = `Perubahan nilai tidak dapat dilakukan karena telah melewati batas waktu ${maxLateDays} hari sejak asesmen dimulai. Apabila diperlukan perubahan nilai, silakan hubungi pengelola SIAKAD.`;
  const lockReasonDetail = `Asesmen tanggal ${formattedActivityDate} memiliki batas akhir pengeditan hingga ${formattedDeadlineDate}.`;
  const lockContactHint = '';

  const emptyOverrideMeta = {
    hasTemporaryUnlock: false,
    temporaryUnlockExpiresAtMs: null,
    temporaryUnlockGrantedByName: '',
    temporaryUnlockDurationLabel: '',
    temporaryUnlockNote: '',
  };

  if (!normalized.lockEnabled) {
    return {
      daysLate,
      maxLateDays,
      assessmentKindLabel,
      lockEnabled: false,
      isPastDeadline,
      isLockedForTeacher: false,
      ...emptyOverrideMeta,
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
      maxLateDays,
      assessmentKindLabel,
      lockEnabled: true,
      isPastDeadline: false,
      isLockedForTeacher: false,
      ...emptyOverrideMeta,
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

  if (daysLate <= maxLateDays) {
    const dayMaxScore =
      lateDayMaxScores[daysLate - 1] ??
      lateDayMaxScores[lateDayMaxScores.length - 1] ??
      80;
    return {
      daysLate,
      maxLateDays,
      assessmentKindLabel,
      lockEnabled: true,
      isPastDeadline: false,
      isLockedForTeacher: false,
      ...emptyOverrideMeta,
      maxAllowedScore: dayMaxScore,
      tier: 'late',
      shortBadge: `H+${daysLate} · Maks ${dayMaxScore}`,
      deadlineDateIso,
      lockReasonTitle,
      lockReasonSummary,
      lockReasonDetail,
      lockContactHint,
    };
  }

  if (isGradingLockOverrideActive(activeOverride, nowMs) && activeOverride) {
    return {
      daysLate,
      maxLateDays,
      assessmentKindLabel,
      lockEnabled: true,
      isPastDeadline: true,
      isLockedForTeacher: false,
      hasTemporaryUnlock: true,
      temporaryUnlockExpiresAtMs: activeOverride.expiresAtMs,
      temporaryUnlockGrantedByName: activeOverride.grantedByName || 'Pengelola SIAKAD',
      temporaryUnlockDurationLabel: activeOverride.durationLabel || '',
      temporaryUnlockNote: activeOverride.note || '',
      maxAllowedScore: 100,
      tier: 'temporary_unlock',
      shortBadge: `Akses Dibuka · s.d. ${formatOverrideExpiryId(activeOverride.expiresAtMs)}`,
      deadlineDateIso,
      lockReasonTitle,
      lockReasonSummary,
      lockReasonDetail,
      lockContactHint,
    };
  }

  return {
    daysLate,
    maxLateDays,
    assessmentKindLabel,
    lockEnabled: true,
    isPastDeadline: true,
    isLockedForTeacher: true,
    ...emptyOverrideMeta,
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
  maxLateDays: number;
  lateDayMaxScores: number[];
  susulanMinScore: number;
  susulanMaxScore: number;
  remedialMaxScore: number;
}): string | null {
  if (
    !Number.isInteger(input.maxLateDays) ||
    input.maxLateDays < MIN_LATE_SUBMISSION_DAYS ||
    input.maxLateDays > MAX_CONFIGURABLE_LATE_DAYS
  ) {
    return `Jumlah hari maksimal keterlambatan harus berupa bilangan bulat antara ${MIN_LATE_SUBMISSION_DAYS} hingga ${MAX_CONFIGURABLE_LATE_DAYS} hari.`;
  }

  if (
    !Array.isArray(input.lateDayMaxScores) ||
    input.lateDayMaxScores.length !== input.maxLateDays
  ) {
    return 'Daftar nilai maksimal keterlambatan harus sesuai dengan jumlah hari maksimal keterlambatan.';
  }

  for (let i = 0; i < input.lateDayMaxScores.length; i++) {
    const val = input.lateDayMaxScores[i];
    if (!Number.isFinite(val) || val < 0 || val > 100) {
      return `Batas nilai maksimal terlambat ${i + 1} hari (H+${i + 1}) harus berupa angka antara 0 hingga 100.`;
    }
  }

  const extraFields: { label: string; value: number }[] = [
    { label: 'Nilai minimal asesmen susulan', value: input.susulanMinScore },
    { label: 'Nilai maksimal asesmen susulan', value: input.susulanMaxScore },
    { label: 'Nilai maksimal remedial UTS/UAS', value: input.remedialMaxScore },
  ];

  for (const field of extraFields) {
    if (!Number.isFinite(field.value) || field.value < 0 || field.value > 100) {
      return `${field.label} harus berupa angka antara 0 hingga 100.`;
    }
  }

  if (input.susulanMinScore > input.susulanMaxScore) {
    return 'Nilai minimal asesmen susulan tidak boleh lebih besar dari nilai maksimal asesmen susulan.';
  }

  return null;
}
