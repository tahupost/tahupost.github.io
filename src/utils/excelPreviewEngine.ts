import ExcelJS from 'exceljs';
import {
  AttendanceSession,
  CombinedWeights,
  ExcelColumnMapping,
  LearningActivity,
  NonTestSourceType,
  computeAttendanceSummary,
  computeAverage,
  computeSemesterAverage,
  formatAcademicYearWithSemester,
  formatBabText,
  getCompletionStatus,
  getTodayIsoDate,
  isDailyActivity,
  isFormatifActivity,
  isMidSemesterActivity,
  isSemesterExamActivity,
  isSumatifActivity,
  parseLearningObjectives,
  resolveActivityObjective,
  stripBabPrefix,
} from '../types/academic';
import {
  WorkbookFormulaSnapshot,
  extractWorkbookSnapshot,
} from './excelFormulaEngine';

export interface DetectedCellStyle {
  textAlign?: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'middle' | 'bottom';
  whiteSpace?: 'normal' | 'nowrap';
  fontWeight?: 'bold' | 'normal';
  fontStyle?: 'italic' | 'normal';
  fontSize?: string;
  color?: string;
  backgroundColor?: string;
  borderTop?: string;
  borderRight?: string;
  borderBottom?: string;
  borderLeft?: string;
}

export interface DetectedCell {
  address: string;
  colLetter: string;
  colNumber: number;
  rowNumber: number;
  displayValue: string;
  rowSpan: number;
  colSpan: number;
  isCoveredByMerge: boolean;
  style: DetectedCellStyle;
}

export interface WorkbookIndexResult {
  sheetNames: string[];
  sheetRowsIndex: Record<string, Record<string, Record<string, number>>>;
  sheetMergeLookup: Record<string, Record<string, string>>;
  workbookSnapshot: WorkbookFormulaSnapshot;
}

export interface InspectedSheetGrid {
  gridRows: DetectedCell[][];
  colWidths: number[];
  rowHeights: number[];
}

export interface PreviewStudentInput {
  id: string;
  nis: string;
  name: string;
}

export interface PreviewChapterInput {
  id: string;
  title: string;
  learningObjective: string;
}

export interface PreviewActivityInput {
  id: string;
  chapterId: string;
  title: string;
  category: LearningActivity['category'];
  assessmentCategory?: LearningActivity['assessmentCategory'];
  objectiveIndex?: number;
  objectiveText?: string;
  activityType: LearningActivity['activityType'];
  customTypeLabel: string;
}

export interface PreviewMetaValues {
  className: string;
  subjectName: string;
  teacherName: string;
  kkm: number;
  academicYear: string;
  semester: string;
  homeroomTeacher?: string;
}

const OFFICE_THEME_PALETTE: Record<number, string> = {
  0: '#FFFFFF',
  1: '#000000',
  2: '#E7E6E6',
  3: '#44546A',
  4: '#4472C4',
  5: '#ED7D31',
  6: '#A5A5A5',
  7: '#FFC000',
  8: '#5B9BD5',
  9: '#70AD47',
};

const EXCEL_INDEXED_PALETTE: Record<number, string> = {
  0: '#000000', 1: '#FFFFFF', 2: '#FF0000', 3: '#00FF00', 4: '#0000FF', 5: '#FFFF00', 6: '#FF00FF', 7: '#00FFFF',
  8: '#000000', 9: '#FFFFFF', 10: '#FF0000', 11: '#00FF00', 12: '#0000FF', 13: '#FFFF00', 14: '#FF00FF', 15: '#00FFFF',
  16: '#800000', 17: '#008000', 18: '#000080', 19: '#808000', 20: '#800080', 21: '#008080', 22: '#C0C0C0', 23: '#808080',
  24: '#9999FF', 25: '#993366', 26: '#FFFFCC', 27: '#CCFFFF', 28: '#660066', 29: '#FF8080', 30: '#0066CC', 31: '#CCCCFF',
  32: '#000080', 33: '#FF00FF', 34: '#FFFF00', 35: '#00FFFF', 36: '#800080', 37: '#800000', 38: '#008080', 39: '#0000FF',
  40: '#00CCFF', 41: '#CCFFFF', 42: '#CCFFCC', 43: '#FFFF99', 44: '#99CCFF', 45: '#FF99CC', 46: '#CC99FF', 47: '#FFCC99',
  48: '#3366FF', 49: '#33CCCC', 50: '#99CC00', 51: '#FFCC00', 52: '#FF9900', 53: '#FF6600', 54: '#666699', 55: '#969696',
  56: '#003366', 57: '#339966', 58: '#003300', 59: '#333300', 60: '#993300', 61: '#993366', 62: '#333399', 63: '#333333',
};

export function colNumberToLetter(colNum: number): string {
  let num = colNum;
  let letter = '';
  while (num > 0) {
    const mod = (num - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    num = Math.floor((num - mod) / 26);
  }
  return letter || 'A';
}

export function colLetterToNumber(letters: string): number {
  let num = 0;
  const clean = letters.toUpperCase().replace(/[^A-Z]/g, '');
  for (let i = 0; i < clean.length; i++) {
    num = num * 26 + (clean.charCodeAt(i) - 64);
  }
  return num;
}

export function parseCellRef(ref: string): { col: number; row: number } | null {
  const m = /^([A-Z]+)(\d+)$/i.exec(ref.trim());
  if (!m) return null;
  return { col: colLetterToNumber(m[1]), row: Number(m[2]) };
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function applyExcelTint(hex: string, tint?: number): string {
  if (tint === undefined || tint === 0) return hex;
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  let l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }

  l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
  l = Math.max(0, Math.min(1, l));

  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  let rOut = l;
  let gOut = l;
  let bOut = l;
  if (s !== 0) {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    rOut = hue2rgb(p, q, h + 1 / 3);
    gOut = hue2rgb(p, q, h);
    bOut = hue2rgb(p, q, h - 1 / 3);
  }

  const toHex = (n: number) =>
    Math.round(Math.max(0, Math.min(255, n * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(rOut)}${toHex(gOut)}${toHex(bOut)}`;
}

function argbToCssHex(argb?: string): string | undefined {
  if (!argb || typeof argb !== 'string') return undefined;
  const clean = argb.replace('#', '').trim();
  if (clean.length === 8) {
    const alpha = clean.slice(0, 2).toUpperCase();
    if (alpha === '00') return undefined;
    return `#${clean.slice(2)}`;
  }
  if (clean.length === 6) return `#${clean}`;
  return undefined;
}

function resolveExcelColor(
  colorObj?: Partial<ExcelJS.Color> & { indexed?: number; tint?: number },
  role: 'fill' | 'font' | 'border' = 'font',
): string | undefined {
  if (!colorObj) return undefined;
  if (colorObj.argb) {
    const hex = argbToCssHex(colorObj.argb);
    if (hex) return colorObj.tint ? applyExcelTint(hex, colorObj.tint) : hex;
  }
  if (typeof colorObj.theme === 'number') {
    const base = OFFICE_THEME_PALETTE[colorObj.theme];
    if (base) return applyExcelTint(base, colorObj.tint);
  }
  if (typeof colorObj.indexed === 'number') {
    if (colorObj.indexed === 64) {
      return role === 'fill' ? undefined : '#000000';
    }
    if (colorObj.indexed === 65) {
      return role === 'fill' ? '#FFFFFF' : undefined;
    }
    return EXCEL_INDEXED_PALETTE[colorObj.indexed];
  }
  return undefined;
}

function borderToCss(borderPart?: Partial<ExcelJS.Border>): string | undefined {
  if (!borderPart || !borderPart.style) return undefined;
  const color = resolveExcelColor(borderPart.color, 'border') || '#334155';
  switch (borderPart.style) {
    case 'thick':
      return `2.5px solid ${color}`;
    case 'medium':
      return `2px solid ${color}`;
    case 'double':
      return `3px double ${color}`;
    case 'dotted':
    case 'hair':
      return `1px dotted ${color}`;
    case 'dashed':
    case 'dashDot':
    case 'dashDotDot':
      return `1px dashed ${color}`;
    default:
      return `1px solid ${color}`;
  }
}

export function formatExcelCellValue(cell: ExcelJS.Cell): string {
  const val = cell.value;
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return cell.text || String(val);
  }
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'object') {
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return String(val.result);
    }
    if ('formula' in val && val.formula) {
      return cell.text || `=${val.formula}`;
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join('');
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text;
    }
  }
  return cell.text || '';
}

/**
 * Picks the default sheet for the student Nilai Rapor preview:
 * 1) Exact case-insensitive match for "Sumatif"
 * 2) Any sheet name containing "sumatif" (case-insensitive)
 * 3) Fallback sheet saved on the format
 * 4) First available sheet
 */
export function pickDefaultSumatifSheet(
  sheetNames: string[],
  fallbackSheet?: string,
): string {
  if (sheetNames.length === 0) return '';
  const exact = sheetNames.find((name) => name.trim().toLowerCase() === 'sumatif');
  if (exact) return exact;
  const partial = sheetNames.find((name) => name.toLowerCase().includes('sumatif'));
  if (partial) return partial;
  if (fallbackSheet && sheetNames.includes(fallbackSheet)) return fallbackSheet;
  return sheetNames[0];
}

export async function indexWorkbookBuffer(
  buffer: ArrayBuffer,
): Promise<WorkbookIndexResult> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  const sheetNames = wb.worksheets.map((w) => w.name);
  const sheetRowsIndex: Record<string, Record<string, Record<string, number>>> = {};
  const sheetMergeLookup: Record<string, Record<string, string>> = {};

  wb.worksheets.forEach((ws) => {
    const sheetMap: Record<string, Record<string, number>> = {};
    const sheetMerges: Record<string, string> = {};

    const mergesList: string[] = Array.isArray(ws.model?.merges) ? ws.model.merges : [];
    for (const range of mergesList) {
      const [startRef, endRef] = range.split(':');
      const start = parseCellRef(startRef);
      const end = parseCellRef(endRef || startRef);
      if (!start || !end) continue;
      const r1 = Math.min(start.row, end.row);
      const r2 = Math.max(start.row, end.row);
      const c1 = Math.min(start.col, end.col);
      const c2 = Math.max(start.col, end.col);
      const masterAddr = `${colNumberToLetter(c1)}${r1}`;
      if (r1 === r2 && c2 > c1) {
        for (let c = c1 + 1; c <= c2; c++) {
          sheetMerges[`${colNumberToLetter(c)}${r1}`] = masterAddr;
        }
      }
    }

    const maxR = Math.min(ws.actualRowCount || 20, 200);
    const maxC = Math.min(ws.actualColumnCount || 10, 40);
    for (let r = 1; r <= maxR; r++) {
      const rowObj = ws.getRow(r);
      for (let c = 1; c <= maxC; c++) {
        const text = formatExcelCellValue(rowObj.getCell(c)).trim().toLowerCase();
        if (!text) continue;
        const colL = colNumberToLetter(c);
        if (!sheetMap[colL]) sheetMap[colL] = {};
        if (sheetMap[colL][text] === undefined) {
          sheetMap[colL][text] = r;
        }
      }
    }

    sheetRowsIndex[ws.name] = sheetMap;
    sheetMergeLookup[ws.name] = sheetMerges;
  });

  const workbookSnapshot = extractWorkbookSnapshot(wb);
  return {
    sheetNames,
    sheetRowsIndex,
    sheetMergeLookup,
    workbookSnapshot,
  };
}

export async function inspectWorkbookSheet(
  buffer: ArrayBuffer,
  targetSheetName: string,
): Promise<InspectedSheetGrid | null> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.getWorksheet(targetSheetName);
  if (!ws) return null;

  const mergesList: string[] = Array.isArray(ws.model?.merges) ? ws.model.merges : [];
  const mergeMasterMap = new Map<
    string,
    { rowSpan: number; colSpan: number; r2: number; c2: number }
  >();
  const coveredSet = new Set<string>();
  let maxMergeRow = 1;
  let maxMergeCol = 1;

  for (const range of mergesList) {
    const [startRef, endRef] = range.split(':');
    const start = parseCellRef(startRef);
    const end = parseCellRef(endRef || startRef);
    if (!start || !end) continue;

    const r1 = Math.min(start.row, end.row);
    const r2 = Math.max(start.row, end.row);
    const c1 = Math.min(start.col, end.col);
    const c2 = Math.max(start.col, end.col);

    maxMergeRow = Math.max(maxMergeRow, r2);
    maxMergeCol = Math.max(maxMergeCol, c2);

    mergeMasterMap.set(`${r1}:${c1}`, {
      rowSpan: r2 - r1 + 1,
      colSpan: c2 - c1 + 1,
      r2,
      c2,
    });

    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) {
        if (r !== r1 || c !== c1) {
          coveredSet.add(`${r}:${c}`);
        }
      }
    }
  }

  const detectedRowCount = Math.min(
    Math.max(ws.actualRowCount || 20, maxMergeRow, 20),
    150,
  );
  const detectedColCount = Math.min(
    Math.max(ws.actualColumnCount || 10, maxMergeCol, 10),
    40,
  );

  const defaultColChars = ws.properties?.defaultColWidth || 8.43;
  const colWidths: number[] = [];
  for (let c = 1; c <= detectedColCount; c++) {
    const colObj = ws.getColumn(c);
    if (colObj.hidden || colObj.width === 0) {
      colWidths.push(0);
    } else {
      const w = colObj.width ?? defaultColChars;
      colWidths.push(Math.max(28, Math.min(420, Math.round(w * 7.5 + 8))));
    }
  }

  const defaultRowPt = ws.properties?.defaultRowHeight || 15;
  const rowHeights: number[] = [];
  const gridRows: DetectedCell[][] = [];

  for (let r = 1; r <= detectedRowCount; r++) {
    const rowObj = ws.getRow(r);
    rowHeights.push(
      rowObj.hidden
        ? 0
        : Math.max(21, Math.round((rowObj.height || defaultRowPt) * 1.3333)),
    );

    const rowCells: DetectedCell[] = [];
    for (let c = 1; c <= detectedColCount; c++) {
      const colLetter = colNumberToLetter(c);
      const key = `${r}:${c}`;
      const mergeInfo = mergeMasterMap.get(key);
      const isCoveredByMerge = coveredSet.has(key);
      const cell = rowObj.getCell(c);

      const align = cell.alignment || {};
      const font = cell.font || {};
      const fill = cell.fill;
      let bgHex: string | undefined;
      if (fill && fill.type === 'pattern' && fill.pattern && fill.pattern !== 'none') {
        bgHex =
          resolveExcelColor(fill.fgColor, 'fill') ||
          (fill.pattern !== 'solid' ? resolveExcelColor(fill.bgColor, 'fill') : undefined);
      }

      const border = cell.border || {};
      const rightEdgeBorder = mergeInfo
        ? ws.getRow(r).getCell(mergeInfo.c2).border?.right
        : border.right;
      const bottomEdgeBorder = mergeInfo
        ? ws.getRow(mergeInfo.r2).getCell(c).border?.bottom
        : border.bottom;

      const style: DetectedCellStyle = {
        textAlign:
          align.horizontal === 'center' ||
          align.horizontal === 'centerContinuous'
            ? 'center'
            : align.horizontal === 'right' || align.horizontal === 'left'
              ? align.horizontal
              : typeof cell.value === 'number'
                ? 'right'
                : 'left',
        verticalAlign:
          align.vertical === 'top' || align.vertical === 'bottom' || align.vertical === 'middle'
            ? align.vertical
            : 'middle',
        whiteSpace: align.wrapText ? 'normal' : 'nowrap',
        fontWeight: font.bold ? 'bold' : 'normal',
        fontStyle: font.italic ? 'italic' : 'normal',
        fontSize: font.size
          ? `${Math.max(10, Math.min(18, Math.round(font.size * 1.05)))}px`
          : '12px',
        color: resolveExcelColor(font.color, 'font'),
        backgroundColor: bgHex,
        borderTop: borderToCss(border.top),
        borderRight: borderToCss(rightEdgeBorder),
        borderBottom: borderToCss(bottomEdgeBorder),
        borderLeft: borderToCss(border.left),
      };

      rowCells.push({
        address: `${colLetter}${r}`,
        colLetter,
        colNumber: c,
        rowNumber: r,
        displayValue: isCoveredByMerge ? '' : formatExcelCellValue(cell),
        rowSpan: mergeInfo?.rowSpan ?? 1,
        colSpan: mergeInfo?.colSpan ?? 1,
        isCoveredByMerge,
        style,
      });
    }
    gridRows.push(rowCells);
  }

  return {
    gridRows,
    colWidths,
    rowHeights,
  };
}

export function resolveDefaultNonTestSource(
  activities: Array<Pick<LearningActivity, 'activityType' | 'customTypeLabel'>>,
  preferred?: NonTestSourceType,
): NonTestSourceType {
  const hasPractice = activities.some(
    (a) =>
      a.activityType === 'Tugas Praktik' ||
      /praktik/i.test(a.customTypeLabel || ''),
  );
  const hasOther = activities.some((a) => a.activityType === 'Lain-lain');

  if (preferred === 'attendance_score' || preferred === 'both_avg') {
    return preferred;
  }
  if (preferred === 'other_avg') {
    return hasOther ? 'other_avg' : hasPractice ? 'practice_avg' : 'attendance_score';
  }
  if (hasPractice) return 'practice_avg';
  if (hasOther) return 'other_avg';
  return 'attendance_score';
}

export function computeStudentExcelMetrics(params: {
  students: PreviewStudentInput[];
  chapters: PreviewChapterInput[];
  activities: PreviewActivityInput[];
  grades: Record<string, Record<string, number | null>>;
  sessions: AttendanceSession[];
  weights: CombinedWeights;
  kkm: number;
}): Record<string, Record<string, string | number>> {
  const { students, chapters, activities, grades, sessions, weights, kkm } = params;

  const dailyActs = activities.filter((a) => isDailyActivity(a));
  const formatifActs = dailyActs.filter((a) => isFormatifActivity(a));
  const sumatifActs = dailyActs.filter((a) => isSumatifActivity(a));
  const practiceActs = dailyActs.filter(
    (a) =>
      a.activityType === 'Tugas Praktik' ||
      /praktik/i.test(a.customTypeLabel || ''),
  );
  const otherActs = dailyActs.filter((a) => a.activityType === 'Lain-lain');
  const midActs = activities.filter((a) => isMidSemesterActivity(a));
  const semActs = activities.filter((a) => isSemesterExamActivity(a));

  const map: Record<string, Record<string, string | number>> = {};

  students.forEach((stu) => {
    const att = computeAttendanceSummary(stu.id, sessions);
    const stuScores = grades[stu.id] || {};
    const practiceAvg = computeAverage(practiceActs.map((a) => stuScores[a.id]));
    const otherAvg = computeAverage(otherActs.map((a) => stuScores[a.id]));
    const nonTestBothAvg = computeAverage([practiceAvg, att.score]);

    const record: Record<string, string | number> = {
      'student:nis': stu.nis || '',
      'student:name': stu.name,
      'att:hadir': att.hadir,
      'att:izin': att.izin,
      'att:sakit': att.sakit,
      'att:alpa': att.alpa,
      'att:bolos': att.bolos,
      'att:total': att.totalMeetings,
      'att:score': att.score ?? '',
      'att:label': att.label,
      practiceAvg: practiceAvg ?? '',
      otherAvg: otherAvg ?? '',
      nonTestBothAvg: nonTestBothAvg ?? '',
    };

    chapters.forEach((ch) => {
      const chActs = dailyActs.filter((a) => a.chapterId === ch.id);
      const chFmtActs = chActs.filter((a) => isFormatifActivity(a));
      const chSumActs = chActs.filter((a) => isSumatifActivity(a));
      const avg = computeAverage(chActs.map((a) => stuScores[a.id]));
      const fmtAvg = computeAverage(chFmtActs.map((a) => stuScores[a.id]));
      const sumAvg = computeAverage(chSumActs.map((a) => stuScores[a.id]));
      record[`chAvg:${ch.id}`] = avg ?? '';
      record[`chFmtAvg:${ch.id}`] = fmtAvg ?? '';
      record[`chSumAvg:${ch.id}`] = sumAvg ?? '';
      record[`chStatus:${ch.id}`] = getCompletionStatus(avg, kkm);
    });

    activities.forEach((act) => {
      const val = stuScores[act.id];
      record[`act:${act.id}`] = val !== null && val !== undefined ? val : '';
    });

    const dailyAvg = computeAverage(dailyActs.map((a) => stuScores[a.id]));
    const formatifAvg = computeAverage(formatifActs.map((a) => stuScores[a.id]));
    const sumatifAvg = computeAverage(sumatifActs.map((a) => stuScores[a.id]));
    const midAvg = computeAverage(midActs.map((a) => stuScores[a.id]));
    const semAvg = computeAverage(semActs.map((a) => stuScores[a.id]));
    const midSemAvg = computeSemesterAverage(midAvg, semAvg);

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

    record.dailyAvg = dailyAvg ?? '';
    record.formatifAvg = formatifAvg ?? '';
    record.sumatifAvg = sumatifAvg ?? '';
    record.midAvg = midAvg ?? '';
    record.semAvg = semAvg ?? '';
    record.midSemAvg = midSemAvg ?? '';
    record.finalScore = finalScore ?? '';
    record.completionStatus = getCompletionStatus(finalScore, kkm);

    map[stu.id] = record;
  });

  return map;
}

export function computeAllWorkbookInjections(params: {
  mappings: ExcelColumnMapping[];
  sheetNames: string[];
  defaultSheet: string;
  selectedSheet: string;
  sheetRowsIndex: Record<string, Record<string, Record<string, number>>>;
  sheetMergeLookup: Record<string, Record<string, string>>;
  startRow: number;
  matchByColumn: string;
  chapters: PreviewChapterInput[];
  activities: PreviewActivityInput[];
  students: PreviewStudentInput[];
  studentComputedMap: Record<string, Record<string, string | number>>;
  metaValues: PreviewMetaValues;
  nonTestSourceOverride?: NonTestSourceType;
}): Record<string, Record<string, string | number>> {
  const {
    mappings,
    sheetNames,
    defaultSheet,
    selectedSheet,
    sheetRowsIndex,
    sheetMergeLookup,
    startRow,
    matchByColumn,
    chapters,
    activities,
    students,
    studentComputedMap,
    metaValues,
    nonTestSourceOverride,
  } = params;

  const bySheet: Record<string, Record<string, string | number>> = {};
  if (sheetNames.length === 0 && !selectedSheet) return bySheet;

  const put = (sheet: string, addr: string, val: string | number | undefined) => {
    if (val === undefined || val === '') return;
    const resolvedAddr = sheetMergeLookup[sheet]?.[addr] || addr;
    if (!bySheet[sheet]) bySheet[sheet] = {};
    bySheet[sheet][resolvedAddr] = val;
  };

  const getMetadataValue = (key: string): string | number => {
    if (key === 'meta:className') return metaValues.className;
    if (key === 'meta:subjectName') return metaValues.subjectName;
    if (key === 'meta:teacherName') return metaValues.teacherName || '-';
    if (key === 'meta:kkm') return metaValues.kkm;
    if (key === 'meta:academicYear') {
      return formatAcademicYearWithSemester(
        metaValues.academicYear,
        metaValues.semester as 'Ganjil' | 'Genap',
      );
    }
    if (key === 'meta:homeroomTeacher') return metaValues.homeroomTeacher || '-';
    if (key === 'meta:todayDate') return getTodayIsoDate();
    return '';
  };

  const resolveStudentRow = (
    sheet: string,
    stu: PreviewStudentInput,
    idx: number,
    baseRow: number,
    matchCol: string,
  ): number | null => {
    const cleanCol = matchCol.trim().toUpperCase();
    if (cleanCol) {
      const lookup = sheetRowsIndex[sheet]?.[cleanCol];
      const found = lookup?.[stu.name.trim().toLowerCase()];
      return found ?? null;
    }
    return baseRow + idx;
  };

  mappings.forEach((m) => {
    const rawTargetSheet = m.sheetName || defaultSheet || selectedSheet;
    const targetSheet =
      sheetNames.length === 0 || sheetNames.includes(rawTargetSheet)
        ? rawTargetSheet
        : defaultSheet || selectedSheet;
    if (!targetSheet) return;
    const kind = m.mappingKind;

    if (kind === 'single_subject' || (!kind && m.targetCell && !m.excelColumn)) {
      const addr = m.targetCell.trim().toUpperCase();
      if (!/^[A-Z]{1,3}\d+$/.test(addr)) return;
      if (m.dataKey.startsWith('meta:')) {
        put(targetSheet, addr, getMetadataValue(m.dataKey));
      } else if (m.studentId) {
        put(targetSheet, addr, studentComputedMap[m.studentId]?.[m.dataKey]);
      }
      return;
    }

    if (kind === 'col_series') {
      const colClean = m.excelColumn.trim().toUpperCase();
      if (!/^[A-Z]{1,3}$/.test(colClean)) return;
      const baseRow = Math.max(1, m.startRow ?? startRow);

      if (m.dataKey === 'series:tp') {
        const tpItems = chapters.flatMap((ch) =>
          parseLearningObjectives(ch.learningObjective),
        );
        tpItems.forEach((tp, idx) => {
          put(targetSheet, `${colClean}${baseRow + idx}`, tp);
        });
        return;
      }
      if (m.dataKey === 'series:materi') {
        chapters.forEach((ch, idx) => {
          put(targetSheet, `${colClean}${baseRow + idx}`, formatBabText(stripBabPrefix(ch.title)));
        });
        return;
      }
      if (m.dataKey === 'student:name') {
        students.forEach((stu, idx) => {
          put(targetSheet, `${colClean}${baseRow + idx}`, stu.name);
        });
        return;
      }

      const resolvedNonTestSource = resolveDefaultNonTestSource(
        activities,
        nonTestSourceOverride || m.nonTestSource,
      );

      students.forEach((stu, idx) => {
        const targetRow = resolveStudentRow(
          targetSheet,
          stu,
          idx,
          baseRow,
          m.matchByColumn ?? '',
        );
        if (!targetRow) return;
        const addr = `${colClean}${targetRow}`;

        if (m.dataKey === 'series:non_test') {
          const valKey =
            resolvedNonTestSource === 'attendance_score'
              ? 'att:score'
              : resolvedNonTestSource === 'other_avg'
                ? 'otherAvg'
                : resolvedNonTestSource === 'both_avg'
                  ? 'nonTestBothAvg'
                  : 'practiceAvg';
          put(targetSheet, addr, studentComputedMap[stu.id]?.[valKey]);
        } else if (m.dataKey.startsWith('meta:')) {
          put(targetSheet, addr, getMetadataValue(m.dataKey));
        } else {
          put(targetSheet, addr, studentComputedMap[stu.id]?.[m.dataKey]);
        }
      });
      return;
    }

    if (kind === 'row_series') {
      const startColNum = colLetterToNumber(m.excelColumn);
      if (startColNum <= 0) return;
      const targetRow = Math.max(1, m.startRow ?? 1);
      const step = Math.max(1, m.colStep ?? 1);

      if (m.dataKey === 'series:bab_titles') {
        chapters.forEach((ch, idx) => {
          const colL = colNumberToLetter(startColNum + idx * step);
          put(targetSheet, `${colL}${targetRow}`, formatBabText(stripBabPrefix(ch.title)));
        });
        return;
      }
      if (m.dataKey === 'series:tp') {
        const tpItems = chapters.flatMap((ch) =>
          parseLearningObjectives(ch.learningObjective),
        );
        tpItems.forEach((tp, idx) => {
          const colL = colNumberToLetter(startColNum + idx * step);
          put(targetSheet, `${colL}${targetRow}`, tp);
        });
        return;
      }
      if (m.dataKey === 'series:activity_titles') {
        activities.forEach((act, idx) => {
          const colL = colNumberToLetter(startColNum + idx * step);
          put(targetSheet, `${colL}${targetRow}`, formatBabText(act.title));
        });
        return;
      }
      if (m.dataKey === 'series:activity_tp') {
        const chapterMap = new Map(chapters.map((ch) => [ch.id, ch]));
        activities.forEach((act, idx) => {
          const colL = colNumberToLetter(startColNum + idx * step);
          const resolved = resolveActivityObjective(act, chapterMap.get(act.chapterId));
          if (resolved) {
            put(targetSheet, `${colL}${targetRow}`, resolved.text);
          }
        });
        return;
      }
      if (m.dataKey === 'series:formatif_titles') {
        activities
          .filter((a) => isDailyActivity(a) && isFormatifActivity(a))
          .forEach((act, idx) => {
            const colL = colNumberToLetter(startColNum + idx * step);
            put(targetSheet, `${colL}${targetRow}`, formatBabText(act.title));
          });
        return;
      }
      if (m.dataKey === 'series:sumatif_titles') {
        activities
          .filter((a) => isDailyActivity(a) && isSumatifActivity(a))
          .forEach((act, idx) => {
            const colL = colNumberToLetter(startColNum + idx * step);
            put(targetSheet, `${colL}${targetRow}`, formatBabText(act.title));
          });
        return;
      }
      if (m.dataKey === 'student:name') {
        students.forEach((stu, idx) => {
          const colL = colNumberToLetter(startColNum + idx * step);
          put(targetSheet, `${colL}${targetRow}`, stu.name);
        });
        return;
      }
      return;
    }

    if (kind === 'combined_bab') {
      const startColNum = colLetterToNumber(m.excelColumn);
      if (startColNum <= 0) return;
      const babRow = Math.max(1, m.headerRow ?? 7);
      const valStartRow = Math.max(1, m.valueStartRow ?? babRow + 1);
      const step = Math.max(1, m.colStep ?? 1);
      const matchCol = m.matchByColumn ?? '';

      chapters.forEach((ch, chIdx) => {
        const colL = colNumberToLetter(startColNum + chIdx * step);
        put(targetSheet, `${colL}${babRow}`, formatBabText(stripBabPrefix(ch.title)));

        students.forEach((stu, sIdx) => {
          const targetRow = resolveStudentRow(
            targetSheet,
            stu,
            sIdx,
            valStartRow,
            matchCol,
          );
          if (!targetRow) return;
          put(
            targetSheet,
            `${colL}${targetRow}`,
            studentComputedMap[stu.id]?.[`chAvg:${ch.id}`],
          );
        });
      });
      return;
    }

    // Legacy 'table' mapping compatibility
    const colClean = m.excelColumn.trim().toUpperCase();
    if (!/^[A-Z]{1,3}$/.test(colClean)) return;
    const baseRow = Math.max(1, m.startRow ?? startRow);
    if (m.dataKey === 'student:name') {
      students.forEach((stu, idx) => {
        put(targetSheet, `${colClean}${baseRow + idx}`, stu.name);
      });
      return;
    }
    students.forEach((stu, idx) => {
      const targetRow = resolveStudentRow(
        targetSheet,
        stu,
        idx,
        baseRow,
        m.matchByColumn ?? matchByColumn,
      );
      if (!targetRow) return;
      const addr = `${colClean}${targetRow}`;
      if (m.dataKey.startsWith('meta:')) {
        put(targetSheet, addr, getMetadataValue(m.dataKey));
      } else {
        put(targetSheet, addr, studentComputedMap[stu.id]?.[m.dataKey]);
      }
    });
  });

  return bySheet;
}
