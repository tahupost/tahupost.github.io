import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import {
  AttendanceSession,
  Chapter,
  CombinedWeights,
  LearningActivity,
  ReportCardAutoExpandKind,
  ReportCardColumnDef,
  ReportCardDataSource,
  ReportCardFooterRowDef,
  ReportCardPredicateRules,
  ReportCardRoundingMode,
  ReportCardSubHeaderMode,
  ReportCardTableOptions,
  SchoolClass,
  SchoolReportCardFormat,
  Student,
  Subject,
  computeAttendanceSummary,
  computeAverage,
  computeSemesterAverage,
  formatAcademicYearWithSemester,
  formatAssessmentCategoryLabel,
  formatBabText,
  formatShortDateId,
  isChapterDailyActivity,
  isFormatifActivity,
  isMidSemesterActivity,
  isSemesterExamActivity,
  isSumatifActivity,
  isSumatifAkhirSemesterActivity,
  isSumatifLingkupMateriActivity,
  normalizeCombinedWeights,
  parseLearningObjectives,
  resolveActivityObjective,
  resolveSumatifScope,
  stripBabPrefix,
} from '../types/academic';
import { computeStudentNonTestScore } from './excelPreviewEngine';

export interface ExpandedLeafColumn {
  key: string;
  defId: string;
  ancestorIds: string[];
  ancestorLabels: string[];
  parentGroupId?: string;
  parentGroupLabel?: string;
  label: string;
  shortLabel?: string;
  hasStackedSubHeader?: boolean;
  subHeaderLabel?: string;
  sourceType: ReportCardDataSource;
  isNumeric: boolean;
  isIdentity: boolean;
  align: 'left' | 'center' | 'right';
  widthPx: number;
  highlight: 'none' | 'primary' | 'subtle';
  decimalPlaces: number | null;
  suffix?: string;
  emptyDisplay?: string;
  fontBold?: boolean;
  textWrap?: boolean;
  chapterId?: string;
  activityId?: string;
  chapterIndex?: number;
  objectiveIndex?: number;
  objectiveText?: string;
  manualValue?: string;
  formulaTargets?: string[];
  formulaWeights?: Record<string, number>;
  formulaExpression?: string;
}

export interface ReportCardHeaderCell {
  key: string;
  label: string;
  colSpan: number;
  rowSpan: number;
  leafStartIndex: number;
  highlight: 'none' | 'primary' | 'subtle';
  isIdentity: boolean;
  align: 'left' | 'center' | 'right';
  widthPx?: number;
  isGroupHeader?: boolean;
  isStackedSubHeader?: boolean;
}

export interface ComputedCellValue {
  rawNumeric: number | null;
  display: string;
  tone?: 'default' | 'pass' | 'fail' | 'primary' | 'muted';
}

export interface ComputedStudentRow {
  student: Student;
  rowIndex: number;
  cells: Record<string, ComputedCellValue>;
  primaryScore: number | null;
  passed: boolean | null;
  predicate: 'A' | 'B' | 'C' | 'D' | null;
  predicateLabel: string | null;
}

export interface ComputedFooterRow {
  id: string;
  label: string;
  aggregation: ReportCardFooterRowDef['aggregation'];
  cells: Record<string, string>;
}

export interface ReportCardStatistics {
  totalStudents: number;
  gradedCount: number;
  ungradedCount: number;
  meanScore: number | null;
  medianScore: number | null;
  highestScore: number | null;
  highestStudentName: string;
  lowestScore: number | null;
  lowestStudentName: string;
  passedCount: number;
  failedCount: number;
  passRate: number;
  kkmUsed: number;
  primaryColumnKey: string;
  primaryColumnLabel: string;
  predicateLabels: { A: string; B: string; C: string; D: string };
  distribution: {
    A: number;
    B: number;
    C: number;
    D: number;
    ungraded: number;
  };
}

export interface ComputedReportCardTable {
  format: SchoolReportCardFormat;
  options: Required<Omit<ReportCardTableOptions, 'predicateRules'>> & {
    predicateRules: Required<ReportCardPredicateRules>;
  };
  headerDepth: number;
  headerRows: ReportCardHeaderCell[][];
  leafColumns: ExpandedLeafColumn[];
  rows: ComputedStudentRow[];
  footerRows: ComputedFooterRow[];
  stats: ReportCardStatistics;
}

export const REPORT_CARD_SUB_HEADER_OPTIONS: Array<{
  value: ReportCardSubHeaderMode;
  label: string;
  sublabel: string;
}> = [
  { value: 'none', label: 'Tidak Ada Sub-Baris', sublabel: '1 baris judul kolom saja' },
  { value: 'chapter_title', label: 'Judul Bab / Lingkup Materi', sublabel: 'Otomatis dari database Bab' },
  { value: 'chapter_objective', label: 'Tujuan Pembelajaran Bab', sublabel: 'Otomatis dari database Bab' },
  { value: 'activity_objective', label: 'TP Terkait Aktivitas / Bab', sublabel: 'Otomatis dari TP yang ditautkan pada aktivitas' },
  { value: 'assessment_category', label: 'Kategori Penilaian (Formatif / Sumatif)', sublabel: 'Otomatis dari kategori aktivitas' },
  { value: 'activity_title', label: 'Nama Aktivitas / Asesmen', sublabel: 'Otomatis dari database Penilaian' },
  { value: 'activity_date', label: 'Tanggal Aktivitas', sublabel: 'Otomatis dari database Penilaian' },
  { value: 'manual', label: 'Teks Manual', sublabel: 'Ketik bebas (pakai | untuk seri kolom)' },
  { value: 'custom_template', label: 'Template Campuran', sublabel: 'Pakai {n}, {title}, {bab}, {tp}, {category}, {date}' },
];

export const REPORT_CARD_DATA_SOURCE_OPTIONS: Array<{
  value: ReportCardDataSource;
  label: string;
  group: 'Identitas Siswa' | 'Kehadiran' | 'Penilaian Database' | 'Rumus & Kalkulasi' | 'Status & Manual';
  numeric: boolean;
}> = [
  { value: 'row_number', label: 'Nomor Urut Otomatis (1, 2, 3...)', group: 'Identitas Siswa', numeric: false },
  { value: 'student_name', label: 'Nama Lengkap Siswa', group: 'Identitas Siswa', numeric: false },
  { value: 'student_nis', label: 'NIS / Nomor Induk', group: 'Identitas Siswa', numeric: false },
  { value: 'student_gender', label: 'Jenis Kelamin (L/P)', group: 'Identitas Siswa', numeric: false },
  { value: 'student_class', label: 'Kelas Asal Siswa', group: 'Identitas Siswa', numeric: false },
  { value: 'student_major', label: 'Jurusan Siswa', group: 'Identitas Siswa', numeric: false },

  { value: 'attendance_hadir', label: 'Jumlah Hadir (H)', group: 'Kehadiran', numeric: true },
  { value: 'attendance_sakit', label: 'Jumlah Sakit (S)', group: 'Kehadiran', numeric: true },
  { value: 'attendance_izin', label: 'Jumlah Izin (I)', group: 'Kehadiran', numeric: true },
  { value: 'attendance_alpa', label: 'Jumlah Alpa (A)', group: 'Kehadiran', numeric: true },
  { value: 'attendance_bolos', label: 'Jumlah Bolos (B)', group: 'Kehadiran', numeric: true },
  { value: 'attendance_score', label: 'Nilai Kehadiran (0–100)', group: 'Kehadiran', numeric: true },
  { value: 'attendance_label', label: 'Ringkasan H/S/I/A', group: 'Kehadiran', numeric: false },

  { value: 'chapter_avg', label: 'Rata-rata Bab Tertentu / Per Bab', group: 'Penilaian Database', numeric: true },
  { value: 'chapter_formatif_avg', label: 'Rata-rata Formatif Bab Tertentu', group: 'Penilaian Database', numeric: true },
  { value: 'chapter_sumatif_avg', label: 'Rata-rata Sumatif Bab Tertentu', group: 'Penilaian Database', numeric: true },
  { value: 'chapter_sumatif_lm_avg', label: 'Rata-rata Sumatif Lingkup Materi Bab Tertentu', group: 'Penilaian Database', numeric: true },
  { value: 'daily_avg', label: 'Rata-rata Asesmen Harian / Per Bab', group: 'Penilaian Database', numeric: true },
  { value: 'formatif_avg', label: 'Rata-rata Nilai Formatif', group: 'Penilaian Database', numeric: true },
  { value: 'sumatif_avg', label: 'Rata-rata Nilai Sumatif (Semua)', group: 'Penilaian Database', numeric: true },
  { value: 'sumatif_lm_avg', label: 'Rata-rata Sumatif Lingkup Materi (Bab + UTS)', group: 'Penilaian Database', numeric: true },
  { value: 'sumatif_as_avg', label: 'Rata-rata Sumatif Akhir Semester (Mandiri + UAS)', group: 'Penilaian Database', numeric: true },
  { value: 'sumatif_as_tes_avg', label: 'Rata-rata Sumatif Akhir Semester — Tes / UAS', group: 'Penilaian Database', numeric: true },
  { value: 'sumatif_as_nontes_avg', label: 'Rata-rata Sumatif Akhir Semester — Non-Tes', group: 'Penilaian Database', numeric: true },
  { value: 'practice_avg', label: 'Rata-rata Nilai Praktik', group: 'Penilaian Database', numeric: true },
  { value: 'other_avg', label: 'Rata-rata Asesmen Lainnya', group: 'Penilaian Database', numeric: true },
  { value: 'non_test_auto', label: 'Nilai Sumatif Akhir Semester Non-Tes (Opsi Mapel)', group: 'Penilaian Database', numeric: true },
  { value: 'mid_avg', label: 'Rata-rata UTS / Mid Semester', group: 'Penilaian Database', numeric: true },
  { value: 'sem_avg', label: 'Rata-rata UAS / Akhir Semester', group: 'Penilaian Database', numeric: true },
  { value: 'semester_avg', label: 'Rata-rata Gabungan UTS & UAS', group: 'Penilaian Database', numeric: true },
  { value: 'weighted_combined', label: 'Nilai Gabungan (Bobot Mapel)', group: 'Penilaian Database', numeric: true },

  { value: 'formula_avg', label: 'Rumus: Rata-rata Sel/Kolom Pilihan', group: 'Rumus & Kalkulasi', numeric: true },
  { value: 'formula_weighted', label: 'Rumus: Rata-rata Berbobot Kustom', group: 'Rumus & Kalkulasi', numeric: true },
  { value: 'formula_sum', label: 'Rumus: Jumlah (SUM) Kolom Pilihan', group: 'Rumus & Kalkulasi', numeric: true },
  { value: 'formula_min', label: 'Rumus: Nilai Minimum (MIN)', group: 'Rumus & Kalkulasi', numeric: true },
  { value: 'formula_max', label: 'Rumus: Nilai Maksimum (MAX)', group: 'Rumus & Kalkulasi', numeric: true },
  { value: 'formula_custom', label: 'Rumus Ekspresi Matematika Kustom', group: 'Rumus & Kalkulasi', numeric: true },

  { value: 'predicate_letter', label: 'Predikat Otomatis (A/B/C/D atau Kustom)', group: 'Status & Manual', numeric: false },
  { value: 'completion_status', label: 'Status Ketuntasan (Tuntas / Belum)', group: 'Status & Manual', numeric: false },
  { value: 'predicate_desc', label: 'Deskripsi Capaian Kompetensi', group: 'Status & Manual', numeric: false },
  { value: 'manual_text', label: 'Teks / Nilai Manual Tetap', group: 'Status & Manual', numeric: false },
];

export const REPORT_CARD_AUTO_EXPAND_OPTIONS: Array<{
  value: ReportCardAutoExpandKind;
  label: string;
  hint: string;
}> = [
  { value: 'none', label: 'Manual (Tanpa Ekspansi Otomatis)', hint: 'Tentukan nama & sub-kolom secara bebas manual' },
  { value: 'chapters', label: 'Otomatis Per Bab (Database)', hint: 'Membuat kolom otomatis untuk setiap Bab aktif' },
  { value: 'chapters_sumatif_lm', label: 'Otomatis Per Bab + UTS (Sumatif Lingkup Materi)', hint: '1 kolom rata-rata Sumatif Lingkup Materi tiap Bab + UTS (jika UTS termasuk Sumatif LM)' },
  { value: 'chapter_activities', label: 'Otomatis Per Bab + Sub-Asesmen', hint: 'Setiap Bab menjadi sub-grup dengan sub-kolom tiap aktivitasnya' },
  { value: 'chapter_formatif_activities', label: 'Otomatis Per Bab + Sub-Asesmen Formatif', hint: 'Setiap Bab menjadi sub-grup berisi aktivitas kategori Formatif' },
  { value: 'chapter_sumatif_activities', label: 'Otomatis Per Bab + Sub-Asesmen Sumatif', hint: 'Setiap Bab menjadi sub-grup berisi aktivitas kategori Sumatif' },
  { value: 'chapter_sumatif_lm_activities', label: 'Otomatis Per Bab + Sub-Asesmen Sumatif Lingkup Materi', hint: 'Setiap Bab menjadi sub-grup berisi aktivitas Sumatif Lingkup Materi' },
  { value: 'chapter_objectives', label: 'Otomatis Per TP (Tujuan Pembelajaran)', hint: '1 kolom rata-rata untuk setiap TP pada seluruh Bab' },
  { value: 'daily_activities', label: 'Otomatis Semua Aktivitas Harian / Bab', hint: '1 kolom untuk setiap asesmen harian di dalam Bab' },
  { value: 'formatif_activities', label: 'Otomatis Aktivitas Formatif', hint: '1 kolom untuk setiap aktivitas berkategori Formatif' },
  { value: 'sumatif_activities', label: 'Otomatis Aktivitas Sumatif (Semua)', hint: '1 kolom untuk setiap aktivitas berkategori Sumatif' },
  { value: 'sumatif_lm_activities', label: 'Otomatis Aktivitas Sumatif Lingkup Materi', hint: '1 kolom untuk setiap aktivitas Sumatif Lingkup Materi (termasuk UTS)' },
  { value: 'sumatif_as_activities', label: 'Otomatis Aktivitas Sumatif Akhir Semester', hint: '1 kolom untuk setiap aktivitas Sumatif Akhir Semester (Mandiri & UAS)' },
  { value: 'mid_activities', label: 'Otomatis Aktivitas UTS / Mid Semester', hint: '1 kolom untuk setiap penilaian Mid Semester' },
  { value: 'sem_activities', label: 'Otomatis Aktivitas UAS / Akhir Semester', hint: '1 kolom untuk setiap penilaian Akhir Semester' },
  { value: 'manual_series', label: 'Seri Kolom Bernomor Manual', hint: 'Membuat N kolom bernomor otomatis (mis. LM 1..LM 5)' },
];

export function resolveTableOptions(
  opts?: ReportCardTableOptions,
): ComputedReportCardTable['options'] {
  const pred = opts?.predicateRules;
  return {
    stickyLeftCount:
      typeof opts?.stickyLeftCount === 'number' && Number.isFinite(opts.stickyLeftCount)
        ? Math.max(0, Math.min(6, Math.round(opts.stickyLeftCount)))
        : 2,
    emptyCellText: opts?.emptyCellText !== undefined ? opts.emptyCellText : '—',
    density: opts?.density || 'normal',
    zebraStriping: opts?.zebraStriping !== false,
    showStatsPanel: opts?.showStatsPanel !== false,
    showPredicateDistribution: opts?.showPredicateDistribution !== false,
    headerUppercase: Boolean(opts?.headerUppercase),
    borderStyle: opts?.borderStyle === 'horizontal' ? 'horizontal' : 'grid',
    predicateRules: {
      mode: pred?.mode === 'custom' ? 'custom' : 'auto_kkm',
      minA: typeof pred?.minA === 'number' && Number.isFinite(pred.minA) ? pred.minA : 90,
      minB: typeof pred?.minB === 'number' && Number.isFinite(pred.minB) ? pred.minB : 80,
      minC: typeof pred?.minC === 'number' && Number.isFinite(pred.minC) ? pred.minC : 75,
      labelA: (pred?.labelA || 'A').trim() || 'A',
      labelB: (pred?.labelB || 'B').trim() || 'B',
      labelC: (pred?.labelC || 'C').trim() || 'C',
      labelD: (pred?.labelD || 'D').trim() || 'D',
    },
  };
}

export function isNumericDataSource(source: ReportCardDataSource): boolean {
  const found = REPORT_CARD_DATA_SOURCE_OPTIONS.find((opt) => opt.value === source);
  return found ? found.numeric : false;
}

export function isIdentityDataSource(source: ReportCardDataSource): boolean {
  return (
    source === 'row_number' ||
    source === 'student_name' ||
    source === 'student_nis' ||
    source === 'student_gender' ||
    source === 'student_class' ||
    source === 'student_major'
  );
}

export function isFormulaDataSource(source: ReportCardDataSource): boolean {
  return (
    source === 'formula_avg' ||
    source === 'formula_weighted' ||
    source === 'formula_sum' ||
    source === 'formula_min' ||
    source === 'formula_max' ||
    source === 'formula_custom'
  );
}

export function getRoundingDecimals(
  roundingMode: ReportCardRoundingMode,
  columnDecimalPlaces?: number | null,
): number {
  if (columnDecimalPlaces === 0 || columnDecimalPlaces === 1 || columnDecimalPlaces === 2) {
    return columnDecimalPlaces;
  }
  if (roundingMode === '2_decimal') return 2;
  if (roundingMode === '1_decimal') return 1;
  return 0;
}

export function roundNumeric(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function formatNumericDisplay(
  value: number | null,
  decimals: number,
  emptyDisplay = '—',
  suffix = '',
): string {
  if (value === null || !Number.isFinite(value)) return emptyDisplay;
  const rounded = roundNumeric(value, decimals);
  const base = decimals === 0 ? String(Math.round(rounded)) : rounded.toFixed(decimals);
  return suffix ? `${base}${suffix}` : base;
}

export function computePredicateFromScore(
  score: number | null,
  kkm: number,
  rules?: Required<ReportCardPredicateRules>,
): 'A' | 'B' | 'C' | 'D' | null {
  if (score === null || !Number.isFinite(score)) return null;
  if (rules?.mode === 'custom') {
    if (score >= rules.minA) return 'A';
    if (score >= rules.minB) return 'B';
    if (score >= rules.minC) return 'C';
    return 'D';
  }
  const safeKkm = Math.max(1, Math.min(99, kkm || 75));
  const interval = (100 - safeKkm) / 3;
  if (score >= 100 - interval) return 'A';
  if (score >= safeKkm + interval) return 'B';
  if (score >= safeKkm) return 'C';
  return 'D';
}

export function resolvePredicateLabel(
  grade: 'A' | 'B' | 'C' | 'D' | null,
  rules?: Required<ReportCardPredicateRules>,
): string | null {
  if (!grade) return null;
  if (!rules) return grade;
  if (grade === 'A') return rules.labelA;
  if (grade === 'B') return rules.labelB;
  if (grade === 'C') return rules.labelC;
  return rules.labelD;
}

export function buildPredicateDescription(
  predicate: 'A' | 'B' | 'C' | 'D' | null,
  subjectName: string,
  emptyDisplay = '—',
): string {
  if (!predicate) return emptyDisplay;
  const mapel = subjectName || 'mata pelajaran ini';
  switch (predicate) {
    case 'A':
      return `Sangat baik dalam memahami dan menerapkan seluruh capaian pembelajaran ${mapel}.`;
    case 'B':
      return `Baik dalam menguasai kompetensi inti dan penerapan materi ${mapel}.`;
    case 'C':
      return `Cukup menguasai capaian pembelajaran ${mapel} dan perlu penguatan latihan berkala.`;
    case 'D':
      return `Perlu bimbingan dan pendampingan khusus untuk mencapai ketuntasan pada ${mapel}.`;
  }
}

function applyLabelTemplate(
  template: string | undefined,
  fallback: string,
  vars: { n: number; title?: string; bab?: string; tp?: string; category?: string },
): string {
  const tpl = (template || '').trim();
  if (!tpl) return fallback;
  return tpl
    .replace(/\{n\}/gi, String(vars.n))
    .replace(/\{title\}/gi, vars.title || '')
    .replace(/\{bab\}/gi, vars.bab || `Bab ${vars.n}`)
    .replace(/\{tp\}/gi, vars.tp || '')
    .replace(/\{category\}/gi, vars.category || '')
    .trim() || fallback;
}

// ==================== SAFE RECURSIVE-DESCENT FORMULA EVALUATOR ====================

type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'paren'; value: '(' | ')' }
  | { type: 'comma' };

function tokenizeExpression(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = expr.length;
  while (i < n) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      const start = i;
      let dotCount = 0;
      while (i < n && (/[0-9]/.test(expr[i]) || (expr[i] === '.' && dotCount === 0))) {
        if (expr[i] === '.') dotCount++;
        i++;
      }
      const parsed = Number(expr.slice(start, i));
      if (Number.isFinite(parsed)) {
        tokens.push({ type: 'num', value: parsed });
      }
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      const start = i;
      while (i < n && /[a-zA-Z0-9_]/.test(expr[i])) i++;
      tokens.push({ type: 'ident', value: expr.slice(start, i) });
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i++;
      continue;
    }
    if (ch === ',' || ch === ';') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }
    const twoChar = expr.slice(i, i + 2);
    if (twoChar === '>=' || twoChar === '<=' || twoChar === '==' || twoChar === '!=') {
      tokens.push({ type: 'op', value: twoChar });
      i += 2;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '>' || ch === '<') {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    i++;
  }
  return tokens;
}

const MAX_CUSTOM_FORMULA_LEN = 1024;
const MAX_CUSTOM_FORMULA_TOKENS = 256;
const MAX_CUSTOM_FORMULA_DEPTH = 32;

export function evaluateCustomFormula(
  expression: string,
  lookupSeries: (identifier: string) => number[],
): number | null {
  const trimmed = (expression || '').trim();
  if (!trimmed || trimmed.length > MAX_CUSTOM_FORMULA_LEN) return null;
  const tokens = tokenizeExpression(trimmed);
  if (tokens.length === 0 || tokens.length > MAX_CUSTOM_FORMULA_TOKENS) return null;

  let pos = 0;
  let depth = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const withDepth = <T,>(fn: () => T | null): T | null => {
    if (depth >= MAX_CUSTOM_FORMULA_DEPTH) return null;
    depth += 1;
    try {
      return fn();
    } finally {
      depth -= 1;
    }
  };

  const parseComparison = (): number | null =>
    withDepth(() => {
      let left = parseAddSub();
      while (
        peek()?.type === 'op' &&
        ['>', '<', '>=', '<=', '==', '!='].includes((peek() as { value: string }).value)
      ) {
        const op = (consume() as { value: string }).value;
        const right = parseAddSub();
        if (left === null || right === null) return null;
        if (op === '>') left = left > right ? 1 : 0;
        else if (op === '<') left = left < right ? 1 : 0;
        else if (op === '>=') left = left >= right ? 1 : 0;
        else if (op === '<=') left = left <= right ? 1 : 0;
        else if (op === '==') left = Math.abs(left - right) < 1e-9 ? 1 : 0;
        else if (op === '!=') left = Math.abs(left - right) >= 1e-9 ? 1 : 0;
      }
      return left;
    });

  const parseAddSub = (): number | null => {
    let left = parseMulDiv();
    while (
      peek()?.type === 'op' &&
      ((peek() as { value: string }).value === '+' || (peek() as { value: string }).value === '-')
    ) {
      const op = (consume() as { value: string }).value;
      const right = parseMulDiv();
      if (left === null && right === null) return null;
      const l = left ?? 0;
      const r = right ?? 0;
      left = op === '+' ? l + r : l - r;
    }
    return left;
  };

  const parseMulDiv = (): number | null => {
    let left = parseUnary();
    while (
      peek()?.type === 'op' &&
      ((peek() as { value: string }).value === '*' || (peek() as { value: string }).value === '/')
    ) {
      const op = (consume() as { value: string }).value;
      const right = parseUnary();
      if (left === null || right === null) return null;
      if (op === '*') {
        left = left * right;
      } else {
        if (Math.abs(right) < 1e-12) return null;
        left = left / right;
      }
    }
    return left;
  };

  const parseUnary = (): number | null => {
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '-') {
      consume();
      const val = parseUnary();
      return val === null ? null : -val;
    }
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '+') {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  };

  const parseFunctionCall = (fnName: string): number | null => {
    consume(); // '('
    const upper = fnName.toUpperCase();
    const collectedSeries: number[] = [];
    const argScalars: (number | null)[] = [];

    if (!(peek()?.type === 'paren' && (peek() as { value: string }).value === ')')) {
      while (pos < tokens.length) {
        const curr = peek();
        const next = tokens[pos + 1];
        if (
          curr?.type === 'ident' &&
          (!next || next.type === 'comma' || (next.type === 'paren' && next.value === ')')) &&
          ['AVG', 'MEAN', 'AVERAGE', 'SUM', 'MIN', 'MAX', 'COUNT'].includes(upper)
        ) {
          consume();
          const vals = lookupSeries(curr.value);
          vals.forEach((v) => collectedSeries.push(v));
          argScalars.push(vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null);
        } else {
          const val = parseComparison();
          argScalars.push(val);
          if (val !== null && Number.isFinite(val)) {
            collectedSeries.push(val);
          }
        }
        if (peek()?.type === 'comma') {
          consume();
        } else {
          break;
        }
      }
    }
    if (peek()?.type === 'paren' && (peek() as { value: string }).value === ')') {
      consume();
    }

    if (upper === 'AVG' || upper === 'MEAN' || upper === 'AVERAGE') {
      if (collectedSeries.length === 0) return null;
      return collectedSeries.reduce((a, b) => a + b, 0) / collectedSeries.length;
    }
    if (upper === 'SUM') {
      if (collectedSeries.length === 0) return null;
      return collectedSeries.reduce((a, b) => a + b, 0);
    }
    if (upper === 'MIN') {
      if (collectedSeries.length === 0) return null;
      return Math.min(...collectedSeries);
    }
    if (upper === 'MAX') {
      if (collectedSeries.length === 0) return null;
      return Math.max(...collectedSeries);
    }
    if (upper === 'COUNT') {
      return collectedSeries.length;
    }
    if (upper === 'ROUND') {
      const target = argScalars[0];
      if (target === null || target === undefined) return null;
      const dec = Math.max(0, Math.min(4, Math.round(argScalars[1] ?? 0)));
      return roundNumeric(target, dec);
    }
    if (upper === 'IF') {
      const cond = argScalars[0];
      if (cond === null || cond === undefined) return argScalars[2] ?? null;
      return cond !== 0 ? (argScalars[1] ?? null) : (argScalars[2] ?? null);
    }
    return null;
  };

  const parsePrimary = (): number | null => {
    const tok = peek();
    if (!tok) return null;
    if (tok.type === 'num') {
      consume();
      return tok.value;
    }
    if (tok.type === 'ident') {
      consume();
      if (peek()?.type === 'paren' && (peek() as { value: string }).value === '(') {
        return parseFunctionCall(tok.value);
      }
      const vals = lookupSeries(tok.value);
      if (vals.length === 0) return null;
      return vals.reduce((a, b) => a + b, 0) / vals.length;
    }
    if (tok.type === 'paren' && tok.value === '(') {
      consume();
      const val = parseComparison();
      if (peek()?.type === 'paren' && (peek() as { value: string }).value === ')') {
        consume();
      }
      return val;
    }
    return null;
  };

  try {
    const res = parseComparison();
    if (res === null || !Number.isFinite(res)) return null;
    return res;
  } catch {
    return null;
  }
}

// ==================== RECURSIVE ARBITRARY-DEPTH HEADER TREE ENGINE ====================

interface HeaderTreeNode {
  key: string;
  label: string;
  highlight: 'none' | 'primary' | 'subtle';
  isIdentity: boolean;
  align: 'left' | 'center' | 'right';
  widthPx?: number;
  isStackedSubHeader?: boolean;
  isStackedParent?: boolean;
  leaf?: ExpandedLeafColumn;
  children?: HeaderTreeNode[];
}

function resolveStackedSubHeader(
  def: ReportCardColumnDef,
  ctx: {
    n: number;
    seriesIndex?: number;
    chapter?: Chapter;
    activity?: LearningActivity;
    objectiveText?: string;
    objectiveLabel?: string;
    fallbackTitle?: string;
  },
): { hasStackedSubHeader: boolean; subHeaderLabel?: string } {
  const mode = def.subHeaderMode || 'none';
  if (mode === 'none') {
    return { hasStackedSubHeader: false };
  }

  const chapterTitle = ctx.chapter ? stripBabPrefix(formatBabText(ctx.chapter.title)) : '';
  const chapterObjective = (ctx.chapter?.learningObjective || '').trim();
  const linkedObj = ctx.activity ? resolveActivityObjective(ctx.activity, ctx.chapter) : null;
  const activityObjective = (ctx.objectiveText || linkedObj?.text || chapterObjective || '').trim();
  const tpLabel = ctx.objectiveLabel || linkedObj?.label || '';
  const assessmentCategory = ctx.activity
    ? formatAssessmentCategoryLabel(
        ctx.activity.assessmentCategory,
        resolveSumatifScope(ctx.activity),
      ) || (isSumatifActivity(ctx.activity) ? 'Sumatif' : '')
    : '';
  const activityTitle = (ctx.activity?.title || '').trim();
  const activityDate = ctx.activity?.date ? formatShortDateId(ctx.activity.date) : '';

  if (mode === 'manual') {
    const raw = (def.subHeaderText || '').trim();
    if (ctx.seriesIndex !== undefined && raw.includes('|')) {
      const parts = raw.split('|');
      return {
        hasStackedSubHeader: true,
        subHeaderLabel: (parts[ctx.seriesIndex] || '').trim(),
      };
    }
    return { hasStackedSubHeader: true, subHeaderLabel: raw };
  }

  if (mode === 'chapter_title') {
    return { hasStackedSubHeader: true, subHeaderLabel: chapterTitle };
  }

  if (mode === 'chapter_objective') {
    return { hasStackedSubHeader: true, subHeaderLabel: chapterObjective };
  }

  if (mode === 'activity_objective') {
    return { hasStackedSubHeader: true, subHeaderLabel: activityObjective };
  }

  if (mode === 'assessment_category') {
    return { hasStackedSubHeader: true, subHeaderLabel: assessmentCategory };
  }

  if (mode === 'activity_title') {
    return { hasStackedSubHeader: true, subHeaderLabel: activityTitle };
  }

  if (mode === 'activity_date') {
    return { hasStackedSubHeader: true, subHeaderLabel: activityDate };
  }

  if (mode === 'custom_template') {
    const tpl = (def.subHeaderText || '').trim();
    const resolvedTitle = chapterTitle || activityTitle || ctx.fallbackTitle || '';
    const rendered = tpl
      .replace(/\{n\}/gi, String(ctx.n))
      .replace(/\{title\}/gi, resolvedTitle)
      .replace(/\{bab\}/gi, ctx.chapter ? `Bab ${ctx.n}` : '')
      .replace(/\{tp\}/gi, tpLabel)
      .replace(/\{objective\}/gi, activityObjective)
      .replace(/\{category\}/gi, assessmentCategory)
      .replace(/\{date\}/gi, activityDate)
      .trim();
    return { hasStackedSubHeader: true, subHeaderLabel: rendered };
  }

  return { hasStackedSubHeader: false };
}

function leafToHeaderNode(leaf: ExpandedLeafColumn): HeaderTreeNode {
  if (leaf.hasStackedSubHeader) {
    return {
      key: `${leaf.key}__top`,
      label: leaf.label,
      highlight: leaf.highlight,
      isIdentity: leaf.isIdentity,
      align: leaf.align,
      widthPx: leaf.widthPx,
      isStackedParent: true,
      children: [
        {
          key: leaf.key,
          label: leaf.subHeaderLabel ?? '',
          highlight: leaf.highlight,
          isIdentity: leaf.isIdentity,
          align: 'center',
          widthPx: leaf.widthPx,
          isStackedSubHeader: true,
          leaf,
        },
      ],
    };
  }
  return {
    key: leaf.key,
    label: leaf.label,
    highlight: leaf.highlight,
    isIdentity: leaf.isIdentity,
    align: leaf.align,
    widthPx: leaf.widthPx,
    leaf,
  };
}

function buildAutoExpandedLeaves(
  def: ReportCardColumnDef,
  ancestorIds: string[],
  ancestorLabels: string[],
  chapters: Chapter[],
  activities: LearningActivity[],
): ExpandedLeafColumn[] {
  const autoExpand = def.autoExpand || 'none';
  const sortedChapters = [...chapters].sort((a, b) => a.orderIndex - b.orderIndex);
  const dailyActs = [...activities]
    .filter((a) => isChapterDailyActivity(a))
    .sort((a, b) => a.orderIndex - b.orderIndex);
  const midActs = [...activities]
    .filter((a) => isMidSemesterActivity(a))
    .sort((a, b) => a.orderIndex - b.orderIndex);
  const semActs = [...activities]
    .filter((a) => isSemesterExamActivity(a))
    .sort((a, b) => a.orderIndex - b.orderIndex);

  const baseAlign = def.align || (isNumericDataSource(def.sourceType) ? 'center' : 'left');
  const baseWidth = def.widthPx || (def.sourceType === 'student_name' ? 210 : 88);
  const baseHighlight = def.highlight || 'none';
  const parentGroupId = ancestorIds[ancestorIds.length - 1];
  const parentGroupLabel = ancestorLabels[ancestorLabels.length - 1];

  const makeCommon = () => ({
    defId: def.id,
    ancestorIds,
    ancestorLabels,
    parentGroupId,
    parentGroupLabel,
    highlight: baseHighlight,
    decimalPlaces: def.decimalPlaces ?? null,
    suffix: def.suffix,
    emptyDisplay: def.emptyDisplay,
    fontBold: def.fontBold,
    textWrap: def.textWrap,
  });

  if (autoExpand === 'chapters' || autoExpand === 'chapters_sumatif_lm') {
    const isSlmOnly = autoExpand === 'chapters_sumatif_lm';
    const chSourceType: ReportCardDataSource = isSlmOnly ? 'chapter_sumatif_lm_avg' : 'chapter_avg';
    const slmMidActs = isSlmOnly
      ? midActs.filter((a) => isSumatifLingkupMateriActivity(a))
      : [];

    if (sortedChapters.length === 0 && slmMidActs.length === 0) {
      const subHdr = resolveStackedSubHeader(def, { n: 1, seriesIndex: 0 });
      return [
        {
          ...makeCommon(),
          ...subHdr,
          key: `${def.id}__empty_bab`,
          label: applyLabelTemplate(def.labelTemplate, isSlmOnly ? 'Sumatif 1' : 'Bab 1', {
            n: 1,
            title: '',
            bab: 'Bab 1',
            category: isSlmOnly ? 'Sumatif Lingkup Materi' : '',
          }),
          sourceType: chSourceType,
          isNumeric: true,
          isIdentity: false,
          align: 'center',
          widthPx: baseWidth,
          chapterIndex: 1,
        },
      ];
    }

    const chapterLeaves: ExpandedLeafColumn[] = sortedChapters.map((ch, idx) => {
      const cleanTitle = stripBabPrefix(formatBabText(ch.title));
      const subHdr = resolveStackedSubHeader(def, {
        n: idx + 1,
        seriesIndex: idx,
        chapter: ch,
        fallbackTitle: cleanTitle,
      });
      return {
        ...makeCommon(),
        ...subHdr,
        key: `${def.id}__bab_${idx + 1}`,
        label: applyLabelTemplate(def.labelTemplate, isSlmOnly ? `Sumatif ${idx + 1}` : `Bab ${idx + 1}`, {
          n: idx + 1,
          title: cleanTitle,
          bab: `Bab ${idx + 1}`,
          category: isSlmOnly ? 'Sumatif Lingkup Materi' : '',
        }),
        shortLabel: cleanTitle,
        sourceType: chSourceType,
        isNumeric: true,
        isIdentity: false,
        align: 'center',
        widthPx: baseWidth,
        chapterId: ch.id,
        chapterIndex: idx + 1,
      };
    });

    const utsLeaves: ExpandedLeafColumn[] = slmMidActs.map((act, mIdx) => {
      const n = chapterLeaves.length + mIdx + 1;
      const utsTitle = act.title || 'Mid Semester (UTS)';
      const subHdr = resolveStackedSubHeader(def, {
        n,
        seriesIndex: chapterLeaves.length + mIdx,
        activity: act,
        fallbackTitle: utsTitle,
      });
      return {
        ...makeCommon(),
        ...subHdr,
        key: `${def.id}__uts_${mIdx + 1}`,
        label: applyLabelTemplate(def.labelTemplate, utsTitle, {
          n,
          title: utsTitle,
          bab: 'UTS',
          category: 'Sumatif Lingkup Materi',
        }),
        shortLabel: utsTitle,
        sourceType: 'mid_avg',
        isNumeric: true,
        isIdentity: false,
        align: 'center',
        widthPx: Math.max(baseWidth, 88),
        activityId: act.id,
      };
    });

    return [...chapterLeaves, ...utsLeaves];
  }

  if (autoExpand === 'daily_activities') {
    if (dailyActs.length === 0) {
      const subHdr = resolveStackedSubHeader(def, { n: 1, seriesIndex: 0 });
      return [
        {
          ...makeCommon(),
          ...subHdr,
          key: `${def.id}__empty_daily`,
          label: applyLabelTemplate(def.labelTemplate, 'Asesmen 1', { n: 1, title: 'Asesmen 1' }),
          sourceType: 'daily_avg',
          isNumeric: true,
          isIdentity: false,
          align: 'center',
          widthPx: baseWidth,
        },
      ];
    }
    return dailyActs.map((act, idx) => {
      const linkedChapter = sortedChapters.find((c) => c.id === act.chapterId);
      const linkedObj = resolveActivityObjective(act, linkedChapter);
      const catLabel = formatAssessmentCategoryLabel(act.assessmentCategory);
      const subHdr = resolveStackedSubHeader(def, {
        n: idx + 1,
        seriesIndex: idx,
        chapter: linkedChapter,
        activity: act,
        fallbackTitle: act.title || `Asesmen ${idx + 1}`,
      });
      return {
        ...makeCommon(),
        ...subHdr,
        key: `${def.id}__act_${idx + 1}`,
        label: applyLabelTemplate(def.labelTemplate, act.title || `Asesmen ${idx + 1}`, {
          n: idx + 1,
          title: act.title || `Asesmen ${idx + 1}`,
          tp: linkedObj?.label || '',
          category: catLabel,
        }),
        sourceType: 'daily_avg',
        isNumeric: true,
        isIdentity: false,
        align: 'center',
        widthPx: Math.max(baseWidth, 88),
        activityId: act.id,
      };
    });
  }

  if (
    autoExpand === 'formatif_activities' ||
    autoExpand === 'sumatif_activities' ||
    autoExpand === 'sumatif_lm_activities' ||
    autoExpand === 'sumatif_as_activities'
  ) {
    const isFmt = autoExpand === 'formatif_activities';
    const isSumLm = autoExpand === 'sumatif_lm_activities';
    const isSumAs = autoExpand === 'sumatif_as_activities';
    const targetActs = [...activities]
      .filter((a) => {
        if (isFmt) return isFormatifActivity(a);
        if (isSumLm) return isSumatifLingkupMateriActivity(a);
        if (isSumAs) return isSumatifAkhirSemesterActivity(a);
        return isSumatifActivity(a);
      })
      .sort((a, b) => a.orderIndex - b.orderIndex);
    const fallbackBase = isFmt
      ? 'Formatif'
      : isSumLm
        ? 'Sumatif LM'
        : isSumAs
          ? 'Sumatif AS'
          : 'Sumatif';
    const categoryText = isFmt
      ? 'Formatif'
      : isSumLm
        ? 'Sumatif Lingkup Materi'
        : isSumAs
          ? 'Sumatif Akhir Semester'
          : 'Sumatif';
    const fallbackSource: ReportCardDataSource = isFmt
      ? 'formatif_avg'
      : isSumLm
        ? 'sumatif_lm_avg'
        : isSumAs
          ? 'sumatif_as_avg'
          : 'sumatif_avg';
    const keyPrefix = isFmt ? 'fmt' : isSumLm ? 'sumlm' : isSumAs ? 'sumas' : 'sum';

    if (targetActs.length === 0) {
      const subHdr = resolveStackedSubHeader(def, { n: 1, seriesIndex: 0 });
      return [
        {
          ...makeCommon(),
          ...subHdr,
          key: `${def.id}__empty_${autoExpand}`,
          label: applyLabelTemplate(def.labelTemplate, `${fallbackBase} 1`, {
            n: 1,
            title: `${fallbackBase} 1`,
            category: categoryText,
          }),
          sourceType: fallbackSource,
          isNumeric: true,
          isIdentity: false,
          align: 'center',
          widthPx: baseWidth,
        },
      ];
    }

    return targetActs.map((act, idx) => {
      const linkedChapter = sortedChapters.find((c) => c.id === act.chapterId);
      const linkedObj = resolveActivityObjective(act, linkedChapter);
      const subHdr = resolveStackedSubHeader(def, {
        n: idx + 1,
        seriesIndex: idx,
        chapter: linkedChapter,
        activity: act,
        fallbackTitle: act.title || `${fallbackBase} ${idx + 1}`,
      });
      return {
        ...makeCommon(),
        ...subHdr,
        key: `${def.id}__${keyPrefix}_${idx + 1}`,
        label: applyLabelTemplate(def.labelTemplate, act.title || `${fallbackBase} ${idx + 1}`, {
          n: idx + 1,
          title: act.title || `${fallbackBase} ${idx + 1}`,
          tp: linkedObj?.label || '',
          category: categoryText,
        }),
        sourceType: fallbackSource,
        isNumeric: true,
        isIdentity: false,
        align: 'center',
        widthPx: Math.max(baseWidth, 88),
        activityId: act.id,
      };
    });
  }

  if (autoExpand === 'chapter_objectives') {
    const tpEntries: Array<{
      chapter: Chapter;
      chapterIdx: number;
      objIdx: number;
      objText: string;
    }> = [];
    sortedChapters.forEach((ch, chIdx) => {
      const objs = parseLearningObjectives(ch.learningObjective);
      objs.forEach((objText, objIdx) => {
        tpEntries.push({ chapter: ch, chapterIdx: chIdx, objIdx, objText });
      });
    });

    if (tpEntries.length === 0) {
      const subHdr = resolveStackedSubHeader(def, { n: 1, seriesIndex: 0 });
      return [
        {
          ...makeCommon(),
          ...subHdr,
          key: `${def.id}__empty_tp`,
          label: applyLabelTemplate(def.labelTemplate, 'TP 1', {
            n: 1,
            title: '',
            bab: 'Bab 1',
            tp: 'TP 1',
          }),
          sourceType: 'chapter_avg',
          isNumeric: true,
          isIdentity: false,
          align: 'center',
          widthPx: baseWidth,
          chapterIndex: 1,
        },
      ];
    }

    return tpEntries.map((entry, globalIdx) => {
      const n = globalIdx + 1;
      const tpCode = `TP ${n}`;
      const subHdr = resolveStackedSubHeader(def, {
        n,
        seriesIndex: globalIdx,
        chapter: entry.chapter,
        objectiveText: entry.objText,
        objectiveLabel: tpCode,
        fallbackTitle: entry.objText,
      });
      return {
        ...makeCommon(),
        ...subHdr,
        key: `${def.id}__tp_${n}`,
        label: applyLabelTemplate(def.labelTemplate, tpCode, {
          n,
          title: entry.objText,
          bab: `Bab ${entry.chapterIdx + 1}`,
          tp: tpCode,
        }),
        shortLabel: entry.objText,
        sourceType: 'chapter_avg',
        isNumeric: true,
        isIdentity: false,
        align: 'center',
        widthPx: baseWidth,
        chapterId: entry.chapter.id,
        chapterIndex: entry.chapterIdx + 1,
        objectiveIndex: entry.objIdx,
        objectiveText: entry.objText,
      };
    });
  }

  if (autoExpand === 'mid_activities') {
    if (midActs.length === 0) {
      const subHdr = resolveStackedSubHeader(def, { n: 1, seriesIndex: 0 });
      return [
        {
          ...makeCommon(),
          ...subHdr,
          key: `${def.id}__mid_1`,
          label: applyLabelTemplate(def.labelTemplate, 'STS', { n: 1, title: 'STS', category: 'Sumatif' }),
          sourceType: 'mid_avg',
          isNumeric: true,
          isIdentity: false,
          align: 'center',
          widthPx: baseWidth,
        },
      ];
    }
    return midActs.map((act, idx) => {
      const catLabel = formatAssessmentCategoryLabel(act.assessmentCategory) || 'Sumatif';
      const subHdr = resolveStackedSubHeader(def, {
        n: idx + 1,
        seriesIndex: idx,
        activity: act,
        fallbackTitle: act.title || `STS ${idx + 1}`,
      });
      return {
        ...makeCommon(),
        ...subHdr,
        key: `${def.id}__mid_${idx + 1}`,
        label: applyLabelTemplate(def.labelTemplate, act.title || `STS ${idx + 1}`, {
          n: idx + 1,
          title: act.title || `STS ${idx + 1}`,
          category: catLabel,
        }),
        sourceType: 'mid_avg',
        isNumeric: true,
        isIdentity: false,
        align: 'center',
        widthPx: Math.max(baseWidth, 88),
        activityId: act.id,
      };
    });
  }

  if (autoExpand === 'sem_activities') {
    if (semActs.length === 0) {
      const subHdr = resolveStackedSubHeader(def, { n: 1, seriesIndex: 0 });
      return [
        {
          ...makeCommon(),
          ...subHdr,
          key: `${def.id}__sem_1`,
          label: applyLabelTemplate(def.labelTemplate, 'SAS', { n: 1, title: 'SAS', category: 'Sumatif' }),
          sourceType: 'sem_avg',
          isNumeric: true,
          isIdentity: false,
          align: 'center',
          widthPx: baseWidth,
        },
      ];
    }
    return semActs.map((act, idx) => {
      const catLabel = formatAssessmentCategoryLabel(act.assessmentCategory) || 'Sumatif';
      const subHdr = resolveStackedSubHeader(def, {
        n: idx + 1,
        seriesIndex: idx,
        activity: act,
        fallbackTitle: act.title || `SAS ${idx + 1}`,
      });
      return {
        ...makeCommon(),
        ...subHdr,
        key: `${def.id}__sem_${idx + 1}`,
        label: applyLabelTemplate(def.labelTemplate, act.title || `SAS ${idx + 1}`, {
          n: idx + 1,
          title: act.title || `SAS ${idx + 1}`,
          category: catLabel,
        }),
        sourceType: 'sem_avg',
        isNumeric: true,
        isIdentity: false,
        align: 'center',
        widthPx: Math.max(baseWidth, 88),
        activityId: act.id,
      };
    });
  }

  if (autoExpand === 'manual_series') {
    const count = Math.max(1, Math.min(20, def.manualCount || 3));
    const prefix = (def.manualPrefix || def.label || 'Kolom').trim();
    return Array.from({ length: count }, (_, idx) => {
      const matchedChapter = sortedChapters[idx];
      const matchedActivity = dailyActs[idx];
      const subHdr = resolveStackedSubHeader(def, {
        n: idx + 1,
        seriesIndex: idx,
        chapter: matchedChapter,
        activity: matchedActivity,
        fallbackTitle: `${prefix} ${idx + 1}`,
      });
      return {
        ...makeCommon(),
        ...subHdr,
        key: `${def.id}__m_${idx + 1}`,
        label: applyLabelTemplate(def.labelTemplate, `${prefix} ${idx + 1}`, {
          n: idx + 1,
          title: matchedChapter ? stripBabPrefix(formatBabText(matchedChapter.title)) : `${prefix} ${idx + 1}`,
          bab: `Bab ${idx + 1}`,
        }),
        sourceType: def.sourceType,
        isNumeric: isNumericDataSource(def.sourceType),
        isIdentity: isIdentityDataSource(def.sourceType),
        align: baseAlign,
        widthPx: baseWidth,
        chapterIndex:
          def.sourceType === 'chapter_avg' ||
          def.sourceType === 'chapter_formatif_avg' ||
          def.sourceType === 'chapter_sumatif_avg' ||
          def.sourceType === 'chapter_sumatif_lm_avg' ||
          def.sourceType === 'chapter_sumatif_as_avg'
            ? idx + 1
            : def.chapterIndex,
        manualValue: def.manualValue,
        formulaTargets: def.formulaTargets,
        formulaWeights: def.formulaWeights,
        formulaExpression: def.formulaExpression,
      };
    });
  }

  const singleChapter =
    def.sourceType === 'chapter_avg' ||
    def.sourceType === 'chapter_formatif_avg' ||
    def.sourceType === 'chapter_sumatif_avg' ||
    def.sourceType === 'chapter_sumatif_lm_avg' ||
    def.sourceType === 'chapter_sumatif_as_avg'
      ? sortedChapters[(def.chapterIndex || 1) - 1]
      : undefined;
  const subHdr = resolveStackedSubHeader(def, {
    n: def.chapterIndex || 1,
    chapter: singleChapter,
    fallbackTitle: def.label || 'Kolom',
  });

  return [
    {
      ...makeCommon(),
      ...subHdr,
      key: def.id,
      label: def.label || 'Kolom',
      sourceType: def.sourceType,
      isNumeric: isNumericDataSource(def.sourceType),
      isIdentity: isIdentityDataSource(def.sourceType),
      align: baseAlign,
      widthPx: baseWidth,
      chapterIndex: def.chapterIndex,
      manualValue: def.manualValue,
      formulaTargets: def.formulaTargets,
      formulaWeights: def.formulaWeights,
      formulaExpression: def.formulaExpression,
    },
  ];
}

function buildHeaderTreeNodes(
  defs: ReportCardColumnDef[],
  ancestorIds: string[],
  ancestorLabels: string[],
  chapters: Chapter[],
  activities: LearningActivity[],
): HeaderTreeNode[] {
  const nodes: HeaderTreeNode[] = [];
  const sortedChapters = [...chapters].sort((a, b) => a.orderIndex - b.orderIndex);

  for (const colDef of defs || []) {
    const autoExpand = colDef.autoExpand || 'none';
    const nextAncestorIds = [...ancestorIds, colDef.id];
    const nextAncestorLabels = [...ancestorLabels, colDef.label || 'Grup'];

    if (
      autoExpand === 'chapter_activities' ||
      autoExpand === 'chapter_formatif_activities' ||
      autoExpand === 'chapter_sumatif_activities' ||
      autoExpand === 'chapter_sumatif_lm_activities' ||
      autoExpand === 'chapter_sumatif_as_activities'
    ) {
      let globalSubTaskIndex = 0;
      const filterCat: 'formatif' | 'sumatif' | 'sumatif_lm' | 'sumatif_as' | null =
        autoExpand === 'chapter_formatif_activities'
          ? 'formatif'
          : autoExpand === 'chapter_sumatif_activities'
            ? 'sumatif'
            : autoExpand === 'chapter_sumatif_lm_activities'
              ? 'sumatif_lm'
              : autoExpand === 'chapter_sumatif_as_activities'
                ? 'sumatif_as'
                : null;
      const fallbackAvgSource: ReportCardDataSource =
        filterCat === 'formatif'
          ? 'chapter_formatif_avg'
          : filterCat === 'sumatif'
            ? 'chapter_sumatif_avg'
            : filterCat === 'sumatif_lm'
              ? 'chapter_sumatif_lm_avg'
              : filterCat === 'sumatif_as'
                ? 'chapter_sumatif_as_avg'
                : 'chapter_avg';
      const fallbackTaskSource: ReportCardDataSource =
        filterCat === 'formatif'
          ? 'formatif_avg'
          : filterCat === 'sumatif'
            ? 'sumatif_avg'
            : filterCat === 'sumatif_lm'
              ? 'sumatif_lm_avg'
              : filterCat === 'sumatif_as'
                ? 'sumatif_as_avg'
                : 'daily_avg';
      const filterCatLabel =
        filterCat === 'formatif'
          ? 'Formatif'
          : filterCat === 'sumatif'
            ? 'Sumatif'
            : filterCat === 'sumatif_lm'
              ? 'Sumatif Lingkup Materi'
              : filterCat === 'sumatif_as'
                ? 'Sumatif Akhir Semester'
                : '';

      const babNodes: HeaderTreeNode[] =
        sortedChapters.length === 0
          ? [
              {
                key: `${colDef.id}__bab1_grp`,
                label: applyLabelTemplate(colDef.labelTemplate, 'Bab 1', {
                  n: 1,
                  title: '',
                  bab: 'Bab 1',
                }),
                highlight: colDef.highlight || 'none',
                isIdentity: false,
                align: 'center',
                children: [
                  leafToHeaderNode({
                    key: `${colDef.id}__bab1_empty`,
                    defId: colDef.id,
                    ancestorIds: nextAncestorIds,
                    ancestorLabels: [...nextAncestorLabels, 'Bab 1'],
                    parentGroupId: colDef.id,
                    parentGroupLabel: 'Bab 1',
                    label: applyLabelTemplate(colDef.subLabelTemplate, 'Belum ada asesmen', {
                      n: 1,
                      title: 'Asesmen 1',
                      bab: 'Bab 1',
                      category: filterCatLabel,
                    }),
                    sourceType: fallbackAvgSource,
                    isNumeric: true,
                    isIdentity: false,
                    align: 'center',
                    widthPx: colDef.widthPx || 92,
                    highlight: colDef.highlight || 'none',
                    decimalPlaces: colDef.decimalPlaces ?? null,
                    chapterIndex: 1,
                    ...resolveStackedSubHeader(colDef, { n: 1 }),
                  }),
                ],
              },
            ]
          : sortedChapters.map((ch, chIdx) => {
              const chActs = activities
                .filter((a) => {
                  if (!isChapterDailyActivity(a) || a.chapterId !== ch.id) return false;
                  if (filterCat === 'formatif') return isFormatifActivity(a);
                  if (filterCat === 'sumatif') return isSumatifActivity(a);
                  if (filterCat === 'sumatif_lm') return isSumatifLingkupMateriActivity(a);
                  if (filterCat === 'sumatif_as') return isSumatifAkhirSemesterActivity(a);
                  return true;
                })
                .sort((a, b) => a.orderIndex - b.orderIndex);
              const cleanTitle = stripBabPrefix(formatBabText(ch.title));
              const groupLabel = applyLabelTemplate(
                colDef.labelTemplate,
                `Bab ${chIdx + 1}: ${cleanTitle}`,
                { n: chIdx + 1, title: cleanTitle, bab: `Bab ${chIdx + 1}` },
              );
              const actChildren: HeaderTreeNode[] =
                chActs.length > 0
                  ? chActs.map((act, actIdx) => {
                      globalSubTaskIndex += 1;
                      const continuousN = globalSubTaskIndex;
                      const linkedObj = resolveActivityObjective(act, ch);
                      const catLabel = formatAssessmentCategoryLabel(
                        act.assessmentCategory,
                        resolveSumatifScope(act),
                      );
                      return leafToHeaderNode({
                        key: `${colDef.id}__b${chIdx + 1}_a${actIdx + 1}`,
                        defId: colDef.id,
                        ancestorIds: nextAncestorIds,
                        ancestorLabels: [
                          ...(colDef.kind === 'group' ? nextAncestorLabels : ancestorLabels),
                          groupLabel,
                        ],
                        parentGroupId: colDef.id,
                        parentGroupLabel: groupLabel,
                        label: applyLabelTemplate(
                          colDef.subLabelTemplate,
                          act.title || `Asesmen ${continuousN}`,
                          {
                            n: continuousN,
                            title: act.title || `Asesmen ${continuousN}`,
                            bab: `Bab ${chIdx + 1}`,
                            tp: linkedObj?.label || '',
                            category: catLabel,
                          },
                        ),
                        sourceType: fallbackTaskSource,
                        isNumeric: true,
                        isIdentity: false,
                        align: 'center',
                        widthPx: colDef.widthPx || 86,
                        highlight: colDef.highlight || 'none',
                        decimalPlaces: colDef.decimalPlaces ?? null,
                        suffix: colDef.suffix,
                        emptyDisplay: colDef.emptyDisplay,
                        fontBold: colDef.fontBold,
                        textWrap: colDef.textWrap,
                        chapterId: ch.id,
                        activityId: act.id,
                        ...resolveStackedSubHeader(colDef, {
                          n: continuousN,
                          seriesIndex: continuousN - 1,
                          chapter: ch,
                          activity: act,
                        }),
                      });
                    })
                  : (() => {
                      globalSubTaskIndex += 1;
                      const continuousN = globalSubTaskIndex;
                      return [
                        leafToHeaderNode({
                          key: `${colDef.id}__b${chIdx + 1}_avg`,
                          defId: colDef.id,
                          ancestorIds: nextAncestorIds,
                          ancestorLabels: [
                            ...(colDef.kind === 'group' ? nextAncestorLabels : ancestorLabels),
                            groupLabel,
                          ],
                          parentGroupId: colDef.id,
                          parentGroupLabel: groupLabel,
                          label: applyLabelTemplate(
                            colDef.subLabelTemplate,
                            `Rata Bab ${chIdx + 1}`,
                            {
                              n: continuousN,
                              title: `Rata Bab ${chIdx + 1}`,
                              bab: `Bab ${chIdx + 1}`,
                              category: filterCatLabel,
                            },
                          ),
                          sourceType: fallbackAvgSource,
                          isNumeric: true,
                          isIdentity: false,
                          align: 'center',
                          widthPx: colDef.widthPx || 86,
                          highlight: colDef.highlight || 'none',
                          decimalPlaces: colDef.decimalPlaces ?? null,
                          chapterId: ch.id,
                          chapterIndex: chIdx + 1,
                          ...resolveStackedSubHeader(colDef, {
                            n: continuousN,
                            seriesIndex: continuousN - 1,
                            chapter: ch,
                          }),
                        }),
                      ];
                    })();

              return {
                key: `${colDef.id}__grp_b${chIdx + 1}`,
                label: groupLabel,
                highlight: colDef.highlight || 'none',
                isIdentity: false,
                align: 'center',
                children: actChildren,
              };
            });

      if (colDef.kind === 'group') {
        nodes.push({
          key: colDef.id,
          label: colDef.label || 'Grup Bab',
          highlight: colDef.highlight || 'none',
          isIdentity: false,
          align: 'center',
          children: babNodes,
        });
      } else {
        nodes.push(...babNodes);
      }
      continue;
    }

    if (colDef.kind === 'group') {
      let children: HeaderTreeNode[] = [];
      if (autoExpand !== 'none') {
        const leaves = buildAutoExpandedLeaves(
          colDef,
          nextAncestorIds,
          nextAncestorLabels,
          chapters,
          activities,
        );
        children = leaves.map(leafToHeaderNode);
      } else {
        children = buildHeaderTreeNodes(
          colDef.subColumns || [],
          nextAncestorIds,
          nextAncestorLabels,
          chapters,
          activities,
        );
      }
      if (children.length === 0) {
        const placeholderLeaf: ExpandedLeafColumn = {
          key: `${colDef.id}__placeholder`,
          defId: colDef.id,
          ancestorIds: nextAncestorIds,
          ancestorLabels: nextAncestorLabels,
          parentGroupId: colDef.id,
          parentGroupLabel: colDef.label,
          label: 'Sub-kolom',
          sourceType: 'manual_text',
          isNumeric: false,
          isIdentity: false,
          align: 'center',
          widthPx: 90,
          highlight: 'none',
          decimalPlaces: null,
          manualValue: '—',
        };
        children = [leafToHeaderNode(placeholderLeaf)];
      }
      nodes.push({
        key: colDef.id,
        label: colDef.label || 'Grup Kolom',
        highlight: colDef.highlight || 'none',
        isIdentity: false,
        align: 'center',
        children,
      });
    } else {
      const leaves = buildAutoExpandedLeaves(
        colDef,
        ancestorIds,
        ancestorLabels,
        chapters,
        activities,
      );
      leaves.forEach((leaf) => {
        nodes.push(leafToHeaderNode(leaf));
      });
    }
  }

  return nodes;
}

function getTreeMaxDepth(nodes: HeaderTreeNode[]): number {
  let max = 1;
  for (const n of nodes) {
    if (n.children && n.children.length > 0) {
      max = Math.max(max, 1 + getTreeMaxDepth(n.children));
    }
  }
  return max;
}

function countTreeLeaves(node: HeaderTreeNode): number {
  if (!node.children || node.children.length === 0) return 1;
  return node.children.reduce((acc, ch) => acc + countTreeLeaves(ch), 0);
}

function flattenHeaderTree(tree: HeaderTreeNode[]): {
  headerDepth: number;
  headerRows: ReportCardHeaderCell[][];
  leafColumns: ExpandedLeafColumn[];
} {
  if (tree.length === 0) {
    return { headerDepth: 1, headerRows: [[]], leafColumns: [] };
  }
  const headerDepth = getTreeMaxDepth(tree);
  const headerRows: ReportCardHeaderCell[][] = Array.from({ length: headerDepth }, () => []);
  const leafColumns: ExpandedLeafColumn[] = [];

  const walk = (nodes: HeaderTreeNode[], depth: number, startLeafIdx: number): number => {
    let cursor = startLeafIdx;
    for (const node of nodes) {
      const span = countTreeLeaves(node);
      if (node.children && node.children.length > 0) {
        headerRows[depth].push({
          key: node.key,
          label: node.label,
          colSpan: span,
          rowSpan: 1,
          leafStartIndex: cursor,
          highlight: node.highlight,
          isIdentity: node.isIdentity,
          align: 'center',
          widthPx: node.widthPx,
          isGroupHeader: !node.isStackedParent,
          isStackedSubHeader: false,
        });
        walk(node.children, depth + 1, cursor);
      } else {
        headerRows[depth].push({
          key: node.key,
          label: node.label,
          colSpan: 1,
          rowSpan: headerDepth - depth,
          leafStartIndex: cursor,
          highlight: node.highlight,
          isIdentity: node.isIdentity,
          align: node.align,
          widthPx: node.widthPx,
          isGroupHeader: false,
          isStackedSubHeader: Boolean(node.isStackedSubHeader),
        });
        if (node.leaf) {
          leafColumns.push(node.leaf);
        }
      }
      cursor += span;
    }
    return cursor;
  };

  walk(tree, 0, 0);
  return { headerDepth, headerRows, leafColumns };
}

export function buildReportCardTable(params: {
  format: SchoolReportCardFormat;
  schoolClass?: SchoolClass | null;
  subject?: Subject | null;
  students: Student[];
  chapters: Chapter[];
  activities: LearningActivity[];
  grades: Record<string, Record<string, number | null>>;
  sessions: AttendanceSession[];
  weights: CombinedWeights;
}): ComputedReportCardTable {
  const {
    format,
    schoolClass,
    subject,
    students,
    chapters,
    activities,
    grades,
    sessions,
    weights,
  } = params;

  const options = resolveTableOptions(format.tableOptions);
  const defaultEmpty = options.emptyCellText;
  const sortedChapters = [...chapters].sort((a, b) => a.orderIndex - b.orderIndex);
  const dailyActs = activities.filter((a) => isChapterDailyActivity(a));
  const formatifActs = activities.filter((a) => isFormatifActivity(a));
  const sumatifActs = activities.filter((a) => isSumatifActivity(a));
  const sumatifLmActs = activities.filter((a) => isSumatifLingkupMateriActivity(a));
  const sumatifAsActs = activities.filter((a) => isSumatifAkhirSemesterActivity(a));
  const sumatifAsTesActs = sumatifAsActs.filter(
    (a) =>
      isMidSemesterActivity(a) ||
      isSemesterExamActivity(a) ||
      a.activityType === 'Ulangan Harian',
  );
  const sumatifAsNonTesActs = sumatifAsActs.filter(
    (a) =>
      !isMidSemesterActivity(a) &&
      !isSemesterExamActivity(a) &&
      a.activityType !== 'Ulangan Harian',
  );
  const practiceActs = activities.filter(
    (a) =>
      a.activityType === 'Tugas Praktik' ||
      /praktik/i.test(a.customTypeLabel || ''),
  );
  const otherActs = activities.filter((a) => a.activityType === 'Lain-lain');
  const midActs = activities.filter((a) => isMidSemesterActivity(a));
  const semActs = activities.filter((a) => isSemesterExamActivity(a));
  const normalizedWeights = normalizeCombinedWeights(weights);
  const kkmUsed =
    format.kkmOverride !== null && format.kkmOverride !== undefined && Number.isFinite(format.kkmOverride)
      ? format.kkmOverride
      : subject?.kkm ?? 75;

  // Step 1: Build arbitrary N-level nested header tree
  const tree = buildHeaderTreeNodes(format.columns || [], [], [], chapters, activities);
  const { headerDepth, headerRows, leafColumns } = flattenHeaderTree(tree);

  // Determine primary score column key
  let primaryColumnKey = format.primaryScoreColumnKey || '';
  const hasExplicitPrimary = leafColumns.some(
    (c) => c.key === primaryColumnKey || c.defId === primaryColumnKey,
  );
  if (!primaryColumnKey || !hasExplicitPrimary) {
    const highlightedNumeric = [...leafColumns]
      .reverse()
      .find((c) => c.highlight === 'primary' && c.isNumeric);
    const lastFormula = [...leafColumns]
      .reverse()
      .find((c) => isFormulaDataSource(c.sourceType));
    const lastNumeric = [...leafColumns].reverse().find((c) => c.isNumeric);
    primaryColumnKey = highlightedNumeric?.key || lastFormula?.key || lastNumeric?.key || '';
  }
  const primaryLeaf = leafColumns.find(
    (c) => c.key === primaryColumnKey || c.defId === primaryColumnKey,
  );
  const resolvedPrimaryKey = primaryLeaf?.key || '';

  const computeBaseCell = (
    student: Student,
    rowIndex: number,
    leaf: ExpandedLeafColumn,
  ): { rawNumeric: number | null; text?: string } => {
    const stGrades = grades[student.id] || {};
    const att = computeAttendanceSummary(student.id, sessions);
    const cellEmpty = leaf.emptyDisplay !== undefined && leaf.emptyDisplay !== '' ? leaf.emptyDisplay : defaultEmpty;

    if (leaf.activityId) {
      const raw = stGrades[leaf.activityId];
      const num = typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
      return { rawNumeric: num };
    }

    switch (leaf.sourceType) {
      case 'row_number':
        return { rawNumeric: null, text: String(rowIndex + 1) };
      case 'student_name':
        return { rawNumeric: null, text: student.name || cellEmpty };
      case 'student_nis':
        return { rawNumeric: null, text: student.nis || cellEmpty };
      case 'student_gender':
        return { rawNumeric: null, text: student.gender || cellEmpty };
      case 'student_class':
        return { rawNumeric: null, text: student.className || schoolClass?.name || cellEmpty };
      case 'student_major':
        return { rawNumeric: null, text: student.majorName || schoolClass?.majorName || cellEmpty };

      case 'attendance_hadir':
        return { rawNumeric: att.hadir };
      case 'attendance_sakit':
        return { rawNumeric: att.sakit };
      case 'attendance_izin':
        return { rawNumeric: att.izin };
      case 'attendance_alpa':
        return { rawNumeric: att.alpa };
      case 'attendance_bolos':
        return { rawNumeric: att.bolos };
      case 'attendance_score':
        return { rawNumeric: att.totalMeetings > 0 ? att.score : null };
      case 'attendance_label':
        return {
          rawNumeric: null,
          text:
            att.totalMeetings > 0
              ? `H:${att.hadir} S:${att.sakit} I:${att.izin} A:${att.alpa}`
              : cellEmpty,
        };

      case 'chapter_avg': {
        const targetCh = leaf.chapterId
          ? sortedChapters.find((c) => c.id === leaf.chapterId)
          : sortedChapters[(leaf.chapterIndex || 1) - 1];
        if (!targetCh) return { rawNumeric: null };
        const chActs = dailyActs.filter((a) => {
          if (a.chapterId !== targetCh.id) return false;
          if (typeof leaf.objectiveIndex === 'number') {
            const linked = resolveActivityObjective(a, targetCh);
            return linked?.index === leaf.objectiveIndex;
          }
          return true;
        });
        return { rawNumeric: computeAverage(chActs.map((a) => stGrades[a.id])) };
      }

      case 'chapter_formatif_avg': {
        const targetCh = leaf.chapterId
          ? sortedChapters.find((c) => c.id === leaf.chapterId)
          : sortedChapters[(leaf.chapterIndex || 1) - 1];
        if (!targetCh) return { rawNumeric: null };
        const chActs = dailyActs.filter(
          (a) => a.chapterId === targetCh.id && isFormatifActivity(a),
        );
        return { rawNumeric: computeAverage(chActs.map((a) => stGrades[a.id])) };
      }

      case 'chapter_sumatif_avg': {
        const targetCh = leaf.chapterId
          ? sortedChapters.find((c) => c.id === leaf.chapterId)
          : sortedChapters[(leaf.chapterIndex || 1) - 1];
        if (!targetCh) return { rawNumeric: null };
        const chActs = dailyActs.filter(
          (a) => a.chapterId === targetCh.id && isSumatifActivity(a),
        );
        return { rawNumeric: computeAverage(chActs.map((a) => stGrades[a.id])) };
      }

      case 'chapter_sumatif_lm_avg': {
        const targetCh = leaf.chapterId
          ? sortedChapters.find((c) => c.id === leaf.chapterId)
          : sortedChapters[(leaf.chapterIndex || 1) - 1];
        if (!targetCh) return { rawNumeric: null };
        const chActs = dailyActs.filter(
          (a) => a.chapterId === targetCh.id && isSumatifLingkupMateriActivity(a),
        );
        return { rawNumeric: computeAverage(chActs.map((a) => stGrades[a.id])) };
      }

      case 'chapter_sumatif_as_avg': {
        const targetCh = leaf.chapterId
          ? sortedChapters.find((c) => c.id === leaf.chapterId)
          : sortedChapters[(leaf.chapterIndex || 1) - 1];
        if (!targetCh) return { rawNumeric: null };
        const chActs = dailyActs.filter(
          (a) => a.chapterId === targetCh.id && isSumatifAkhirSemesterActivity(a),
        );
        return { rawNumeric: computeAverage(chActs.map((a) => stGrades[a.id])) };
      }

      case 'daily_avg':
        return { rawNumeric: computeAverage(dailyActs.map((a) => stGrades[a.id])) };

      case 'formatif_avg':
        return { rawNumeric: computeAverage(formatifActs.map((a) => stGrades[a.id])) };

      case 'sumatif_avg':
        return { rawNumeric: computeAverage(sumatifActs.map((a) => stGrades[a.id])) };

      case 'sumatif_lm_avg':
        return { rawNumeric: computeAverage(sumatifLmActs.map((a) => stGrades[a.id])) };

      case 'sumatif_as_avg':
        return { rawNumeric: computeAverage(sumatifAsActs.map((a) => stGrades[a.id])) };

      case 'sumatif_as_tes_avg':
        return { rawNumeric: computeAverage(sumatifAsTesActs.map((a) => stGrades[a.id])) };

      case 'sumatif_as_nontes_avg':
        return { rawNumeric: computeAverage(sumatifAsNonTesActs.map((a) => stGrades[a.id])) };

      case 'practice_avg':
        return { rawNumeric: computeAverage(practiceActs.map((a) => stGrades[a.id])) };

      case 'other_avg':
        return { rawNumeric: computeAverage(otherActs.map((a) => stGrades[a.id])) };

      case 'non_test_auto': {
        return {
          rawNumeric: computeStudentNonTestScore(
            stGrades,
            activities,
            subject?.nonTestSource,
            subject?.nonTestActivityIds,
          ),
        };
      }

      case 'mid_avg':
        return { rawNumeric: computeAverage(midActs.map((a) => stGrades[a.id])) };

      case 'sem_avg':
        return { rawNumeric: computeAverage(semActs.map((a) => stGrades[a.id])) };

      case 'semester_avg': {
        const mid = computeAverage(midActs.map((a) => stGrades[a.id]));
        const sem = computeAverage(semActs.map((a) => stGrades[a.id]));
        return { rawNumeric: computeSemesterAverage(mid, sem) };
      }

      case 'weighted_combined': {
        const attScore = att.totalMeetings > 0 ? att.score : null;
        const dailyScore = computeAverage(dailyActs.map((a) => stGrades[a.id]));
        const midScore = computeAverage(midActs.map((a) => stGrades[a.id]));
        const semScore = computeAverage(semActs.map((a) => stGrades[a.id]));
        const parts: Array<{ val: number | null; w: number }> = [
          { val: attScore, w: normalizedWeights.attendance },
          { val: dailyScore, w: normalizedWeights.daily },
          { val: midScore, w: normalizedWeights.midSemester },
          { val: semScore, w: normalizedWeights.semester },
        ];
        const valid = parts.filter((p) => p.val !== null && p.w > 0);
        if (valid.length === 0) return { rawNumeric: null };
        const wSum = valid.reduce((acc, p) => acc + p.w, 0);
        const total = valid.reduce((acc, p) => acc + (p.val as number) * p.w, 0);
        return { rawNumeric: wSum > 0 ? total / wSum : null };
      }

      case 'manual_text':
        return { rawNumeric: null, text: leaf.manualValue || cellEmpty };

      default:
        return { rawNumeric: null };
    }
  };

  // Step 2: Compute student rows (Pass 1 DB -> Pass 2 Multi-level Formulas -> Pass 3 Predicates/Display)
  const rows: ComputedStudentRow[] = students.map((student, rowIndex) => {
    const numericMap: Record<string, number | null> = {};
    const textMap: Record<string, string> = {};

    for (const leaf of leafColumns) {
      if (
        isFormulaDataSource(leaf.sourceType) ||
        leaf.sourceType === 'predicate_letter' ||
        leaf.sourceType === 'predicate_desc' ||
        leaf.sourceType === 'completion_status'
      ) {
        numericMap[leaf.key] = null;
        continue;
      }
      const res = computeBaseCell(student, rowIndex, leaf);
      numericMap[leaf.key] = res.rawNumeric;
      if (res.text !== undefined) {
        textMap[leaf.key] = res.text;
      }
    }

    // Matches exact leaf key, leaf defId, OR ANY ancestor group ID at any nesting depth!
    const lookupSeries = (targetId: string): number[] => {
      const norm = targetId.trim().toLowerCase();
      const matched = leafColumns.filter(
        (c) =>
          c.key.toLowerCase() === norm ||
          c.defId.toLowerCase() === norm ||
          c.ancestorIds.some((aid) => aid.toLowerCase() === norm),
      );
      const vals: number[] = [];
      for (const m of matched) {
        const v = numericMap[m.key];
        if (typeof v === 'number' && Number.isFinite(v)) {
          vals.push(v);
        }
      }
      return vals;
    };

    const formulaLeaves = leafColumns.filter((c) => isFormulaDataSource(c.sourceType));
    for (let pass = 0; pass < 5 && formulaLeaves.length > 0; pass++) {
      for (const leaf of formulaLeaves) {
        const targets = leaf.formulaTargets || [];
        if (leaf.sourceType === 'formula_custom') {
          numericMap[leaf.key] = evaluateCustomFormula(leaf.formulaExpression || '', (ident) => {
            if (
              ident.toLowerCase() === leaf.key.toLowerCase() ||
              ident.toLowerCase() === leaf.defId.toLowerCase()
            ) {
              return [];
            }
            return lookupSeries(ident);
          });
        } else if (leaf.sourceType === 'formula_weighted') {
          const weightsMap = leaf.formulaWeights || {};
          let weightedSum = 0;
          let weightTotal = 0;
          for (const tId of targets) {
            if (tId === leaf.key || tId === leaf.defId) continue;
            const vals = lookupSeries(tId);
            if (vals.length === 0) continue;
            const avgForTarget = vals.reduce((a, b) => a + b, 0) / vals.length;
            const w = Number(weightsMap[tId] ?? 1);
            if (Number.isFinite(w) && w > 0) {
              weightedSum += avgForTarget * w;
              weightTotal += w;
            }
          }
          numericMap[leaf.key] = weightTotal > 0 ? weightedSum / weightTotal : null;
        } else {
          const vals: number[] = [];
          for (const tId of targets) {
            if (tId === leaf.key || tId === leaf.defId) continue;
            vals.push(...lookupSeries(tId));
          }
          if (vals.length === 0) {
            numericMap[leaf.key] = null;
          } else if (leaf.sourceType === 'formula_avg') {
            numericMap[leaf.key] = vals.reduce((a, b) => a + b, 0) / vals.length;
          } else if (leaf.sourceType === 'formula_sum') {
            numericMap[leaf.key] = vals.reduce((a, b) => a + b, 0);
          } else if (leaf.sourceType === 'formula_min') {
            numericMap[leaf.key] = Math.min(...vals);
          } else if (leaf.sourceType === 'formula_max') {
            numericMap[leaf.key] = Math.max(...vals);
          }
        }
      }
    }

    const rawPrimary = resolvedPrimaryKey ? numericMap[resolvedPrimaryKey] ?? null : null;
    const primaryDecimals = getRoundingDecimals(format.roundingMode, primaryLeaf?.decimalPlaces);
    const primaryScore = rawPrimary !== null ? roundNumeric(rawPrimary, primaryDecimals) : null;
    const passed = primaryScore !== null ? primaryScore >= kkmUsed : null;
    const predicate = computePredicateFromScore(primaryScore, kkmUsed, options.predicateRules);
    const predicateLabel = resolvePredicateLabel(predicate, options.predicateRules);

    const cells: Record<string, ComputedCellValue> = {};
    for (const leaf of leafColumns) {
      const cellEmpty = leaf.emptyDisplay !== undefined && leaf.emptyDisplay !== '' ? leaf.emptyDisplay : defaultEmpty;
      if (leaf.sourceType === 'predicate_letter') {
        const targetId = leaf.formulaTargets?.[0];
        const targetVals = targetId ? lookupSeries(targetId) : [];
        const scoreForPred =
          targetVals.length > 0
            ? targetVals.reduce((a, b) => a + b, 0) / targetVals.length
            : primaryScore;
        const pred = computePredicateFromScore(scoreForPred, kkmUsed, options.predicateRules);
        const predDisp = resolvePredicateLabel(pred, options.predicateRules);
        cells[leaf.key] = {
          rawNumeric: null,
          display: predDisp || cellEmpty,
          tone: pred === 'A' || pred === 'B' ? 'pass' : pred === 'D' ? 'fail' : 'default',
        };
      } else if (leaf.sourceType === 'completion_status') {
        const targetId = leaf.formulaTargets?.[0];
        const targetVals = targetId ? lookupSeries(targetId) : [];
        const scoreForStatus =
          targetVals.length > 0
            ? targetVals.reduce((a, b) => a + b, 0) / targetVals.length
            : primaryScore;
        if (scoreForStatus === null) {
          cells[leaf.key] = { rawNumeric: null, display: cellEmpty, tone: 'muted' };
        } else {
          const isPass = scoreForStatus >= kkmUsed;
          cells[leaf.key] = {
            rawNumeric: null,
            display: isPass ? 'Tuntas' : 'Belum Tuntas',
            tone: isPass ? 'pass' : 'fail',
          };
        }
      } else if (leaf.sourceType === 'predicate_desc') {
        cells[leaf.key] = {
          rawNumeric: null,
          display: buildPredicateDescription(predicate, subject?.name || '', cellEmpty),
          tone: 'default',
        };
      } else if (leaf.isNumeric) {
        const val = numericMap[leaf.key] ?? null;
        const isAttendanceCount =
          leaf.sourceType === 'attendance_hadir' ||
          leaf.sourceType === 'attendance_sakit' ||
          leaf.sourceType === 'attendance_izin' ||
          leaf.sourceType === 'attendance_alpa' ||
          leaf.sourceType === 'attendance_bolos';
        const decimals = isAttendanceCount
          ? 0
          : getRoundingDecimals(format.roundingMode, leaf.decimalPlaces);
        const display = formatNumericDisplay(val, decimals, cellEmpty, leaf.suffix || '');
        const rounded = val !== null ? roundNumeric(val, decimals) : null;
        let tone: ComputedCellValue['tone'] = 'default';
        if (val === null) tone = 'muted';
        else if (leaf.highlight === 'primary') tone = 'primary';
        else if (!isAttendanceCount && rounded !== null && rounded < kkmUsed && leaf.sourceType !== 'formula_sum') {
          tone = 'fail';
        }
        cells[leaf.key] = { rawNumeric: rounded, display, tone };
      } else {
        cells[leaf.key] = {
          rawNumeric: null,
          display: textMap[leaf.key] ?? cellEmpty,
          tone: 'default',
        };
      }
    }

    return {
      student,
      rowIndex,
      cells,
      primaryScore,
      passed,
      predicate,
      predicateLabel,
    };
  });

  // Step 3: Compute summary footer rows
  const footerRows: ComputedFooterRow[] = (format.footerRows || []).map((fDef) => {
    const fCells: Record<string, string> = {};
    for (const leaf of leafColumns) {
      if (fDef.aggregation === 'manual') {
        fCells[leaf.key] = fDef.manualValue || defaultEmpty;
        continue;
      }
      if (!leaf.isNumeric) {
        fCells[leaf.key] = '';
        continue;
      }
      const colVals = rows
        .map((r) => r.cells[leaf.key]?.rawNumeric)
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

      if (colVals.length === 0) {
        fCells[leaf.key] = defaultEmpty;
        continue;
      }
      const isAttendanceCount =
        leaf.sourceType === 'attendance_hadir' ||
        leaf.sourceType === 'attendance_sakit' ||
        leaf.sourceType === 'attendance_izin' ||
        leaf.sourceType === 'attendance_alpa' ||
        leaf.sourceType === 'attendance_bolos';
      const dec = isAttendanceCount ? 0 : getRoundingDecimals(format.roundingMode, leaf.decimalPlaces);

      if (fDef.aggregation === 'class_avg') {
        const avg = colVals.reduce((a, b) => a + b, 0) / colVals.length;
        fCells[leaf.key] = formatNumericDisplay(avg, dec === 0 ? 1 : dec, defaultEmpty, leaf.suffix || '');
      } else if (fDef.aggregation === 'class_max') {
        fCells[leaf.key] = formatNumericDisplay(Math.max(...colVals), dec, defaultEmpty, leaf.suffix || '');
      } else if (fDef.aggregation === 'class_min') {
        fCells[leaf.key] = formatNumericDisplay(Math.min(...colVals), dec, defaultEmpty, leaf.suffix || '');
      } else if (fDef.aggregation === 'class_sum') {
        fCells[leaf.key] = formatNumericDisplay(colVals.reduce((a, b) => a + b, 0), dec, defaultEmpty, leaf.suffix || '');
      } else if (fDef.aggregation === 'pass_count') {
        if (isAttendanceCount) {
          fCells[leaf.key] = defaultEmpty;
        } else {
          const passed = colVals.filter((v) => v >= kkmUsed).length;
          fCells[leaf.key] = `${passed}/${colVals.length}`;
        }
      } else if (fDef.aggregation === 'pass_rate') {
        if (isAttendanceCount) {
          fCells[leaf.key] = defaultEmpty;
        } else {
          const passed = colVals.filter((v) => v >= kkmUsed).length;
          fCells[leaf.key] = `${Math.round((passed / colVals.length) * 100)}%`;
        }
      }
    }
    return {
      id: fDef.id,
      label: fDef.label,
      aggregation: fDef.aggregation,
      cells: fCells,
    };
  });

  // Step 4: Statistics
  const gradedRows = rows.filter((r) => r.primaryScore !== null);
  const scores = gradedRows.map((r) => r.primaryScore as number).sort((a, b) => a - b);
  const meanScore = scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
  const medianScore =
    scores.length === 0
      ? null
      : scores.length % 2 === 1
        ? scores[Math.floor(scores.length / 2)]
        : (scores[scores.length / 2 - 1] + scores[scores.length / 2]) / 2;

  let highestRow: ComputedStudentRow | null = null;
  let lowestRow: ComputedStudentRow | null = null;
  for (const r of gradedRows) {
    if (!highestRow || (r.primaryScore as number) > (highestRow.primaryScore as number)) {
      highestRow = r;
    }
    if (!lowestRow || (r.primaryScore as number) < (lowestRow.primaryScore as number)) {
      lowestRow = r;
    }
  }

  const passedCount = gradedRows.filter((r) => r.passed === true).length;
  const failedCount = gradedRows.filter((r) => r.passed === false).length;

  return {
    format,
    options,
    headerDepth,
    headerRows,
    leafColumns,
    rows,
    footerRows,
    stats: {
      totalStudents: rows.length,
      gradedCount: gradedRows.length,
      ungradedCount: rows.length - gradedRows.length,
      meanScore,
      medianScore,
      highestScore: highestRow?.primaryScore ?? null,
      highestStudentName: highestRow?.student.name || '—',
      lowestScore: lowestRow?.primaryScore ?? null,
      lowestStudentName: lowestRow?.student.name || '—',
      passedCount,
      failedCount,
      passRate: gradedRows.length > 0 ? Math.round((passedCount / gradedRows.length) * 100) : 0,
      kkmUsed,
      primaryColumnKey: resolvedPrimaryKey,
      primaryColumnLabel: primaryLeaf?.label || 'Nilai Rapor',
      predicateLabels: {
        A: options.predicateRules.labelA,
        B: options.predicateRules.labelB,
        C: options.predicateRules.labelC,
        D: options.predicateRules.labelD,
      },
      distribution: {
        A: rows.filter((r) => r.predicate === 'A').length,
        B: rows.filter((r) => r.predicate === 'B').length,
        C: rows.filter((r) => r.predicate === 'C').length,
        D: rows.filter((r) => r.predicate === 'D').length,
        ungraded: rows.filter((r) => r.predicate === null).length,
      },
    },
  };
}

// ==================== OFFICIAL STARTER PRESETS FOR ADMIN ====================

export function createKurikulumMerdekaStarterFormat(
  schoolName = '',
): Omit<SchoolReportCardFormat, 'id' | 'createdBy'> {
  return {
    name: 'Format Resmi Nilai Rapor — Kurikulum Merdeka (Sumatif)',
    schoolName,
    description:
      'Format standar nilai rapor dengan grup Sumatif Lingkup Materi (kolom Sumatif + baris sub-judul nama Bab otomatis di bawahnya), Sumatif Akhir Semester (Non Tes, Tes, NA), dan Nilai Rapor.',
    direction: 'horizontal',
    roundingMode: '1_decimal',
    kkmOverride: null,
    primaryScoreColumnKey: 'col_nilai_rapor',
    publishedForTeachers: true,
    tableOptions: resolveTableOptions({ stickyLeftCount: 2 }),
    columns: [
      { id: 'col_no', label: 'No', kind: 'leaf', autoExpand: 'none', sourceType: 'row_number', align: 'center', widthPx: 48, decimalPlaces: 0 },
      { id: 'col_nama', label: 'Nama Siswa', kind: 'leaf', autoExpand: 'none', sourceType: 'student_name', align: 'left', widthPx: 210 },
      {
        id: 'grp_slm',
        label: 'Sumatif Lingkup Materi (Wajib)',
        kind: 'group',
        autoExpand: 'none',
        sourceType: 'manual_text',
        align: 'center',
        subColumns: [
          {
            id: 'col_sumatif_bab',
            label: 'Sumatif Per Bab',
            kind: 'leaf',
            autoExpand: 'chapters',
            labelTemplate: 'Sumatif {n}',
            subHeaderMode: 'chapter_title',
            sourceType: 'chapter_avg',
            align: 'center',
            widthPx: 108,
            decimalPlaces: 0,
          },
          {
            id: 'col_na_slm',
            label: 'NA Sumatif Lingkup Materi',
            kind: 'leaf',
            autoExpand: 'none',
            sourceType: 'formula_avg',
            formulaTargets: ['col_sumatif_bab'],
            align: 'center',
            widthPx: 96,
            highlight: 'subtle',
            decimalPlaces: 1,
          },
        ],
      },
      {
        id: 'grp_sas',
        label: 'Sumatif Akhir Semester (Tidak Wajib)',
        kind: 'group',
        autoExpand: 'none',
        sourceType: 'manual_text',
        align: 'center',
        subColumns: [
          { id: 'col_nontes', label: 'Non Tes', kind: 'leaf', sourceType: 'non_test_auto', align: 'center', widthPx: 78, decimalPlaces: 0 },
          { id: 'col_tes', label: 'Tes', kind: 'leaf', sourceType: 'semester_avg', align: 'center', widthPx: 76, decimalPlaces: 1 },
          {
            id: 'col_na_sas',
            label: 'NA Sumatif Akhir Semester',
            kind: 'leaf',
            sourceType: 'formula_avg',
            formulaTargets: ['col_nontes', 'col_tes'],
            align: 'center',
            widthPx: 96,
            highlight: 'subtle',
            decimalPlaces: 2,
          },
        ],
      },
      {
        id: 'col_nilai_rapor',
        label: 'Nilai Rapor',
        kind: 'leaf',
        autoExpand: 'none',
        sourceType: 'formula_avg',
        formulaTargets: ['col_na_slm', 'col_na_sas'],
        align: 'center',
        widthPx: 98,
        highlight: 'primary',
        decimalPlaces: 2,
        fontBold: true,
      },
    ],
    footerRows: [
      { id: 'f_avg', label: 'Rata-rata Kelas', aggregation: 'class_avg' },
      { id: 'f_max', label: 'Nilai Tertinggi', aggregation: 'class_max' },
      { id: 'f_min', label: 'Nilai Terendah', aggregation: 'class_min' },
      { id: 'f_pass', label: 'Jumlah Tuntas (>= KKM)', aggregation: 'pass_count' },
    ],
  };
}

export function createMultiLevelStarterFormat(
  schoolName = '',
): Omit<SchoolReportCardFormat, 'id' | 'createdBy'> {
  return {
    name: 'Format Multi-Tingkat (Header 3 Tingkat Fleksibel)',
    schoolName,
    description:
      'Struktur header bertingkat: Penilaian Sumatif membawahi Lingkup Materi (Bab otomatis + sub-judul Bab) dan Akhir Semester (Non-Tes & Tes -> STS, SAS).',
    direction: 'horizontal',
    roundingMode: 'integer',
    kkmOverride: null,
    primaryScoreColumnKey: 'col_nr_3lvl',
    publishedForTeachers: true,
    tableOptions: resolveTableOptions({ stickyLeftCount: 2 }),
    columns: [
      { id: 'col_no', label: 'No', kind: 'leaf', sourceType: 'row_number', align: 'center', widthPx: 48 },
      { id: 'col_nama', label: 'Nama Peserta Didik', kind: 'leaf', sourceType: 'student_name', align: 'left', widthPx: 210 },
      {
        id: 'grp_penilaian',
        label: 'Penilaian Sumatif Semester',
        kind: 'group',
        sourceType: 'manual_text',
        subColumns: [
          {
            id: 'grp_lm',
            label: 'Lingkup Materi (SLM)',
            kind: 'group',
            autoExpand: 'chapters',
            labelTemplate: 'LM {n}',
            subHeaderMode: 'chapter_title',
            sourceType: 'chapter_avg',
            widthPx: 96,
          },
          {
            id: 'grp_akhir',
            label: 'Sumatif Akhir Semester',
            kind: 'group',
            sourceType: 'manual_text',
            subColumns: [
              { id: 'sub_nontes', label: 'Non-Tes', kind: 'leaf', sourceType: 'non_test_auto', align: 'center', widthPx: 80 },
              {
                id: 'grp_tes',
                label: 'Tes Tertulis',
                kind: 'group',
                sourceType: 'manual_text',
                subColumns: [
                  { id: 'sub_sts', label: 'STS', kind: 'leaf', sourceType: 'mid_avg', align: 'center', widthPx: 72 },
                  { id: 'sub_sas', label: 'SAS', kind: 'leaf', sourceType: 'sem_avg', align: 'center', widthPx: 72 },
                ],
              },
            ],
          },
        ],
      },
      {
        id: 'col_nr_3lvl',
        label: 'Nilai Rapor',
        kind: 'leaf',
        sourceType: 'formula_avg',
        formulaTargets: ['grp_lm', 'sub_nontes', 'grp_tes'],
        align: 'center',
        widthPx: 98,
        highlight: 'primary',
        decimalPlaces: 0,
        fontBold: true,
      },
      { id: 'col_pred', label: 'Predikat', kind: 'leaf', sourceType: 'predicate_letter', align: 'center', widthPx: 76 },
    ],
    footerRows: [
      { id: 'f_avg', label: 'Rata-rata Kelas', aggregation: 'class_avg' },
      { id: 'f_pass', label: 'Persentase Tuntas', aggregation: 'pass_rate' },
    ],
  };
}

export function createWeightedRecapStarterFormat(
  schoolName = '',
): Omit<SchoolReportCardFormat, 'id' | 'createdBy'> {
  return {
    name: 'Format Nilai Rapor Berbobot (Kehadiran + Harian + STS + SAS)',
    schoolName,
    description:
      'Format perhitungan rapor menggunakan rata-rata berbobot kustom (Kehadiran 10%, Harian 40%, STS 20%, SAS 30%) beserta rincian kehadiran H/S/I/A.',
    direction: 'horizontal',
    roundingMode: 'integer',
    kkmOverride: null,
    primaryScoreColumnKey: 'col_na_bobot',
    publishedForTeachers: true,
    tableOptions: resolveTableOptions({ stickyLeftCount: 2 }),
    columns: [
      { id: 'col_no', label: 'No', kind: 'leaf', autoExpand: 'none', sourceType: 'row_number', align: 'center', widthPx: 48 },
      { id: 'col_nama', label: 'Nama Siswa', kind: 'leaf', autoExpand: 'none', sourceType: 'student_name', align: 'left', widthPx: 210 },
      {
        id: 'grp_hadir',
        label: 'Kehadiran',
        kind: 'group',
        autoExpand: 'none',
        sourceType: 'manual_text',
        subColumns: [
          { id: 'att_h', label: 'H', kind: 'leaf', sourceType: 'attendance_hadir', align: 'center', widthPx: 50 },
          { id: 'att_s', label: 'S', kind: 'leaf', sourceType: 'attendance_sakit', align: 'center', widthPx: 50 },
          { id: 'att_i', label: 'I', kind: 'leaf', sourceType: 'attendance_izin', align: 'center', widthPx: 50 },
          { id: 'att_a', label: 'A', kind: 'leaf', sourceType: 'attendance_alpa', align: 'center', widthPx: 50 },
          { id: 'att_skor', label: 'Skor', kind: 'leaf', sourceType: 'attendance_score', align: 'center', widthPx: 72, highlight: 'subtle' },
        ],
      },
      {
        id: 'grp_nilai',
        label: 'Komponen Penilaian',
        kind: 'group',
        autoExpand: 'none',
        sourceType: 'manual_text',
        subColumns: [
          { id: 'n_harian', label: 'Harian', kind: 'leaf', sourceType: 'daily_avg', align: 'center', widthPx: 80 },
          { id: 'n_sts', label: 'STS', kind: 'leaf', sourceType: 'mid_avg', align: 'center', widthPx: 74 },
          { id: 'n_sas', label: 'SAS', kind: 'leaf', sourceType: 'sem_avg', align: 'center', widthPx: 74 },
        ],
      },
      {
        id: 'col_na_bobot',
        label: 'Nilai Rapor',
        kind: 'leaf',
        autoExpand: 'none',
        sourceType: 'formula_weighted',
        formulaTargets: ['att_skor', 'n_harian', 'n_sts', 'n_sas'],
        formulaWeights: { att_skor: 10, n_harian: 40, n_sts: 20, n_sas: 30 },
        align: 'center',
        widthPx: 98,
        highlight: 'primary',
        decimalPlaces: 0,
        fontBold: true,
      },
      { id: 'col_pred', label: 'Predikat', kind: 'leaf', autoExpand: 'none', sourceType: 'predicate_letter', align: 'center', widthPx: 76 },
    ],
    footerRows: [
      { id: 'f_avg', label: 'Rata-rata Kelas', aggregation: 'class_avg' },
      { id: 'f_rate', label: 'Persentase Tuntas', aggregation: 'pass_rate' },
    ],
  };
}

export function createVerticalStarterFormat(
  schoolName = '',
): Omit<SchoolReportCardFormat, 'id' | 'createdBy'> {
  const base = createKurikulumMerdekaStarterFormat(schoolName);
  return {
    ...base,
    name: 'Format Nilai Rapor Vertikal (Komponen di Baris, Siswa di Kolom)',
    description:
      'Tata letak arah vertikal: komponen penilaian & Bab otomatis tersusun ke bawah sebagai baris, sedangkan daftar siswa tersusun menyamping sebagai kolom.',
    direction: 'vertical',
  };
}

// ==================== MULTI-LEVEL EXCEL (.XLSX) & PDF EXPORTERS ====================

export interface ReportCardExportMeta {
  className: string;
  majorName?: string;
  subjectName: string;
  academicYear?: string;
  semester?: string;
  teacherName?: string;
}

function getDefaultHeaderPalette(
  highlight: 'none' | 'primary' | 'subtle',
  depthIdx: number,
  isStackedSubHeader?: boolean,
): {
  excelBg: string;
  excelText: string;
  pdfBg: [number, number, number];
  pdfText: [number, number, number];
} {
  if (highlight === 'primary') {
    return {
      excelBg: 'FF0F766E',
      excelText: 'FFFFFFFF',
      pdfBg: [15, 118, 110],
      pdfText: [255, 255, 255],
    };
  }
  if (isStackedSubHeader) {
    return {
      excelBg: 'FFF8FAFC',
      excelText: 'FF334155',
      pdfBg: [248, 250, 252],
      pdfText: [51, 65, 85],
    };
  }
  if (highlight === 'subtle') {
    return {
      excelBg: 'FFE2E8F0',
      excelText: 'FF0F172A',
      pdfBg: [226, 232, 240],
      pdfText: [15, 23, 42],
    };
  }
  if (depthIdx === 0) {
    return {
      excelBg: 'FFE2E8F0',
      excelText: 'FF0F172A',
      pdfBg: [226, 232, 240],
      pdfText: [15, 23, 42],
    };
  }
  return {
    excelBg: 'FFF1F5F9',
    excelText: 'FF1E293B',
    pdfBg: [241, 245, 249],
    pdfText: [30, 41, 59],
  };
}

export async function exportReportCardToExcel(
  table: ComputedReportCardTable,
  meta: ReportCardExportMeta,
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SIAKAD Presisi';
  wb.created = new Date();
  const headerStartRow = 5;
  const freezeRows = headerStartRow + table.headerDepth - 1;
  const ws = wb.addWorksheet('Nilai Rapor', {
    views: [
      {
        state: 'frozen',
        xSplit: table.format.direction === 'vertical' ? 2 : Math.min(table.options.stickyLeftCount, table.leafColumns.length),
        ySplit: table.format.direction === 'vertical' ? 4 : freezeRows,
      },
    ],
  });

  const safeExcelText = (raw: string): string => {
    const str = String(raw ?? '');
    if (!str) return str;
    // Neutralize leading spreadsheet formula triggers (=, +, @, TAB, CR, or - followed by non-space formula chars)
    // while keeping plain dash placeholders ("-", "—") intact
    if (/^[=+@\t\r]/.test(str) || /^-(?=[A-Za-z0-9(=+@])/.test(str)) {
      return `'${str}`;
    }
    return str;
  };

  const periodText = formatAcademicYearWithSemester(meta.academicYear, meta.semester);
  const titleText = safeExcelText(
    table.format.schoolName
      ? `${table.format.schoolName.toUpperCase()} — ${table.format.name.toUpperCase()}`
      : `DAFTAR NILAI RAPOR — ${table.format.name.toUpperCase()}`,
  );

  if (table.format.direction === 'horizontal') {
    const colCount = Math.max(4, table.leafColumns.length);
    ws.mergeCells(1, 1, 1, colCount);
    ws.getCell(1, 1).value = titleText;
    ws.getCell(1, 1).font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF0F172A' } };
    ws.getRow(1).height = 24;

    ws.mergeCells(2, 1, 2, colCount);
    ws.getCell(2, 1).value = safeExcelText(
      `Kelas: ${meta.className}${meta.majorName ? ` (${meta.majorName})` : ''}   |   Mapel: ${meta.subjectName}   |   KKM: ${table.stats.kkmUsed}   |   ${periodText}`,
    );
    ws.getCell(2, 1).font = { name: 'Calibri', size: 10, color: { argb: 'FF475569' } };
    ws.getRow(2).height = 18;

    ws.mergeCells(3, 1, 3, colCount);
    ws.getCell(3, 1).value = `Statistik: ${table.stats.totalStudents} Siswa  •  Rata-rata: ${formatNumericDisplay(table.stats.meanScore, 1)}  •  Tertinggi: ${formatNumericDisplay(table.stats.highestScore, 1)}  •  Terendah: ${formatNumericDisplay(table.stats.lowestScore, 1)}  •  Ketuntasan: ${table.stats.passRate}% (${table.stats.passedCount}/${table.stats.gradedCount})`;
    ws.getCell(3, 1).font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: 'FF0F766E' } };
    ws.getRow(3).height = 18;

    // Render arbitrary N header levels with exact colSpan & rowSpan merges
    table.headerRows.forEach((rowCells, depthIdx) => {
      const rNum = headerStartRow + depthIdx;
      const hasStackedInRow = rowCells.some((c) => c.isStackedSubHeader);
      ws.getRow(rNum).height = hasStackedInRow ? 34 : 23;
      for (const hc of rowCells) {
        const startCol = hc.leafStartIndex + 1;
        const endCol = startCol + hc.colSpan - 1;
        const endRow = rNum + hc.rowSpan - 1;
        if (endCol > startCol || endRow > rNum) {
          ws.mergeCells(rNum, startCol, endRow, endCol);
        }
        const palette = getDefaultHeaderPalette(hc.highlight, depthIdx, hc.isStackedSubHeader);
        const cell = ws.getCell(rNum, startCol);
        cell.value = safeExcelText(
          table.options.headerUppercase && !hc.isStackedSubHeader
            ? hc.label.toUpperCase()
            : hc.label,
        );
        cell.font = {
          name: 'Calibri',
          size: hc.isStackedSubHeader ? 9 : depthIdx === 0 ? 10 : 9.5,
          bold: !hc.isStackedSubHeader,
          color: { argb: palette.excelText },
        };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: palette.excelBg },
        };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      }
    });

    const dataStartRow = headerStartRow + table.headerDepth;
    table.rows.forEach((row, rIdx) => {
      const excelRow = ws.getRow(dataStartRow + rIdx);
      excelRow.height = 20;
      table.leafColumns.forEach((leaf, cIdx) => {
        const val = row.cells[leaf.key];
        const cell = excelRow.getCell(cIdx + 1);
        cell.value =
          val?.rawNumeric !== null && val?.rawNumeric !== undefined && !leaf.suffix
            ? val.rawNumeric
            : safeExcelText(val?.display || table.options.emptyCellText);
        cell.font = {
          name: 'Calibri',
          size: 10,
          bold: Boolean(leaf.highlight === 'primary' || leaf.fontBold),
          color: {
            argb:
              val?.tone === 'fail'
                ? 'FFB91C1C'
                : leaf.highlight === 'primary'
                  ? 'FF0F766E'
                  : 'FF0F172A',
          },
        };
        if (leaf.highlight === 'primary') {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0FDFA' } };
        } else if (table.options.zebraStriping && rIdx % 2 === 1) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
        }
        cell.alignment = {
          vertical: 'middle',
          horizontal: leaf.align,
          wrapText: Boolean(leaf.textWrap),
        };
      });
    });

    const footerStart = dataStartRow + table.rows.length;
    const firstNumericIdx = Math.max(
      1,
      table.leafColumns.findIndex((c) => c.isNumeric),
    );
    table.footerRows.forEach((fRow, fIdx) => {
      const rNum = footerStart + fIdx;
      const excelRow = ws.getRow(rNum);
      excelRow.height = 21;
      if (firstNumericIdx > 1) {
        ws.mergeCells(rNum, 1, rNum, firstNumericIdx);
      }
      const labelCell = excelRow.getCell(1);
      labelCell.value = safeExcelText(fRow.label);
      labelCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
      labelCell.alignment = { vertical: 'middle', horizontal: 'right' };

      table.leafColumns.forEach((leaf, cIdx) => {
        const cell = excelRow.getCell(cIdx + 1);
        if (cIdx >= firstNumericIdx) {
          const textVal = fRow.cells[leaf.key] || '';
          const parsedNum = Number(textVal);
          cell.value =
            textVal && !textVal.includes('/') && !textVal.includes('%') && Number.isFinite(parsedNum)
              ? parsedNum
              : safeExcelText(textVal);
          cell.alignment = { vertical: 'middle', horizontal: 'center' };
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
        }
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
      });
    });

    const lastRow = footerStart + table.footerRows.length - 1;
    for (let r = headerStartRow; r <= lastRow; r++) {
      for (let c = 1; c <= table.leafColumns.length; c++) {
        ws.getCell(r, c).border = {
          top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        };
      }
    }
    table.leafColumns.forEach((leaf, idx) => {
      ws.getColumn(idx + 1).width = Math.max(8, Math.round(leaf.widthPx / 7));
    });
  } else {
    const metricLeaves = table.leafColumns.filter((c) => !c.isIdentity);
    const totalCols = 2 + table.rows.length + table.footerRows.length;
    ws.mergeCells(1, 1, 1, Math.max(4, totalCols));
    ws.getCell(1, 1).value = titleText;
    ws.getCell(1, 1).font = { name: 'Calibri', size: 13, bold: true };
    ws.mergeCells(2, 1, 2, Math.max(4, totalCols));
    ws.getCell(2, 1).value = safeExcelText(
      `Kelas: ${meta.className} | Mapel: ${meta.subjectName} | KKM: ${table.stats.kkmUsed} | ${periodText}`,
    );

    const hdrRow = ws.getRow(4);
    hdrRow.getCell(1).value = 'Kelompok / Hierarki';
    hdrRow.getCell(2).value = 'Komponen Penilaian';
    table.rows.forEach((stRow, idx) => {
      hdrRow.getCell(3 + idx).value = safeExcelText(`${idx + 1}. ${stRow.student.name}`);
    });
    table.footerRows.forEach((fRow, idx) => {
      hdrRow.getCell(3 + table.rows.length + idx).value = safeExcelText(fRow.label);
    });
    hdrRow.font = { name: 'Calibri', size: 10, bold: true };
    hdrRow.height = 26;

    metricLeaves.forEach((leaf, rIdx) => {
      const row = ws.getRow(5 + rIdx);
      row.getCell(1).value = safeExcelText(
        leaf.ancestorLabels.length > 0 ? leaf.ancestorLabels.join(' › ') : 'Umum',
      );
      row.getCell(2).value = safeExcelText(
        leaf.subHeaderLabel ? `${leaf.label} — ${leaf.subHeaderLabel}` : leaf.label,
      );
      table.rows.forEach((stRow, cIdx) => {
        const val = stRow.cells[leaf.key];
        row.getCell(3 + cIdx).value =
          val?.rawNumeric !== null && val?.rawNumeric !== undefined && !leaf.suffix
            ? val.rawNumeric
            : safeExcelText(val?.display || table.options.emptyCellText);
      });
      table.footerRows.forEach((fRow, fIdx) => {
        row.getCell(3 + table.rows.length + fIdx).value = safeExcelText(
          fRow.cells[leaf.key] || table.options.emptyCellText,
        );
      });
    });

    ws.getColumn(1).width = 28;
    ws.getColumn(2).width = 24;
    for (let c = 3; c <= totalCols; c++) {
      ws.getColumn(c).width = 16;
    }
  }

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = `${table.format.name}_${meta.className}_${meta.subjectName}`
    .replace(/[^a-zA-Z0-9_\-\s]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 80);
  a.href = url;
  a.download = `Nilai_Rapor_${safeName}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportReportCardToPdf(
  table: ComputedReportCardTable,
  meta: ReportCardExportMeta,
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const usableWidth = pageWidth - marginX * 2;
  const periodText = formatAcademicYearWithSemester(meta.academicYear, meta.semester);

  const drawPageHeader = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    const title = table.format.schoolName
      ? `${table.format.schoolName.toUpperCase()} — ${table.format.name}`
      : `DAFTAR NILAI RAPOR — ${table.format.name}`;
    doc.text(title, marginX, 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Kelas: ${meta.className}${meta.majorName ? ` (${meta.majorName})` : ''}   |   Mapel: ${meta.subjectName}   |   KKM: ${table.stats.kkmUsed}   |   ${periodText}`,
      marginX,
      18.5,
    );
    doc.setTextColor(15, 118, 110);
    doc.text(
      `Rata-rata: ${formatNumericDisplay(table.stats.meanScore, 1)}  •  Tertinggi: ${formatNumericDisplay(table.stats.highestScore, 1)}  •  Terendah: ${formatNumericDisplay(table.stats.lowestScore, 1)}  •  Ketuntasan: ${table.stats.passRate}% (${table.stats.passedCount}/${table.stats.gradedCount} siswa)`,
      marginX,
      23,
    );
  };

  drawPageHeader();

  if (table.format.direction === 'horizontal') {
    const cols = table.leafColumns;
    const totalWeight = cols.reduce((acc, c) => acc + c.widthPx, 0) || 1;
    const colWidths = cols.map((c) => (c.widthPx / totalWeight) * usableWidth);
    const colLefts: number[] = [];
    let runningX = marginX;
    for (const w of colWidths) {
      colLefts.push(runningX);
      runningX += w;
    }

    const drawTableHeader = (startY: number): number => {
      const rowHeights = table.headerRows.map((rowCells) =>
        rowCells.some((c) => c.isStackedSubHeader)
          ? 11
          : table.headerDepth > 2
            ? 6.2
            : table.headerDepth === 2
              ? 6.8
              : 8.5,
      );
      const rowTops: number[] = [];
      let accY = startY;
      for (const rh of rowHeights) {
        rowTops.push(accY);
        accY += rh;
      }

      table.headerRows.forEach((rowCells, depthIdx) => {
        const y = rowTops[depthIdx];
        for (const hc of rowCells) {
          const x = colLefts[hc.leafStartIndex] ?? marginX;
          const spanW = colWidths
            .slice(hc.leafStartIndex, hc.leafStartIndex + hc.colSpan)
            .reduce((a, b) => a + b, 0);
          const h = rowHeights
            .slice(depthIdx, depthIdx + hc.rowSpan)
            .reduce((a, b) => a + b, 0);
          const palette = getDefaultHeaderPalette(hc.highlight, depthIdx, hc.isStackedSubHeader);
          doc.setFillColor(palette.pdfBg[0], palette.pdfBg[1], palette.pdfBg[2]);
          doc.setDrawColor(148, 163, 184);
          doc.rect(x, y, spanW, h, 'FD');
          doc.setFont('helvetica', hc.isStackedSubHeader ? 'normal' : 'bold');
          doc.setFontSize(hc.isStackedSubHeader ? 6.2 : table.headerDepth > 2 ? 6.8 : 7.2);
          doc.setTextColor(palette.pdfText[0], palette.pdfText[1], palette.pdfText[2]);
          const lblText =
            table.options.headerUppercase && !hc.isStackedSubHeader
              ? hc.label.toUpperCase()
              : hc.label;
          if (lblText) {
            const lines = doc.splitTextToSize(lblText, Math.max(5, spanW - 1.6)).slice(0, 3);
            const lineStep = hc.isStackedSubHeader ? 2.8 : 3.1;
            const totalTextH = lines.length * lineStep;
            const textStartY = y + (h - totalTextH) / 2 + 2.2;
            lines.forEach((ln: string, lIdx: number) => {
              doc.text(ln, x + spanW / 2, textStartY + lIdx * lineStep, { align: 'center' });
            });
          }
        }
      });

      return accY;
    };

    let y = drawTableHeader(27);
    const bodyRowH = 6.2;

    table.rows.forEach((row, rIdx) => {
      if (y + bodyRowH > pageHeight - 18) {
        doc.addPage();
        drawPageHeader();
        y = drawTableHeader(27);
      }
      cols.forEach((leaf, cIdx) => {
        const x = colLefts[cIdx];
        const w = colWidths[cIdx];
        const cell = row.cells[leaf.key];
        if (leaf.highlight === 'primary') {
          doc.setFillColor(240, 253, 250);
        } else if (table.options.zebraStriping && rIdx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
        } else {
          doc.setFillColor(255, 255, 255);
        }
        doc.setDrawColor(203, 213, 225);
        doc.rect(x, y, w, bodyRowH, 'FD');

        doc.setFont('helvetica', leaf.highlight === 'primary' || leaf.fontBold ? 'bold' : 'normal');
        doc.setFontSize(7.2);
        if (cell?.tone === 'fail') doc.setTextColor(185, 28, 28);
        else if (leaf.highlight === 'primary') doc.setTextColor(15, 118, 110);
        else doc.setTextColor(15, 23, 42);

        const rawText = cell?.display || table.options.emptyCellText;
        const clipped = doc.splitTextToSize(rawText, Math.max(5, w - 1.8))[0] || rawText;
        const alignX = leaf.align === 'left' ? x + 1.4 : leaf.align === 'right' ? x + w - 1.4 : x + w / 2;
        doc.text(clipped, alignX, y + bodyRowH / 2 + 1.1, { align: leaf.align });
      });
      y += bodyRowH;
    });

    table.footerRows.forEach((fRow) => {
      if (y + bodyRowH > pageHeight - 16) {
        doc.addPage();
        drawPageHeader();
        y = drawTableHeader(27);
      }
      const firstNumIdx = Math.max(1, cols.findIndex((c) => c.isNumeric));
      const labelSpanW = colWidths.slice(0, firstNumIdx).reduce((a, b) => a + b, 0);
      doc.setFillColor(226, 232, 240);
      doc.setDrawColor(148, 163, 184);
      doc.rect(marginX, y, labelSpanW, bodyRowH, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(15, 23, 42);
      doc.text(fRow.label, marginX + labelSpanW - 2, y + bodyRowH / 2 + 1.1, { align: 'right' });

      for (let cIdx = firstNumIdx; cIdx < cols.length; cIdx++) {
        const x = colLefts[cIdx];
        const w = colWidths[cIdx];
        doc.setFillColor(226, 232, 240);
        doc.rect(x, y, w, bodyRowH, 'FD');
        doc.text(fRow.cells[cols[cIdx].key] || '', x + w / 2, y + bodyRowH / 2 + 1.1, {
          align: 'center',
        });
      }
      y += bodyRowH;
    });

    if (meta.teacherName && y + 18 < pageHeight) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(51, 65, 85);
      doc.text(`Guru Pengampu: ${meta.teacherName}`, pageWidth - marginX, y + 12, { align: 'right' });
    }
  } else {
    const cols = table.leafColumns.filter((c) => !c.isIdentity);
    const studentsPerPage = 10;
    const totalPages = Math.max(1, Math.ceil(table.rows.length / studentsPerPage));
    for (let p = 0; p < totalPages; p++) {
      if (p > 0) {
        doc.addPage();
        drawPageHeader();
      }
      const slice = table.rows.slice(p * studentsPerPage, (p + 1) * studentsPerPage);
      const labelW = 62;
      const colW = (usableWidth - labelW) / Math.max(1, slice.length);
      let y = 27;

      doc.setFillColor(226, 232, 240);
      doc.setDrawColor(148, 163, 184);
      doc.rect(marginX, y, labelW, 9, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(15, 23, 42);
      doc.text('Komponen Penilaian', marginX + 2, y + 5.5);

      slice.forEach((stRow, idx) => {
        const x = marginX + labelW + idx * colW;
        doc.setFillColor(226, 232, 240);
        doc.rect(x, y, colW, 9, 'FD');
        const nm = doc.splitTextToSize(stRow.student.name, colW - 2)[0] || stRow.student.name;
        doc.text(nm, x + colW / 2, y + 5.5, { align: 'center' });
      });
      y += 9;

      cols.forEach((leaf, rIdx) => {
        if (y + 6.5 > pageHeight - 14) return;
        const fill = leaf.highlight === 'primary' ? [240, 253, 250] : rIdx % 2 === 1 ? [248, 250, 252] : [255, 255, 255];
        doc.setFillColor(fill[0], fill[1], fill[2]);
        doc.rect(marginX, y, labelW, 6.5, 'FD');
        doc.setFont('helvetica', leaf.highlight === 'primary' || leaf.fontBold ? 'bold' : 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(15, 23, 42);
        const prefix = leaf.ancestorLabels.length > 0 ? `${leaf.ancestorLabels.join(' › ')} — ` : '';
        const lbl = `${prefix}${leaf.label}${leaf.subHeaderLabel ? ` (${leaf.subHeaderLabel})` : ''}`;
        doc.text(doc.splitTextToSize(lbl, labelW - 3)[0] || lbl, marginX + 2, y + 4.3);

        slice.forEach((stRow, idx) => {
          const x = marginX + labelW + idx * colW;
          doc.rect(x, y, colW, 6.5, 'FD');
          doc.text(stRow.cells[leaf.key]?.display || table.options.emptyCellText, x + colW / 2, y + 4.3, {
            align: 'center',
          });
        });
        y += 6.5;
      });
    }
  }

  const safeName = `${table.format.name}_${meta.className}_${meta.subjectName}`
    .replace(/[^a-zA-Z0-9_\-\s]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 75);
  doc.save(`Nilai_Rapor_${safeName}.pdf`);
}
