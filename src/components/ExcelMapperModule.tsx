import React, { useEffect, useMemo, useRef, useState } from 'react';
import ExcelJS from 'exceljs';
import {
  ArrowDown,
  ArrowRight,
  BookOpen,
  BookmarkCheck,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  CloudUpload,
  Download,
  FileSpreadsheet,
  FolderOpen,
  Grid,
  History,
  Layers,
  Link2,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Star,
  Trash2,
  Unlink,
  Upload,
  X,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { ModalOverlay } from './MotionPrimitives';
import { ExcelTemplateLibraryModal } from './ExcelTemplateLibraryModal';
import {
  addExcelExportHistoryEntry,
  clearExcelExportHistory,
  deleteExcelExportHistoryEntry,
  deleteExcelPreset,
  deleteGlobalExcelMappingPreset,
  deleteSchoolExcelFormat,
  getExcelTemplate,
  linkGlobalExcelPresetToTemplateFile,
  listExcelExportFavorites,
  listExcelExportHistory,
  listExcelPresets,
  listExcelTemplateFiles,
  listGlobalExcelMappingPresets,
  listSchoolExcelFormats,
  loadExcelTemplateFileBuffer,
  loadSchoolExcelFormatBuffer,
  saveGlobalExcelMappingPreset,
  saveSchoolExcelFormat,
  toggleExcelExportFavorite,
  updateExcelTemplateFileMeta,
  updateSubjectNonTestSource,
  uploadAndCreateExcelTemplateFile,
} from '../services/academicService';
import { useDeleteConfirm } from '../context/DeleteConfirmContext';
import { useStickyTableScroll } from '../hooks/useTableInteractions';
import { SeamlessSelect } from './SeamlessSelect';
import { AdaptiveTabGroup } from './AdaptiveTabGroup';
import { FloatingTableScrollbars } from './AcademicTable';
import {
  CardSkeleton,
  DetailSkeleton,
  InlineLoadingIndicator,
} from './SkeletonPrimitives';
import { useDelayedLoading } from '../hooks/useDelayedLoading';
import {
  WorkbookFormulaSnapshot,
  evaluateWorkbookFormulas,
  extractWorkbookSnapshot,
  formatWithExcelNumFmt,
} from '../utils/excelFormulaEngine';
import {
  EXCEL_COL_SERIES_SOURCE_OPTIONS,
  EXCEL_COMBINED_SOURCE_OPTIONS,
  EXCEL_DECIMAL_OPTIONS,
  EXCEL_ROW_SERIES_SOURCE_OPTIONS,
  EXCEL_SINGLE_SOURCE_OPTIONS,
  buildNonTestSourceOptions,
  computeAllWorkbookInjections,
  computeStudentExcelMetrics,
  formatExcelInjectedDisplay,
  getNonTestEligiblePools,
  isNumericExcelDataKey,
  resolveDefaultNonTestSource,
  resolveEffectiveNonTestActivityIds,
} from '../utils/excelPreviewEngine';
import { ManualNonTestActivityPicker } from './ManualNonTestActivityPicker';
import { patchXlsxBufferSurgically } from '../utils/xlsxSurgicalPatcher';
import {
  AttendanceSession,
  Chapter,
  CombinedWeights,
  ExcelColumnMapping,
  ExcelExportFavorite,
  ExcelExportHistoryEntry,
  ExcelMappingKind,
  ExcelMappingPreset,
  ExcelTemplateFile,
  FIELD_LIMITS,
  LearningActivity,
  NonTestSourceType,
  SchoolClass,
  SchoolExcelFormat,
  Student,
  Subject,
  TeacherNonTestSourceType,
  createClientId,
  formatAcademicYearWithSemester,
} from '../types/academic';

interface Props {
  isAdmin: boolean;
  currentUserName?: string;
  schoolClass: SchoolClass;
  subject: Subject;
  students: Student[];
  chapters: Chapter[];
  activities: LearningActivity[];
  grades: Record<string, Record<string, number | null>>;
  sessions: AttendanceSession[];
  weights: CombinedWeights;
  onSubjectNonTestSourceUpdated?: (source: NonTestSourceType, activityIds?: string[]) => void;
}

interface DetectedCellStyle {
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

interface DetectedCell {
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

const NON_TEST_SOURCE_OPTIONS: { value: TeacherNonTestSourceType; label: string }[] = [
  { value: 'sumatif_lm_practice_avg', label: 'Rata-Rata Nilai Sumatif Praktik Lingkup Materi' },
  { value: 'formatif_practice_avg', label: 'Rata-Rata Nilai Formatif Praktik' },
  { value: 'manual_activities', label: 'Pilih Asesmen Secara Manual' },
  { value: 'empty', label: 'Kosongkan Nilai' },
];

const MODE_LABELS: { value: ExcelMappingKind; label: string }[] = [
  { value: 'single_subject', label: 'Sel Tunggal (Mapel)' },
  { value: 'col_series', label: 'Deret Kolom (Atas → Bawah)' },
  { value: 'row_series', label: 'Deret Baris (Kiri → Kanan)' },
  { value: 'combined_bab', label: 'Gabungan (Bab/Aktivitas)' },
];

function parseDecimalInput(raw: string): number | undefined {
  if (raw === '0' || raw === '1' || raw === '2' || raw === '3') {
    return Number(raw);
  }
  return undefined;
}

function isChapterIndexedDataKey(key: string): boolean {
  return (
    key === 'chAvg:idx' ||
    key === 'chFmtAvg:idx' ||
    key === 'chSumAvg:idx' ||
    key === 'chSumLmAvg:idx' ||
    key === 'chSumAsAvg:idx'
  );
}

function isSequentialOnlyColSeriesKey(key: string): boolean {
  return key === 'student:name' || (key.startsWith('series:') && key !== 'series:non_test');
}

function formatDecimalBadge(dec: number | null | undefined): string {
  if (dec === 0) return 'Bulat (0 des)';
  if (dec === 1 || dec === 2 || dec === 3) return `${dec} desimal`;
  return 'Auto';
}

function colNumberToLetter(colNum: number): string {
  let num = colNum;
  let letter = '';
  while (num > 0) {
    const mod = (num - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    num = Math.floor((num - mod) / 26);
  }
  return letter || 'A';
}

function colLetterToNumber(letters: string): number {
  let num = 0;
  const clean = letters.toUpperCase().replace(/[^A-Z]/g, '');
  for (let i = 0; i < clean.length; i++) {
    num = num * 26 + (clean.charCodeAt(i) - 64);
  }
  return num;
}

function parseCellRef(ref: string): { col: number; row: number } | null {
  const m = /^([A-Z]+)(\d+)$/i.exec(ref.trim());
  if (!m) return null;
  return { col: colLetterToNumber(m[1]), row: Number(m[2]) };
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

function formatExcelCellValue(cell: ExcelJS.Cell): string {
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

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function formatTemplateSizeShort(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ExcelMapperModule: React.FC<Props> = ({
  isAdmin,
  currentUserName,
  schoolClass,
  subject,
  students,
  chapters,
  activities,
  grades,
  sessions,
  weights,
  onSubjectNonTestSourceUpdated,
}) => {
  const { requestDelete } = useDeleteConfirm();
  const previewBoxRef = useRef<HTMLDivElement>(null);
  const gridScrollRef = useRef<HTMLDivElement>(null);
  const [fileName, setFileName] = useState<string>('');
  const [rawBuffer, setRawBuffer] = useState<ArrayBuffer | null>(null);
  const [activeFileStorageProvider, setActiveFileStorageProvider] = useState<
    'cloudinary' | 'firestore'
  >('firestore');
  const [activeTemplateFileId, setActiveTemplateFileId] = useState<string>('');
  const [activeCloudinaryPublicId, setActiveCloudinaryPublicId] = useState<string>('');
  const [activeCloudinaryVersion, setActiveCloudinaryVersion] = useState<number>(0);
  const [activeFileSizeBytes, setActiveFileSizeBytes] = useState<number>(0);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const [gridRows, setGridRows] = useState<DetectedCell[][]>([]);
  const [colWidths, setColWidths] = useState<number[]>([]);
  const [rowHeights, setRowHeights] = useState<number[]>([]);
  const [selectedCell, setSelectedCell] = useState<DetectedCell | null>(null);
  const [gridZoom, setGridZoom] = useState<0.85 | 1 | 1.2>(1);

  // Sheet name-lookup & horizontal merge-master cache for multi-sheet resolution
  const [sheetRowsIndex, setSheetRowsIndex] = useState<Record<string, Record<string, Record<string, number>>>>({});
  const [sheetMergeLookup, setSheetMergeLookup] = useState<Record<string, Record<string, string>>>({});
  const [workbookSnapshot, setWorkbookSnapshot] = useState<WorkbookFormulaSnapshot>({});

  const [builderKind, setBuilderKind] = useState<ExcelMappingKind>('col_series');
  const [startRow, setStartRow] = useState<number>(2);
  const [matchByColumn, setMatchByColumn] = useState<string>('');
  const [mappings, setMappings] = useState<ExcelColumnMapping[]>([]);
  const [schoolFormats, setSchoolFormats] = useState<SchoolExcelFormat[]>([]);
  const [selectedFormatId, setSelectedFormatId] = useState<string>('');
  const [schoolNameInput, setSchoolNameInput] = useState<string>('Format Standar Sekolah');
  const [publishedForTeachers, setPublishedForTeachers] = useState<boolean>(false);
  const [publishingTemplate, setPublishingTemplate] = useState<boolean>(false);
  const [teacherNonTestSource, setTeacherNonTestSource] = useState<TeacherNonTestSourceType>(() =>
    resolveDefaultNonTestSource(activities, subject.nonTestSource),
  );
  const [teacherNonTestActivityIds, setTeacherNonTestActivityIds] = useState<string[] | undefined>(
    () => subject.nonTestActivityIds,
  );

  // Export History, Favorites, Library, & Guide modals
  const [exportHistory, setExportHistory] = useState<ExcelExportHistoryEntry[]>([]);
  const [exportFavorites, setExportFavorites] = useState<ExcelExportFavorite[]>([]);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);
  const [loadingFavorites, setLoadingFavorites] = useState<boolean>(false);
  const [togglingFavoriteId, setTogglingFavoriteId] = useState<string | null>(null);
  const [historyModalOpen, setHistoryModalOpen] = useState<boolean>(false);
  const [favoritesModalOpen, setFavoritesModalOpen] = useState<boolean>(false);
  const [guideModalOpen, setGuideModalOpen] = useState<boolean>(false);

  // Cloudinary Excel Template Library (upload, list, pilih)
  const [templateFiles, setTemplateFiles] = useState<ExcelTemplateFile[]>([]);
  const [loadingTemplateFiles, setLoadingTemplateFiles] = useState<boolean>(false);
  const [libraryModalOpen, setLibraryModalOpen] = useState<boolean>(false);
  const [selectingLibraryFileId, setSelectingLibraryFileId] = useState<string | null>(null);
  const [editingActiveFileName, setEditingActiveFileName] = useState<boolean>(false);
  const [activeFileNameDraft, setActiveFileNameDraft] = useState<string>('');
  const [savingActiveFileName, setSavingActiveFileName] = useState<boolean>(false);

  const favoriteFormatIds = useMemo(
    () => new Set(exportFavorites.map((f) => f.formatId)),
    [exportFavorites],
  );
  const isCurrentFormatFavorited = Boolean(
    selectedFormatId && favoriteFormatIds.has(selectedFormatId),
  );

  useEffect(() => {
    let cancelled = false;
    const loadUserExcelExtras = async () => {
      setLoadingHistory(true);
      setLoadingFavorites(true);
      try {
        const [hist, favs] = await Promise.all([
          listExcelExportHistory().catch(() => [] as ExcelExportHistoryEntry[]),
          listExcelExportFavorites().catch(() => [] as ExcelExportFavorite[]),
        ]);
        if (cancelled) return;
        setExportHistory(hist);
        setExportFavorites(favs);
      } finally {
        if (!cancelled) {
          setLoadingHistory(false);
          setLoadingFavorites(false);
        }
      }
    };
    void loadUserExcelExtras();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleToggleFavoriteFormat = async (fmt: {
    id: string;
    schoolName: string;
    fileName: string;
  }) => {
    if (!fmt.id || togglingFavoriteId) return;
    const currentlyFavorited = favoriteFormatIds.has(fmt.id);
    setTogglingFavoriteId(fmt.id);
    try {
      const nextFav = await toggleExcelExportFavorite({
        formatId: fmt.id,
        formatName: fmt.schoolName || 'Format Excel Sekolah',
        fileName: fmt.fileName || '',
        currentlyFavorited,
      });
      setExportFavorites((prev) => {
        if (!nextFav) return prev.filter((item) => item.formatId !== fmt.id);
        const nextEntry: ExcelExportFavorite = {
          id: fmt.id,
          userId: '',
          formatId: fmt.id,
          formatName: fmt.schoolName || 'Format Excel Sekolah',
          fileName: fmt.fileName || '',
        };
        return [...prev.filter((item) => item.formatId !== fmt.id), nextEntry].sort((a, b) =>
          a.formatName.localeCompare(b.formatName, 'id'),
        );
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal memperbarui daftar favorit format Excel.',
      );
    } finally {
      setTogglingFavoriteId(null);
    }
  };

  const handleDeleteHistoryItem = async (entryId: string) => {
    try {
      await deleteExcelExportHistoryEntry(entryId);
      setExportHistory((prev) => prev.filter((item) => item.id !== entryId));
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal menghapus riwayat ekspor.',
      );
    }
  };

  const handleClearAllHistory = () => {
    if (exportHistory.length === 0) return;
    requestDelete({
      key: 'excel-export-history-clear-all',
      title: 'Hapus Semua Riwayat Ekspor',
      targetLabel: `${exportHistory.length} catatan riwayat ekspor`,
      description: 'Seluruh catatan riwayat ekspor Excel milik akun Anda akan dihapus.',
      onConfirm: async () => {
        await clearExcelExportHistory(exportHistory.map((item) => item.id));
        setExportHistory([]);
      },
    });
  };

  const formatExportTimestamp = (iso: string): string => {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  useStickyTableScroll(
    gridScrollRef,
    `${Boolean(rawBuffer) && (isAdmin || publishedForTeachers)}:${selectedSheet}`,
    { anchorRef: previewBoxRef },
  );

  const [presets, setPresets] = useState<ExcelMappingPreset[]>([]);
  const [globalPresets, setGlobalPresets] = useState<ExcelMappingPreset[]>([]);
  const [activePresetId, setActivePresetId] = useState<string>('');
  const [activePresetName, setActivePresetName] = useState<string>('');
  const [presetName, setPresetName] = useState('');
  const [savePresetLinkedToFile, setSavePresetLinkedToFile] = useState<boolean>(true);
  const [savePresetAsDefault, setSavePresetAsDefault] = useState<boolean>(true);
  const [presetFilterTab, setPresetFilterTab] = useState<'linked' | 'all'>('linked');
  const [updatingPresetId, setUpdatingPresetId] = useState<string | null>(null);
  const [savingPreset, setSavingPreset] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [loadingTemplate, setLoadingTemplate] = useState(true);
  const showExcelWorkspaceSkeleton = useDelayedLoading(loadingTemplate && !rawBuffer, 160);
  const [exporting, setExporting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Mode-specific builder inputs (Admin)
  const [singleDataKey, setSingleDataKey] = useState<string>('meta:subjectName');
  const [singleTargetCell, setSingleTargetCell] = useState<string>('C4');
  const [singleManualValue, setSingleManualValue] = useState<string>('');
  const [singleDecimalPlaces, setSingleDecimalPlaces] = useState<string>('');

  const [colDataKey, setColDataKey] = useState<string>('student:name');
  const [colLetterInput, setColLetterInput] = useState<string>('B');
  const [colStartRow, setColStartRow] = useState<number>(8);
  const [colMatchBy, setColMatchBy] = useState<string>('');
  const [nonTestSource, setNonTestSource] = useState<TeacherNonTestSourceType>('sumatif_lm_practice_avg');
  const [colChapterIndex, setColChapterIndex] = useState<number>(0);
  const [colManualValue, setColManualValue] = useState<string>('');
  const [colFormulaExpr, setColFormulaExpr] = useState<string>('');
  const [colDecimalPlaces, setColDecimalPlaces] = useState<string>('');

  const [rowDataKey, setRowDataKey] = useState<string>('series:bab_titles');
  const [rowStartCol, setRowStartCol] = useState<string>('D');
  const [rowSeriesRow, setRowSeriesRow] = useState<number>(7);
  const [rowColStep, setRowColStep] = useState<number>(1);
  const [rowNonTestSource, setRowNonTestSource] = useState<TeacherNonTestSourceType>('sumatif_lm_practice_avg');
  const [rowChapterIndex, setRowChapterIndex] = useState<number>(0);
  const [rowFormulaExpr, setRowFormulaExpr] = useState<string>('');
  const [rowDecimalPlaces, setRowDecimalPlaces] = useState<string>('');

  const [combinedDataKey, setCombinedDataKey] = useState<string>('combined:bab_with_avgs');
  const [combinedStartCol, setCombinedStartCol] = useState<string>('D');
  const [combinedHeaderRow, setCombinedHeaderRow] = useState<number>(7);
  const [combinedValueStartRow, setCombinedValueStartRow] = useState<number>(8);
  const [combinedColStep, setCombinedColStep] = useState<number>(1);
  const [combinedMatchBy, setCombinedMatchBy] = useState<string>('');
  const [combinedDecimalPlaces, setCombinedDecimalPlaces] = useState<string>('');

  const kkm = subject.kkm || 75;

  // Index cell text & same-row merged cell masters by sheet
  const indexWorkbookSheets = async (buffer: ArrayBuffer) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const indexMap: Record<string, Record<string, Record<string, number>>> = {};
    const mergeMap: Record<string, Record<string, string>> = {};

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
        // Map horizontal (same-row) merged cells to the merge master cell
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
      indexMap[ws.name] = sheetMap;
      mergeMap[ws.name] = sheetMerges;
    });

    setSheetRowsIndex(indexMap);
    setSheetMergeLookup(mergeMap);
    setWorkbookSnapshot(extractWorkbookSnapshot(wb));
  };

  // Parse a sheet into precision Excel/Google Sheets grid with merged cells & real styling
  const inspectSheet = async (buffer: ArrayBuffer, targetSheetName: string) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.getWorksheet(targetSheetName);
    if (!ws) return;

    const mergesList: string[] = Array.isArray(ws.model?.merges) ? ws.model.merges : [];
    const mergeMasterMap = new Map<string, { rowSpan: number; colSpan: number; r2: number; c2: number }>();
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
    const widths: number[] = [];
    for (let c = 1; c <= detectedColCount; c++) {
      const colObj = ws.getColumn(c);
      if (colObj.hidden || colObj.width === 0) {
        widths.push(0);
      } else {
        const w = colObj.width ?? defaultColChars;
        widths.push(Math.max(28, Math.min(420, Math.round(w * 7.5 + 8))));
      }
    }
    setColWidths(widths);

    const defaultRowPt = ws.properties?.defaultRowHeight || 15;
    const heights: number[] = [];
    const rows: DetectedCell[][] = [];

    for (let r = 1; r <= detectedRowCount; r++) {
      const rowObj = ws.getRow(r);
      heights.push(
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
        // For merged cells, Excel stores right/bottom border on the far edge cell of the merge range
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
          fontSize: font.size ? `${Math.max(10, Math.min(18, Math.round(font.size * 1.05)))}px` : '12px',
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
      rows.push(rowCells);
    }

    setRowHeights(heights);
    setGridRows(rows);
  };

  const refreshTemplateFiles = async (forceRefresh = false) => {
    if (!isAdmin) return;
    setLoadingTemplateFiles(true);
    try {
      const [files, gPresets] = await Promise.all([
        listExcelTemplateFiles(forceRefresh),
        listGlobalExcelMappingPresets(forceRefresh),
      ]);
      setTemplateFiles(files);
      setGlobalPresets(gPresets);
    } catch {
      // Retain existing list if transient read fails
    } finally {
      setLoadingTemplateFiles(false);
    }
  };

  useEffect(() => {
    if (!isAdmin) {
      setTemplateFiles([]);
      setGlobalPresets([]);
      return;
    }
    let cancelled = false;
    setLoadingTemplateFiles(true);
    Promise.all([
      listExcelTemplateFiles().catch(() => [] as ExcelTemplateFile[]),
      listGlobalExcelMappingPresets().catch(() => [] as ExcelMappingPreset[]),
    ])
      .then(([files, gPresets]) => {
        if (!cancelled) {
          setTemplateFiles(files);
          setGlobalPresets(gPresets);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingTemplateFiles(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  const applySchoolFormat = async (
    fmt: SchoolExcelFormat,
    isCancelled?: () => boolean,
  ) => {
    const buffer = await loadSchoolExcelFormatBuffer(fmt);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    if (isCancelled?.()) return;
    const names = wb.worksheets.map((w) => w.name);

    const isCloud =
      fmt.fileStorageProvider === 'cloudinary' &&
      Boolean(fmt.fileCloudinaryPublicId?.trim());

    setSelectedFormatId(fmt.id);
    setSchoolNameInput(fmt.schoolName || 'Format Standar Sekolah');
    setFileName(fmt.fileName);
    setRawBuffer(buffer);
    setActiveFileStorageProvider(isCloud ? 'cloudinary' : 'firestore');
    setActiveTemplateFileId(isCloud ? fmt.templateFileId || '' : '');
    setActiveCloudinaryPublicId(isCloud ? fmt.fileCloudinaryPublicId || '' : '');
    setActiveCloudinaryVersion(isCloud ? fmt.fileCloudinaryVersion || 0 : 0);
    setActiveFileSizeBytes(fmt.fileSizeBytes || buffer.byteLength);
    setActivePresetId(fmt.presetId || '');
    setActivePresetName(fmt.presetName || '');
    setSheetNames(names);

    const targetSheet = names.includes(fmt.sheetName) ? fmt.sheetName : names[0] || '';
    setSelectedSheet(targetSheet);
    setStartRow(fmt.startRow || 2);
    setMatchByColumn(fmt.matchByColumn || '');
    const loadedMappings = fmt.mappings || [];
    setMappings(loadedMappings);
    setPublishedForTeachers(Boolean(fmt.publishedForTeachers));

    const firstKind = loadedMappings[0]?.mappingKind;
    if (firstKind) {
      setBuilderKind(firstKind);
    } else {
      setBuilderKind(fmt.mode === 'single_cells' ? 'single_subject' : 'col_series');
    }
    setSelectedCell(null);

    await indexWorkbookSheets(buffer);
    if (targetSheet && !isCancelled?.()) {
      await inspectSheet(buffer, targetSheet);
    }
  };

  const resetActiveFormatState = () => {
    setSelectedFormatId('');
    setFileName('');
    setRawBuffer(null);
    setActiveFileStorageProvider('firestore');
    setActiveTemplateFileId('');
    setActiveCloudinaryPublicId('');
    setActiveCloudinaryVersion(0);
    setActiveFileSizeBytes(0);
    setActivePresetId('');
    setActivePresetName('');
    setSheetNames([]);
    setSelectedSheet('');
    setGridRows([]);
    setSheetRowsIndex({});
    setSheetMergeLookup({});
    setWorkbookSnapshot({});
    setMappings([]);
    setPublishedForTeachers(false);
    setSelectedCell(null);
  };

  // Load school-wide Excel patokan formats (berlaku untuk semua kelas & mapel)
  useEffect(() => {
    let cancelled = false;
    const loadFormats = async () => {
      setLoadingTemplate(true);
      setStatusMessage(null);
      setErrorMessage(null);
      setSelectedCell(null);

      try {
        const formats = await listSchoolExcelFormats(isAdmin);
        if (cancelled) return;
        setSchoolFormats(formats);

        if (formats.length > 0) {
          const preferred =
            formats.find((f) => f.id === selectedFormatId) || formats[0];
          await applySchoolFormat(preferred, () => cancelled);
        } else if (schoolClass.id && subject.id) {
          // Legacy fallback: check per-subject template if no school-wide format exists yet
          try {
            const legacy = await getExcelTemplate(schoolClass.id, subject.id);
            if (cancelled) return;
            if (legacy && legacy.fileBase64) {
              await applySchoolFormat(
                {
                  id: '',
                  schoolName: 'Format Standar Sekolah',
                  fileName: legacy.fileName,
                  fileBase64: legacy.fileBase64,
                  sheetName: legacy.sheetName,
                  mode: legacy.mode,
                  startRow: legacy.startRow,
                  matchByColumn: legacy.matchByColumn,
                  mappings: legacy.mappings || [],
                  publishedForTeachers: Boolean(legacy.publishedForTeachers),
                  createdBy: legacy.createdBy,
                },
                () => cancelled,
              );
            } else {
              resetActiveFormatState();
            }
          } catch {
            if (!cancelled) resetActiveFormatState();
          }
        } else {
          resetActiveFormatState();
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMessage(
            err instanceof Error
              ? err.message
              : 'Gagal memuat daftar format Excel sekolah.',
          );
          resetActiveFormatState();
        }
      } finally {
        if (!cancelled) setLoadingTemplate(false);
      }
    };
    void loadFormats();
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  // Load optional Admin quick presets when class & subject context changes
  useEffect(() => {
    let cancelled = false;
    if (!isAdmin || !schoolClass.id || !subject.id) {
      setPresets([]);
      return;
    }
    const loadPresets = async () => {
      try {
        const presetList = await listExcelPresets(schoolClass.id, subject.id);
        if (!cancelled) setPresets(presetList);
      } catch {
        if (!cancelled) setPresets([]);
      }
    };
    void loadPresets();
    return () => {
      cancelled = true;
    };
  }, [isAdmin, schoolClass.id, subject.id]);

  const { sumatifLmPracticeActs, formatifPracticeActs, manualEligibleActs } = useMemo(
    () => getNonTestEligiblePools(activities),
    [activities],
  );

  const teacherNonTestOptions = useMemo(
    () => buildNonTestSourceOptions(activities),
    [activities],
  );

  // Sync persisted subject non-test source & manual activity IDs with Nilai Rapor
  useEffect(() => {
    setTeacherNonTestSource(resolveDefaultNonTestSource(activities, subject.nonTestSource));
    setTeacherNonTestActivityIds(subject.nonTestActivityIds);
  }, [subject.id, subject.nonTestSource, subject.nonTestActivityIds, activities]);

  const effectiveTeacherNonTestSource = useMemo<TeacherNonTestSourceType>(
    () => resolveDefaultNonTestSource(activities, teacherNonTestSource),
    [activities, teacherNonTestSource],
  );

  const effectiveManualNonTestIds = useMemo(
    () => resolveEffectiveNonTestActivityIds(activities, teacherNonTestActivityIds),
    [activities, teacherNonTestActivityIds],
  );

  const handleSelectTeacherNonTestSource = (nextSrc: TeacherNonTestSourceType) => {
    if (nextSrc === 'sumatif_lm_practice_avg' && sumatifLmPracticeActs.length === 0) return;
    if (nextSrc === 'formatif_practice_avg' && formatifPracticeActs.length === 0) return;
    if (nextSrc === 'manual_activities' && manualEligibleActs.length === 0) return;

    const nextIds =
      nextSrc === 'manual_activities'
        ? resolveEffectiveNonTestActivityIds(activities, teacherNonTestActivityIds)
        : teacherNonTestActivityIds;

    setTeacherNonTestSource(nextSrc);
    if (nextSrc === 'manual_activities') {
      setTeacherNonTestActivityIds(nextIds);
    }
    if (schoolClass.id && subject.id) {
      onSubjectNonTestSourceUpdated?.(nextSrc, nextSrc === 'manual_activities' ? nextIds : undefined);
      void updateSubjectNonTestSource(
        schoolClass,
        subject,
        nextSrc,
        nextSrc === 'manual_activities' ? nextIds : undefined,
      );
    }
  };

  const handleSelectTeacherManualNonTestIds = (nextIds: string[]) => {
    setTeacherNonTestActivityIds(nextIds);
    setTeacherNonTestSource('manual_activities');
    if (schoolClass.id && subject.id) {
      onSubjectNonTestSourceUpdated?.('manual_activities', nextIds);
      void updateSubjectNonTestSource(schoolClass, subject, 'manual_activities', nextIds);
    }
  };

  // Compute student values using the shared high-precision Excel engine
  const studentComputedMap = useMemo(
    () =>
      computeStudentExcelMetrics({
        students,
        chapters,
        activities,
        grades,
        sessions,
        weights,
        kkm,
        subjectName: subject.name,
        defaultClassName: schoolClass.name,
        defaultMajorName: schoolClass.majorName || '',
      }),
    [
      students,
      sessions,
      grades,
      chapters,
      activities,
      weights,
      kkm,
      subject.name,
      schoolClass.name,
      schoolClass.majorName,
    ],
  );

  // Dynamic Bab index options (shows actual Bab titles + up to 10 slots for school-wide templates)
  const chapterIndexOptions = useMemo(() => {
    const slotCount = Math.max(chapters.length, 10);
    return Array.from({ length: slotCount }, (_, idx) => {
      const ch = chapters[idx];
      return {
        value: String(idx),
        label: ch ? `Bab ${idx + 1} — ${ch.title}` : `Bab ke-${idx + 1}`,
      };
    });
  }, [chapters]);

  // Build file storage fields for saving SchoolExcelFormat (Cloudinary or legacy Firestore base64)
  const buildActiveFileSavePayload = (): {
    fileBase64: string;
    fileStorageProvider: 'cloudinary' | 'firestore';
    templateFileId?: string;
    fileCloudinaryPublicId?: string;
    fileCloudinaryVersion?: number;
    fileSizeBytes?: number;
  } | null => {
    if (activeFileStorageProvider === 'cloudinary' && activeCloudinaryPublicId.trim()) {
      return {
        fileBase64: '',
        fileStorageProvider: 'cloudinary',
        templateFileId: activeTemplateFileId || undefined,
        fileCloudinaryPublicId: activeCloudinaryPublicId,
        fileCloudinaryVersion: activeCloudinaryVersion || undefined,
        fileSizeBytes: activeFileSizeBytes || rawBuffer?.byteLength || undefined,
      };
    }
    if (!rawBuffer) return null;
    const base64 = arrayBufferToBase64(rawBuffer);
    if (base64.length > FIELD_LIMITS.excelFileBase64Max) {
      setErrorMessage(
        'File Excel legacy terlalu besar. Unggah ulang file ke Pustaka Cloudinary (maks. 5 MB) agar dapat disimpan.',
      );
      return null;
    }
    return {
      fileBase64: base64,
      fileStorageProvider: 'firestore',
      fileSizeBytes: rawBuffer.byteLength,
    };
  };

  // Upload .xlsx directly to Cloudinary, register in Pustaka File Patokan, and attach to active format
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!isAdmin) return;
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setStatusMessage(null);
    setErrorMessage(null);

    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      setErrorMessage('Hanya file Excel berformat .xlsx yang didukung sebagai file patokan.');
      return;
    }

    if (file.size > FIELD_LIMITS.excelTemplateMaxBytes) {
      setErrorMessage(
        'Ukuran file Excel melebihi batas 5 MB. Perkecil file atau hapus gambar berlebih lalu unggah kembali.',
      );
      return;
    }

    setSavingTemplate(true);
    try {
      const buffer = await file.arrayBuffer();
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer);
      const names = wb.worksheets.map((w) => w.name);
      const initialSheet = names[0] || 'Sheet1';

      const createdTemplate = await uploadAndCreateExcelTemplateFile({
        fileName: file.name,
        buffer,
        name: file.name.replace(/\.xlsx$/i, '').trim() || file.name,
        description: schoolNameInput.trim()
          ? `Diunggah untuk format ${schoolNameInput.trim()}`
          : '',
        sheetNames: names,
        defaultSheetName: initialSheet,
        uploadedByName: currentUserName || 'Admin SIAKAD',
      });

      setTemplateFiles((prev) => [
        createdTemplate,
        ...prev.filter((item) => item.id !== createdTemplate.id),
      ]);

      setFileName(createdTemplate.fileName);
      setRawBuffer(buffer);
      setActiveFileStorageProvider('cloudinary');
      setActiveTemplateFileId(createdTemplate.id);
      setActiveCloudinaryPublicId(createdTemplate.cloudinaryPublicId);
      setActiveCloudinaryVersion(createdTemplate.cloudinaryVersion);
      setActiveFileSizeBytes(createdTemplate.fileSizeBytes);
      setSheetNames(names);
      setSelectedSheet(initialSheet);
      setSelectedCell(null);

      await indexWorkbookSheets(buffer);
      if (names[0]) {
        await inspectSheet(buffer, names[0]);
      }

      setPublishedForTeachers(false);
      const effectiveSchoolName =
        schoolNameInput.trim() ||
        file.name.replace(/\.xlsx$/i, '') ||
        'Format Standar Sekolah';
      setSchoolNameInput(effectiveSchoolName);

      setActivePresetId('');
      setActivePresetName('');
      const savedId = await saveSchoolExcelFormat({
        id: selectedFormatId || undefined,
        schoolName: effectiveSchoolName,
        fileName: createdTemplate.fileName,
        fileBase64: '',
        fileStorageProvider: 'cloudinary',
        templateFileId: createdTemplate.id,
        fileCloudinaryPublicId: createdTemplate.cloudinaryPublicId,
        fileCloudinaryVersion: createdTemplate.cloudinaryVersion,
        fileSizeBytes: createdTemplate.fileSizeBytes,
        sheetName: initialSheet,
        mode: builderKind === 'single_subject' ? 'single_cells' : 'table',
        startRow,
        matchByColumn,
        mappings,
        presetId: '',
        presetName: '',
        publishedForTeachers: false,
      });
      setSelectedFormatId(savedId);
      const refreshed = await listSchoolExcelFormats(isAdmin);
      setSchoolFormats(refreshed);

      setStatusMessage(
        `File Excel "${createdTemplate.fileName}" berhasil diunggah ke Cloudinary, disimpan di Pustaka File Patokan, dan dipasangkan ke draft "${effectiveSchoolName}".`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Gagal mengunggah file Excel patokan ke Cloudinary.',
      );
    } finally {
      setSavingTemplate(false);
    }
  };

  // Select an existing Cloudinary .xlsx file from Pustaka File Patokan (and optionally auto-apply its linked target-cell preset)
  const handleSelectTemplateFileFromLibrary = async (
    templateFile: ExcelTemplateFile,
    preloadedBuffer?: ArrayBuffer,
    explicitPreset?: ExcelMappingPreset | null,
  ) => {
    if (!isAdmin) return;
    setStatusMessage(null);
    setErrorMessage(null);
    setSelectingLibraryFileId(templateFile.id);
    setSavingTemplate(true);
    try {
      const buffer =
        preloadedBuffer ?? (await loadExcelTemplateFileBuffer(templateFile));
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer);
      const names = wb.worksheets.map((w) => w.name);

      // Resolve linked preset: explicit choice from modal/panel, or auto-default preset paired with this file
      const linkedForFile = globalPresets.filter((p) => p.templateFileId === templateFile.id);
      const autoPreset =
        linkedForFile.find((p) => p.isDefaultForFile) ||
        (mappings.length === 0 ? linkedForFile[0] || null : null);
      const chosenPreset = explicitPreset !== undefined ? explicitPreset : autoPreset;

      const preferredSheetFromPreset =
        chosenPreset && names.includes(chosenPreset.sheetName)
          ? chosenPreset.sheetName
          : null;
      const initialSheet =
        preferredSheetFromPreset ||
        (names.includes(templateFile.defaultSheetName)
          ? templateFile.defaultSheetName
          : names[0] || 'Sheet1');

      const nextMappings = chosenPreset ? chosenPreset.mappings || [] : mappings;
      const nextStartRow = chosenPreset ? chosenPreset.startRow || 2 : startRow;
      const nextMatchByColumn = chosenPreset ? chosenPreset.matchByColumn || '' : matchByColumn;
      const nextMode: 'table' | 'single_cells' = chosenPreset
        ? chosenPreset.mode
        : builderKind === 'single_subject'
          ? 'single_cells'
          : 'table';
      const nextPresetId = chosenPreset ? chosenPreset.id : '';
      const nextPresetName = chosenPreset ? chosenPreset.name : '';

      setFileName(templateFile.fileName);
      setRawBuffer(buffer);
      setActiveFileStorageProvider('cloudinary');
      setActiveTemplateFileId(templateFile.id);
      setActiveCloudinaryPublicId(templateFile.cloudinaryPublicId);
      setActiveCloudinaryVersion(templateFile.cloudinaryVersion);
      setActiveFileSizeBytes(templateFile.fileSizeBytes || buffer.byteLength);
      setSheetNames(names);
      setSelectedSheet(initialSheet);
      setStartRow(nextStartRow);
      setMatchByColumn(nextMatchByColumn);
      setMappings(nextMappings);
      setActivePresetId(nextPresetId);
      setActivePresetName(nextPresetName);
      if (chosenPreset) {
        const firstKind = nextMappings[0]?.mappingKind;
        setBuilderKind(
          firstKind || (chosenPreset.mode === 'single_cells' ? 'single_subject' : 'col_series'),
        );
      }
      setSelectedCell(null);

      await indexWorkbookSheets(buffer);
      if (initialSheet) {
        await inspectSheet(buffer, initialSheet);
      }

      const effectiveSchoolName =
        schoolNameInput.trim() ||
        templateFile.name.trim() ||
        templateFile.fileName.replace(/\.xlsx$/i, '') ||
        'Format Standar Sekolah';
      setSchoolNameInput(effectiveSchoolName);
      setPublishedForTeachers(false);

      const savedId = await saveSchoolExcelFormat({
        id: selectedFormatId || undefined,
        schoolName: effectiveSchoolName,
        fileName: templateFile.fileName,
        fileBase64: '',
        fileStorageProvider: 'cloudinary',
        templateFileId: templateFile.id,
        fileCloudinaryPublicId: templateFile.cloudinaryPublicId,
        fileCloudinaryVersion: templateFile.cloudinaryVersion,
        fileSizeBytes: templateFile.fileSizeBytes || buffer.byteLength,
        sheetName: initialSheet,
        mode: nextMode,
        startRow: nextStartRow,
        matchByColumn: nextMatchByColumn,
        mappings: nextMappings,
        presetId: nextPresetId,
        presetName: nextPresetName,
        publishedForTeachers: false,
      });
      setSelectedFormatId(savedId);
      const refreshed = await listSchoolExcelFormats(true);
      setSchoolFormats(refreshed);
      setLibraryModalOpen(false);

      setStatusMessage(
        chosenPreset
          ? `Paket gabungan file "${templateFile.name}" + preset target sel "${chosenPreset.name}" (${nextMappings.length} sel) berhasil diterapkan ke format "${effectiveSchoolName}".`
          : `File patokan "${templateFile.name}" (${templateFile.fileName}) dari Cloudinary dipilih untuk format "${effectiveSchoolName}".`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Gagal memuat file patokan dari Pustaka Cloudinary.',
      );
    } finally {
      setSelectingLibraryFileId(null);
      setSavingTemplate(false);
    }
  };

  const handleStartRenameActiveFile = () => {
    if (!isAdmin || !fileName) return;
    setActiveFileNameDraft(fileName);
    setEditingActiveFileName(true);
    setErrorMessage(null);
  };

  const handleSaveRenameActiveFile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!isAdmin || !rawBuffer) return;
    const rawBase = activeFileNameDraft
      .trim()
      .replace(/[\\/]+/g, '-')
      .replace(/\.xlsx$/i, '')
      .trim();
    if (!rawBase) {
      setErrorMessage('Nama file Excel (.xlsx) tidak boleh kosong.');
      return;
    }
    const normalizedFileName = `${rawBase.slice(0, Math.max(1, FIELD_LIMITS.excelFileNameMax - 5))}.xlsx`;
    setSavingActiveFileName(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      if (activeTemplateFileId) {
        const currentTpl = templateFiles.find((f) => f.id === activeTemplateFileId);
        const savedMeta = await updateExcelTemplateFileMeta(activeTemplateFileId, {
          name: currentTpl?.name || rawBase,
          description: currentTpl?.description || '',
          fileName: normalizedFileName,
        });
        const finalName = savedMeta.fileName || normalizedFileName;
        setFileName(finalName);
        setTemplateFiles((prev) =>
          prev.map((item) =>
            item.id === activeTemplateFileId ? { ...item, fileName: finalName } : item,
          ),
        );
        setGlobalPresets((prev) =>
          prev.map((p) =>
            p.templateFileId === activeTemplateFileId
              ? { ...p, templateFileName: finalName }
              : p,
          ),
        );
        setSchoolFormats((prev) =>
          prev.map((fmt) =>
            fmt.templateFileId === activeTemplateFileId || fmt.id === selectedFormatId
              ? { ...fmt, fileName: finalName }
              : fmt,
          ),
        );
        setStatusMessage(`Nama file Excel patokan berhasil diubah menjadi "${finalName}".`);
      } else {
        setFileName(normalizedFileName);
        if (selectedFormatId && selectedSheet) {
          const filePayload = buildActiveFileSavePayload();
          if (filePayload) {
            await saveSchoolExcelFormat({
              id: selectedFormatId,
              schoolName: schoolNameInput.trim() || 'Format Standar Sekolah',
              fileName: normalizedFileName,
              ...filePayload,
              sheetName: selectedSheet,
              mode: builderKind === 'single_subject' ? 'single_cells' : 'table',
              startRow,
              matchByColumn,
              mappings,
              presetId: activePresetId || '',
              presetName: activePresetName || '',
              publishedForTeachers,
            });
            setSchoolFormats((prev) =>
              prev.map((fmt) =>
                fmt.id === selectedFormatId ? { ...fmt, fileName: normalizedFileName } : fmt,
              ),
            );
          }
        }
        setStatusMessage(
          `Nama file Excel patokan berhasil diubah menjadi "${normalizedFileName}".`,
        );
      }
      setEditingActiveFileName(false);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal mengubah nama file Excel patokan.',
      );
    } finally {
      setSavingActiveFileName(false);
    }
  };

  const handleSelectSchoolFormat = async (formatId: string) => {
    const target = schoolFormats.find((f) => f.id === formatId);
    if (!target) return;
    setEditingActiveFileName(false);
    setStatusMessage(null);
    setErrorMessage(null);
    await applySchoolFormat(target);
  };

  const handleCreateNewSchoolFormat = () => {
    if (!isAdmin) return;
    resetActiveFormatState();
    setSchoolNameInput('');
    setStatusMessage(
      'Mode tambah format sekolah baru aktif. Isi nama sekolah lalu unggah file Excel patokannya (.xlsx).',
    );
    setErrorMessage(null);
  };

  const handleDeleteCurrentSchoolFormat = () => {
    if (!isAdmin || !selectedFormatId) return;
    const target = schoolFormats.find((f) => f.id === selectedFormatId);
    if (!target) return;
    requestDelete({
      key: `school-format:${target.id}`,
      title: 'Menghapus Format Excel Sekolah',
      targetLabel: target.schoolName,
      description: `${target.mappings?.length || 0} pemetaan preset pasangannya akan dihapus.`,
      onConfirm: async () => {
        await deleteSchoolExcelFormat(target.id);
        const refreshed = await listSchoolExcelFormats(true);
        setSchoolFormats(refreshed);
        if (refreshed.length > 0) {
          await applySchoolFormat(refreshed[0]);
        } else {
          resetActiveFormatState();
          setSchoolNameInput('Format Standar Sekolah');
        }
      },
    });
  };

  const handleSheetChange = async (name: string) => {
    setSelectedSheet(name);
    setSelectedCell(null);
    if (rawBuffer && name) {
      await inspectSheet(rawBuffer, name);
    }
  };

  // Compute all cell injections & explicit decimal display metadata per sheet via shared engine
  const { allSheetInjections, cellDecimalsBySheet } = useMemo(() => {
    const decimalsOut: Record<string, Record<string, number>> = {};
    const distinctMappedSheets = new Set(
      mappings.map((m) => m.sheetName).filter((s): s is string => Boolean(s)),
    );
    const singleSheetOverrideForTeacher = !isAdmin && distinctMappedSheets.size <= 1;

    const injections = computeAllWorkbookInjections({
      mappings,
      sheetNames,
      defaultSheet: selectedSheet,
      selectedSheet,
      sheetRowsIndex,
      sheetMergeLookup,
      startRow,
      matchByColumn,
      chapters,
      activities,
      students,
      studentComputedMap,
      nonTestSourceOverride: subject.id ? effectiveTeacherNonTestSource : undefined,
      nonTestActivityIdsOverride: subject.id ? effectiveManualNonTestIds : undefined,
      singleSheetOverrideForTeacher,
      cellDecimalsOut: decimalsOut,
      metaValues: {
        className: schoolClass.name,
        majorName: schoolClass.majorName || '',
        subjectName: subject.name,
        teacherName: subject.teacherName || '-',
        homeroomTeacher: schoolClass.homeroomTeacher || '-',
        kkm,
        academicYear: schoolClass.academicYear,
        semester: schoolClass.semester || 'Ganjil',
      },
    });
    return {
      allSheetInjections: injections,
      cellDecimalsBySheet: decimalsOut,
    };
  }, [
    mappings,
    selectedSheet,
    sheetNames,
    sheetRowsIndex,
    sheetMergeLookup,
    startRow,
    matchByColumn,
    chapters,
    activities,
    students,
    studentComputedMap,
    schoolClass,
    subject,
    kkm,
    isAdmin,
    effectiveTeacherNonTestSource,
    effectiveManualNonTestIds,
  ]);

  const previewInjections = useMemo(() => {
    return allSheetInjections[selectedSheet] || {};
  }, [allSheetInjections, selectedSheet]);

  const previewCellDecimals = useMemo(() => {
    return cellDecimalsBySheet[selectedSheet] || {};
  }, [cellDecimalsBySheet, selectedSheet]);

  const liveFormulaBySheet = useMemo(() => {
    return evaluateWorkbookFormulas(workbookSnapshot, allSheetInjections);
  }, [workbookSnapshot, allSheetInjections]);

  const previewSheetSnapshot = workbookSnapshot[selectedSheet];
  const previewFormulaValues = liveFormulaBySheet[selectedSheet] || {};

  const maxPreviewInjectedRow = useMemo(() => {
    let maxRow = 0;
    Object.keys(previewInjections).forEach((addr) => {
      const parsed = parseCellRef(addr);
      if (parsed && parsed.row > maxRow) {
        maxRow = parsed.row;
      }
    });
    return Math.min(maxRow, 250);
  }, [previewInjections]);

  const totalInjectedCount = useMemo(() => {
    return Object.values(allSheetInjections).reduce(
      (sum, sheetMap) => sum + Object.keys(sheetMap).length,
      0,
    );
  }, [allSheetInjections]);

  const handleAddMapping = () => {
    if (!isAdmin || !selectedSheet) return;

    if (builderKind === 'single_subject') {
      const cellClean = singleTargetCell.trim().toUpperCase();
      const opt = EXCEL_SINGLE_SOURCE_OPTIONS.find((o) => o.key === singleDataKey);
      if (!opt || !/^[A-Z]{1,3}\d+$/.test(cellClean)) return;
      if (singleDataKey === 'manual:text' && !singleManualValue.trim()) return;

      const dec = isNumericExcelDataKey(singleDataKey, 'single_subject')
        ? parseDecimalInput(singleDecimalPlaces)
        : undefined;
      const newItem: ExcelColumnMapping = {
        id: createClientId('map'),
        dataKey: opt.key,
        label:
          singleDataKey === 'manual:text'
            ? `Manual: ${singleManualValue.trim()}`
            : opt.label,
        excelColumn: '',
        targetCell: cellClean,
        sheetName: selectedSheet,
        mappingKind: 'single_subject',
      };
      if (singleDataKey === 'manual:text') {
        newItem.manualValue = singleManualValue.trim();
      }
      if (dec !== undefined) {
        newItem.decimalPlaces = dec;
      }

      setMappings((prev) => [...prev, newItem]);
      return;
    }

    if (builderKind === 'col_series') {
      const colClean = colLetterInput.trim().toUpperCase();
      const opt = EXCEL_COL_SERIES_SOURCE_OPTIONS.find((o) => o.key === colDataKey);
      if (!opt || !/^[A-Z]{1,3}$/.test(colClean)) return;
      if (colDataKey === 'manual:text' && !colManualValue.trim()) return;
      if (colDataKey === 'formula:custom' && !colFormulaExpr.trim()) return;

      const sourceLabel =
        colDataKey === 'series:non_test'
          ? NON_TEST_SOURCE_OPTIONS.find((s) => s.value === nonTestSource)?.label || ''
          : '';
      const isSequentialOnly = isSequentialOnlyColSeriesKey(colDataKey);
      const dec = isNumericExcelDataKey(colDataKey, 'col_series')
        ? parseDecimalInput(colDecimalPlaces)
        : undefined;

      let computedLabel = opt.label;
      if (sourceLabel) {
        computedLabel = `Nilai Sumatif Akhir Semester Non Tes (${sourceLabel})`;
      } else if (isChapterIndexedDataKey(colDataKey)) {
        const chPrefix =
          colDataKey === 'chFmtAvg:idx'
            ? 'Rata-rata Formatif'
            : colDataKey === 'chSumAvg:idx'
              ? 'Rata-rata Sumatif'
              : 'Rata-rata';
        computedLabel = `${chPrefix} Bab ${colChapterIndex + 1}`;
      } else if (colDataKey === 'manual:text') {
        computedLabel = `Manual: ${colManualValue.trim()}`;
      } else if (colDataKey === 'formula:custom') {
        computedLabel = `Rumus: ${colFormulaExpr.trim()}`;
      }

      const newItem: ExcelColumnMapping = {
        id: createClientId('map'),
        dataKey: opt.key,
        label: computedLabel,
        excelColumn: colClean,
        targetCell: `${colClean}${Math.max(1, colStartRow)}`,
        sheetName: selectedSheet,
        mappingKind: 'col_series',
        startRow: Math.max(1, colStartRow),
        matchByColumn: isSequentialOnly ? '' : colMatchBy.trim().toUpperCase(),
      };
      if (colDataKey === 'series:non_test') {
        newItem.nonTestSource = nonTestSource;
      }
      if (isChapterIndexedDataKey(colDataKey)) {
        newItem.chapterIndex = colChapterIndex;
      }
      if (colDataKey === 'manual:text') {
        newItem.manualValue = colManualValue.trim();
      }
      if (colDataKey === 'formula:custom') {
        newItem.formulaExpression = colFormulaExpr.trim();
      }
      if (dec !== undefined) {
        newItem.decimalPlaces = dec;
      }

      setMappings((prev) => [...prev, newItem]);
      return;
    }

    if (builderKind === 'row_series') {
      const colClean = rowStartCol.trim().toUpperCase();
      const opt = EXCEL_ROW_SERIES_SOURCE_OPTIONS.find((o) => o.key === rowDataKey);
      if (!opt || !/^[A-Z]{1,3}$/.test(colClean)) return;
      if (rowDataKey === 'formula:custom' && !rowFormulaExpr.trim()) return;

      const dec = isNumericExcelDataKey(rowDataKey, 'row_series')
        ? parseDecimalInput(rowDecimalPlaces)
        : undefined;

      let computedLabel = opt.label;
      if (rowDataKey === 'series:non_test') {
        const srcLabel =
          NON_TEST_SOURCE_OPTIONS.find((s) => s.value === rowNonTestSource)?.label || '';
        computedLabel = srcLabel ? `Nilai Sumatif Akhir Semester Non Tes (${srcLabel})` : opt.label;
      } else if (isChapterIndexedDataKey(rowDataKey)) {
        const chPrefix =
          rowDataKey === 'chFmtAvg:idx'
            ? 'Rata-rata Formatif'
            : rowDataKey === 'chSumAvg:idx'
              ? 'Rata-rata Sumatif'
              : 'Rata-rata';
        computedLabel = `${chPrefix} Bab ${rowChapterIndex + 1} (Mendatar)`;
      } else if (rowDataKey === 'formula:custom') {
        computedLabel = `Rumus (Mendatar): ${rowFormulaExpr.trim()}`;
      }

      const newItem: ExcelColumnMapping = {
        id: createClientId('map'),
        dataKey: opt.key,
        label: computedLabel,
        excelColumn: colClean,
        targetCell: `${colClean}${Math.max(1, rowSeriesRow)}`,
        sheetName: selectedSheet,
        mappingKind: 'row_series',
        startRow: Math.max(1, rowSeriesRow),
        colStep: Math.max(1, rowColStep),
      };
      if (rowDataKey === 'series:non_test') {
        newItem.nonTestSource = rowNonTestSource;
      }
      if (isChapterIndexedDataKey(rowDataKey)) {
        newItem.chapterIndex = rowChapterIndex;
      }
      if (rowDataKey === 'formula:custom') {
        newItem.formulaExpression = rowFormulaExpr.trim();
      }
      if (dec !== undefined) {
        newItem.decimalPlaces = dec;
      }

      setMappings((prev) => [...prev, newItem]);
      return;
    }

    // combined_bab
    const colClean = combinedStartCol.trim().toUpperCase();
    const combinedOpt =
      EXCEL_COMBINED_SOURCE_OPTIONS.find((o) => o.key === combinedDataKey) ||
      EXCEL_COMBINED_SOURCE_OPTIONS[0];
    if (!/^[A-Z]{1,3}$/.test(colClean)) return;
    const hRow = Math.max(1, combinedHeaderRow);
    const vRow = Math.max(1, combinedValueStartRow);
    const dec = parseDecimalInput(combinedDecimalPlaces);

    const newCombined: ExcelColumnMapping = {
      id: createClientId('map'),
      dataKey: combinedOpt.key,
      label: `Gabungan · ${combinedOpt.label}`,
      excelColumn: colClean,
      targetCell: `${colClean}${hRow}`,
      sheetName: selectedSheet,
      mappingKind: 'combined_bab',
      headerRow: hRow,
      valueStartRow: vRow,
      colStep: Math.max(1, combinedColStep),
      matchByColumn: combinedMatchBy.trim().toUpperCase(),
    };
    if (dec !== undefined) {
      newCombined.decimalPlaces = dec;
    }

    setMappings((prev) => [...prev, newCombined]);
  };

  const handleCycleMappingDecimals = (mappingId: string) => {
    setMappings((prev) =>
      prev.map((item) => {
        if (item.id !== mappingId) return item;
        const curr = item.decimalPlaces;
        const next: number | undefined =
          curr === undefined || curr === null
            ? 0
            : curr === 0
              ? 1
              : curr === 1
                ? 2
                : curr === 2
                  ? 3
                  : undefined;
        const updated = { ...item };
        if (next === undefined) {
          delete updated.decimalPlaces;
        } else {
          updated.decimalPlaces = next;
        }
        return updated;
      }),
    );
  };

  const handleSavePatokanTemplate = async () => {
    if (!isAdmin || !rawBuffer || !selectedSheet || !fileName) return;
    setSavingTemplate(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const effectiveSchoolName =
        schoolNameInput.trim() || 'Format Standar Sekolah';
      setSchoolNameInput(effectiveSchoolName);

      const filePayload = buildActiveFileSavePayload();
      if (!filePayload) return;

      const savedId = await saveSchoolExcelFormat({
        id: selectedFormatId || undefined,
        schoolName: effectiveSchoolName,
        fileName,
        ...filePayload,
        sheetName: selectedSheet,
        mode: builderKind === 'single_subject' ? 'single_cells' : 'table',
        startRow,
        matchByColumn,
        mappings,
        presetId: activePresetId || '',
        presetName: activePresetName || '',
        publishedForTeachers,
      });
      setSelectedFormatId(savedId);
      const refreshed = await listSchoolExcelFormats(true);
      setSchoolFormats(refreshed);

      setStatusMessage(
        publishedForTeachers
          ? `Format "${effectiveSchoolName}" & preset pemetaannya berhasil diperbarui untuk semua kelas dan mapel.`
          : `Draft format "${effectiveSchoolName}" & preset pemetaannya berhasil disimpan. Klik "Tetapkan File & Pemetaan untuk Guru Pengampu" agar bisa dipilih dan diekspor guru.`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal menyimpan format Excel sekolah.',
      );
    } finally {
      setSavingTemplate(false);
    }
  };

  const handlePublishForTeachers = async (publish: boolean) => {
    if (!isAdmin || !rawBuffer || !selectedSheet || !fileName) return;
    setStatusMessage(null);
    setErrorMessage(null);
    if (publish && mappings.length === 0) {
      setErrorMessage(
        'Tambahkan minimal 1 pemetaan sel terlebih dahulu sebelum menetapkan file Excel untuk guru pengampu.',
      );
      return;
    }
    const effectiveSchoolName =
      schoolNameInput.trim() || 'Format Standar Sekolah';
    setSchoolNameInput(effectiveSchoolName);
    setPublishingTemplate(true);
    try {
      const filePayload = buildActiveFileSavePayload();
      if (!filePayload) return;

      const savedId = await saveSchoolExcelFormat({
        id: selectedFormatId || undefined,
        schoolName: effectiveSchoolName,
        fileName,
        ...filePayload,
        sheetName: selectedSheet,
        mode: builderKind === 'single_subject' ? 'single_cells' : 'table',
        startRow,
        matchByColumn,
        mappings,
        presetId: activePresetId || '',
        presetName: activePresetName || '',
        publishedForTeachers: publish,
      });
      setSelectedFormatId(savedId);
      setPublishedForTeachers(publish);
      const refreshed = await listSchoolExcelFormats(true);
      setSchoolFormats(refreshed);

      setStatusMessage(
        publish
          ? `Format "${effectiveSchoolName}" dan preset pemetaannya berhasil ditetapkan. Seluruh guru pengampu di semua kelas & mapel kini dapat memilihnya dan mengekspor file Excel.`
          : `Akses guru pengampu untuk format "${effectiveSchoolName}" dinonaktifkan sementara.`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal memperbarui status penetapan format sekolah.',
      );
    } finally {
      setPublishingTemplate(false);
    }
  };

  const activeTemplateFileObj = useMemo(
    () =>
      activeTemplateFileId
        ? templateFiles.find((f) => f.id === activeTemplateFileId) || null
        : null,
    [templateFiles, activeTemplateFileId],
  );

  const templateFilesById = useMemo(() => {
    const map = new Map<string, ExcelTemplateFile>();
    for (const tf of templateFiles) {
      map.set(tf.id, tf);
    }
    return map;
  }, [templateFiles]);

  const linkedPresetsForActiveFile = useMemo(
    () =>
      activeTemplateFileId
        ? globalPresets.filter((p) => p.templateFileId === activeTemplateFileId)
        : [],
    [globalPresets, activeTemplateFileId],
  );

  const activeGlobalPresetObj = useMemo(
    () => (activePresetId ? globalPresets.find((p) => p.id === activePresetId) || null : null),
    [globalPresets, activePresetId],
  );

  const combinedAllPresets = useMemo(() => {
    const taggedLegacy = presets.map((p) => ({
      ...p,
      scope: 'subject' as const,
    }));
    return [...globalPresets, ...taggedLegacy];
  }, [globalPresets, presets]);

  const handleSavePreset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !presetName.trim() || !selectedSheet || mappings.length === 0) return;
    setSavingPreset(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const linkFileId =
        savePresetLinkedToFile && activeTemplateFileId ? activeTemplateFileId : '';
      const linkFileName = linkFileId
        ? activeTemplateFileObj?.fileName || fileName || activeTemplateFileObj?.name || ''
        : '';
      const saved = await saveGlobalExcelMappingPreset({
        name: presetName.trim(),
        sheetName: selectedSheet,
        mode: builderKind === 'single_subject' ? 'single_cells' : 'table',
        startRow,
        matchByColumn,
        mappings,
        templateFileId: linkFileId,
        templateFileName: linkFileName,
        isDefaultForFile: Boolean(linkFileId && savePresetAsDefault),
      });
      setPresetName('');
      setActivePresetId(saved.id);
      setActivePresetName(saved.name);
      const updated = await listGlobalExcelMappingPresets(true);
      setGlobalPresets(updated);
      setStatusMessage(
        linkFileId
          ? `Preset "${saved.name}" tersimpan dan ditautkan ke file patokan "${activeTemplateFileObj?.name || fileName}"${saved.isDefaultForFile ? ' sebagai preset utama' : ''}.`
          : `Preset umum "${saved.name}" berhasil tersimpan ke cloud.`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal menyimpan preset pengaturan target sel.',
      );
    } finally {
      setSavingPreset(false);
    }
  };

  const handleUpdateActivePreset = async () => {
    if (!isAdmin || !activeGlobalPresetObj || !selectedSheet || mappings.length === 0) return;
    setSavingPreset(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const nextName = presetName.trim() || activeGlobalPresetObj.name;
      const linkFileId =
        savePresetLinkedToFile && activeTemplateFileId
          ? activeTemplateFileId
          : activeGlobalPresetObj.templateFileId || '';
      const linkFileObj = linkFileId ? templateFilesById.get(linkFileId) : null;
      const linkFileName = linkFileId
        ? linkFileObj?.fileName ||
          activeGlobalPresetObj.templateFileName ||
          fileName ||
          ''
        : '';
      const updatedItem = await saveGlobalExcelMappingPreset({
        id: activeGlobalPresetObj.id,
        name: nextName,
        sheetName: selectedSheet,
        mode: builderKind === 'single_subject' ? 'single_cells' : 'table',
        startRow,
        matchByColumn,
        mappings,
        templateFileId: linkFileId,
        templateFileName: linkFileName,
        isDefaultForFile: Boolean(
          linkFileId &&
            (savePresetLinkedToFile && activeTemplateFileId
              ? savePresetAsDefault
              : activeGlobalPresetObj.isDefaultForFile),
        ),
      });
      setPresetName('');
      setActivePresetId(updatedItem.id);
      setActivePresetName(updatedItem.name);
      const refreshed = await listGlobalExcelMappingPresets(true);
      setGlobalPresets(refreshed);
      setStatusMessage(
        `Preset "${updatedItem.name}" (${mappings.length} sel) berhasil diperbarui.`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal memperbarui preset target sel aktif.',
      );
    } finally {
      setSavingPreset(false);
    }
  };

  const handleApplyPreset = async (
    preset: ExcelMappingPreset,
    options?: { openLinkedFile?: boolean },
  ) => {
    if (!isAdmin) return;
    setStatusMessage(null);
    setErrorMessage(null);

    if (options?.openLinkedFile && preset.templateFileId) {
      const linkedFile = templateFilesById.get(preset.templateFileId);
      if (linkedFile && linkedFile.id !== activeTemplateFileId) {
        await handleSelectTemplateFileFromLibrary(linkedFile, undefined, preset);
        return;
      }
    }

    setStartRow(preset.startRow);
    setMatchByColumn(preset.matchByColumn || '');
    const loaded = preset.mappings || [];
    setMappings(loaded);
    setActivePresetId(preset.scope === 'global' ? preset.id : '');
    setActivePresetName(preset.name);
    const firstKind = loaded[0]?.mappingKind;
    if (firstKind) {
      setBuilderKind(firstKind);
    } else {
      setBuilderKind(preset.mode === 'single_cells' ? 'single_subject' : 'col_series');
    }
    if (sheetNames.includes(preset.sheetName) && rawBuffer) {
      setSelectedSheet(preset.sheetName);
      await inspectSheet(rawBuffer, preset.sheetName);
    }
    setStatusMessage(
      `Preset "${preset.name}" (${loaded.length} target sel) diterapkan ke file Excel aktif.`,
    );
  };

  const handleLinkPresetToActiveFile = async (
    preset: ExcelMappingPreset,
    linkToCurrent: boolean,
  ) => {
    if (!isAdmin || preset.scope !== 'global') return;
    if (linkToCurrent && !activeTemplateFileObj) return;
    setUpdatingPresetId(preset.id);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const targetFile = linkToCurrent ? activeTemplateFileObj : null;
      const shouldDefault = Boolean(
        linkToCurrent &&
          targetFile &&
          !globalPresets.some(
            (p) => p.id !== preset.id && p.templateFileId === targetFile.id && p.isDefaultForFile,
          ),
      );
      await linkGlobalExcelPresetToTemplateFile(preset, targetFile, shouldDefault);
      const refreshed = await listGlobalExcelMappingPresets(true);
      setGlobalPresets(refreshed);
      setStatusMessage(
        linkToCurrent && targetFile
          ? `Preset "${preset.name}" berhasil ditautkan ke file patokan "${targetFile.name}".`
          : `Tautan file patokan pada preset "${preset.name}" berhasil dilepas.`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal memperbarui relasi preset dengan file patokan.',
      );
    } finally {
      setUpdatingPresetId(null);
    }
  };

  const handleTogglePresetDefaultForFile = async (preset: ExcelMappingPreset) => {
    if (!isAdmin || preset.scope !== 'global' || !preset.templateFileId) return;
    const targetFile = templateFilesById.get(preset.templateFileId);
    if (!targetFile) return;
    setUpdatingPresetId(preset.id);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const nextDefault = !preset.isDefaultForFile;
      await linkGlobalExcelPresetToTemplateFile(preset, targetFile, nextDefault);
      const refreshed = await listGlobalExcelMappingPresets(true);
      setGlobalPresets(refreshed);
      setStatusMessage(
        nextDefault
          ? `Preset "${preset.name}" ditetapkan sebagai preset utama untuk file "${targetFile.name}".`
          : `Status preset utama pada "${preset.name}" dinonaktifkan.`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal mengubah status preset utama.',
      );
    } finally {
      setUpdatingPresetId(null);
    }
  };

  const handleDeletePreset = (preset: ExcelMappingPreset) => {
    if (!isAdmin) return;
    const isGlobal = preset.scope === 'global';
    const targetClassId = schoolClass.id;
    const targetSubjectId = subject.id;
    requestDelete({
      key: isGlobal
        ? `global-preset:${preset.id}`
        : `preset:${targetClassId}:${targetSubjectId}:${preset.id}`,
      title: 'Menghapus Preset Pemetaan Excel',
      targetLabel: preset.name,
      description: preset.templateFileId
        ? `Sheet ${preset.sheetName} · ${preset.mappings?.length || 0} pemetaan sel · tertaut pada file patokan.`
        : `Sheet ${preset.sheetName} · ${preset.mappings?.length || 0} pemetaan sel tersimpan.`,
      onConfirm: async () => {
        if (isGlobal) {
          await deleteGlobalExcelMappingPreset(preset.id);
          const updated = await listGlobalExcelMappingPresets(true);
          setGlobalPresets(updated);
          if (activePresetId === preset.id) {
            setActivePresetId('');
            setActivePresetName('');
          }
        } else {
          await deleteExcelPreset(targetClassId, targetSubjectId, preset.id);
          const updated = await listExcelPresets(targetClassId, targetSubjectId);
          setPresets(updated);
        }
      },
    });
  };

  const handleExportFilledExcel = async () => {
    if (!rawBuffer || !selectedSheet) return;
    if (mappings.length === 0) {
      setErrorMessage('Pemetaan sel belum tersedia pada format sekolah ini.');
      return;
    }
    setExporting(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const recalculated = evaluateWorkbookFormulas(
        workbookSnapshot,
        allSheetInjections,
      );
      const {
        buffer: outBuffer,
        writtenCells,
        touchedSheets,
      } = await patchXlsxBufferSurgically(
        rawBuffer,
        allSheetInjections,
        recalculated,
      );

      if (writtenCells === 0 && !sheetNames.includes(selectedSheet)) {
        throw new Error('Sheet tidak ditemukan di file Excel.');
      }

      const blob = new Blob([outBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;

      const sanitizeFilePart = (raw: string, fallback: string) =>
        (raw.trim() || fallback)
          .replace(/\//g, '-')
          .replace(/[\\:*?"<>|]/g, '-');

      const formattedName = [
        sanitizeFilePart(subject.name || '', 'Mapel'),
        sanitizeFilePart(schoolClass.name || '', 'Kelas'),
        sanitizeFilePart(subject.teacherName || '', 'Guru'),
        sanitizeFilePart(
          formatAcademicYearWithSemester(schoolClass.academicYear, schoolClass.semester),
          'TahunAjaran',
        ),
      ]
        .join('_')
        .replace(/\//g, '-');

      a.download = `${formattedName}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 2500);

      const nonTestLabel =
        NON_TEST_SOURCE_OPTIONS.find((opt) => opt.value === teacherNonTestSource)?.label ||
        'Standar';
      void addExcelExportHistoryEntry({
        formatId: selectedFormatId || '',
        formatName: schoolNameInput || fileName || 'Format Standar Sekolah',
        outputFileName: `${formattedName}.xlsx`,
        className: schoolClass.name || '',
        subjectName: subject.name || '',
        sheetNames: touchedSheets.length > 0 ? touchedSheets : [selectedSheet],
        writtenCells,
        studentCount: students.length,
        nonTestSourceLabel: nonTestLabel,
      })
        .then((savedEntry) => {
          setExportHistory((prev) =>
            [savedEntry, ...prev.filter((item) => item.id !== savedEntry.id)].slice(0, 50),
          );
        })
        .catch(() => {
          // Non-blocking: download already succeeded
        });

      setStatusMessage(
        writtenCells > 0
          ? `Berhasil mengisi ${writtenCells} sel pada sheet ${touchedSheets.map((s) => `"${s}"`).join(', ')}, memperbarui rumus Excel, dan mengunduh "${formattedName}.xlsx".`
          : `File "${formattedName}.xlsx" diunduh (belum ada data siswa/nilai yang terisi pada kolom pemetaan).`,
      );
    } catch (err) {
      console.error('Excel export failed:', err);
      setErrorMessage(
        err instanceof Error
          ? `Gagal memproses file Excel: ${err.message}`
          : 'Gagal memproses dan mengunduh file Excel.',
      );
    } finally {
      setExporting(false);
    }
  };

  const handleSelectPreviewCell = (cell: DetectedCell) => {
    setSelectedCell(cell);
    if (!isAdmin) return;
    if (builderKind === 'single_subject') {
      setSingleTargetCell(cell.address);
    } else if (builderKind === 'col_series') {
      setColLetterInput(cell.colLetter);
      setColStartRow(cell.rowNumber);
    } else if (builderKind === 'row_series') {
      setRowStartCol(cell.colLetter);
      setRowSeriesRow(cell.rowNumber);
    } else if (builderKind === 'combined_bab') {
      setCombinedStartCol(cell.colLetter);
      setCombinedHeaderRow(cell.rowNumber);
      setCombinedValueStartRow(cell.rowNumber + 1);
    }
  };

  const renderMappingDescription = (m: ExcelColumnMapping): string => {
    const sheetTag = m.sheetName ? `[${m.sheetName}] ` : '';
    const decNote =
      m.decimalPlaces !== undefined && m.decimalPlaces !== null
        ? ` · ${formatDecimalBadge(m.decimalPlaces)}`
        : '';
    const kind = m.mappingKind;
    if (kind === 'single_subject' || (!kind && m.targetCell)) {
      return `${sheetTag}Sel ${m.targetCell}${decNote}`;
    }
    if (kind === 'col_series') {
      const rStart = m.startRow ?? startRow;
      return `${sheetTag}Kolom ${m.excelColumn} · mulai baris ${rStart} ↓${
        m.matchByColumn ? ` (cocok nama: ${m.matchByColumn})` : ''
      }${decNote}`;
    }
    if (kind === 'row_series') {
      const rNum = m.startRow ?? 1;
      const stepNote = m.colStep && m.colStep > 1 ? ` · langkah ${m.colStep}` : '';
      return `${sheetTag}Baris ${rNum} · mulai kolom ${m.excelColumn} →${stepNote}${decNote}`;
    }
    if (kind === 'combined_bab') {
      const hRow = m.headerRow ?? 7;
      const vRow = m.valueStartRow ?? hRow + 1;
      const stepNote = m.colStep && m.colStep > 1 ? ` · langkah ${m.colStep}` : '';
      const headTag =
        m.dataKey === 'combined:tp_with_avgs'
          ? 'TP'
          : m.dataKey?.startsWith('combined:bab_') || !m.dataKey
            ? 'Bab'
            : 'Aktivitas';
      return `${sheetTag}${headTag} di ${m.excelColumn}${hRow}→ · nilai baris ${vRow}↓${stepNote}${decNote}`;
    }
    return `${sheetTag}Kolom ${m.excelColumn} (mulai baris ${m.startRow ?? startRow})${decNote}`;
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
        <div className="flex flex-col gap-3.5">
          <div className="min-w-0">
            <h2 className="text-xl font-bold font-display tracking-tight text-slate-900 dark:text-slate-100">
              Input Nilai ke File Excel Patokan (.xlsx)
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
              {isAdmin
                ? 'Unggah file Excel patokan (otomatis tersimpan), periksa tata letak sel, dan tentukan pemetaan sel tunggal, deret kolom, deret baris, atau gabungan.'
                : 'Gunakan file Excel patokan resmi yang telah diatur oleh Admin untuk mengisi nilai dan daftar hadir ke sel yang ditentukan.'}
            </p>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
            {isAdmin && (
              <button
                type="button"
                onClick={() => setLibraryModalOpen(true)}
                className="flex-1 sm:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-teal-300 dark:border-teal-800 bg-teal-50/90 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-950/70 text-teal-800 dark:text-teal-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <FolderOpen className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                <span>Pustaka File Patokan</span>
                {templateFiles.length > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-teal-700 dark:bg-teal-600 text-white text-[10px] font-bold font-mono">
                    {templateFiles.length}
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => setHistoryModalOpen(true)}
              className="flex-1 sm:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/70 hover:bg-teal-50 dark:hover:bg-teal-950/40 hover:border-teal-300 dark:hover:border-teal-800 text-slate-700 dark:text-slate-200 hover:text-teal-800 dark:hover:text-teal-300 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <History className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
              <span>Riwayat Ekspor</span>
              {exportHistory.length > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-teal-100 dark:bg-teal-900/70 text-teal-800 dark:text-teal-200 text-[10px] font-bold font-mono">
                  {exportHistory.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setFavoritesModalOpen(true)}
              className="flex-1 sm:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/70 hover:bg-amber-50 dark:hover:bg-amber-950/40 hover:border-amber-300 dark:hover:border-amber-800 text-slate-700 dark:text-slate-200 hover:text-amber-800 dark:hover:text-amber-300 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Star
                className={`w-3.5 h-3.5 shrink-0 ${
                  exportFavorites.length > 0
                    ? 'text-amber-500 fill-amber-400'
                    : 'text-amber-500'
                }`}
              />
              <span>Favorit</span>
              {exportFavorites.length > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-[10px] font-bold font-mono">
                  {exportFavorites.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setGuideModalOpen(true)}
              className="flex-1 sm:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/70 hover:bg-sky-50 dark:hover:bg-sky-950/40 hover:border-sky-300 dark:hover:border-sky-800 text-slate-700 dark:text-slate-200 hover:text-sky-800 dark:hover:text-sky-300 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <BookOpen className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
              <span>Panduan Ekspor</span>
            </button>
          </div>
        </div>
      </div>

      {/* School Format Selector & Patokan File Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        {isAdmin ? (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="md:col-span-5">
              <label className="block text-xs font-semibold mb-1.5 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                Format Sekolah Tersimpan (Berlaku Semua Kelas & Mapel)
              </label>
              <SeamlessSelect
                ariaLabel="Pilih Format Sekolah"
                variant="subtle"
                value={selectedFormatId}
                onChange={(val) => void handleSelectSchoolFormat(val)}
                placeholder={
                  schoolFormats.length === 0
                    ? 'Belum ada format sekolah tersimpan'
                    : 'Pilih format sekolah'
                }
                options={schoolFormats.map((f) => ({
                  value: f.id,
                  label: `${f.schoolName} (${f.publishedForTeachers ? 'Aktif Guru' : 'Draft'})`,
                }))}
              />
            </div>

            <div className="md:col-span-4">
              <label className="block text-xs font-semibold mb-1.5">
                Nama Sekolah / Format Patokan
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.schoolNameMax}
                value={schoolNameInput}
                onChange={(e) => setSchoolNameInput(e.target.value)}
                placeholder="Mis. SMAN 1 Nusantara"
                className="w-full min-h-[42px] px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div className="md:col-span-3 flex items-center gap-2">
              <button
                type="button"
                onClick={handleCreateNewSchoolFormat}
                className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Format Baru
              </button>
              {selectedFormatId && (
                <button
                  type="button"
                  onClick={handleDeleteCurrentSchoolFormat}
                  className="min-h-[42px] px-3 py-2 border border-rose-200 dark:border-rose-800 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-xl cursor-pointer shrink-0"
                  title="Hapus format sekolah ini"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        ) : null}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 flex items-center justify-center text-teal-700 dark:text-teal-400 shrink-0">
              <FileSpreadsheet className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  {loadingTemplate && !fileName
                    ? 'Memuat format Excel sekolah...'
                    : fileName
                      ? schoolNameInput || 'Format Sekolah'
                      : 'Belum ada file Excel patokan'}
                </p>
                {fileName && activeFileStorageProvider === 'cloudinary' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 text-[10px] font-semibold text-sky-700 dark:text-sky-300 shrink-0">
                    <Cloud className="w-3 h-3" />
                    <span>
                      Cloudinary
                      {activeFileSizeBytes > 0
                        ? ` · ${formatTemplateSizeShort(activeFileSizeBytes)}`
                        : ''}
                    </span>
                  </span>
                )}
                {fileName && activePresetName && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 shrink-0">
                    <Link2 className="w-3 h-3" />
                    <span className="truncate max-w-[160px]">Preset: {activePresetName}</span>
                  </span>
                )}
                {loadingTemplate && fileName && (
                  <InlineLoadingIndicator label="Memperbarui..." />
                )}
              </div>
              {editingActiveFileName && isAdmin ? (
                <form
                  onSubmit={(e) => void handleSaveRenameActiveFile(e)}
                  className="flex flex-wrap items-center gap-1.5 mt-1.5"
                >
                  <input
                    type="text"
                    value={activeFileNameDraft}
                    maxLength={FIELD_LIMITS.excelFileNameMax}
                    disabled={savingActiveFileName}
                    onChange={(e) => setActiveFileNameDraft(e.target.value)}
                    placeholder="Nama_File_Patokan.xlsx"
                    autoFocus
                    className="h-8 min-w-[200px] sm:w-72 px-2.5 rounded-lg border border-teal-400 dark:border-teal-600 bg-white dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={savingActiveFileName}
                    className="h-8 px-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {savingActiveFileName ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Check className="w-3 h-3" />
                    )}
                    <span>Simpan</span>
                  </button>
                  <button
                    type="button"
                    disabled={savingActiveFileName}
                    onClick={() => setEditingActiveFileName(false)}
                    className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold cursor-pointer"
                  >
                    Batal
                  </button>
                </form>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {sheetNames.length > 0 ? (
                    <>
                      <span className="font-mono text-slate-700 dark:text-slate-300 break-all">
                        {fileName}
                      </span>
                      {isAdmin && fileName && (
                        <button
                          type="button"
                          onClick={handleStartRenameActiveFile}
                          title="Edit nama file Excel (.xlsx)"
                          aria-label="Edit nama file Excel"
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:border-teal-400 dark:hover:border-teal-600 hover:text-teal-700 dark:hover:text-teal-300 text-[10px] font-semibold text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                        >
                          <Pencil className="w-2.5 h-2.5" />
                          <span>Edit Nama File</span>
                        </button>
                      )}
                      <span>
                        · Sheet aktif: {selectedSheet} ({sheetNames.length} sheet) · {mappings.length} aturan preset
                      </span>
                    </>
                  ) : (
                    <span>
                      {isAdmin
                        ? 'Unggah file .xlsx patokan ke Cloudinary (maks. 5 MB) atau pilih file yang sudah tersimpan di Pustaka File Patokan.'
                        : 'Menunggu Admin menetapkan format Excel sekolah.'}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="w-full sm:w-auto flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
            {selectedFormatId && (
              <button
                type="button"
                disabled={togglingFavoriteId === selectedFormatId}
                onClick={() =>
                  void handleToggleFavoriteFormat({
                    id: selectedFormatId,
                    schoolName: schoolNameInput || 'Format Standar Sekolah',
                    fileName: fileName || '',
                  })
                }
                className={`h-[40px] sm:h-[42px] inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isCurrentFormatFavorited
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-950/70'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-amber-50/70 dark:hover:bg-amber-950/30 hover:border-amber-300 dark:hover:border-amber-800'
                }`}
                title={
                  isCurrentFormatFavorited
                    ? 'Hapus format ini dari Favorit'
                    : 'Tandai format ini sebagai Favorit'
                }
              >
                <Star
                  className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${
                    isCurrentFormatFavorited ? 'text-amber-500 fill-amber-400' : 'text-amber-500'
                  }`}
                />
                <span className="sm:hidden">Favorit</span>
                <span className="hidden sm:inline">
                  {isCurrentFormatFavorited ? 'Difavoritkan' : 'Favorit'}
                </span>
              </button>
            )}

            {isAdmin ? (
              <>
                <button
                  type="button"
                  onClick={() => setLibraryModalOpen(true)}
                  disabled={savingTemplate}
                  className="h-[40px] sm:h-[42px] flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 rounded-xl border border-teal-300 dark:border-teal-800 bg-teal-50/80 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-950/70 text-teal-800 dark:text-teal-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
                >
                  <FolderOpen className="w-4 h-4 shrink-0" />
                  <span>Pilih dari Pustaka</span>
                  {templateFiles.length > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-teal-700 dark:bg-teal-600 text-white text-[10px] font-bold font-mono">
                      {templateFiles.length}
                    </span>
                  )}
                </button>

                <label
                  className={`h-[40px] sm:h-[42px] flex-1 sm:flex-none min-w-0 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 bg-slate-900 dark:bg-teal-700 hover:bg-slate-800 dark:hover:bg-teal-800 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap ${
                    savingTemplate ? 'opacity-70 pointer-events-none' : ''
                  }`}
                >
                  {savingTemplate ? (
                    <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4 shrink-0" />
                  )}
                  <span className="truncate">
                    {savingTemplate
                      ? 'Mengunggah ke Cloudinary...'
                      : fileName
                        ? 'Ganti File (.xlsx)'
                        : 'Unggah File (.xlsx)'}
                  </span>
                  <input
                    type="file"
                    accept=".xlsx"
                    disabled={savingTemplate}
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </>
            ) : (
              <div className="h-[40px] sm:h-[42px] flex-1 sm:flex-none min-w-0 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800 text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Format &amp; Preset Resmi Sekolah</span>
              </div>
            )}
          </div>
        </div>

        {/* Inline quick-pick strip when Admin is creating a new format and Cloudinary library has files */}
        {isAdmin && !rawBuffer && templateFiles.length > 0 && (
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <Cloud className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                <span>Pilih Cepat File Excel dari Pustaka Cloudinary</span>
              </p>
              <button
                type="button"
                onClick={() => setLibraryModalOpen(true)}
                className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
              >
                Kelola Semua ({templateFiles.length})
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {templateFiles.slice(0, 4).map((tf) => {
                const isPicking = selectingLibraryFileId === tf.id;
                const linkedList = globalPresets.filter((p) => p.templateFileId === tf.id);
                const defaultLinked =
                  linkedList.find((p) => p.isDefaultForFile) || linkedList[0] || null;
                return (
                  <div
                    key={tf.id}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 flex flex-col justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {tf.name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {tf.fileName}
                      </p>
                      <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-1">
                        {formatTemplateSizeShort(tf.fileSizeBytes)} · {tf.sheetNames.length} sheet
                      </p>
                      {defaultLinked && (
                        <p className="mt-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/70 dark:border-indigo-800/70 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 max-w-full">
                          <Link2 className="w-2.5 h-2.5 shrink-0" />
                          <span className="truncate">
                            {defaultLinked.name} ({defaultLinked.mappings.length} sel)
                          </span>
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(selectingLibraryFileId) || savingTemplate}
                      onClick={() => void handleSelectTemplateFileFromLibrary(tf)}
                      className="w-full min-h-[32px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {isPicking ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isPicking
                          ? 'Memuat...'
                          : defaultLinked
                            ? 'Pilih File + Preset'
                            : 'Pilih File Ini'}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {errorMessage && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-800 dark:text-rose-300">
          {errorMessage}
        </div>
      )}

      {statusMessage && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          {statusMessage}
        </div>
      )}

      {loadingTemplate && !rawBuffer && (
        showExcelWorkspaceSkeleton ? (
          <DetailSkeleton variant="excelWorkspace" canManageFormats={isAdmin} />
        ) : (
          <div className="min-h-[300px]" aria-hidden="true" />
        )
      )}

      {!loadingTemplate && (!rawBuffer || !publishedForTeachers) && !isAdmin && (
        <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/70 rounded-2xl p-10 text-center">
          <Lock className="w-10 h-10 text-amber-500 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Belum Ada Format Excel Sekolah yang Ditetapkan Admin
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
            Admin perlu mengunggah format Excel sekolah, mengatur pemetaan preset pasangannya, lalu menetapkannya agar guru pengampu dapat memilih dan mengekspor nilai.
          </p>
        </div>
      )}

      {rawBuffer && (isAdmin || publishedForTeachers) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Mapping Controls (Admin) or Export Controls (Guru Pengampu) */}
          <div className="lg:col-span-5 space-y-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold font-display">
                  {isAdmin ? 'Pengaturan Target Sheet & Sel (Admin)' : 'Ekspor Excel (Guru Pengampu)'}
                </h3>
              </div>

              {!isAdmin && schoolFormats.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold mb-1 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                    Pilih Format Sekolah
                  </label>
                  <SeamlessSelect
                    ariaLabel="Pilih Format Sekolah"
                    variant="subtle"
                    value={selectedFormatId}
                    onChange={(val) => void handleSelectSchoolFormat(val)}
                    placeholder="Pilih format sekolah"
                    options={schoolFormats.map((f) => ({
                      value: f.id,
                      label: f.schoolName,
                    }))}
                  />
                </div>
              )}

              {isAdmin ? (
                <>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Mode Penentuan Sel</label>
                    <AdaptiveTabGroup
                      layoutGroupId="excel-mapper-mode-tabs"
                      ariaLabel="Mode Penentuan Sel"
                      variant="surface"
                      size="sm"
                      fullWidth
                      value={builderKind}
                      onChange={(next) => setBuilderKind(next)}
                      items={[
                        { value: 'single_subject' as const, icon: Square, tone: 'teal' as const },
                        { value: 'col_series' as const, icon: ArrowDown, tone: 'sky' as const },
                        { value: 'row_series' as const, icon: ArrowRight, tone: 'amber' as const },
                        { value: 'combined_bab' as const, icon: Layers, tone: 'emerald' as const },
                      ].map((meta) => {
                        const found = MODE_LABELS.find((m) => m.value === meta.value);
                        return {
                          id: meta.value,
                          label: found ? found.label : meta.value,
                          icon: meta.icon,
                          tone: meta.tone,
                        };
                      })}
                    />
                  </div>

                  {/* Mode-Specific Builder Form */}
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                    {builderKind === 'single_subject' && (
                      <>
                        <div>
                          <label className="block text-xs font-medium text-slate-500 mb-1">
                            Sumber Data Sel Tunggal (Identitas, Statistik & Manual)
                          </label>
                          <SeamlessSelect
                            ariaLabel="Sumber Data Sel Tunggal"
                            size="compact"
                            variant="subtle"
                            value={singleDataKey}
                            onChange={setSingleDataKey}
                            options={EXCEL_SINGLE_SOURCE_OPTIONS.map((o) => ({
                              value: o.key,
                              label: o.label,
                              group: o.group,
                              sublabel: o.sublabel,
                            }))}
                          />
                        </div>

                        {singleDataKey === 'manual:text' && (
                          <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">
                              Teks atau Angka Manual Tetap
                            </label>
                            <input
                              type="text"
                              maxLength={120}
                              value={singleManualValue}
                              onChange={(e) => setSingleManualValue(e.target.value)}
                              placeholder="Mis. Kurikulum Merdeka atau 75"
                              className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                            />
                          </div>
                        )}

                        {isNumericExcelDataKey(singleDataKey, 'single_subject') && (
                          <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">
                              Format Desimal Angka
                            </label>
                            <SeamlessSelect
                              ariaLabel="Format Desimal Angka Sel Tunggal"
                              size="compact"
                              variant="subtle"
                              value={singleDecimalPlaces}
                              onChange={setSingleDecimalPlaces}
                              options={EXCEL_DECIMAL_OPTIONS}
                            />
                          </div>
                        )}

                        <div className="flex items-end gap-2">
                          <div className="flex-1">
                            <label className="block text-xs font-medium text-slate-500 mb-1">
                              Sel Target (mis. C4 atau klik grid)
                            </label>
                            <input
                              type="text"
                              maxLength={8}
                              value={singleTargetCell}
                              onChange={(e) => setSingleTargetCell(e.target.value.toUpperCase())}
                              className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono uppercase rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={handleAddMapping}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 dark:bg-teal-700 text-white text-xs font-semibold rounded-xl cursor-pointer shrink-0"
                          >
                            <Plus className="w-4 h-4" />
                            Petakan
                          </button>
                        </div>
                      </>
                    )}

                    {builderKind === 'col_series' && (
                      <>
                        <div>
                          <label className="block text-xs font-medium text-slate-500 mb-1">
                            Sumber Data Deret Kolom (Atas → Bawah)
                          </label>
                          <SeamlessSelect
                            ariaLabel="Sumber Data Deret Kolom"
                            size="compact"
                            variant="subtle"
                            value={colDataKey}
                            onChange={setColDataKey}
                            options={EXCEL_COL_SERIES_SOURCE_OPTIONS.map((o) => ({
                              value: o.key,
                              label: o.label,
                              group: o.group,
                              sublabel: o.sublabel,
                            }))}
                          />
                        </div>

                        {colDataKey === 'series:non_test' && (
                          <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">
                              Pilih Pengisi Nilai Sumatif Akhir Semester Non Tes
                            </label>
                            <SeamlessSelect
                              ariaLabel="Pilih Pengisi Nilai Sumatif Akhir Semester Non Tes"
                              size="compact"
                              variant="subtle"
                              value={nonTestSource}
                              onChange={(val) => setNonTestSource(val as TeacherNonTestSourceType)}
                              options={NON_TEST_SOURCE_OPTIONS}
                            />
                          </div>
                        )}

                        {isChapterIndexedDataKey(colDataKey) && (
                          <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">
                              Pilih Urutan Bab Target
                            </label>
                            <SeamlessSelect
                              ariaLabel="Pilih Urutan Bab Target"
                              size="compact"
                              variant="subtle"
                              value={String(colChapterIndex)}
                              onChange={(val) => setColChapterIndex(Math.max(0, Number(val) || 0))}
                              options={chapterIndexOptions}
                            />
                          </div>
                        )}

                        {colDataKey === 'manual:text' && (
                          <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">
                              Teks atau Angka Manual (diisi ke tiap baris siswa)
                            </label>
                            <input
                              type="text"
                              maxLength={120}
                              value={colManualValue}
                              onChange={(e) => setColManualValue(e.target.value)}
                              placeholder="Mis. Lulus atau 100"
                              className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                            />
                          </div>
                        )}

                        {colDataKey === 'formula:custom' && (
                          <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">
                              Ekspresi Rumus Matematika
                            </label>
                            <input
                              type="text"
                              maxLength={200}
                              value={colFormulaExpr}
                              onChange={(e) => setColFormulaExpr(e.target.value)}
                              placeholder="Mis. (DAILY * 0.5) + (MID * 0.25) + (SEM * 0.25)"
                              className="w-full min-h-[40px] px-3 py-1.5 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                            />
                            <p className="text-[10px] text-slate-400 mt-1 leading-relaxed">
                              Variabel: <span className="font-mono">DAILY, FORMATIF, SUMATIF, SUMATIF_LM, SUMATIF_AS, SUMATIF_AS_TES, SUMATIF_AS_NONTES, PRACTICE, OTHER, NONTES, ATT, MID, SEM, SEMESTER, FINAL, KKM, BAB1..N</span> · Fungsi: <span className="font-mono">AVG(), SUM(), MIN(), MAX(), ROUND(), IF()</span>
                            </p>
                          </div>
                        )}

                        {isNumericExcelDataKey(colDataKey, 'col_series') && (
                          <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">
                              Format Desimal Angka
                            </label>
                            <SeamlessSelect
                              ariaLabel="Format Desimal Angka Deret Kolom"
                              size="compact"
                              variant="subtle"
                              value={colDecimalPlaces}
                              onChange={setColDecimalPlaces}
                              options={EXCEL_DECIMAL_OPTIONS}
                            />
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">
                              Kolom Excel (mis. B)
                            </label>
                            <input
                              type="text"
                              maxLength={3}
                              value={colLetterInput}
                              onChange={(e) => setColLetterInput(e.target.value.toUpperCase())}
                              className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono uppercase rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">
                              Mulai dari Baris
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={1000}
                              value={colStartRow}
                              onChange={(e) => setColStartRow(Math.max(1, Number(e.target.value)))}
                              className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                            />
                          </div>
                        </div>

                        {!isSequentialOnlyColSeriesKey(colDataKey) ? (
                          <div className="flex items-end gap-2">
                            <div className="flex-1">
                              <label className="block text-xs font-medium text-slate-500 mb-1">
                                Kolom Cocokkan Nama (Opsional)
                              </label>
                              <input
                                type="text"
                                maxLength={3}
                                value={colMatchBy}
                                onChange={(e) => setColMatchBy(e.target.value.toUpperCase())}
                                placeholder="Kosongkan = urut dari baris"
                                className="w-full min-h-[40px] px-3 py-1.5 text-xs font-mono uppercase rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={handleAddMapping}
                              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 dark:bg-teal-700 text-white text-xs font-semibold rounded-xl cursor-pointer shrink-0"
                            >
                              <Plus className="w-4 h-4" />
                              Petakan
                            </button>
                          </div>
                        ) : (
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={handleAddMapping}
                              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 dark:bg-teal-700 text-white text-xs font-semibold rounded-xl cursor-pointer shrink-0"
                            >
                              <Plus className="w-4 h-4" />
                              Petakan
                            </button>
                          </div>
                        )}
                      </>
                    )}

                    {builderKind === 'row_series' && (
                      <>
                        <div>
                          <label className="block text-xs font-medium text-slate-500 mb-1">
                            Sumber Data Deret Baris (Kiri → Kanan)
                          </label>
                          <SeamlessSelect
                            ariaLabel="Sumber Data Deret Baris"
                            size="compact"
                            variant="subtle"
                            value={rowDataKey}
                            onChange={setRowDataKey}
                            options={EXCEL_ROW_SERIES_SOURCE_OPTIONS.map((o) => ({
                              value: o.key,
                              label: o.label,
                              group: o.group,
                              sublabel: o.sublabel,
                            }))}
                          />
                        </div>

                        {rowDataKey === 'series:non_test' && (
                          <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">
                              Pilih Pengisi Nilai Sumatif Akhir Semester Non Tes
                            </label>
                            <SeamlessSelect
                              ariaLabel="Pilih Pengisi Nilai Sumatif Akhir Semester Non Tes Mendatar"
                              size="compact"
                              variant="subtle"
                              value={rowNonTestSource}
                              onChange={(val) => setRowNonTestSource(val as TeacherNonTestSourceType)}
                              options={NON_TEST_SOURCE_OPTIONS}
                            />
                          </div>
                        )}

                        {isChapterIndexedDataKey(rowDataKey) && (
                          <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">
                              Pilih Urutan Bab Target
                            </label>
                            <SeamlessSelect
                              ariaLabel="Pilih Urutan Bab Target Mendatar"
                              size="compact"
                              variant="subtle"
                              value={String(rowChapterIndex)}
                              onChange={(val) => setRowChapterIndex(Math.max(0, Number(val) || 0))}
                              options={chapterIndexOptions}
                            />
                          </div>
                        )}

                        {rowDataKey === 'formula:custom' && (
                          <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">
                              Ekspresi Rumus Matematika per Siswa
                            </label>
                            <input
                              type="text"
                              maxLength={200}
                              value={rowFormulaExpr}
                              onChange={(e) => setRowFormulaExpr(e.target.value)}
                              placeholder="Mis. AVG(DAILY, MID, SEM)"
                              className="w-full min-h-[40px] px-3 py-1.5 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                            />
                            <p className="text-[10px] text-slate-400 mt-1 leading-relaxed">
                              Variabel: <span className="font-mono">DAILY, FORMATIF, SUMATIF, SUMATIF_LM, SUMATIF_AS, SUMATIF_AS_TES, SUMATIF_AS_NONTES, PRACTICE, OTHER, NONTES, ATT, MID, SEM, SEMESTER, FINAL, KKM, BAB1..N</span>
                            </p>
                          </div>
                        )}

                        {isNumericExcelDataKey(rowDataKey, 'row_series') && (
                          <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">
                              Format Desimal Angka
                            </label>
                            <SeamlessSelect
                              ariaLabel="Format Desimal Angka Deret Baris"
                              size="compact"
                              variant="subtle"
                              value={rowDecimalPlaces}
                              onChange={setRowDecimalPlaces}
                              options={EXCEL_DECIMAL_OPTIONS}
                            />
                          </div>
                        )}

                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">
                              Kolom Mulai
                            </label>
                            <input
                              type="text"
                              maxLength={3}
                              value={rowStartCol}
                              onChange={(e) => setRowStartCol(e.target.value.toUpperCase())}
                              className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono uppercase rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">
                              Baris Target
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={1000}
                              value={rowSeriesRow}
                              onChange={(e) => setRowSeriesRow(Math.max(1, Number(e.target.value)))}
                              className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">
                              Jarak Kolom
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={20}
                              value={rowColStep}
                              onChange={(e) => setRowColStep(Math.max(1, Number(e.target.value)))}
                              className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                            />
                          </div>
                        </div>

                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={handleAddMapping}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 dark:bg-teal-700 text-white text-xs font-semibold rounded-xl cursor-pointer shrink-0"
                          >
                            <Plus className="w-4 h-4" />
                            Petakan Deret Baris
                          </button>
                        </div>
                      </>
                    )}

                    {builderKind === 'combined_bab' && (() => {
                      const activeCombinedOpt =
                        EXCEL_COMBINED_SOURCE_OPTIONS.find((o) => o.key === combinedDataKey) ||
                        EXCEL_COMBINED_SOURCE_OPTIONS[0];
                      const isBabMode = combinedDataKey.startsWith('combined:bab_');
                      const isTpMode = combinedDataKey === 'combined:tp_with_avgs';
                      const itemNoun = isBabMode ? 'Bab' : isTpMode ? 'TP' : 'Aktivitas';
                      return (
                        <>
                          <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">
                              Sumber Data Gabungan (Header Mendatar + Nilai Siswa ke Bawah)
                            </label>
                            <SeamlessSelect
                              ariaLabel="Sumber Data Gabungan"
                              size="compact"
                              variant="subtle"
                              value={combinedDataKey}
                              onChange={setCombinedDataKey}
                              options={EXCEL_COMBINED_SOURCE_OPTIONS.map((o) => ({
                                value: o.key,
                                label: o.label,
                                sublabel: o.sublabel,
                                group: o.group,
                              }))}
                            />
                          </div>

                          <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300 bg-teal-50/70 dark:bg-teal-950/40 border border-teal-200/70 dark:border-teal-800/70 rounded-xl px-3 py-2">
                            {activeCombinedOpt.sublabel}
                          </p>

                          <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">
                              Format Desimal Angka Nilai
                            </label>
                            <SeamlessSelect
                              ariaLabel="Format Desimal Angka Gabungan"
                              size="compact"
                              variant="subtle"
                              value={combinedDecimalPlaces}
                              onChange={setCombinedDecimalPlaces}
                              options={EXCEL_DECIMAL_OPTIONS}
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-xs font-medium text-slate-500 mb-1">
                                Kolom Mulai {itemNoun}
                              </label>
                              <input
                                type="text"
                                maxLength={3}
                                value={combinedStartCol}
                                onChange={(e) => setCombinedStartCol(e.target.value.toUpperCase())}
                                className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono uppercase rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-slate-500 mb-1">
                                Baris Judul {itemNoun}
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={1000}
                                value={combinedHeaderRow}
                                onChange={(e) => {
                                  const nextHeader = Math.max(1, Number(e.target.value));
                                  setCombinedHeaderRow(nextHeader);
                                  setCombinedValueStartRow((prev) =>
                                    prev <= nextHeader ? nextHeader + 1 : prev,
                                  );
                                }}
                                className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-xs font-medium text-slate-500 mb-1">
                                Baris Mulai Nilai Siswa
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={1000}
                                value={combinedValueStartRow}
                                onChange={(e) =>
                                  setCombinedValueStartRow(Math.max(1, Number(e.target.value)))
                                }
                                className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-slate-500 mb-1">
                                Jarak Kolom per {itemNoun}
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={20}
                                value={combinedColStep}
                                onChange={(e) =>
                                  setCombinedColStep(Math.max(1, Number(e.target.value)))
                                }
                                className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                              />
                            </div>
                          </div>

                          <div className="flex items-end gap-2">
                            <div className="flex-1">
                              <label className="block text-xs font-medium text-slate-500 mb-1">
                                Kolom Cocokkan Nama (Opsional)
                              </label>
                              <input
                                type="text"
                                maxLength={3}
                                value={combinedMatchBy}
                                onChange={(e) => setCombinedMatchBy(e.target.value.toUpperCase())}
                                placeholder="Kosongkan = urut dari baris"
                                className="w-full min-h-[40px] px-3 py-1.5 text-xs font-mono uppercase rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={handleAddMapping}
                              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 dark:bg-teal-700 text-white text-xs font-semibold rounded-xl cursor-pointer shrink-0"
                            >
                              <Plus className="w-4 h-4" />
                              Petakan Gabungan
                            </button>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </>
              ) : null}

              {/* Synchronized Non-Tes Source Selector (shown for Guru and for Admin when a class/subject is selected) */}
              {(!isAdmin || Boolean(schoolClass.id && subject.id)) && (
                <div className={`space-y-2 ${isAdmin ? 'pt-2 border-t border-slate-100 dark:border-slate-800' : ''}`}>
                  <label className="block text-xs font-semibold">
                    Sumber Data Nilai Sumatif Akhir Semester Non Tes
                  </label>
                  <div className="grid grid-cols-1 gap-2">
                    {teacherNonTestOptions.map((opt) => {
                      const active = effectiveTeacherNonTestSource === opt.value && !opt.disabled;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={opt.disabled}
                          onClick={() => handleSelectTeacherNonTestSource(opt.value)}
                          className={`text-left p-3 rounded-xl border transition-colors ${
                            opt.disabled
                              ? 'border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/40 opacity-55 cursor-not-allowed'
                              : active
                                ? 'border-teal-600 bg-teal-50/80 dark:bg-teal-950/40 dark:border-teal-500 cursor-pointer'
                                : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950 hover:border-slate-300 dark:hover:border-slate-700 cursor-pointer'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-xs font-bold ${
                                opt.disabled
                                  ? 'text-slate-400 dark:text-slate-500'
                                  : active
                                    ? 'text-teal-800 dark:text-teal-300'
                                    : 'text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              {opt.label}
                            </span>
                            <span
                              className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                                active
                                  ? 'border-teal-600 bg-teal-600 text-white'
                                  : 'border-slate-300 dark:border-slate-600'
                              }`}
                            >
                              {active && <Check className="w-2.5 h-2.5" />}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                            {opt.sublabel}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {effectiveTeacherNonTestSource === 'manual_activities' &&
                    manualEligibleActs.length > 0 && (
                      <ManualNonTestActivityPicker
                        compact
                        eligibleActivities={manualEligibleActs}
                        chapters={chapters}
                        selectedIds={effectiveManualNonTestIds}
                        onChange={handleSelectTeacherManualNonTestIds}
                      />
                    )}
                </div>
              )}

              {/* Active Mappings List (Admin only) */}
              {isAdmin && (
                <div className="space-y-2 pt-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500">
                      Daftar Pemetaan Aktif ({mappings.length})
                    </span>
                    {mappings.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          requestDelete({
                            key: `mapping-clear:${schoolClass.id}:${subject.id}`,
                            title: 'Menghapus Semua Pemetaan Sel',
                            targetLabel: `${mappings.length} pemetaan aktif (${selectedSheet || 'Sheet aktif'})`,
                            description: 'Seluruh daftar pemetaan sel Excel pada tampilan ini akan dibersihkan.',
                            onConfirm: async () => {
                              setMappings([]);
                            },
                          })
                        }
                        className="text-xs text-rose-600 hover:underline cursor-pointer"
                      >
                        Bersihkan
                      </button>
                    )}
                  </div>

                  {mappings.length === 0 ? (
                    <p className="text-xs text-slate-400 py-3 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                      Klik sel di pratinjau sebelah kanan atau tambahkan pemetaan di atas.
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                      {mappings.map((m) => {
                        const supportsDecimal = isNumericExcelDataKey(m.dataKey, m.mappingKind);
                        return (
                          <div
                            key={m.id}
                            className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                                {m.label}
                              </p>
                              <p className="font-mono text-[11px] text-teal-700 dark:text-teal-400 truncate">
                                {renderMappingDescription(m)}
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {supportsDecimal && (
                                <button
                                  type="button"
                                  onClick={() => handleCycleMappingDecimals(m.id)}
                                  className="px-2 py-1 text-[10px] font-mono font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-teal-500 hover:text-teal-700 dark:hover:text-teal-400 transition-colors cursor-pointer whitespace-nowrap"
                                  title="Klik untuk ubah jumlah desimal angka (Auto → 0 → 1 → 2 → 3)"
                                >
                                  {m.decimalPlaces === undefined || m.decimalPlaces === null
                                    ? 'Auto'
                                    : `${m.decimalPlaces} des`}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  requestDelete({
                                    key: `mapping:${m.id}`,
                                    title: 'Menghapus Pemetaan Sel Excel',
                                    targetLabel: m.label,
                                    description: renderMappingDescription(m),
                                    onConfirm: async () => {
                                      setMappings((prev) => prev.filter((item) => item.id !== m.id));
                                    },
                                  })
                                }
                                className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer shrink-0"
                                title={`Hapus pemetaan ${m.label}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Admin Save Patokan, Establish for Guru + Presets & Export CTA */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                {isAdmin && (
                  <>
                    <div
                      className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                        publishedForTeachers
                          ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                          : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {publishedForTeachers ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Lock className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                        )}
                        <span className="font-semibold truncate">
                          {publishedForTeachers
                            ? 'Sudah Ditetapkan untuk Guru Pengampu'
                            : 'Draft · Belum Ditetapkan untuk Guru'}
                        </span>
                      </div>
                      {publishedForTeachers && (
                        <button
                          type="button"
                          disabled={publishingTemplate}
                          onClick={() => void handlePublishForTeachers(false)}
                          className="text-[11px] font-semibold underline hover:no-underline shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          Tarik Akses
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={publishingTemplate || !rawBuffer || !selectedSheet || mappings.length === 0}
                      onClick={() => void handlePublishForTeachers(true)}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                      {publishingTemplate
                        ? 'Menetapkan untuk Guru...'
                        : publishedForTeachers
                          ? 'Perbarui & Tetapkan File untuk Guru Pengampu'
                          : 'Tetapkan File & Pemetaan untuk Guru Pengampu'}
                    </button>

                    <button
                      type="button"
                      disabled={savingTemplate || !rawBuffer || !selectedSheet}
                      onClick={() => void handleSavePatokanTemplate()}
                      className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-slate-200 disabled:opacity-50 text-white dark:text-slate-900 text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                    >
                      <CloudUpload className="w-4 h-4" />
                      {savingTemplate
                        ? 'Menyimpan Patokan ke Cloud...'
                        : 'Simpan Patokan & Pengaturan Sel'}
                    </button>

                    {/* Relasi Preset Target Sel ↔ File Excel Patokan */}
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Link2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                          <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                            Relasi Preset Target Sel &amp; File Patokan
                          </span>
                        </div>
                        {activePresetName ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-200 text-[10px] font-bold max-w-[180px]">
                            <BookmarkCheck className="w-3 h-3 shrink-0" />
                            <span className="truncate">{activePresetName}</span>
                          </span>
                        ) : (
                          <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                            Belum terhubung preset
                          </span>
                        )}
                      </div>

                      {/* Save / Update Preset Form */}
                      <form onSubmit={handleSavePreset} className="space-y-2">
                        <div className="flex gap-2">
                          <input
                            type="text"
                            maxLength={FIELD_LIMITS.presetNameMax}
                            value={presetName}
                            onChange={(e) => setPresetName(e.target.value)}
                            placeholder={
                              activeGlobalPresetObj
                                ? `Nama preset baru (atau perbarui "${activeGlobalPresetObj.name}")...`
                                : 'Nama preset target sel...'
                            }
                            className="flex-1 min-w-0 min-h-[38px] px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                          <button
                            type="submit"
                            disabled={savingPreset || !presetName.trim() || mappings.length === 0}
                            className="min-h-[38px] px-3 py-1.5 border border-indigo-300 dark:border-indigo-700 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold rounded-xl cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                          >
                            <BookmarkCheck className="w-3.5 h-3.5" />
                            <span>Simpan Baru</span>
                          </button>
                        </div>

                        {activeGlobalPresetObj && (
                          <button
                            type="button"
                            disabled={savingPreset || mappings.length === 0}
                            onClick={() => void handleUpdateActivePreset()}
                            className="w-full min-h-[34px] px-3 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-950/70 text-indigo-800 dark:text-indigo-200 text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3 h-3 ${savingPreset ? 'animate-spin' : ''}`} />
                            <span className="truncate">
                              Perbarui Preset Aktif &ldquo;{activeGlobalPresetObj.name}&rdquo; ({mappings.length} sel)
                            </span>
                          </button>
                        )}

                        {activeTemplateFileId ? (
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={savePresetLinkedToFile}
                                onChange={(e) => {
                                  setSavePresetLinkedToFile(e.target.checked);
                                  if (!e.target.checked) setSavePresetAsDefault(false);
                                }}
                                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                              />
                              <span>
                                Tautkan ke file patokan ini (
                                <strong className="font-semibold">
                                  {activeTemplateFileObj?.name || fileName}
                                </strong>
                                )
                              </span>
                            </label>
                            {savePresetLinkedToFile && (
                              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={savePresetAsDefault}
                                  onChange={(e) => setSavePresetAsDefault(e.target.checked)}
                                  className="rounded border-slate-300 text-amber-500 focus:ring-amber-500"
                                />
                                <span>Jadikan preset utama file ini</span>
                              </label>
                            )}
                          </div>
                        ) : (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Pilih atau unggah file patokan Cloudinary agar preset dapat ditautkan otomatis dengan filenya.
                          </p>
                        )}
                      </form>

                      {/* Filter Tabs & List */}
                      {combinedAllPresets.length > 0 && (
                        <div className="space-y-2 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPresetFilterTab('linked')}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                                presetFilterTab === 'linked'
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              Terkait File Ini ({linkedPresetsForActiveFile.length})
                            </button>
                            <button
                              type="button"
                              onClick={() => setPresetFilterTab('all')}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                                presetFilterTab === 'all'
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              Semua Preset ({combinedAllPresets.length})
                            </button>
                          </div>

                          {(() => {
                            const visiblePresets =
                              presetFilterTab === 'linked'
                                ? linkedPresetsForActiveFile
                                : combinedAllPresets;

                            if (visiblePresets.length === 0) {
                              return (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 py-2 text-center bg-white/70 dark:bg-slate-900/50 rounded-lg border border-dashed border-slate-200 dark:border-slate-800">
                                  Belum ada preset yang tertaut ke file patokan ini. Simpan preset di atas atau tautkan dari tab <strong>Semua Preset</strong>.
                                </p>
                              );
                            }

                            return (
                              <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                                {visiblePresets.map((p) => {
                                  const isLinkedToCurrent = Boolean(
                                    activeTemplateFileId && p.templateFileId === activeTemplateFileId,
                                  );
                                  const linkedFileObj = p.templateFileId
                                    ? templateFilesById.get(p.templateFileId) || null
                                    : null;
                                  const isLinkedToOtherCloudFile = Boolean(
                                    linkedFileObj && linkedFileObj.id !== activeTemplateFileId,
                                  );
                                  const isCurrentPreset = Boolean(
                                    activePresetId && activePresetId === p.id,
                                  );
                                  const isBusy = updatingPresetId === p.id;

                                  return (
                                    <div
                                      key={`${p.scope || 'subject'}:${p.id}`}
                                      className={`p-2.5 rounded-xl border text-xs space-y-1.5 transition-colors ${
                                        isCurrentPreset
                                          ? 'border-indigo-400 dark:border-indigo-600 bg-indigo-50/60 dark:bg-indigo-950/30'
                                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                                      }`}
                                    >
                                      <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0 flex-1">
                                          <div className="flex flex-wrap items-center gap-1">
                                            <span className="font-bold text-slate-900 dark:text-slate-100 truncate">
                                              {p.name}
                                            </span>
                                            {p.isDefaultForFile && (
                                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-[9px] font-bold">
                                                <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-500" />
                                                Utama
                                              </span>
                                            )}
                                            {isCurrentPreset && (
                                              <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[9px] font-bold">
                                                Aktif
                                              </span>
                                            )}
                                            {p.scope === 'subject' && (
                                              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 text-[9px] font-semibold">
                                                Mapel
                                              </span>
                                            )}
                                          </div>
                                          <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                                            Sheet {p.sheetName} · {p.mappings?.length || 0} sel
                                            {isLinkedToCurrent
                                              ? ' · Terhubung ke file ini'
                                              : linkedFileObj
                                                ? ` · File: ${linkedFileObj.name}`
                                                : p.templateFileName
                                                  ? ` · File: ${p.templateFileName}`
                                                  : ' · Preset umum'}
                                          </p>
                                        </div>

                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => handleDeletePreset(p)}
                                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                                          title={`Hapus preset ${p.name}`}
                                          aria-label={`Hapus preset ${p.name}`}
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>

                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {isLinkedToOtherCloudFile ? (
                                          <>
                                            <button
                                              type="button"
                                              disabled={Boolean(selectingLibraryFileId) || savingTemplate}
                                              onClick={() =>
                                                void handleApplyPreset(p, { openLinkedFile: true })
                                              }
                                              className="px-2 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                              title={`Buka file "${linkedFileObj?.name}" sekaligus terapkan preset "${p.name}"`}
                                            >
                                              <FolderOpen className="w-3 h-3" />
                                              <span>Buka File + Preset</span>
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => void handleApplyPreset(p)}
                                              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[10px] font-semibold cursor-pointer"
                                              title="Terapkan pemetaan sel saja pada file yang sedang terbuka"
                                            >
                                              Sel Saja
                                            </button>
                                          </>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() => void handleApplyPreset(p)}
                                            className="px-2 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                          >
                                            <Check className="w-3 h-3" />
                                            <span>Terapkan</span>
                                          </button>
                                        )}

                                        {p.scope === 'global' && activeTemplateFileObj && (
                                          isLinkedToCurrent ? (
                                            <>
                                              <button
                                                type="button"
                                                disabled={isBusy}
                                                onClick={() => void handleTogglePresetDefaultForFile(p)}
                                                className={`px-2 py-1 rounded-lg border text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                                                  p.isDefaultForFile
                                                    ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                                                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                                                }`}
                                                title={
                                                  p.isDefaultForFile
                                                    ? 'Batalkan sebagai preset utama file ini'
                                                    : 'Jadikan preset utama yang otomatis ikut terpilih saat file ini dipilih'
                                                }
                                              >
                                                <Star className={`w-3 h-3 ${p.isDefaultForFile ? 'fill-amber-400 text-amber-500' : ''}`} />
                                                <span>{p.isDefaultForFile ? 'Utama' : 'Jadikan Utama'}</span>
                                              </button>
                                              <button
                                                type="button"
                                                disabled={isBusy}
                                                onClick={() => void handleLinkPresetToActiveFile(p, false)}
                                                className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 hover:border-rose-200 dark:hover:border-rose-800 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                                title="Lepas tautan preset dari file patokan ini"
                                              >
                                                <Unlink className="w-3 h-3" />
                                                <span>Lepas</span>
                                              </button>
                                            </>
                                          ) : (
                                            <button
                                              type="button"
                                              disabled={isBusy}
                                              onClick={() => void handleLinkPresetToActiveFile(p, true)}
                                              className="px-2 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                              title={`Tautkan preset ini ke file patokan "${activeTemplateFileObj.name}"`}
                                            >
                                              <Link2 className="w-3 h-3" />
                                              <span>Tautkan ke File Ini</span>
                                            </button>
                                          )
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            );
                          })()}
                        </div>
                      )}
                    </div>
                  </>
                )}

                <button
                  type="button"
                  disabled={exporting || !rawBuffer || mappings.length === 0}
                  onClick={() => void handleExportFilledExcel()}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  {exporting
                    ? 'Memproses File Excel...'
                    : isAdmin
                      ? `Isi ${totalInjectedCount} Sel & Unduh .xlsx`
                      : 'Unduh File Hasil Submit (.xlsx)'}
                </button>
              </div>
            </div>
          </div>

          {/* Right: Precision Visual Excel / Google Sheets Grid with Real Merged Cells */}
          <div
            ref={previewBoxRef}
            data-academic-table-card="true"
            data-flex-dock-card="true"
            className="lg:col-span-7 lg:sticky lg:top-[calc(5rem+env(safe-area-inset-top,0px))] flex flex-col max-h-[max(20rem,calc(100dvh-10.75rem-env(safe-area-inset-top,0px)))] lg:max-h-[max(24rem,calc(100dvh-7.75rem-env(safe-area-inset-top,0px)))] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
          >
            <div className="shrink-0 p-3.5 sm:p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Grid className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                <span className="text-sm font-bold font-display truncate">
                  Pratinjau Presisi Sheet "{selectedSheet}"
                </span>
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px] font-mono">
                {([0.85, 1, 1.2] as const).map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => setGridZoom(z)}
                    className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer transition-colors ${
                      gridZoom === z
                        ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-xs'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                    title={`Zoom ${Math.round(z * 100)}%`}
                  >
                    {Math.round(z * 100)}%
                  </button>
                ))}
              </div>
            </div>

            {/* Always-mounted Excel / Google Sheets Name Box & Formula Bar (prevents vertical layout jump on first cell click) */}
            <div className="shrink-0 min-h-[46px] px-3 sm:px-4 py-2 bg-slate-50/90 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className="inline-flex items-center justify-center min-w-[54px] px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono font-bold text-teal-800 dark:text-teal-300 shrink-0">
                  {selectedCell ? selectedCell.address : '—'}
                </span>
                <span className="font-mono text-[11px] font-bold text-slate-400 shrink-0">fx</span>
                <span className="text-slate-600 dark:text-slate-300 truncate">
                  {selectedCell
                    ? `${(() => {
                        if (previewInjections[selectedCell.address] !== undefined) {
                          return `[Akan Diisi] ${previewInjections[selectedCell.address]}`;
                        }
                        const cellFormula = previewSheetSnapshot?.formulas[selectedCell.address];
                        if (cellFormula) {
                          const liveVal = previewFormulaValues[selectedCell.address];
                          const formattedLive =
                            liveVal !== undefined
                              ? formatWithExcelNumFmt(
                                  liveVal,
                                  previewSheetSnapshot?.numFmts[selectedCell.address],
                                )
                              : selectedCell.displayValue || '(menghitung)';
                          return `=${cellFormula}  →  ${formattedLive}`;
                        }
                        return selectedCell.displayValue || '(sel kosong)';
                      })()}${
                        selectedCell.colSpan > 1 || selectedCell.rowSpan > 1
                          ? ` · Merge ${selectedCell.colSpan}×${selectedCell.rowSpan}`
                          : ''
                      }`
                    : isAdmin
                      ? 'Klik sel pada lembar kerja untuk menentukan target'
                      : 'Klik sel pada lembar kerja · Sel hijau menandakan nilai terisi'}
                </span>
              </div>

              {isAdmin && selectedCell && (
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {builderKind === 'single_subject' && (
                    <button
                      type="button"
                      onClick={() => setSingleTargetCell(selectedCell.address)}
                      className="px-2.5 py-1 bg-teal-700 text-white rounded-lg font-semibold cursor-pointer inline-flex items-center gap-1"
                    >
                      <Sparkles className="w-3 h-3" />
                      Gunakan Sel {selectedCell.address}
                    </button>
                  )}
                  {builderKind === 'col_series' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setColLetterInput(selectedCell.colLetter);
                          setColStartRow(selectedCell.rowNumber);
                        }}
                        className="px-2.5 py-1 bg-teal-700 text-white rounded-lg font-semibold cursor-pointer"
                      >
                        Mulai {selectedCell.address} ({selectedCell.colLetter} ↓)
                      </button>
                      {colDataKey !== 'student:name' &&
                        colDataKey !== 'series:tp' &&
                        colDataKey !== 'series:materi' && (
                          <button
                            type="button"
                            onClick={() => setColMatchBy(selectedCell.colLetter)}
                            className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg font-semibold cursor-pointer"
                          >
                            Kolom Nama ({selectedCell.colLetter})
                          </button>
                        )}
                    </>
                  )}
                  {builderKind === 'row_series' && (
                    <button
                      type="button"
                      onClick={() => {
                        setRowStartCol(selectedCell.colLetter);
                        setRowSeriesRow(selectedCell.rowNumber);
                      }}
                      className="px-2.5 py-1 bg-teal-700 text-white rounded-lg font-semibold cursor-pointer"
                    >
                      Mulai Baris {selectedCell.address} (→)
                    </button>
                  )}
                  {builderKind === 'combined_bab' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setCombinedStartCol(selectedCell.colLetter);
                          setCombinedHeaderRow(selectedCell.rowNumber);
                          setCombinedValueStartRow(selectedCell.rowNumber + 1);
                        }}
                        className="px-2.5 py-1 bg-teal-700 text-white rounded-lg font-semibold cursor-pointer"
                      >
                        Sel Awal Bab {selectedCell.address}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCombinedValueStartRow(selectedCell.rowNumber)}
                        className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-teal-300 dark:border-teal-700 rounded-lg font-semibold text-teal-800 dark:text-teal-300 cursor-pointer"
                      >
                        Baris Nilai ({selectedCell.rowNumber})
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* True spreadsheet canvas (border-separate + explicit table width for pixel-accurate colgroup & click hit-boxes) */}
            {(() => {
              const rowNumColWidth = Math.round(44 * gridZoom);
              const scaledWidths = colWidths.map((w) =>
                w === 0 ? 0 : Math.max(26, Math.round(w * gridZoom)),
              );
              const totalTableWidth =
                rowNumColWidth + scaledWidths.reduce((sum, w) => sum + w, 0);

              return (
                <div className="relative flex-1 min-h-0 flex flex-col">
                  <div
                    ref={gridScrollRef}
                    className="flex-1 min-h-0 overflow-auto academic-scroll bg-white text-slate-900"
                  >
                  <table
                    style={{
                      width: `${totalTableWidth}px`,
                      minWidth: `${totalTableWidth}px`,
                      tableLayout: 'fixed',
                    }}
                    className="border-separate border-spacing-0 select-none"
                  >
                    <colgroup>
                      <col style={{ width: `${rowNumColWidth}px` }} />
                      {scaledWidths.map((w, idx) => (
                        <col key={idx} style={{ width: `${w}px` }} />
                      ))}
                    </colgroup>
                    <thead className="sticky top-0 z-20 bg-[#f8fafc]">
                      <tr className="bg-[#f8fafc]">
                        <th
                          style={{
                            width: `${rowNumColWidth}px`,
                            minWidth: `${rowNumColWidth}px`,
                            maxWidth: `${rowNumColWidth}px`,
                          }}
                          className="sticky left-0 z-30 bg-[#f1f5f9] border-r border-b border-slate-200/90 px-1 py-1.5 text-[11px] font-mono text-slate-500 text-center sticky-col-shadow"
                        >
                          #
                        </th>
                        {scaledWidths.map((w, i) => {
                          if (w === 0) return null;
                          const colNum = i + 1;
                          const colLetter = colNumberToLetter(colNum);
                          const isColHeaderHighlighted =
                            selectedCell !== null &&
                            colNum >= selectedCell.colNumber &&
                            colNum < selectedCell.colNumber + selectedCell.colSpan;
                          return (
                            <th
                              key={colLetter}
                              className={`border-r border-b border-slate-200/90 px-1 py-1.5 text-center text-[11px] font-mono font-semibold transition-colors ${
                                isColHeaderHighlighted
                                  ? 'bg-[#e6f7f4] text-teal-800'
                                  : 'bg-[#f8fafc] text-slate-600'
                              }`}
                            >
                              {colLetter}
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {gridRows.map((row, rIdx) => {
                        const rowNum = rIdx + 1;
                        const rawH = rowHeights[rIdx];
                        if (rawH === 0) return null;
                        const rowH = Math.max(20, Math.round((rawH || 24) * gridZoom));
                        const isRowHeaderHighlighted =
                          selectedCell !== null &&
                          rowNum >= selectedCell.rowNumber &&
                          rowNum < selectedCell.rowNumber + selectedCell.rowSpan;

                        return (
                          <tr key={rowNum} style={{ height: `${rowH}px` }}>
                            <td
                              style={{
                                width: `${rowNumColWidth}px`,
                                minWidth: `${rowNumColWidth}px`,
                                maxWidth: `${rowNumColWidth}px`,
                              }}
                              className={`sticky left-0 z-10 border-r border-b border-slate-200/90 px-1 py-0.5 text-center text-[11px] font-mono font-semibold tabular-nums sticky-col-shadow transition-colors ${
                                isRowHeaderHighlighted
                                  ? 'bg-[#e6f7f4] text-teal-800'
                                  : 'bg-[#f8fafc] text-slate-500'
                              }`}
                            >
                              {rowNum}
                            </td>
                            {row.map((cell) => {
                              if (cell.isCoveredByMerge) return null;
                              if (scaledWidths[cell.colNumber - 1] === 0 && cell.colSpan === 1) {
                                return null;
                              }

                              const injected = previewInjections[cell.address];
                              const hasInjection = injected !== undefined;
                              const cellFormula = previewSheetSnapshot?.formulas[cell.address];
                              const cellNumFmt = previewSheetSnapshot?.numFmts[cell.address];
                              const liveFormulaVal =
                                !hasInjection && cellFormula
                                  ? previewFormulaValues[cell.address]
                                  : undefined;
                              const hasLiveFormula =
                                !hasInjection &&
                                Boolean(cellFormula) &&
                                liveFormulaVal !== undefined;
                              const formattedLiveFormula = hasLiveFormula
                                ? formatWithExcelNumFmt(liveFormulaVal, cellNumFmt)
                                : cell.displayValue;
                              const isFormulaChanged =
                                hasLiveFormula && formattedLiveFormula !== cell.displayValue;

                              const isSelected = selectedCell?.address === cell.address;

                              const bgResolved = hasInjection
                                ? '#d1fae5'
                                : isFormulaChanged
                                  ? '#ecfeff'
                                  : cell.style.backgroundColor || '#ffffff';

                              const baseFontPx = parseInt(cell.style.fontSize || '12', 10) || 12;
                              const scaledFontSize = `${Math.max(9, Math.round(baseFontPx * gridZoom))}px`;

                              const cellStyle: React.CSSProperties = {
                                textAlign: cell.style.textAlign,
                                verticalAlign: cell.style.verticalAlign,
                                whiteSpace: cell.style.whiteSpace,
                                fontWeight:
                                  hasInjection || isFormulaChanged ? 700 : cell.style.fontWeight,
                                fontStyle: cell.style.fontStyle,
                                fontSize: scaledFontSize,
                                color: hasInjection
                                  ? '#065f46'
                                  : isFormulaChanged
                                    ? '#0e7490'
                                    : cell.style.color || '#0f172a',
                                backgroundColor: bgResolved,
                                boxShadow: isSelected ? 'inset 0 0 0 2px #0f766e' : undefined,
                                borderTop: cell.style.borderTop,
                                borderLeft: cell.style.borderLeft,
                                borderRight: cell.style.borderRight || '1px solid #e2e8f0',
                                borderBottom: cell.style.borderBottom || '1px solid #e2e8f0',
                              };

                              const formattedInjected = hasInjection
                                ? formatExcelInjectedDisplay(
                                    injected,
                                    previewCellDecimals[cell.address],
                                  )
                                : '';
                              const renderedText = hasInjection
                                ? formattedInjected
                                : hasLiveFormula
                                  ? formattedLiveFormula
                                  : cell.displayValue;

                              const cellTooltip = hasInjection
                                ? `${cell.address}: [AKAN DIISI] ${formattedInjected}`
                                : cellFormula
                                  ? `${cell.address}: =${cellFormula} → ${formattedLiveFormula}`
                                  : `${cell.address}: ${cell.displayValue}`;

                              return (
                                <td
                                  key={cell.address}
                                  rowSpan={cell.rowSpan}
                                  colSpan={cell.colSpan}
                                  style={cellStyle}
                                  onClick={() => handleSelectPreviewCell(cell)}
                                  className={`px-1.5 py-0.5 overflow-hidden text-ellipsis cursor-pointer hover:outline hover:outline-1 hover:-outline-offset-1 hover:outline-teal-500/80 ${
                                    isSelected ? 'outline-2 -outline-offset-2 outline-teal-700' : ''
                                  }`}
                                  title={cellTooltip}
                                >
                                  {renderedText}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                      {maxPreviewInjectedRow > gridRows.length &&
                        Array.from(
                          { length: maxPreviewInjectedRow - gridRows.length },
                          (_, extraIdx) => {
                            const rowNum = gridRows.length + extraIdx + 1;
                            const rowH = Math.max(20, Math.round(24 * gridZoom));
                            const isRowHeaderHighlighted =
                              selectedCell !== null && rowNum === selectedCell.rowNumber;
                            return (
                              <tr key={`extra-${rowNum}`} style={{ height: `${rowH}px` }}>
                                <td
                                  style={{
                                    width: `${rowNumColWidth}px`,
                                    minWidth: `${rowNumColWidth}px`,
                                    maxWidth: `${rowNumColWidth}px`,
                                  }}
                                  className={`sticky left-0 z-10 border-r border-b border-slate-300 px-1 py-0.5 text-center text-[11px] font-mono font-semibold sticky-col-shadow ${
                                    isRowHeaderHighlighted
                                      ? 'bg-teal-100 text-teal-900'
                                      : 'bg-[#f8f9fa] text-slate-600'
                                  }`}
                                >
                                  {rowNum}
                                </td>
                                {scaledWidths.map((w, cIdx) => {
                                  if (w === 0) return null;
                                  const colNumber = cIdx + 1;
                                  const colLetter = colNumberToLetter(colNumber);
                                  const address = `${colLetter}${rowNum}`;
                                  const injected = previewInjections[address];
                                  const hasInjection = injected !== undefined;
                                  const isSelected = selectedCell?.address === address;
                                  const virtualCell: DetectedCell = {
                                    address,
                                    colLetter,
                                    colNumber,
                                    rowNumber: rowNum,
                                    displayValue: '',
                                    rowSpan: 1,
                                    colSpan: 1,
                                    isCoveredByMerge: false,
                                    style: {},
                                  };
                                  const formattedExtraInjected = hasInjection
                                    ? formatExcelInjectedDisplay(
                                        injected,
                                        previewCellDecimals[address],
                                      )
                                    : '';
                                  return (
                                    <td
                                      key={address}
                                      onClick={() => handleSelectPreviewCell(virtualCell)}
                                      style={{
                                        fontSize: `${Math.max(9, Math.round(12 * gridZoom))}px`,
                                        fontWeight: hasInjection ? 700 : 'normal',
                                        color: hasInjection ? '#065f46' : '#0f172a',
                                        backgroundColor: hasInjection
                                          ? '#d1fae5'
                                          : isSelected
                                            ? '#99f6e4'
                                            : '#ffffff',
                                        borderRight: '1px solid #e2e8f0',
                                        borderBottom: '1px solid #e2e8f0',
                                      }}
                                      className={`px-1.5 py-0.5 overflow-hidden text-ellipsis whitespace-nowrap cursor-pointer hover:outline hover:outline-1 hover:-outline-offset-1 hover:outline-teal-500/80 ${
                                        isSelected ? 'outline-2 -outline-offset-2 outline-teal-700' : ''
                                      }`}
                                      title={
                                        hasInjection
                                          ? `${address}: [AKAN DIISI] ${formattedExtraInjected}`
                                          : address
                                      }
                                    >
                                      {formattedExtraInjected}
                                    </td>
                                  );
                                })}
                              </tr>
                            );
                          },
                        )}
                    </tbody>
                  </table>
                  </div>
                  <FloatingTableScrollbars scrollRef={gridScrollRef} />
                </div>
              );
            })()}

            {/* Excel / Google Sheets-style Adaptive Sheet Tab Bar (Single Row, No Mobile Scroll) */}
            {sheetNames.length > 0 && (
              <div className="shrink-0 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-2.5 sm:px-3 py-2 flex items-center gap-2.5">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0 hidden sm:inline">
                  Sheet:
                </span>
                <div className="flex-1 min-w-0">
                  <AdaptiveTabGroup
                    layoutGroupId="excel-preview-sheet-tabs"
                    ariaLabel="Daftar Sheet Excel"
                    variant="surface"
                    compact
                    fullWidth
                    value={selectedSheet}
                    onChange={(name) => void handleSheetChange(name)}
                    items={sheetNames.map((name) => ({
                      id: name,
                      label: name,
                      icon: FileSpreadsheet,
                      tone: 'emerald' as const,
                    }))}
                  />
                </div>
                <span className="hidden sm:inline text-[11px] font-mono text-slate-400 shrink-0">
                  {sheetNames.length} sheet
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Riwayat Ekspor */}
      <AnimatePresence>
        {historyModalOpen && (
          <ModalOverlay
            key="excel-export-history-modal"
            onBackdropClick={() => setHistoryModalOpen(false)}
            panelClassName="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-2xl max-h-[88dvh] flex flex-col overflow-hidden"
          >
            <div className="shrink-0 p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/80 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                  <History className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 truncate">
                    Riwayat Ekspor Excel
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    Catatan 50 ekspor file .xlsx terakhir dari akun Anda.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHistoryModalOpen(false)}
                aria-label="Tutup riwayat ekspor"
                className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div data-popup-scroll="true" className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-3">
              {loadingHistory && exportHistory.length === 0 ? (
                <CardSkeleton variant="exportHistory" count={3} />
              ) : exportHistory.length === 0 ? (
                <div className="p-8 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-700">
                  <History className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto mb-2.5" />
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    Belum ada riwayat ekspor
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Setiap kali Anda mengunduh file Excel hasil ekspor, riwayatnya akan tersimpan otomatis di sini.
                  </p>
                </div>
              ) : (
                exportHistory.map((item) => {
                  const matchingFormat = schoolFormats.find((f) => f.id === item.formatId);
                  return (
                    <div
                      key={item.id}
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-slate-900 dark:text-slate-100 break-all leading-snug">
                            {item.outputFileName}
                          </p>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {formatExportTimestamp(item.exportedAtIso)}
                            </span>
                            {item.className && <span>· {item.className}</span>}
                            {item.subjectName && <span>· {item.subjectName}</span>}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteHistoryItem(item.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer shrink-0"
                          title="Hapus catatan ini"
                          aria-label={`Hapus riwayat ${item.outputFileName}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-800 text-[11px]">
                        <div className="flex flex-wrap items-center gap-1.5 text-slate-600 dark:text-slate-300">
                          <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-medium">
                            {item.formatName}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/40 border border-teal-200/70 dark:border-teal-800/70 text-teal-800 dark:text-teal-300 font-medium">
                            {item.writtenCells} sel · {item.studentCount} siswa
                          </span>
                          {item.nonTestSourceLabel && (
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                              Non Tes: {item.nonTestSourceLabel}
                            </span>
                          )}
                        </div>
                        {matchingFormat && matchingFormat.id !== selectedFormatId && (
                          <button
                            type="button"
                            onClick={() => {
                              void handleSelectSchoolFormat(matchingFormat.id);
                              setHistoryModalOpen(false);
                            }}
                            className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer shrink-0"
                          >
                            Pakai Format Ini
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-between gap-2">
              {exportHistory.length > 0 ? (
                <button
                  type="button"
                  onClick={handleClearAllHistory}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 border border-rose-200 dark:border-rose-800/70 rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Bersihkan Semua</span>
                </button>
              ) : (
                <div />
              )}
              <button
                type="button"
                onClick={() => setHistoryModalOpen(false)}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Tutup
              </button>
            </div>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* Modal Favorit Format Ekspor */}
      <AnimatePresence>
        {favoritesModalOpen && (
          <ModalOverlay
            key="excel-export-favorites-modal"
            onBackdropClick={() => setFavoritesModalOpen(false)}
            panelClassName="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-xl max-h-[88dvh] flex flex-col overflow-hidden"
          >
            <div className="shrink-0 p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200/80 dark:border-amber-800/80 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <Star className="w-5 h-5 fill-amber-400 text-amber-500" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 truncate">
                    Format Ekspor Favorit
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    Akses cepat ke format Excel sekolah yang paling sering Anda gunakan.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFavoritesModalOpen(false)}
                aria-label="Tutup daftar favorit"
                className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div data-popup-scroll="true" className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
              {loadingFavorites && exportFavorites.length === 0 ? (
                <CardSkeleton variant="favorites" count={2} />
              ) : exportFavorites.length === 0 ? (
                <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-700">
                  <Star className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    Belum ada format favorit
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Klik tombol bintang pada format di bawah atau pada kartu format aktif untuk menandai favorit.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Daftar Favorit Anda ({exportFavorites.length})
                  </p>
                  {exportFavorites.map((fav) => {
                    const liveFmt = schoolFormats.find((f) => f.id === fav.formatId);
                    const isActive = selectedFormatId === fav.formatId;
                    return (
                      <div
                        key={fav.formatId}
                        className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                          isActive
                            ? 'bg-teal-50/70 dark:bg-teal-950/35 border-teal-300 dark:border-teal-800'
                            : 'bg-slate-50/70 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                            {liveFmt?.schoolName || fav.formatName}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {liveFmt
                              ? `${liveFmt.fileName} · ${liveFmt.mappings.length} aturan pemetaan`
                              : `${fav.fileName || 'Format tidak lagi tersedia'}`}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {liveFmt && (
                            <button
                              type="button"
                              disabled={isActive}
                              onClick={() => {
                                void handleSelectSchoolFormat(liveFmt.id);
                                setFavoritesModalOpen(false);
                              }}
                              className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                                isActive
                                  ? 'bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-200 cursor-default'
                                  : 'bg-teal-700 hover:bg-teal-800 text-white'
                              }`}
                            >
                              {isActive ? 'Sedang Aktif' : 'Gunakan'}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={togglingFavoriteId === fav.formatId}
                            onClick={() =>
                              void handleToggleFavoriteFormat({
                                id: fav.formatId,
                                schoolName: liveFmt?.schoolName || fav.formatName,
                                fileName: liveFmt?.fileName || fav.fileName,
                              })
                            }
                            className="p-2 rounded-lg text-amber-500 hover:bg-amber-100/70 dark:hover:bg-amber-950/50 transition-colors cursor-pointer"
                            title="Hapus dari favorit"
                          >
                            <Star className="w-4 h-4 fill-amber-400" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {schoolFormats.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Semua Format Sekolah Tersedia ({schoolFormats.length})
                  </p>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                    {schoolFormats.map((fmt) => {
                      const isFav = favoriteFormatIds.has(fmt.id);
                      const isActive = selectedFormatId === fmt.id;
                      return (
                        <div
                          key={fmt.id}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-2.5 bg-white dark:bg-slate-900"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                              {fmt.schoolName}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {fmt.fileName}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {!isActive && (
                              <button
                                type="button"
                                onClick={() => {
                                  void handleSelectSchoolFormat(fmt.id);
                                  setFavoritesModalOpen(false);
                                }}
                                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                              >
                                Buka
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={togglingFavoriteId === fmt.id}
                              onClick={() => void handleToggleFavoriteFormat(fmt)}
                              className="p-1.5 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-500 transition-colors cursor-pointer"
                              title={isFav ? 'Hapus dari favorit' : 'Tambahkan ke favorit'}
                            >
                              <Star className={`w-4 h-4 ${isFav ? 'fill-amber-400' : ''}`} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setFavoritesModalOpen(false)}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Tutup
              </button>
            </div>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* Modal Panduan Ekspor Excel */}
      <AnimatePresence>
        {guideModalOpen && (
          <ModalOverlay
            key="excel-export-guide-modal"
            onBackdropClick={() => setGuideModalOpen(false)}
            panelClassName="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-2xl max-h-[88dvh] flex flex-col overflow-hidden"
          >
            <div className="shrink-0 p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-200/80 dark:border-sky-800/80 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 truncate">
                    Panduan Ekspor Excel Patokan (.xlsx)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    Langkah praktis menyiapkan, memeriksa pratinjau, dan mengunduh file Excel resmi.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideModalOpen(false)}
                aria-label="Tutup panduan ekspor"
                className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div data-popup-scroll="true" className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
              <div className="space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                  Langkah Ekspor untuk Guru Pengampu
                </p>
                <ol className="space-y-2.5 list-none">
                  {[
                    {
                      step: '1',
                      title: 'Pilih Kelas, Mata Pelajaran & Format Sekolah',
                      desc: 'Pastikan kelas dan mata pelajaran yang ingin diekspor sudah aktif di pemilih bagian atas. Pada panel "Ekspor Excel (Guru Pengampu)", pilih format resmi melalui dropdown "Pilih Format Sekolah", atau buka cepat format tersimpan dari tombol "Favorit". Label "Format & Preset Resmi Sekolah" menandakan file dan pemetaan sel telah dikunci oleh Admin.',
                    },
                    {
                      step: '2',
                      title: 'Atur Sumber Data Nilai Sumatif Akhir Semester Non Tes',
                      desc: 'Pilih sumber nilai yang tersedia: "Rata-Rata Nilai Sumatif Praktik Lingkup Materi", "Rata-Rata Nilai Formatif Praktik", "Pilih Asesmen Secara Manual" (khusus aktivitas Tugas Praktik dan Lain-lain), atau "Kosongkan Nilai". Opsi yang datanya belum tersedia otomatis nonaktif disertai alasannya, dan pilihan ini tersinkronisasi dengan menu Nilai Rapor.',
                    },
                    {
                      step: '3',
                      title: 'Periksa Pratinjau Presisi Sheet & Rumus',
                      desc: 'Cek panel "Pratinjau Presisi Sheet" di sebelah kanan. Gunakan tab "Sheet" di bagian bawah untuk berpindah lembar kerja, tombol zoom (85%, 100%, 120%) di kanan atas, dan klik sel mana saja untuk melihat isi atau rumusnya di bilah fx. Sel hijau menandakan data yang akan diisi sistem, sedangkan sel biru muda menandakan hasil hitung ulang rumus Excel.',
                    },
                    {
                      step: '4',
                      title: 'Unduh File Excel (.xlsx)',
                      desc: isAdmin
                        ? 'Untuk guru pengampu, unduh dilakukan lewat tombol "Unduh File Hasil Submit (.xlsx)". Pada tampilan Admin/Operator pengelola format, Anda dapat langsung menguji unduhan lewat tombol "Isi [jumlah] Sel & Unduh .xlsx". File diisi tanpa merusak warna, garis tepi, merge cell, maupun rumus asli template, lalu tercatat otomatis di "Riwayat Ekspor".'
                        : 'Klik tombol "Unduh File Hasil Submit (.xlsx)" di bagian bawah panel kiri. File .xlsx akan diisi secara presisi tanpa merusak warna, garis tepi, merge cell, maupun rumus asli template sekolah, dan catatan ekspornya otomatis tersimpan di "Riwayat Ekspor".',
                    },
                  ].map((item) => (
                    <li
                      key={item.step}
                      className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800"
                    >
                      <span className="w-6 h-6 rounded-lg bg-teal-700 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        {item.step}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                          {item.title}
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                          {item.desc}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                  Fitur Pendukung di Bagian Atas
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">Riwayat Ekspor</p>
                    <p className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                      Menyimpan hingga 50 catatan unduhan terakhir lengkap dengan nama file, kelas, mapel, jumlah sel terisi, sumber nilai Non Tes, serta tombol &ldquo;Pakai Format Ini&rdquo;.
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">Favorit</p>
                    <p className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                      Tandai format yang sering dipakai lewat tombol bintang &ldquo;Favorit&rdquo; agar mudah dipilih kembali melalui pop-up &ldquo;Format Ekspor Favorit&rdquo;.
                    </p>
                  </div>
                </div>
              </div>

              {isAdmin && (
                <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <p className="text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">
                    Panduan Pengaturan Format untuk Admin / Operator
                  </p>
                  <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-800/70 space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    <p>
                      • <strong>Unggah &amp; Kelola Pustaka File Patokan (Cloudinary):</strong> Buka <strong>Pustaka File Patokan</strong> (atau klik <strong>Pilih dari Pustaka</strong> / <strong>Unggah File (.xlsx)</strong>, maks. 5 MB) untuk mengunggah, mencari, mengubah nama, mengunduh, memilih, maupun menghapus file Excel patokan yang tersimpan di Cloudinary.
                    </p>
                    <p>
                      • <strong>Atur Pemetaan Sel:</strong> Pilih mode pada <strong>Mode Penentuan Sel</strong> (<em>Sel Tunggal (Mapel)</em>, <em>Deret Kolom (Atas → Bawah)</em>, <em>Deret Baris (Kiri → Kanan)</em>, atau <em>Gabungan (Bab/Aktivitas)</em>), klik sel pada <strong>Pratinjau Presisi Sheet</strong> untuk mengisi alamat koordinat otomatis, lalu klik <strong>Petakan</strong> / <strong>Petakan Deret Baris</strong> / <strong>Petakan Gabungan</strong>.
                    </p>
                    <p>
                      • <strong>Relasi Preset Target Sel &amp; File Patokan:</strong> Pada panel <strong>Relasi Preset Target Sel &amp; File Patokan</strong>, simpan kombinasi target sel sebagai preset yang langsung tertaut pada file patokan Cloudinary (bisa ditandai sebagai <em>Preset Utama</em>). Saat file dipilih kembali dari <strong>Pustaka File Patokan</strong> atau saat Anda mengklik <strong>Buka File + Preset</strong>, file dan seluruh pengaturan selnya otomatis terbuka berpasangan.
                    </p>
                    <p>
                      • <strong>Simpan &amp; Tetapkan ke Guru:</strong> Klik <strong>Simpan Patokan &amp; Pengaturan Sel</strong> untuk menyimpan perubahan, lalu klik <strong>Tetapkan File &amp; Pemetaan untuk Guru Pengampu</strong> (atau <strong>Perbarui &amp; Tetapkan File untuk Guru Pengampu</strong>) agar tersedia bagi semua guru. Gunakan <strong>Tarik Akses</strong> bila ingin menonaktifkan sementara, dan klik <strong>Isi [jumlah] Sel &amp; Unduh .xlsx</strong> untuk menguji file hasil ekspor.
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setGuideModalOpen(false)}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Mengerti
              </button>
            </div>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* Modal: Pustaka File Excel Patokan (Cloudinary) */}
      <ExcelTemplateLibraryModal
        isOpen={libraryModalOpen}
        onClose={() => setLibraryModalOpen(false)}
        canManage={isAdmin}
        currentUserName={currentUserName || 'Admin SIAKAD'}
        templateFiles={templateFiles}
        loadingFiles={loadingTemplateFiles}
        schoolFormats={schoolFormats}
        presets={globalPresets}
        activeTemplateFileId={activeTemplateFileId}
        activeCloudinaryPublicId={activeCloudinaryPublicId}
        selectingFileId={selectingLibraryFileId}
        onRefresh={() => refreshTemplateFiles(true)}
        onSelectFile={handleSelectTemplateFileFromLibrary}
        onFilesChanged={setTemplateFiles}
        onPresetsChanged={setGlobalPresets}
        onFileMetaUpdated={(updated) => {
          if (activeTemplateFileId && activeTemplateFileId === updated.id) {
            setFileName(updated.fileName);
          }
          setSchoolFormats((prev) =>
            prev.map((fmt) =>
              fmt.templateFileId === updated.id
                ? { ...fmt, fileName: updated.fileName }
                : fmt,
            ),
          );
        }}
      />
    </div>
  );
};
