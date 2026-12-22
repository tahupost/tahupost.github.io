import { ExamRemedialSettings, getTodayIsoDate } from '../types/academic';

export const SUSULAN_MIN_SCORE = 75;
export const SUSULAN_MAX_SCORE = 80;
export const REMEDIAL_FIXED_SCORE = 75;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const SHORT_MONTHS_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

const LONG_MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const DAYS_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

export function isValidIsoDate(val?: string | null): val is string {
  if (!val || !ISO_DATE_RE.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function parseLocalIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function formatDateToIso(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function addCalendarDays(iso: string, deltaDays: number): string {
  const dt = parseLocalIsoDate(iso);
  dt.setDate(dt.getDate() + deltaDays);
  return formatDateToIso(dt);
}

export function diffCalendarDays(fromIso: string, toIso: string): number {
  const a = parseLocalIsoDate(fromIso);
  const b = parseLocalIsoDate(toIso);
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86400000);
}

export function formatLongDateWithDayId(iso: string, shortMonth = false): string {
  if (!isValidIsoDate(iso)) return '-';
  const dt = parseLocalIsoDate(iso);
  const dayName = DAYS_ID[dt.getDay()];
  const dayNum = dt.getDate();
  const monthName = shortMonth ? SHORT_MONTHS_ID[dt.getMonth()] : LONG_MONTHS_ID[dt.getMonth()];
  return `${dayName}, ${dayNum} ${monthName} ${dt.getFullYear()}`;
}

export function formatCompactDateId(iso: string): string {
  if (!isValidIsoDate(iso)) return '-';
  const dt = parseLocalIsoDate(iso);
  return `${dt.getDate()} ${SHORT_MONTHS_ID[dt.getMonth()]} ${dt.getFullYear()}`;
}

export interface SusulanWindow {
  startDate: string; // Monday of the calendar week before semExamStartDate
  endDate: string; // Day before semExamStartDate
}

/**
 * Computes the week-based Asesmen Susulan window:
 * Starts on Monday of the calendar week BEFORE the week containing `semExamStartDate`,
 * and ends on the day immediately before `semExamStartDate`.
 *
 * Example:
 * - semExamStartDate = Thursday, 2026-12-03
 * - Exam week Monday = Monday, 2026-11-30
 * - Susulan start = Monday, 2026-11-23
 * - Susulan end = Wednesday, 2026-12-02
 */
export function computeSusulanWindow(semExamStartDate?: string | null): SusulanWindow | null {
  if (!isValidIsoDate(semExamStartDate)) return null;
  const examStart = parseLocalIsoDate(semExamStartDate);
  const dow = examStart.getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const daysSinceMonday = (dow + 6) % 7;
  const examWeekMonday = addCalendarDays(semExamStartDate, -daysSinceMonday);
  const startDate = addCalendarDays(examWeekMonday, -7);
  const endDate = addCalendarDays(semExamStartDate, -1);
  return { startDate, endDate };
}

export interface RemedialWindow {
  startDate: string;
  endDate: string;
  activeDays: string[]; // Exactly 3 active school days (Monday-Friday only)
}

/**
 * Computes the 3 active school-day (Monday-Friday) remedial window starting
 * after `examEndDate` (when all exams in that exam period have concluded).
 *
 * Example:
 * - examEndDate = Friday, 2026-12-04
 * - Skips Saturday (2026-12-05) & Sunday (2026-12-06)
 * - activeDays = [Monday 2026-12-07, Tuesday 2026-12-08, Wednesday 2026-12-09]
 */
export function computeRemedialWindow(examEndDate?: string | null): RemedialWindow | null {
  if (!isValidIsoDate(examEndDate)) return null;
  const activeDays: string[] = [];
  let cursor = addCalendarDays(examEndDate, 1);
  let guard = 0;
  while (activeDays.length < 3 && guard < 14) {
    const dt = parseLocalIsoDate(cursor);
    const dow = dt.getDay();
    if (dow >= 1 && dow <= 5) {
      activeDays.push(cursor);
    }
    cursor = addCalendarDays(cursor, 1);
    guard += 1;
  }
  if (activeDays.length !== 3) return null;
  return {
    startDate: activeDays[0],
    endDate: activeDays[2],
    activeDays,
  };
}

export type SpecialWindowStatus =
  | 'disabled'
  | 'unscheduled'
  | 'upcoming'
  | 'active'
  | 'weekend_pause'
  | 'ended';

export interface EvaluatedSusulanWindow {
  status: SpecialWindowStatus;
  isActive: boolean;
  startDate: string | null;
  endDate: string | null;
  daysUntilStart: number | null;
  daysRemaining: number | null;
}

export interface EvaluatedRemedialWindow {
  status: SpecialWindowStatus;
  isActive: boolean;
  startDate: string | null;
  endDate: string | null;
  activeDays: string[];
  activeDayIndex: number | null; // 1, 2, or 3 when active
  daysUntilStart: number | null;
}

export interface EvaluatedSpecialAssessmentPackage {
  todayIso: string;
  packageEnabled: boolean;
  susulan: EvaluatedSusulanWindow;
  remedialMid: EvaluatedRemedialWindow;
  remedialSem: EvaluatedRemedialWindow;
  anyWindowActive: boolean;
  activeWindowCount: number;
}

function evaluateRemedialSingle(
  packageEnabled: boolean,
  examEndDate: string | undefined,
  todayIso: string,
): EvaluatedRemedialWindow {
  const win = computeRemedialWindow(examEndDate);
  if (!win) {
    return {
      status: packageEnabled ? 'unscheduled' : 'disabled',
      isActive: false,
      startDate: null,
      endDate: null,
      activeDays: [],
      activeDayIndex: null,
      daysUntilStart: null,
    };
  }
  if (!packageEnabled) {
    return {
      status: 'disabled',
      isActive: false,
      startDate: win.startDate,
      endDate: win.endDate,
      activeDays: win.activeDays,
      activeDayIndex: null,
      daysUntilStart: null,
    };
  }
  const activeIdx = win.activeDays.indexOf(todayIso);
  if (activeIdx >= 0) {
    return {
      status: 'active',
      isActive: true,
      startDate: win.startDate,
      endDate: win.endDate,
      activeDays: win.activeDays,
      activeDayIndex: activeIdx + 1,
      daysUntilStart: 0,
    };
  }
  if (todayIso < win.startDate) {
    return {
      status: 'upcoming',
      isActive: false,
      startDate: win.startDate,
      endDate: win.endDate,
      activeDays: win.activeDays,
      activeDayIndex: null,
      daysUntilStart: diffCalendarDays(todayIso, win.startDate),
    };
  }
  if (todayIso > win.endDate) {
    return {
      status: 'ended',
      isActive: false,
      startDate: win.startDate,
      endDate: win.endDate,
      activeDays: win.activeDays,
      activeDayIndex: null,
      daysUntilStart: null,
    };
  }
  // Between startDate and endDate on a weekend (Saturday/Sunday)
  const nextActiveDay = win.activeDays.find((d) => d > todayIso) || null;
  return {
    status: 'weekend_pause',
    isActive: false,
    startDate: win.startDate,
    endDate: win.endDate,
    activeDays: win.activeDays,
    activeDayIndex: null,
    daysUntilStart: nextActiveDay ? diffCalendarDays(todayIso, nextActiveDay) : null,
  };
}

export function evaluateSpecialAssessmentPackage(
  settings: ExamRemedialSettings | null | undefined,
  todayIso: string = getTodayIsoDate(),
): EvaluatedSpecialAssessmentPackage {
  const packageEnabled = Boolean(settings?.enabled);
  const susWin = computeSusulanWindow(settings?.semExamStartDate);

  let susulan: EvaluatedSusulanWindow;
  if (!susWin) {
    susulan = {
      status: packageEnabled ? 'unscheduled' : 'disabled',
      isActive: false,
      startDate: null,
      endDate: null,
      daysUntilStart: null,
      daysRemaining: null,
    };
  } else if (!packageEnabled) {
    susulan = {
      status: 'disabled',
      isActive: false,
      startDate: susWin.startDate,
      endDate: susWin.endDate,
      daysUntilStart: null,
      daysRemaining: null,
    };
  } else if (todayIso < susWin.startDate) {
    susulan = {
      status: 'upcoming',
      isActive: false,
      startDate: susWin.startDate,
      endDate: susWin.endDate,
      daysUntilStart: diffCalendarDays(todayIso, susWin.startDate),
      daysRemaining: null,
    };
  } else if (todayIso > susWin.endDate) {
    susulan = {
      status: 'ended',
      isActive: false,
      startDate: susWin.startDate,
      endDate: susWin.endDate,
      daysUntilStart: null,
      daysRemaining: 0,
    };
  } else {
    susulan = {
      status: 'active',
      isActive: true,
      startDate: susWin.startDate,
      endDate: susWin.endDate,
      daysUntilStart: 0,
      daysRemaining: diffCalendarDays(todayIso, susWin.endDate) + 1,
    };
  }

  const remedialMid = evaluateRemedialSingle(
    packageEnabled,
    settings?.midExamEndDate,
    todayIso,
  );
  const remedialSem = evaluateRemedialSingle(
    packageEnabled,
    settings?.semExamEndDate,
    todayIso,
  );

  const activeWindowCount =
    (susulan.isActive ? 1 : 0) +
    (remedialMid.isActive ? 1 : 0) +
    (remedialSem.isActive ? 1 : 0);

  return {
    todayIso,
    packageEnabled,
    susulan,
    remedialMid,
    remedialSem,
    anyWindowActive: activeWindowCount > 0,
    activeWindowCount,
  };
}
