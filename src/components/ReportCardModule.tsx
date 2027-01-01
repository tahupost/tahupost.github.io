import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Award,
  BarChart3,
  Calculator,
  CheckCircle2,
  ChevronRight,
  Columns3,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Filter,
  FolderPlus,
  Layers,
  Lock,
  Plus,
  Printer,
  Rows3,
  Save,
  Search,
  Settings2,
  Sliders,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import {
  ACADEMIC_TABLE_TOKENS,
  AcademicTableCard,
  AcademicTableViewport,
} from './AcademicTable';
import {
  deleteSchoolReportCardFormat,
  hasSchoolExcelFormatFile,
  listExcelTemplateFiles,
  listGlobalExcelMappingPresets,
  listSchoolExcelFormats,
  listSchoolReportCardFormats,
  loadExcelTemplateFileBuffer,
  loadSchoolExcelFormatBuffer,
  saveSchoolReportCardFormat,
  updateSubjectNonTestSource,
  updateSubjectReportFormatId,
} from '../services/academicService';
import { useDeleteConfirm } from '../context/DeleteConfirmContext';
import { ReportCardBodySkeleton, SkeletonBox } from './SkeletonPrimitives';
import { useDelayedLoading } from '../hooks/useDelayedLoading';
import {
  CrosshairKind,
  getBodyCellCrosshairClass,
  getCrosshairKind,
  getHeaderCrosshairClass,
  isColumnInCrosshair,
  useAdaptiveNameTier,
  useStickyTableScroll,
  useTableCrosshair,
} from '../hooks/useTableInteractions';
import { AnimatePresence, motion } from 'motion/react';
import { MOTION_EASE_IN, MOTION_EASE_OUT, ModalOverlay } from './MotionPrimitives';
import { AdaptiveTabGroup } from './AdaptiveTabGroup';
import { SeamlessSelect } from './SeamlessSelect';
import { ManualNonTestActivityPicker } from './ManualNonTestActivityPicker';
import { getEffectiveViewportWidth, PWA_VIEWPORT_SYNC_EVENT } from '../utils/pwaViewportGuard';
import {
  AttendanceSession,
  Chapter,
  CombinedWeights,
  ExcelColumnMapping,
  LearningActivity,
  NonTestSourceType,
  ReportCardAutoExpandKind,
  ReportCardColumnDef,
  ReportCardDataSource,
  ReportCardFooterAggregation,
  ReportCardFooterRowDef,
  ReportCardRoundingMode,
  ReportCardSubHeaderMode,
  ReportCardTableOptions,
  SchoolClass,
  SchoolExcelFormat,
  SchoolReportCardFormat,
  Student,
  Subject,
  TeacherNonTestSourceType,
  createClientId,
  formatAcademicYearWithSemester,
  formatAdaptiveStudentName,
} from '../types/academic';
import {
  ComputedReportCardTable,
  REPORT_CARD_AUTO_EXPAND_OPTIONS,
  REPORT_CARD_DATA_SOURCE_OPTIONS,
  REPORT_CARD_SUB_HEADER_OPTIONS,
  buildReportCardTable,
  createKurikulumMerdekaStarterFormat,
  createMultiLevelStarterFormat,
  createVerticalStarterFormat,
  createWeightedRecapStarterFormat,
  exportReportCardToPdf,
  formatNumericDisplay,
  isNumericDataSource,
  resolveTableOptions,
} from '../utils/reportCardEngine';
import {
  buildNonTestSourceOptions,
  computeAllWorkbookInjections,
  computeStudentExcelMetrics,
  getNonTestEligiblePools,
  indexWorkbookBuffer,
  resolveDefaultNonTestSource,
  resolveEffectiveNonTestActivityIds,
} from '../utils/excelPreviewEngine';
import { evaluateWorkbookFormulas } from '../utils/excelFormulaEngine';
import { patchXlsxBufferSurgically } from '../utils/xlsxSurgicalPatcher';

interface Props {
  isAdmin: boolean;
  schoolClass?: SchoolClass | null;
  subject?: Subject | null;
  students: Student[];
  chapters: Chapter[];
  activities: LearningActivity[];
  grades: Record<string, Record<string, number | null>>;
  sessions: AttendanceSession[];
  weights: CombinedWeights;
  teacherName?: string;
  onSubjectNonTestSourceUpdated?: (nextSrc: NonTestSourceType, nextActivityIds?: string[]) => void;
  onSubjectReportFormatUpdated?: (nextFormatId: string) => void;
  embedded?: boolean;
  externalSearchQuery?: string;
  preloadedFormats?: SchoolReportCardFormat[];
  loadingPreloadedFormats?: boolean;
  preferredFormatId?: string;
}

type FormatDraft = Omit<SchoolReportCardFormat, 'id' | 'createdBy'> & { id?: string };

const LAST_FORMAT_STORAGE_KEY = 'siakad_last_report_card_format_id';

const FOOTER_AGG_OPTIONS: Array<{ value: ReportCardFooterAggregation; label: string }> = [
  { value: 'class_avg', label: 'Rata-rata Kelas' },
  { value: 'class_max', label: 'Nilai Tertinggi' },
  { value: 'class_min', label: 'Nilai Terendah' },
  { value: 'class_sum', label: 'Jumlah Total (SUM)' },
  { value: 'pass_count', label: 'Jumlah Tuntas (>= KKM)' },
  { value: 'pass_rate', label: 'Persentase Ketuntasan (%)' },
  { value: 'manual', label: 'Teks Manual Tetap' },
];

// Minimal sample dataset ONLY used inside Admin Builder preview when no class is selected
const PREVIEW_SAMPLE_STUDENTS: Student[] = [
  { id: 'pv_1', classId: 'pv', nis: '2025001', name: 'Aulia Rahmadhani', gender: 'P', orderIndex: 1, className: 'X TKJ 1', majorName: 'TKJ', createdBy: '' },
  { id: 'pv_2', classId: 'pv', nis: '2025002', name: 'Bagas Pratama', gender: 'L', orderIndex: 2, className: 'X TKJ 1', majorName: 'TKJ', createdBy: '' },
  { id: 'pv_3', classId: 'pv', nis: '2025003', name: 'Citra Dewi Lestari', gender: 'P', orderIndex: 3, className: 'X TKJ 1', majorName: 'TKJ', createdBy: '' },
  { id: 'pv_4', classId: 'pv', nis: '2025004', name: 'Dimas Aditya Putra', gender: 'L', orderIndex: 4, className: 'X TKJ 1', majorName: 'TKJ', createdBy: '' },
];

const PREVIEW_SAMPLE_CHAPTERS: Chapter[] = [
  { id: 'pv_ch1', classId: 'pv', subjectId: 'pv', title: 'Bab 1: Pengantar Sistem', learningObjective: 'Memahami konsep dasar sistem.', orderIndex: 1, createdBy: '' },
  { id: 'pv_ch2', classId: 'pv', subjectId: 'pv', title: 'Bab 2: Implementasi Dasar', learningObjective: 'Menerapkan praktik dasar.', orderIndex: 2, createdBy: '' },
  { id: 'pv_ch3', classId: 'pv', subjectId: 'pv', title: 'Bab 3: Evaluasi & Proyek', learningObjective: 'Mengevaluasi hasil kerja proyek.', orderIndex: 3, createdBy: '' },
];

const PREVIEW_SAMPLE_ACTIVITIES: LearningActivity[] = [
  { id: 'pv_a1', classId: 'pv', subjectId: 'pv', chapterId: 'pv_ch1', title: 'Asesmen 1', category: 'chapter_activity', date: '2026-01-12', dayName: 'Senin', activityType: 'Tugas Individu', customTypeLabel: '', docText: '', hasPhoto: false, orderIndex: 1, createdBy: '' },
  { id: 'pv_a2', classId: 'pv', subjectId: 'pv', chapterId: 'pv_ch2', title: 'Praktik 1', category: 'chapter_activity', date: '2026-01-19', dayName: 'Senin', activityType: 'Tugas Praktik', customTypeLabel: '', docText: '', hasPhoto: false, orderIndex: 2, createdBy: '' },
  { id: 'pv_a3', classId: 'pv', subjectId: 'pv', chapterId: 'pv_ch3', title: 'Asesmen 2', category: 'chapter_activity', date: '2026-01-26', dayName: 'Senin', activityType: 'Tugas Individu', customTypeLabel: '', docText: '', hasPhoto: false, orderIndex: 3, createdBy: '' },
  { id: 'pv_mid', classId: 'pv', subjectId: 'pv', chapterId: '', title: 'STS', category: 'mid_semester', date: '2026-03-02', dayName: 'Senin', activityType: 'Mid Semester', customTypeLabel: '', docText: '', hasPhoto: false, orderIndex: 4, createdBy: '' },
  { id: 'pv_sem', classId: 'pv', subjectId: 'pv', chapterId: '', title: 'SAS', category: 'semester', date: '2026-05-18', dayName: 'Senin', activityType: 'Semester', customTypeLabel: '', docText: '', hasPhoto: false, orderIndex: 5, createdBy: '' },
];

const PREVIEW_SAMPLE_GRADES: Record<string, Record<string, number | null>> = {
  pv_1: { pv_a1: 88, pv_a2: 92, pv_a3: 90, pv_mid: 86, pv_sem: 91 },
  pv_2: { pv_a1: 78, pv_a2: 82, pv_a3: 76, pv_mid: 75, pv_sem: 80 },
  pv_3: { pv_a1: 94, pv_a2: 90, pv_a3: 95, pv_mid: 92, pv_sem: 96 },
  pv_4: { pv_a1: 68, pv_a2: 72, pv_a3: 70, pv_mid: 65, pv_sem: 71 },
};

const PREVIEW_SAMPLE_SESSIONS: AttendanceSession[] = [
  {
    id: 'pv_s1',
    classId: 'pv',
    subjectId: 'pv',
    meetingNumber: 1,
    date: '2026-01-10',
    dayName: 'Sabtu',
    topic: 'Pertemuan 1',
    records: { pv_1: 'H', pv_2: 'H', pv_3: 'H', pv_4: 'S' },
    createdBy: '',
  },
  {
    id: 'pv_s2',
    classId: 'pv',
    subjectId: 'pv',
    meetingNumber: 2,
    date: '2026-01-17',
    dayName: 'Sabtu',
    topic: 'Pertemuan 2',
    records: { pv_1: 'H', pv_2: 'I', pv_3: 'H', pv_4: 'H' },
    createdBy: '',
  },
];

// ==================== RECURSIVE TREE HELPERS ====================

function sanitizeIdentifier(raw: string, fallbackPrefix = 'col'): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  if (!cleaned || /^[0-9]/.test(cleaned)) {
    return `${fallbackPrefix}_${cleaned || Math.random().toString(36).slice(2, 6)}`;
  }
  return cleaned;
}

function collectAllColumnIds(nodes: ReportCardColumnDef[]): Set<string> {
  const set = new Set<string>();
  const walk = (list: ReportCardColumnDef[]) => {
    for (const n of list) {
      set.add(n.id);
      if (n.subColumns && n.subColumns.length > 0) walk(n.subColumns);
    }
  };
  walk(nodes);
  return set;
}

function collectFormulaCandidateRefs(
  nodes: ReportCardColumnDef[],
  prefix = '',
): Array<{ id: string; label: string; isGroup?: boolean }> {
  const refs: Array<{ id: string; label: string; isGroup?: boolean }> = [];
  for (const col of nodes) {
    const fullLabel = prefix ? `${prefix} › ${col.label}` : col.label;
    if (col.kind === 'group') {
      refs.push({ id: col.id, label: `[Grup] ${fullLabel}`, isGroup: true });
      if ((col.autoExpand || 'none') === 'none' && col.subColumns && col.subColumns.length > 0) {
        refs.push(...collectFormulaCandidateRefs(col.subColumns, fullLabel));
      }
    } else if (isNumericDataSource(col.sourceType) || (col.autoExpand && col.autoExpand !== 'none')) {
      refs.push({ id: col.id, label: fullLabel });
    }
  }
  return refs;
}

function updateNodeInTree(
  nodes: ReportCardColumnDef[],
  targetId: string,
  updater: (node: ReportCardColumnDef) => ReportCardColumnDef,
): ReportCardColumnDef[] {
  return nodes.map((node) => {
    if (node.id === targetId) return updater(node);
    if (node.subColumns && node.subColumns.length > 0) {
      return { ...node, subColumns: updateNodeInTree(node.subColumns, targetId, updater) };
    }
    return node;
  });
}

function removeNodeInTree(nodes: ReportCardColumnDef[], targetId: string): ReportCardColumnDef[] {
  return nodes
    .filter((node) => node.id !== targetId)
    .map((node) =>
      node.subColumns && node.subColumns.length > 0
        ? { ...node, subColumns: removeNodeInTree(node.subColumns, targetId) }
        : node,
    );
}

function moveNodeInTree(
  nodes: ReportCardColumnDef[],
  targetId: string,
  delta: -1 | 1,
): ReportCardColumnDef[] {
  const idx = nodes.findIndex((n) => n.id === targetId);
  if (idx !== -1) {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= nodes.length) return nodes;
    const copy = [...nodes];
    const [moved] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, moved);
    return copy;
  }
  return nodes.map((node) =>
    node.subColumns && node.subColumns.length > 0
      ? { ...node, subColumns: moveNodeInTree(node.subColumns, targetId, delta) }
      : node,
  );
}

function cloneNodeWithFreshIds(node: ReportCardColumnDef): ReportCardColumnDef {
  const freshId = createClientId(node.kind === 'group' ? 'grp' : 'col').slice(0, 18);
  return {
    ...node,
    id: freshId,
    label: `${node.label} (Salinan)`,
    subColumns: node.subColumns ? node.subColumns.map(cloneNodeWithFreshIds) : undefined,
  };
}

function duplicateNodeInTree(
  nodes: ReportCardColumnDef[],
  targetId: string,
): { next: ReportCardColumnDef[]; createdId: string | null } {
  const idx = nodes.findIndex((n) => n.id === targetId);
  if (idx !== -1) {
    const cloned = cloneNodeWithFreshIds(nodes[idx]);
    const copy = [...nodes];
    copy.splice(idx + 1, 0, cloned);
    return { next: copy, createdId: cloned.id };
  }
  let createdId: string | null = null;
  const next = nodes.map((node) => {
    if (node.subColumns && node.subColumns.length > 0) {
      const res = duplicateNodeInTree(node.subColumns, targetId);
      if (res.createdId) createdId = res.createdId;
      return { ...node, subColumns: res.next };
    }
    return node;
  });
  return { next, createdId };
}

function addChildToGroupInTree(
  nodes: ReportCardColumnDef[],
  parentGroupId: string,
  child: ReportCardColumnDef,
): ReportCardColumnDef[] {
  return nodes.map((node) => {
    if (node.id === parentGroupId) {
      return {
        ...node,
        kind: 'group',
        autoExpand: 'none',
        subColumns: [...(node.subColumns || []), child],
      };
    }
    if (node.subColumns && node.subColumns.length > 0) {
      return { ...node, subColumns: addChildToGroupInTree(node.subColumns, parentGroupId, child) };
    }
    return node;
  });
}

// ==================== SEAMLESS SIAKAD OPAQUE HEADER STYLING (MINIMALIST & NO BLEED-THROUGH) ====================

function getOpaqueHeaderClasses(
  highlight: 'none' | 'primary' | 'subtle',
  depthIdx: number,
  isStackedSubHeader?: boolean,
): string {
  if (highlight === 'primary') {
    return 'bg-[#e6f7f4] dark:bg-[#102d2c] text-teal-800 dark:text-teal-200';
  }
  if (isStackedSubHeader) {
    return 'bg-[#fbfcfd] dark:bg-[#0f1726] text-slate-500 dark:text-slate-400';
  }
  if (highlight === 'subtle') {
    return 'bg-[#f1f5f9] dark:bg-[#162032] text-slate-700 dark:text-slate-200';
  }
  return depthIdx === 0
    ? 'bg-[#f8fafc] dark:bg-[#111927] text-slate-600 dark:text-slate-300'
    : 'bg-[#fbfcfd] dark:bg-[#0f1726] text-slate-600 dark:text-slate-300';
}

function getOpaqueStickyCrosshairClasses(
  kind: CrosshairKind,
  fallbackOpaqueBg: string,
): string {
  if (kind === 'corner') {
    return 'bg-[#e6f7f4] dark:bg-[#102d2c] ring-1 ring-inset ring-teal-500/75 dark:ring-teal-400/70';
  }
  if (kind === 'row_left') {
    return 'bg-[#f2fbf9] dark:bg-[#112427] shadow-[inset_0_1px_0_rgba(13,148,136,0.18),inset_0_-1px_0_rgba(13,148,136,0.18)]';
  }
  if (kind === 'col_top') {
    return 'bg-[#f2fbf9] dark:bg-[#112427] shadow-[inset_1px_0_0_rgba(13,148,136,0.18),inset_-1px_0_0_rgba(13,148,136,0.18)]';
  }
  return fallbackOpaqueBg;
}

function getReportCardHeaderCrosshairClass(
  active: boolean,
  isPrimaryHeader: boolean,
): string {
  if (!active) return '';
  if (isPrimaryHeader) {
    return '!bg-[#d5f2ec] dark:!bg-[#133b39] !text-teal-900 dark:!text-teal-100';
  }
  return getHeaderCrosshairClass(true);
}

// ==================== SEAMLESS ACADEMIC REPORT CARD TABLE ====================

function ReportCardDataTableView({
  table,
  compactPreview = false,
  inModal = false,
  embeddedInCard = false,
}: {
  table: ComputedReportCardTable;
  compactPreview?: boolean;
  inModal?: boolean;
  embeddedInCard?: boolean;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const detachedScrollRef = useRef<HTMLDivElement | null>(null);
  const useDockedAcademicScroll = !compactPreview && !inModal;
  const adaptiveNameTier = useAdaptiveNameTier();
  const [isNarrowScreen, setIsNarrowScreen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? getEffectiveViewportWidth() < 640 : false,
  );
  const { activeCell, setActiveCell, selectCell } = useTableCrosshair();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncNarrow = () => setIsNarrowScreen(getEffectiveViewportWidth() < 640);
    syncNarrow();
    window.addEventListener('resize', syncNarrow);
    window.addEventListener(PWA_VIEWPORT_SYNC_EVENT, syncNarrow);
    return () => {
      window.removeEventListener('resize', syncNarrow);
      window.removeEventListener(PWA_VIEWPORT_SYNC_EVENT, syncNarrow);
    };
  }, []);

  const hideRowNumberCol = !inModal && isNarrowScreen;
  const tableSignature = `${table.format.id}_${table.format.direction}_${table.headerDepth}_${table.leafColumns.length}_${table.rows.length}_${table.options.stickyLeftCount}_${hideRowNumberCol ? 'narrow' : 'wide'}`;

  // Attach SIAKAD's two-phase sticky docking + orthogonal scroll + dynamic shadow tracking on main view
  useStickyTableScroll(
    useDockedAcademicScroll ? scrollRef : detachedScrollRef,
    useDockedAcademicScroll ? tableSignature : 'disabled',
  );

  // Sync dynamic sticky-col-shadow (`data-scrolled-x`) in compact preview / print modal without hijacking modal scroll
  useEffect(() => {
    if (useDockedAcademicScroll) return;
    const el = scrollRef.current;
    if (!el) return;
    const syncX = () => {
      el.dataset.scrolledX = el.scrollLeft > 1 ? 'true' : 'false';
    };
    syncX();
    el.addEventListener('scroll', syncX, { passive: true });
    window.addEventListener('resize', syncX);
    return () => {
      el.removeEventListener('scroll', syncX);
      window.removeEventListener('resize', syncX);
    };
  }, [useDockedAcademicScroll, tableSignature]);

  // Reset active crosshair cell when format/filters/rows change or Escape is pressed
  useEffect(() => {
    setActiveCell(null);
  }, [tableSignature, setActiveCell]);

  useEffect(() => {
    if (!activeCell) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveCell(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeCell, setActiveCell]);

  const isVertical = table.format.direction === 'vertical';
  const opts = table.options;

  const densityPad =
    opts.density === 'compact'
      ? 'px-2.5 py-2'
      : opts.density === 'comfortable'
        ? 'px-3.5 py-3'
        : 'px-3 py-2.5';
  const headerPad =
    opts.density === 'compact' ? 'px-2.5 py-2' : 'px-3 py-2.5';

  const bodyVerticalBorderCls =
    opts.borderStyle === 'grid'
      ? 'border-r border-slate-100/80 dark:border-slate-800/60 last:border-r-0'
      : '';
  const stickyRightBorderCls = ACADEMIC_TABLE_TOKENS.stickySep;
  const headerBorderCls = 'border-b border-r border-slate-200/75 dark:border-slate-800 last:border-r-0';
  const headerCellBottomCls = 'border-b border-slate-200/85 dark:border-slate-800';
  const headerCellRightCls = 'border-r border-slate-200/65 dark:border-slate-800/80';

  const viewportHeightPreset = compactPreview
    ? ('compact' as const)
    : inModal
      ? ('modal' as const)
      : ('docked' as const);

  const renderCellContent = (
    leaf: ComputedReportCardTable['leafColumns'][number],
    cell: ComputedReportCardTable['rows'][number]['cells'][string] | undefined,
  ) => {
    const rawDisplay = cell?.display ?? opts.emptyCellText;

    if (leaf.sourceType === 'student_name') {
      return formatAdaptiveStudentName(rawDisplay, adaptiveNameTier);
    }

    if (leaf.sourceType === 'completion_status') {
      if (cell?.tone === 'pass') {
        return (
          <span className="inline-flex items-center justify-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            {rawDisplay}
          </span>
        );
      }
      if (cell?.tone === 'fail') {
        return (
          <span className="inline-flex items-center justify-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400 whitespace-nowrap">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            {rawDisplay}
          </span>
        );
      }
      return <span className="text-xs text-slate-400 dark:text-slate-500">{rawDisplay}</span>;
    }

    return rawDisplay;
  };

  if (isVertical) {
    const metricLeaves = table.leafColumns.filter((c) => !c.isIdentity);
    const colGroupW = adaptiveNameTier === 'ultra' ? 112 : 160;
    const colCompW = adaptiveNameTier === 'ultra' ? 136 : 190;
    const studentColW = adaptiveNameTier === 'ultra' ? 118 : 136;
    const summaryColW = 108;

    const verticalViewport = (
      <AcademicTableViewport ref={scrollRef} height={viewportHeightPreset}>
        <table className={ACADEMIC_TABLE_TOKENS.tableFixed}>
          <colgroup>
            <col style={{ width: `${colGroupW}px` }} />
            <col style={{ width: `${colCompW}px` }} />
            {table.rows.map((stRow) => (
              <col key={stRow.student.id} style={{ width: `${studentColW}px` }} />
            ))}
            {table.footerRows.map((fRow) => (
              <col key={fRow.id} style={{ width: `${summaryColW}px` }} />
            ))}
          </colgroup>
          <thead className={ACADEMIC_TABLE_TOKENS.thead}>
            <tr className={ACADEMIC_TABLE_TOKENS.theadRow}>
              <th
                style={{ left: '0px', width: `${colGroupW}px` }}
                className={`sticky z-30 ${headerBorderCls} bg-[#f8fafc] dark:bg-[#111927] ${headerPad} text-left font-semibold text-slate-500 dark:text-slate-400 transition-colors ${
                  opts.headerUppercase ? 'uppercase tracking-wide text-[10.5px]' : 'text-[11px]'
                } ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 0))}`}
              >
                Kelompok
              </th>
              <th
                style={{ left: `${colGroupW}px`, width: `${colCompW}px` }}
                className={`sticky z-30 ${headerBorderCls} bg-[#f8fafc] dark:bg-[#111927] ${headerPad} text-left font-semibold text-slate-500 dark:text-slate-400 sticky-col-shadow transition-colors ${
                  opts.headerUppercase ? 'uppercase tracking-wide text-[10.5px]' : 'text-[11px]'
                } ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 1))}`}
              >
                Komponen Penilaian
              </th>
              {table.rows.map((stRow, idx) => {
                const colIdx = 2 + idx;
                return (
                  <th
                    key={stRow.student.id}
                    className={`${headerBorderCls} bg-[#f8fafc] dark:bg-[#111927] ${headerPad} text-center font-semibold text-slate-700 dark:text-slate-200 text-[11.5px] transition-colors ${getHeaderCrosshairClass(
                      isColumnInCrosshair(activeCell, colIdx),
                    )}`}
                  >
                    <div className="truncate" title={stRow.student.name}>
                      {idx + 1}. {formatAdaptiveStudentName(stRow.student.name, adaptiveNameTier)}
                    </div>
                    {stRow.student.nis && (
                      <div className="text-[10px] font-normal text-slate-400 dark:text-slate-500 font-mono tabular-nums truncate">
                        {stRow.student.nis}
                      </div>
                    )}
                  </th>
                );
              })}
              {table.footerRows.map((fRow, fIdx) => {
                const colIdx = 2 + table.rows.length + fIdx;
                return (
                  <th
                    key={fRow.id}
                    className={`${headerBorderCls} bg-[#e6f7f4] dark:bg-[#102d2c] ${headerPad} text-center font-semibold text-teal-800 dark:text-teal-200 text-[11px] transition-colors ${getReportCardHeaderCrosshairClass(
                      isColumnInCrosshair(activeCell, colIdx),
                      true,
                    )}`}
                  >
                    <div className="whitespace-normal break-words leading-snug">{fRow.label}</div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {metricLeaves.length === 0 ? (
              <tr>
                <td
                  colSpan={2 + table.rows.length + table.footerRows.length}
                  className="px-4 py-10 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900"
                >
                  Tambahkan kolom komponen penilaian agar tampil pada baris arah vertikal.
                </td>
              </tr>
            ) : (
              metricLeaves.map((leaf, rIdx) => {
                const isPrimary = leaf.highlight === 'primary';
                const isSubtle = leaf.highlight === 'subtle';
                const stickyFallbackBg = isPrimary
                  ? 'bg-[#effaf8] dark:bg-[#102728] group-hover:bg-[#e6f7f4] dark:group-hover:bg-[#133233]'
                  : isSubtle
                    ? 'bg-[#f8fafc] dark:bg-[#131d2d] group-hover:bg-[#f1f5f9] dark:group-hover:bg-[#182336]'
                    : 'bg-white dark:bg-slate-900 group-hover:bg-[#f8fafc] dark:group-hover:bg-[#172133]';
                const bodyBaseBg = isPrimary
                  ? 'bg-teal-50/45 dark:bg-teal-950/25'
                  : isSubtle
                    ? 'bg-slate-50/55 dark:bg-slate-800/25'
                    : '';

                const groupTrail =
                  leaf.ancestorLabels.length > 0 ? leaf.ancestorLabels.join(' › ') : 'Umum';
                const kind0 = getCrosshairKind(activeCell, rIdx, 0);
                const kind1 = getCrosshairKind(activeCell, rIdx, 1);

                return (
                  <tr key={leaf.key} className={ACADEMIC_TABLE_TOKENS.row}>
                      <td
                        onClick={() => selectCell(rIdx, 0, true)}
                        style={{ left: '0px', width: `${colGroupW}px` }}
                        className={`sticky z-10 ${stickyRightBorderCls} ${densityPad} text-left text-[11px] text-slate-500 dark:text-slate-400 truncate cursor-pointer select-none transition-colors ${getOpaqueStickyCrosshairClasses(
                          kind0,
                          stickyFallbackBg,
                        )}`}
                        title={groupTrail}
                      >
                        {groupTrail}
                      </td>
                      <td
                        onClick={() => selectCell(rIdx, 1, true)}
                        style={{ left: `${colGroupW}px`, width: `${colCompW}px` }}
                        className={`sticky z-10 ${stickyRightBorderCls} sticky-col-shadow ${densityPad} text-left truncate cursor-pointer select-none transition-colors ${getOpaqueStickyCrosshairClasses(
                          kind1,
                          stickyFallbackBg,
                        )} ${
                          isPrimary || leaf.fontBold
                            ? 'text-teal-800 dark:text-teal-300 font-bold'
                            : 'text-slate-900 dark:text-slate-100 font-semibold'
                        }`}
                        title={
                          leaf.subHeaderLabel
                            ? `${leaf.label} — ${leaf.subHeaderLabel}`
                            : leaf.label
                        }
                      >
                        <div className="truncate text-xs sm:text-[13px]">{leaf.label}</div>
                        {leaf.subHeaderLabel && (
                          <div className="text-[10.5px] font-normal text-slate-500 dark:text-slate-400 truncate">
                            {leaf.subHeaderLabel}
                          </div>
                        )}
                      </td>
                      {table.rows.map((stRow, stIdx) => {
                        const colIdx = 2 + stIdx;
                        const cell = stRow.cells[leaf.key];
                        const kind = getCrosshairKind(activeCell, rIdx, colIdx);
                        const toneClass =
                          cell?.tone === 'fail'
                            ? 'text-rose-700 dark:text-rose-400 font-semibold'
                            : cell?.tone === 'pass'
                              ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                              : cell?.tone === 'primary'
                                ? 'text-teal-800 dark:text-teal-300 font-bold'
                                : cell?.tone === 'muted'
                                  ? 'text-slate-400 dark:text-slate-500 font-normal'
                                  : 'text-slate-900 dark:text-slate-100 font-semibold';
                        return (
                          <td
                            key={stRow.student.id}
                            onClick={() => selectCell(rIdx, colIdx, true)}
                            className={`${bodyVerticalBorderCls} ${bodyBaseBg} ${densityPad} text-center cursor-pointer select-none transition-colors ${
                              leaf.isNumeric ? 'font-mono tabular-nums text-xs' : 'text-xs'
                            } ${leaf.fontBold ? 'font-bold' : ''} ${toneClass} ${getBodyCellCrosshairClass(
                              kind,
                            )}`}
                          >
                            {renderCellContent(leaf, cell)}
                          </td>
                        );
                      })}
                      {table.footerRows.map((fRow, fIdx) => {
                        const colIdx = 2 + table.rows.length + fIdx;
                        const kind = getCrosshairKind(activeCell, rIdx, colIdx);
                        return (
                          <td
                            key={fRow.id}
                            onClick={() => selectCell(rIdx, colIdx, true)}
                            className={`${bodyVerticalBorderCls} bg-slate-50/80 dark:bg-slate-800/40 ${densityPad} text-center font-mono tabular-nums text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(
                              kind,
                            )}`}
                          >
                            {fRow.cells[leaf.key] || opts.emptyCellText}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </AcademicTableViewport>
      );

      return embeddedInCard ? verticalViewport : <AcademicTableCard>{verticalViewport}</AcademicTableCard>;
    }

  // ==================== HORIZONTAL MODE (SEAMLESS SIAKAD ACADEMIC TABLE) ====================
  // Hide No (row_number) column on narrow screens (<640px) to match other SIAKAD academic tables
  const visibleLeafEntries = table.leafColumns
    .map((leaf, origIdx) => ({ leaf, origIdx }))
    .filter(
      ({ leaf }) =>
        !(hideRowNumberCol && table.leafColumns.length > 1 && leaf.sourceType === 'row_number'),
    );
  const visibleLeafColumns = visibleLeafEntries.map((entry) => entry.leaf);
  const origToVisibleIdx = new Map<number, number>();
  visibleLeafEntries.forEach((entry, visIdx) => {
    origToVisibleIdx.set(entry.origIdx, visIdx);
  });

  const visibleHeaderRows = table.headerRows.map((rowCells) =>
    rowCells
      .map((hc) => {
        const mappedIndices: number[] = [];
        for (let i = hc.leafStartIndex; i < hc.leafStartIndex + hc.colSpan; i++) {
          const visIdx = origToVisibleIdx.get(i);
          if (visIdx !== undefined) mappedIndices.push(visIdx);
        }
        if (mappedIndices.length === 0) return null;
        return {
          ...hc,
          leafStartIndex: mappedIndices[0],
          colSpan: mappedIndices.length,
        };
      })
      .filter((hc): hc is NonNullable<typeof hc> => hc !== null),
  );

  const leafCount = visibleLeafColumns.length;
  const rawStickyCount = Math.min(opts.stickyLeftCount, Math.max(0, table.leafColumns.length - 1));
  const stickyCount = Math.min(
    visibleLeafEntries.filter((entry) => entry.origIdx < rawStickyCount).length,
    Math.max(0, leafCount - 1),
  );

  // Responsive effective column widths so sticky identity columns stay sleek on smartphones
  const effectiveWidths = visibleLeafColumns.map((leaf, idx) => {
    if (idx < stickyCount) {
      if (leaf.sourceType === 'row_number') {
        return adaptiveNameTier === 'ultra' ? Math.min(leaf.widthPx, 36) : Math.min(leaf.widthPx, 44);
      }
      if (leaf.sourceType === 'student_name') {
        if (adaptiveNameTier === 'ultra') return Math.min(leaf.widthPx, 132);
        if (adaptiveNameTier === 'compact') return Math.min(leaf.widthPx, 176);
      }
    }
    return leaf.widthPx;
  });

  const stickyLeftOffsets: number[] = [];
  let runningLeft = 0;
  for (let i = 0; i < stickyCount; i++) {
    stickyLeftOffsets.push(runningLeft);
    runningLeft += effectiveWidths[i];
  }

  const rawFirstNumericIdx = visibleLeafColumns.findIndex((c) => c.isNumeric);
  const firstNumericIdx = rawFirstNumericIdx > 0 ? rawFirstNumericIdx : Math.max(1, stickyCount);
  const footerPinnedSpan =
    stickyCount > 0 ? Math.min(stickyCount, firstNumericIdx) : 0;
  const footerExtraLabelSpan = Math.max(0, firstNumericIdx - footerPinnedSpan);

  const horizontalViewport = (
    <AcademicTableViewport ref={scrollRef} height={viewportHeightPreset}>
      <table className={ACADEMIC_TABLE_TOKENS.tableFixed}>
        <colgroup>
          {visibleLeafColumns.map((leaf, idx) => (
            <col key={leaf.key} style={{ width: `${effectiveWidths[idx]}px` }} />
          ))}
        </colgroup>

        <thead className={ACADEMIC_TABLE_TOKENS.thead}>
          {visibleHeaderRows.map((rowCells, depthIdx) => (
            <tr key={`hdr_row_${depthIdx}`}>
                {rowCells.map((hc) => {
                  // Only pin a header cell horizontally if its entire span lies strictly inside stickyCount
                  const endsAt = hc.leafStartIndex + hc.colSpan - 1;
                  const isRightmostCol = endsAt === leafCount - 1;
                  const isStickyHoriz = stickyCount > 0 && endsAt < stickyCount;
                  const isLastSticky = isStickyHoriz && endsAt === stickyCount - 1;
                  const leftPx = isStickyHoriz ? stickyLeftOffsets[hc.leafStartIndex] : undefined;
                  const spanWidthPx = effectiveWidths
                    .slice(hc.leafStartIndex, hc.leafStartIndex + hc.colSpan)
                    .reduce((sum, w) => sum + w, 0);
                  const colorCls = getOpaqueHeaderClasses(
                    hc.highlight,
                    depthIdx,
                    hc.isStackedSubHeader,
                  );
                  const inCrosshair = isColumnInCrosshair(activeCell, hc.leafStartIndex, endsAt);
                  const isIdentityAlignLeft =
                    hc.colSpan === 1 &&
                    visibleLeafColumns[hc.leafStartIndex]?.sourceType === 'student_name';

                  return (
                    <th
                      key={hc.key}
                      colSpan={hc.colSpan}
                      rowSpan={hc.rowSpan}
                      style={{
                        width: isStickyHoriz ? `${spanWidthPx}px` : undefined,
                        minWidth: isStickyHoriz ? `${spanWidthPx}px` : undefined,
                        maxWidth: isStickyHoriz ? `${spanWidthPx}px` : undefined,
                        left: leftPx !== undefined ? `${leftPx}px` : undefined,
                      }}
                      className={`${headerCellBottomCls} ${
                        isRightmostCol ? '' : headerCellRightCls
                      } ${colorCls} ${headerPad} ${
                        isIdentityAlignLeft ? 'text-left' : 'text-center'
                      } align-middle whitespace-normal break-words leading-snug transition-colors ${
                        hc.isStackedSubHeader
                          ? 'font-normal text-[11px] tracking-normal'
                          : opts.headerUppercase
                            ? 'font-semibold uppercase text-[10.5px] tracking-wide'
                            : 'font-semibold text-xs tracking-tight'
                      } ${isStickyHoriz ? 'sticky z-30' : 'relative z-20'} ${
                        isLastSticky ? 'sticky-col-shadow' : ''
                      } ${getReportCardHeaderCrosshairClass(inCrosshair, hc.highlight === 'primary')}`}
                    >
                      {hc.label || '\u00A0'}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>

          <tbody>
            {table.rows.length === 0 ? (
              <tr>
                <td
                  colSpan={Math.max(1, leafCount)}
                  className="px-4 py-12 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900"
                >
                  Tidak ada data siswa yang cocok dengan filter saat ini.
                </td>
              </tr>
            ) : (
              table.rows.map((row, rIdx) => {
                return (
                  <tr key={row.student.id} className={ACADEMIC_TABLE_TOKENS.row}>
                    {visibleLeafColumns.map((leaf, cIdx) => {
                      const cell = row.cells[leaf.key];
                      const isStickyCol = cIdx < stickyCount;
                      const isLastSticky = isStickyCol && cIdx === stickyCount - 1;
                      const isPrimary = leaf.highlight === 'primary';
                      const isSubtle = leaf.highlight === 'subtle';
                      const kind = getCrosshairKind(activeCell, rIdx, cIdx);
                      const colWidth = effectiveWidths[cIdx];

                      const alignClass =
                        leaf.align === 'left'
                          ? 'text-left'
                          : leaf.align === 'right'
                            ? 'text-right'
                            : 'text-center';

                      // 100% opaque backgrounds on sticky cells (including hover) so scrolled content never bleeds through
                      const stickyFallbackBg = isPrimary
                        ? 'bg-[#effaf8] dark:bg-[#102728] group-hover:bg-[#e6f7f4] dark:group-hover:bg-[#133233]'
                        : isSubtle
                          ? 'bg-[#f8fafc] dark:bg-[#131d2d] group-hover:bg-[#f1f5f9] dark:group-hover:bg-[#182336]'
                          : 'bg-white dark:bg-slate-900 group-hover:bg-[#f8fafc] dark:group-hover:bg-[#172133]';

                      const nonStickyBaseBg = isPrimary
                        ? 'bg-teal-50/45 dark:bg-teal-950/25'
                        : isSubtle
                          ? 'bg-slate-50/55 dark:bg-slate-800/25'
                          : '';

                      const cellBgClass = isStickyCol
                        ? getOpaqueStickyCrosshairClasses(kind, stickyFallbackBg)
                        : `${nonStickyBaseBg} ${getBodyCellCrosshairClass(kind)}`;

                      const toneClass =
                        leaf.sourceType === 'row_number'
                          ? 'text-slate-500 dark:text-slate-400 font-mono text-xs'
                          : leaf.sourceType === 'student_name'
                            ? 'font-semibold text-slate-900 dark:text-slate-100'
                            : cell?.tone === 'fail'
                              ? 'text-rose-700 dark:text-rose-400 font-semibold'
                              : cell?.tone === 'pass'
                                ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                : cell?.tone === 'primary'
                                  ? 'text-teal-800 dark:text-teal-300 font-bold'
                                  : cell?.tone === 'muted'
                                    ? 'text-slate-400 dark:text-slate-500 font-normal'
                                    : leaf.isNumeric
                                      ? 'text-slate-900 dark:text-slate-100 font-semibold'
                                      : 'text-slate-700 dark:text-slate-200';

                      const wrapClass = leaf.textWrap
                        ? 'whitespace-normal break-words'
                        : 'truncate';

                      const rightBorderCls = isStickyCol
                        ? stickyRightBorderCls
                        : bodyVerticalBorderCls;

                      const isNonHighlightable =
                        leaf.sourceType === 'student_name' || leaf.sourceType === 'row_number';

                      return (
                        <td
                          key={leaf.key}
                          onClick={
                            isNonHighlightable
                              ? undefined
                              : () => selectCell(rIdx, cIdx, true)
                          }
                          style={{
                            width: `${colWidth}px`,
                            minWidth: `${colWidth}px`,
                            maxWidth: `${colWidth}px`,
                            left: isStickyCol ? `${stickyLeftOffsets[cIdx]}px` : undefined,
                          }}
                          title={!leaf.textWrap && cell?.display ? cell.display : undefined}
                          className={`${rightBorderCls} ${densityPad} ${alignClass} ${cellBgClass} ${toneClass} ${wrapClass} ${
                            isNonHighlightable ? 'cursor-default' : 'cursor-pointer'
                          } select-none transition-colors ${
                            isStickyCol ? 'sticky z-10' : ''
                          } ${isLastSticky ? 'sticky-col-shadow' : ''} ${
                            leaf.isNumeric ? 'font-mono tabular-nums text-xs' : ''
                          } ${leaf.fontBold ? 'font-bold' : ''}`}
                        >
                          {renderCellContent(leaf, cell)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>

          {table.footerRows.length > 0 && table.rows.length > 0 && (
            <tfoot>
              {table.footerRows.map((fRow, fIdx) => {
                const topBorderCls =
                  fIdx === 0
                    ? 'border-t border-t-slate-200 dark:border-t-slate-700'
                    : 'border-t border-t-slate-100 dark:border-t-slate-800';

                return (
                  <tr key={fRow.id}>
                    {footerPinnedSpan > 0 ? (
                      <>
                        <td
                          colSpan={footerPinnedSpan}
                          style={{ left: '0px' }}
                          className={`sticky z-10 ${topBorderCls} border-b border-slate-100 dark:border-slate-800 ${stickyRightBorderCls} sticky-col-shadow bg-[#f8fafc] dark:bg-[#111927] ${densityPad} text-right text-[11px] font-semibold tracking-wide text-slate-600 dark:text-slate-300`}
                        >
                          {fRow.label}
                        </td>
                        {footerExtraLabelSpan > 0 && (
                          <td
                            colSpan={footerExtraLabelSpan}
                            className={`${topBorderCls} border-b border-slate-100 dark:border-slate-800 ${bodyVerticalBorderCls} bg-[#fbfcfd] dark:bg-[#0f1726] ${densityPad}`}
                          />
                        )}
                      </>
                    ) : (
                      <td
                        colSpan={firstNumericIdx}
                        className={`${topBorderCls} border-b border-slate-100 dark:border-slate-800 ${bodyVerticalBorderCls} bg-[#f8fafc] dark:bg-[#111927] ${densityPad} text-right text-[11px] font-semibold tracking-wide text-slate-600 dark:text-slate-300`}
                      >
                        {fRow.label}
                      </td>
                    )}

                    {visibleLeafColumns.slice(firstNumericIdx).map((leaf, offsetIdx) => {
                      const absColIdx = firstNumericIdx + offsetIdx;
                      const inCol = isColumnInCrosshair(activeCell, absColIdx);
                      return (
                        <td
                          key={leaf.key}
                          className={`${topBorderCls} border-b border-slate-100 dark:border-slate-800 ${bodyVerticalBorderCls} ${densityPad} text-center font-mono tabular-nums text-xs font-bold transition-colors ${
                            inCol
                              ? 'bg-[#e6f7f4] dark:bg-[#102d2c] text-teal-900 dark:text-teal-100'
                              : leaf.highlight === 'primary'
                                ? 'bg-[#effaf8] dark:bg-[#102728] text-teal-800 dark:text-teal-200'
                                : 'bg-[#fbfcfd] dark:bg-[#0f1726] text-slate-800 dark:text-slate-100'
                          }`}
                        >
                          {fRow.cells[leaf.key] || ''}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tfoot>
          )}
        </table>
      </AcademicTableViewport>
    );

  return embeddedInCard ? horizontalViewport : <AcademicTableCard>{horizontalViewport}</AcademicTableCard>;
}

// ==================== MAIN REPORT CARD MODULE ====================

export const ReportCardModule: React.FC<Props> = ({
  isAdmin,
  schoolClass,
  subject,
  students,
  chapters,
  activities,
  grades,
  sessions,
  weights,
  teacherName,
  onSubjectNonTestSourceUpdated,
  onSubjectReportFormatUpdated,
  embedded = false,
  externalSearchQuery,
  preloadedFormats,
  loadingPreloadedFormats,
  preferredFormatId,
}) => {
  const { requestDelete } = useDeleteConfirm();
  const effectiveIsAdmin = !embedded && isAdmin;

  const [fetchedFormats, setFetchedFormats] = useState<SchoolReportCardFormat[]>([]);
  const [loadingFetchedFormats, setLoadingFetchedFormats] = useState(!embedded);
  const [schoolExcelFormats, setSchoolExcelFormats] = useState<SchoolExcelFormat[]>([]);
  const [selectedFormatId, setSelectedFormatId] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const formats = preloadedFormats ?? fetchedFormats;
  const loadingFormats =
    loadingPreloadedFormats !== undefined ? loadingPreloadedFormats : loadingFetchedFormats;
  const isInitialFormatsLoading = loadingFormats && formats.length === 0;
  const showFormatSkeleton = useDelayedLoading(isInitialFormatsLoading, 160);

  // Teacher Non-Tes source selection (synchronized with subject.nonTestSource, nonTestActivityIds & Firestore)
  const { sumatifLmPracticeActs, formatifPracticeActs, manualEligibleActs } = useMemo(
    () => getNonTestEligiblePools(activities),
    [activities],
  );

  const [selectedNonTestSource, setSelectedNonTestSource] = useState<TeacherNonTestSourceType>(() =>
    resolveDefaultNonTestSource(activities, subject?.nonTestSource),
  );
  const [selectedNonTestActivityIds, setSelectedNonTestActivityIds] = useState<
    string[] | undefined
  >(() => subject?.nonTestActivityIds);

  useEffect(() => {
    setSelectedNonTestSource(resolveDefaultNonTestSource(activities, subject?.nonTestSource));
    setSelectedNonTestActivityIds(subject?.nonTestActivityIds);
  }, [subject?.id, subject?.nonTestSource, subject?.nonTestActivityIds, activities]);

  const effectiveNonTestSource = useMemo<TeacherNonTestSourceType>(
    () => resolveDefaultNonTestSource(activities, selectedNonTestSource),
    [selectedNonTestSource, activities],
  );

  const effectiveManualNonTestIds = useMemo(
    () => resolveEffectiveNonTestActivityIds(activities, selectedNonTestActivityIds),
    [activities, selectedNonTestActivityIds],
  );

  const handleNonTestSourceChange = (nextVal: string) => {
    if (
      nextVal !== 'sumatif_lm_practice_avg' &&
      nextVal !== 'formatif_practice_avg' &&
      nextVal !== 'manual_activities' &&
      nextVal !== 'empty'
    ) {
      return;
    }
    const nextSrc: TeacherNonTestSourceType = nextVal;
    if (nextSrc === 'sumatif_lm_practice_avg' && sumatifLmPracticeActs.length === 0) return;
    if (nextSrc === 'formatif_practice_avg' && formatifPracticeActs.length === 0) return;
    if (nextSrc === 'manual_activities' && manualEligibleActs.length === 0) return;

    const nextIds =
      nextSrc === 'manual_activities'
        ? resolveEffectiveNonTestActivityIds(activities, selectedNonTestActivityIds)
        : selectedNonTestActivityIds;

    setSelectedNonTestSource(nextSrc);
    if (nextSrc === 'manual_activities') {
      setSelectedNonTestActivityIds(nextIds);
    }
    if (!embedded && schoolClass?.id && subject?.id) {
      onSubjectNonTestSourceUpdated?.(nextSrc, nextSrc === 'manual_activities' ? nextIds : undefined);
      void updateSubjectNonTestSource(
        schoolClass,
        subject,
        nextSrc,
        nextSrc === 'manual_activities' ? nextIds : undefined,
      );
    }
  };

  const handleManualNonTestActivityIdsChange = (nextIds: string[]) => {
    setSelectedNonTestActivityIds(nextIds);
    setSelectedNonTestSource('manual_activities');
    if (!embedded && schoolClass?.id && subject?.id) {
      onSubjectNonTestSourceUpdated?.('manual_activities', nextIds);
      void updateSubjectNonTestSource(schoolClass, subject, 'manual_activities', nextIds);
    }
  };

  const effectiveSubject = useMemo<Subject | null>(
    () =>
      subject
        ? {
            ...subject,
            nonTestSource: effectiveNonTestSource,
            nonTestActivityIds: effectiveManualNonTestIds,
          }
        : null,
    [subject, effectiveNonTestSource, effectiveManualNonTestIds],
  );

  // View filters
  const [searchQuery, setSearchQuery] = useState('');
  const filterTabsId = useId();
  const [statusFilter, setStatusFilter] = useState<'all' | 'passed' | 'failed' | 'ungraded'>('all');
  const [originClassFilter, setOriginClassFilter] = useState<string>('ALL');
  const [exportingExcel, setExportingExcel] = useState(false);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);

  // Admin Builder state
  const [builderOpen, setBuilderOpen] = useState(false);
  const [draft, setDraft] = useState<FormatDraft | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [expandedColId, setExpandedColId] = useState<string | null>(null);
  const [showBuilderPreview, setShowBuilderPreview] = useState(true);
  const [showAdvancedSettings, setShowAdvancedSettings] = useState(false);

  const loadFormats = async (force = false) => {
    if (embedded && preloadedFormats !== undefined) return;
    setLoadingFetchedFormats(true);
    try {
      const list = await listSchoolReportCardFormats(effectiveIsAdmin, force);
      setFetchedFormats(list);
      setSelectedFormatId((prev) => {
        if (!embedded && subject?.reportFormatId && list.some((f) => f.id === subject.reportFormatId)) {
          return subject.reportFormatId;
        }
        if (preferredFormatId && list.some((f) => f.id === preferredFormatId)) {
          return preferredFormatId;
        }
        if (prev && list.some((f) => f.id === prev)) return prev;
        try {
          const stored = localStorage.getItem(LAST_FORMAT_STORAGE_KEY);
          if (stored && list.some((f) => f.id === stored)) return stored;
        } catch {
          // ignore
        }
        return list[0]?.id || '';
      });
    } catch {
      setStatusMessage({ type: 'error', text: 'Gagal memuat daftar format nilai rapor sekolah.' });
    } finally {
      setLoadingFetchedFormats(false);
    }
  };

  useEffect(() => {
    if (embedded && preloadedFormats !== undefined) return;
    void loadFormats(false);
  }, [effectiveIsAdmin, embedded, preloadedFormats !== undefined]);

  // Synchronize selectedFormatId when switching subjects (teacher) or when preferredFormatId updates (shared link)
  useEffect(() => {
    if (formats.length === 0) return;
    if (embedded) {
      if (preferredFormatId && formats.some((f) => f.id === preferredFormatId)) {
        setSelectedFormatId(preferredFormatId);
      }
      return;
    }
    if (subject?.reportFormatId && formats.some((f) => f.id === subject.reportFormatId)) {
      setSelectedFormatId(subject.reportFormatId);
    }
  }, [embedded, preferredFormatId, subject?.id, subject?.reportFormatId, formats]);

  const handleFormatChange = (nextFormatId: string) => {
    setSelectedFormatId(nextFormatId);
    if (!embedded && nextFormatId && schoolClass?.id && subject?.id) {
      onSubjectReportFormatUpdated?.(nextFormatId);
      void updateSubjectReportFormatId(schoolClass, subject, nextFormatId);
    }
  };

  // Preload configured Ekspor Excel templates for teacher/admin so the Excel button downloads the original template
  useEffect(() => {
    if (embedded) return;
    let cancelled = false;
    void (async () => {
      try {
        const list = await listSchoolExcelFormats(effectiveIsAdmin);
        if (!cancelled) {
          setSchoolExcelFormats(list);
        }
      } catch {
        // Silently defer error until user clicks Excel export
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [effectiveIsAdmin, embedded]);

  useEffect(() => {
    if (!effectiveIsAdmin && builderOpen) {
      setBuilderOpen(false);
      setDraft(null);
    }
  }, [effectiveIsAdmin, builderOpen]);

  useEffect(() => {
    if (selectedFormatId && !embedded) {
      try {
        localStorage.setItem(LAST_FORMAT_STORAGE_KEY, selectedFormatId);
      } catch {
        // ignore
      }
    }
  }, [selectedFormatId, embedded]);

  const activeFormat = useMemo(() => {
    if (formats.length === 0) return null;
    if (embedded && preferredFormatId) {
      const pref = formats.find((f) => f.id === preferredFormatId);
      if (pref) return pref;
    }
    if (selectedFormatId) {
      const exact = formats.find((f) => f.id === selectedFormatId);
      if (exact) return exact;
    }
    if (preferredFormatId) {
      const pref = formats.find((f) => f.id === preferredFormatId);
      if (pref) return pref;
    }
    return formats[0] || null;
  }, [formats, embedded, selectedFormatId, preferredFormatId]);

  const originClassOptions = useMemo(() => {
    const set = new Set<string>();
    students.forEach((s) => {
      if (s.className && s.className.trim()) set.add(s.className.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [students]);

  useEffect(() => {
    if (originClassFilter !== 'ALL' && !originClassOptions.includes(originClassFilter)) {
      setOriginClassFilter('ALL');
    }
  }, [originClassOptions, originClassFilter]);

  const fullComputedTable = useMemo(() => {
    if (!activeFormat || !schoolClass || !effectiveSubject) return null;
    return buildReportCardTable({
      format: activeFormat,
      schoolClass,
      subject: effectiveSubject,
      students,
      chapters,
      activities,
      grades,
      sessions,
      weights,
    });
  }, [activeFormat, schoolClass, effectiveSubject, students, chapters, activities, grades, sessions, weights]);

  const effectiveSearchQuery =
    externalSearchQuery !== undefined ? externalSearchQuery : searchQuery;

  const baseFilteredRows = useMemo(() => {
    if (!fullComputedTable) return [];
    const q = effectiveSearchQuery.trim().toLowerCase();
    return fullComputedTable.rows.filter((r) => {
      if (originClassFilter !== 'ALL' && (r.student.className || '') !== originClassFilter) {
        return false;
      }
      if (q) {
        const hay = `${r.student.name} ${r.student.nis} ${r.student.className || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [fullComputedTable, effectiveSearchQuery, originClassFilter]);

  const statusFilterCounts = useMemo(() => {
    let passed = 0;
    let failed = 0;
    let ungraded = 0;
    baseFilteredRows.forEach((r) => {
      if (r.passed === true) passed += 1;
      else if (r.passed === false) failed += 1;
      if (r.primaryScore === null) ungraded += 1;
    });
    return {
      all: baseFilteredRows.length,
      passed,
      failed,
      ungraded,
    };
  }, [baseFilteredRows]);

  const filteredTable = useMemo(() => {
    if (!fullComputedTable) return null;
    const filteredRows = baseFilteredRows.filter((r) => {
      if (statusFilter === 'passed' && r.passed !== true) return false;
      if (statusFilter === 'failed' && r.passed !== false) return false;
      if (statusFilter === 'ungraded' && r.primaryScore !== null) return false;
      return true;
    });
    return {
      ...fullComputedTable,
      rows: filteredRows,
    };
  }, [fullComputedTable, baseFilteredRows, statusFilter]);

  const builderPreviewTable = useMemo(() => {
    if (!draft) return null;
    const useRealData = Boolean(schoolClass && effectiveSubject && students.length > 0);
    const previewFormat: SchoolReportCardFormat = {
      ...draft,
      id: draft.id || 'preview_draft',
      createdBy: '',
    };
    return buildReportCardTable({
      format: previewFormat,
      schoolClass: useRealData ? schoolClass : null,
      subject: useRealData ? effectiveSubject : null,
      students: useRealData ? students.slice(0, 8) : PREVIEW_SAMPLE_STUDENTS,
      chapters: useRealData ? chapters : PREVIEW_SAMPLE_CHAPTERS,
      activities: useRealData ? activities : PREVIEW_SAMPLE_ACTIVITIES,
      grades: useRealData ? grades : PREVIEW_SAMPLE_GRADES,
      sessions: useRealData ? sessions : PREVIEW_SAMPLE_SESSIONS,
      weights,
    });
  }, [draft, schoolClass, effectiveSubject, students, chapters, activities, grades, sessions, weights]);

  const formulaCandidateRefs = useMemo(
    () => (draft ? collectFormulaCandidateRefs(draft.columns) : []),
    [draft],
  );

  const draftOptions = useMemo(
    () => resolveTableOptions(draft?.tableOptions),
    [draft?.tableOptions],
  );

  const formatDropdownOptions = useMemo(
    () =>
      formats.map((f) => {
        const cleanSchool = (f.schoolName || '').trim();
        return {
          value: f.id,
          label: cleanSchool ? `${f.name} — ${cleanSchool}` : f.name,
          sublabel: effectiveIsAdmin
            ? f.publishedForTeachers
              ? 'Publik untuk Guru'
              : 'Draf Admin'
            : undefined,
        };
      }),
    [formats, effectiveIsAdmin],
  );

  const nonTestDropdownOptions = useMemo(
    () => buildNonTestSourceOptions(activities),
    [activities],
  );

  // ==================== ADMIN BUILDER HANDLERS ====================

  const updateDraftOptions = (patch: Partial<ReportCardTableOptions>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const current = resolveTableOptions(prev.tableOptions);
      return {
        ...prev,
        tableOptions: {
          ...current,
          ...patch,
          predicateRules: patch.predicateRules
            ? { ...current.predicateRules, ...patch.predicateRules }
            : current.predicateRules,
        },
      };
    });
  };

  const openBuilderForNew = (preset: 'kurmer' | 'multilevel' | 'weighted' | 'vertical' | 'blank') => {
    if (!isAdmin) return;
    let base: FormatDraft;
    const defaultSchool = formats[0]?.schoolName || '';
    if (preset === 'kurmer') base = createKurikulumMerdekaStarterFormat(defaultSchool);
    else if (preset === 'multilevel') base = createMultiLevelStarterFormat(defaultSchool);
    else if (preset === 'weighted') base = createWeightedRecapStarterFormat(defaultSchool);
    else if (preset === 'vertical') base = createVerticalStarterFormat(defaultSchool);
    else {
      base = {
        name: 'Format Nilai Rapor Bebas',
        schoolName: defaultSchool,
        description: '',
        direction: 'horizontal',
        roundingMode: 'integer',
        kkmOverride: null,
        primaryScoreColumnKey: '',
        publishedForTeachers: false,
        tableOptions: resolveTableOptions({ stickyLeftCount: 2 }),
        columns: [
          { id: 'col_no', label: 'No', kind: 'leaf', autoExpand: 'none', sourceType: 'row_number', align: 'center', widthPx: 48 },
          { id: 'col_nama', label: 'Nama Siswa', kind: 'leaf', autoExpand: 'none', sourceType: 'student_name', align: 'left', widthPx: 210 },
          { id: 'col_nilai_akhir', label: 'Nilai Rapor', kind: 'leaf', autoExpand: 'none', sourceType: 'daily_avg', align: 'center', widthPx: 96, highlight: 'primary' },
        ],
        footerRows: [{ id: 'f_avg', label: 'Rata-rata Kelas', aggregation: 'class_avg' }],
      };
    }
    setDraft(base);
    setExpandedColId(base.columns[base.columns.length - 1]?.id || null);
    setBuilderOpen(true);
    setStatusMessage(null);
  };

  const openBuilderForEdit = (fmt: SchoolReportCardFormat) => {
    if (!isAdmin) return;
    const cloned: FormatDraft = JSON.parse(JSON.stringify(fmt));
    cloned.tableOptions = resolveTableOptions(cloned.tableOptions);
    setDraft(cloned);
    setExpandedColId(cloned.columns[0]?.id || null);
    setBuilderOpen(true);
    setStatusMessage(null);
  };

  const openBuilderForDuplicate = (fmt: SchoolReportCardFormat) => {
    if (!isAdmin) return;
    const cloned: FormatDraft = JSON.parse(JSON.stringify(fmt));
    delete cloned.id;
    cloned.name = `${fmt.name} (Salinan)`;
    cloned.publishedForTeachers = false;
    cloned.tableOptions = resolveTableOptions(cloned.tableOptions);
    setDraft(cloned);
    setExpandedColId(cloned.columns[0]?.id || null);
    setBuilderOpen(true);
    setStatusMessage(null);
  };

  const handleSaveDraft = async () => {
    if (!isAdmin || !draft) return;
    if (!draft.name.trim()) {
      setStatusMessage({ type: 'error', text: 'Nama format nilai rapor wajib diisi.' });
      return;
    }
    if (draft.columns.length === 0) {
      setStatusMessage({ type: 'error', text: 'Tambahkan minimal 1 kolom pada tabel format nilai rapor.' });
      return;
    }
    setSavingDraft(true);
    setStatusMessage(null);
    try {
      const savedId = await saveSchoolReportCardFormat(draft);
      await loadFormats(true);
      setSelectedFormatId(savedId);
      setDraft((prev) => (prev ? { ...prev, id: savedId } : prev));
      setStatusMessage({
        type: 'success',
        text: draft.publishedForTeachers
          ? 'Format resmi nilai rapor berhasil disimpan & dipublikasikan untuk guru.'
          : 'Draf format nilai rapor berhasil disimpan (hanya terlihat oleh Admin).',
      });
    } catch {
      setStatusMessage({ type: 'error', text: 'Gagal menyimpan format nilai rapor. Periksa izin Admin & koneksi.' });
    } finally {
      setSavingDraft(false);
    }
  };

  const handleDeleteFormat = (fmt: SchoolReportCardFormat) => {
    if (!isAdmin) return;
    requestDelete({
      key: `rc_format_${fmt.id}`,
      title: 'Hapus Format Nilai Rapor',
      targetLabel: fmt.name,
      description: 'Format resmi sekolah ini akan dihapus permanen dari daftar format nilai rapor.',
      onConfirm: async () => {
        await deleteSchoolReportCardFormat(fmt.id);
        await loadFormats(true);
        if (draft?.id === fmt.id) {
          setDraft(null);
          setBuilderOpen(false);
        }
        setStatusMessage({ type: 'success', text: `Format "${fmt.name}" telah dihapus.` });
      },
    });
  };

  const handleUpdateNode = (nodeId: string, patch: Partial<ReportCardColumnDef>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        columns: updateNodeInTree(prev.columns, nodeId, (node) => ({ ...node, ...patch })),
      };
    });
  };

  const handleRenameNodeId = (oldId: string, rawNewId: string, isGroup: boolean) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const nextId = sanitizeIdentifier(rawNewId, isGroup ? 'grp' : 'col');
      if (nextId === oldId) return prev;
      const allIds = collectAllColumnIds(prev.columns);
      if (allIds.has(nextId)) return prev;
      if (expandedColId === oldId) setExpandedColId(nextId);
      return {
        ...prev,
        primaryScoreColumnKey:
          prev.primaryScoreColumnKey === oldId ? nextId : prev.primaryScoreColumnKey,
        columns: updateNodeInTree(prev.columns, oldId, (node) => ({ ...node, id: nextId })),
      };
    });
  };

  const handleMoveNode = (nodeId: string, delta: -1 | 1) => {
    setDraft((prev) => (prev ? { ...prev, columns: moveNodeInTree(prev.columns, nodeId, delta) } : prev));
  };

  const handleDuplicateNode = (nodeId: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const res = duplicateNodeInTree(prev.columns, nodeId);
      if (res.createdId) setExpandedColId(res.createdId);
      return { ...prev, columns: res.next };
    });
  };

  const handleRemoveNode = (nodeId: string) => {
    setDraft((prev) => (prev ? { ...prev, columns: removeNodeInTree(prev.columns, nodeId) } : prev));
  };

  const addTopLevelColumn = (kind: 'leaf' | 'group') => {
    setDraft((prev) => {
      if (!prev) return prev;
      const idx = prev.columns.length + 1;
      const id = createClientId(kind === 'group' ? 'grp' : 'col').slice(0, 18);
      const newCol: ReportCardColumnDef =
        kind === 'group'
          ? {
              id,
              label: `Grup Header ${idx}`,
              kind: 'group',
              autoExpand: 'none',
              sourceType: 'manual_text',
              align: 'center',
              widthPx: 90,
              highlight: 'none',
              subColumns: [
                {
                  id: createClientId('sub').slice(0, 18),
                  label: 'Sub-Kolom 1',
                  kind: 'leaf',
                  autoExpand: 'none',
                  sourceType: 'daily_avg',
                  align: 'center',
                  widthPx: 82,
                },
                {
                  id: createClientId('sub').slice(0, 18),
                  label: 'Sub-Kolom 2',
                  kind: 'leaf',
                  autoExpand: 'none',
                  sourceType: 'mid_avg',
                  align: 'center',
                  widthPx: 82,
                },
              ],
            }
          : {
              id,
              label: `Kolom ${idx}`,
              kind: 'leaf',
              autoExpand: 'none',
              sourceType: 'formula_avg',
              formulaTargets: [],
              align: 'center',
              widthPx: 90,
              highlight: 'none',
            };
      setExpandedColId(id);
      return { ...prev, columns: [...prev.columns, newCol] };
    });
  };

  const addChildToGroup = (parentGroupId: string, childKind: 'leaf' | 'group') => {
    const newId = createClientId(childKind === 'group' ? 'sgrp' : 'sub').slice(0, 18);
    const child: ReportCardColumnDef =
      childKind === 'group'
        ? {
            id: newId,
            label: 'Sub-Grup Baru',
            kind: 'group',
            autoExpand: 'none',
            sourceType: 'manual_text',
            align: 'center',
            widthPx: 88,
            subColumns: [
              {
                id: createClientId('sub').slice(0, 18),
                label: 'Sub-Kolom A',
                kind: 'leaf',
                autoExpand: 'none',
                sourceType: 'daily_avg',
                align: 'center',
                widthPx: 80,
              },
            ],
          }
        : {
            id: newId,
            label: 'Sub-Kolom Baru',
            kind: 'leaf',
            autoExpand: 'none',
            sourceType: 'daily_avg',
            align: 'center',
            widthPx: 84,
            highlight: 'none',
          };
    setDraft((prev) =>
      prev ? { ...prev, columns: addChildToGroupInTree(prev.columns, parentGroupId, child) } : prev,
    );
    setExpandedColId(newId);
  };

  const toggleFormulaTarget = (
    currentTargets: string[] | undefined,
    targetId: string,
    onUpdate: (nextTargets: string[]) => void,
  ) => {
    const arr = currentTargets || [];
    if (arr.includes(targetId)) {
      onUpdate(arr.filter((t) => t !== targetId));
    } else {
      onUpdate([...arr, targetId]);
    }
  };

  const addFooterRow = () => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        footerRows: [
          ...prev.footerRows,
          { id: createClientId('ft').slice(0, 16), label: 'Rata-rata Kelas', aggregation: 'class_avg' },
        ],
      };
    });
  };

  const updateFooterRow = (rowId: string, patch: Partial<ReportCardFooterRowDef>) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            footerRows: prev.footerRows.map((f) => (f.id === rowId ? { ...f, ...patch } : f)),
          }
        : prev,
    );
  };

  const removeFooterRow = (rowId: string) => {
    setDraft((prev) =>
      prev ? { ...prev, footerRows: prev.footerRows.filter((f) => f.id !== rowId) } : prev,
    );
  };

  // ==================== EXPORT HANDLERS ====================

  const handleExportExcel = async () => {
    if (!schoolClass || !effectiveSubject) return;
    setExportingExcel(true);
    setStatusMessage(null);
    try {
      const [cloudFiles, cloudPresets] = await Promise.all([
        listExcelTemplateFiles().catch(() => []),
        listGlobalExcelMappingPresets().catch(() => []),
      ]);
      const cloudFileMap = new Map(cloudFiles.map((f) => [f.id, f]));
      const pairedCloudCombos = cloudPresets
        .filter(
          (p) =>
            Boolean(p.templateFileId) &&
            cloudFileMap.has(p.templateFileId!) &&
            Array.isArray(p.mappings) &&
            p.mappings.length > 0,
        )
        .sort((a, b) => {
          if (Boolean(a.isDefaultForFile) !== Boolean(b.isDefaultForFile)) {
            return a.isDefaultForFile ? -1 : 1;
          }
          return a.name.localeCompare(b.name, 'id');
        });

      const targetSchoolLower = (activeFormat?.schoolName || '').trim().toLowerCase();
      let rawBuffer: ArrayBuffer;
      let resolvedSheetName = '';
      let resolvedMappings: ExcelColumnMapping[] = [];
      let resolvedStartRow = 2;
      let resolvedMatchByColumn = '';
      let resolvedFormatLabel = 'File Excel Patokan';

      if (pairedCloudCombos.length > 0) {
        const matchedCombo =
          (targetSchoolLower
            ? pairedCloudCombos.find((p) => {
                const f = cloudFileMap.get(p.templateFileId!);
                return (
                  p.name.trim().toLowerCase().includes(targetSchoolLower) ||
                  (f?.name || '').trim().toLowerCase().includes(targetSchoolLower)
                );
              })
            : undefined) || pairedCloudCombos[0];
        const matchedFile = cloudFileMap.get(matchedCombo.templateFileId!)!;
        rawBuffer = await loadExcelTemplateFileBuffer(matchedFile);
        resolvedSheetName = matchedCombo.sheetName || matchedFile.defaultSheetName || '';
        resolvedMappings = matchedCombo.mappings || [];
        resolvedStartRow = matchedCombo.startRow || 2;
        resolvedMatchByColumn = matchedCombo.matchByColumn || '';
        resolvedFormatLabel = `${matchedFile.name} — ${matchedCombo.name}`;
      } else {
        let availableExcelFormats = schoolExcelFormats;
        if (availableExcelFormats.length === 0) {
          availableExcelFormats = await listSchoolExcelFormats(effectiveIsAdmin);
          setSchoolExcelFormats(availableExcelFormats);
        }

        const validExcelFormats = availableExcelFormats.filter(
          (f) => hasSchoolExcelFormatFile(f) && Array.isArray(f.mappings) && f.mappings.length > 0,
        );

        if (validExcelFormats.length === 0) {
          setStatusMessage({
            type: 'error',
            text: 'File Excel patokan & preset target sel belum diatur pada menu Ekspor Excel. Silakan unggah file patokan dan tautkan preset target sel terlebih dahulu di menu Ekspor Excel.',
          });
          return;
        }

        const targetExcelFormat =
          (targetSchoolLower
            ? validExcelFormats.find(
                (f) => (f.schoolName || '').trim().toLowerCase() === targetSchoolLower,
              )
            : undefined) || validExcelFormats[0];

        rawBuffer = await loadSchoolExcelFormatBuffer(targetExcelFormat);
        resolvedSheetName = targetExcelFormat.sheetName || '';
        resolvedMappings = targetExcelFormat.mappings || [];
        resolvedStartRow = targetExcelFormat.startRow || 2;
        resolvedMatchByColumn = targetExcelFormat.matchByColumn || '';
        resolvedFormatLabel = targetExcelFormat.schoolName || targetExcelFormat.fileName || 'Format Excel Sekolah';
      }

      const indexed = await indexWorkbookBuffer(rawBuffer);
      const defaultSheet = resolvedSheetName || indexed.sheetNames[0] || '';
      const kkmVal = effectiveSubject.kkm || 75;

      const studentComputedMap = computeStudentExcelMetrics({
        students,
        chapters,
        activities,
        grades,
        sessions,
        weights,
        kkm: kkmVal,
        subjectName: effectiveSubject.name,
        defaultClassName: schoolClass.name,
        defaultMajorName: schoolClass.majorName || '',
      });

      const allSheetInjections = computeAllWorkbookInjections({
        mappings: resolvedMappings,
        sheetNames: indexed.sheetNames,
        defaultSheet,
        selectedSheet: defaultSheet,
        sheetRowsIndex: indexed.sheetRowsIndex,
        sheetMergeLookup: indexed.sheetMergeLookup,
        startRow: resolvedStartRow,
        matchByColumn: resolvedMatchByColumn,
        chapters,
        activities,
        students,
        studentComputedMap,
        nonTestSourceOverride: effectiveNonTestSource,
        nonTestActivityIdsOverride: effectiveManualNonTestIds,
        metaValues: {
          className: schoolClass.name,
          majorName: schoolClass.majorName || '',
          subjectName: effectiveSubject.name,
          teacherName: teacherName || effectiveSubject.teacherName || '-',
          homeroomTeacher: schoolClass.homeroomTeacher || '-',
          kkm: kkmVal,
          academicYear: schoolClass.academicYear,
          semester: schoolClass.semester || 'Ganjil',
        },
      });

      const recalculated = evaluateWorkbookFormulas(
        indexed.workbookSnapshot,
        allSheetInjections,
      );

      const {
        buffer: outBuffer,
        writtenCells,
        touchedSheets,
      } = await patchXlsxBufferSurgically(rawBuffer, allSheetInjections, recalculated);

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
        sanitizeFilePart(effectiveSubject.name || '', 'Mapel'),
        sanitizeFilePart(schoolClass.name || '', 'Kelas'),
        sanitizeFilePart(teacherName || effectiveSubject.teacherName || '', 'Guru'),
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

      setStatusMessage({
        type: 'success',
        text:
          writtenCells > 0
            ? `Berhasil mengunduh "${formattedName}.xlsx" sesuai format Excel asli (${resolvedFormatLabel}) — ${writtenCells} sel diisi pada sheet ${touchedSheets.map((s) => `"${s}"`).join(', ')}.`
            : `File "${formattedName}.xlsx" berhasil diunduh menggunakan format Excel asli (${resolvedFormatLabel}).`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text:
          err instanceof Error
            ? `Gagal mengunduh file Excel asli: ${err.message}`
            : 'Gagal memproses dan mengunduh file Excel asli.',
      });
    } finally {
      setExportingExcel(false);
    }
  };

  const handleExportPdf = () => {
    if (!filteredTable || !schoolClass || !effectiveSubject) return;
    exportReportCardToPdf(filteredTable, {
      className: schoolClass.name,
      majorName: schoolClass.majorName,
      subjectName: effectiveSubject.name,
      academicYear: schoolClass.academicYear,
      semester: schoolClass.semester,
      teacherName,
    });
  };

  // ==================== FORMULA EDITOR HELPER ====================

  const renderFormulaControls = (
    itemId: string,
    sourceType: ReportCardDataSource,
    formulaTargets: string[] | undefined,
    formulaWeights: Record<string, number> | undefined,
    formulaExpression: string | undefined,
    onChange: (patch: Partial<ReportCardColumnDef>) => void,
  ) => {
    const selectableRefs = formulaCandidateRefs.filter((r) => r.id !== itemId);

    if (
      sourceType === 'formula_avg' ||
      sourceType === 'formula_weighted' ||
      sourceType === 'formula_sum' ||
      sourceType === 'formula_min' ||
      sourceType === 'formula_max'
    ) {
      const selectedIds = formulaTargets || [];
      const totalWeight =
        sourceType === 'formula_weighted'
          ? selectedIds.reduce((sum, tid) => sum + Number(formulaWeights?.[tid] ?? 1), 0)
          : 0;

      return (
        <div className="mt-2.5 rounded-lg border border-teal-200 dark:border-teal-800/80 bg-teal-50/40 dark:bg-teal-950/25 p-2.5 sm:p-3 space-y-2.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-teal-800 dark:text-teal-300 flex items-center gap-1.5 min-w-0">
              <Calculator className="w-3.5 h-3.5 shrink-0" />
              <span className="break-words">Pilih Kolom / Grup Sumber ({selectedIds.length} dipilih)</span>
            </span>
            {sourceType === 'formula_weighted' && (
              <span className="text-[11px] font-mono text-teal-700 dark:text-teal-300 shrink-0">
                Total Bobot: <strong>{totalWeight}</strong>
              </span>
            )}
          </div>
          {selectableRefs.length === 0 ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Tambahkan kolom numerik terlebih dahulu agar dapat dipilih sebagai sumber perhitungan.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {selectableRefs.map((ref) => {
                const active = selectedIds.includes(ref.id);
                return (
                  <button
                    key={ref.id}
                    type="button"
                    onClick={() =>
                      toggleFormulaTarget(formulaTargets, ref.id, (nextTargets) => {
                        const nextWeights = { ...(formulaWeights || {}) };
                        if (!active && nextWeights[ref.id] === undefined) {
                          nextWeights[ref.id] = 10;
                        }
                        onChange({ formulaTargets: nextTargets, formulaWeights: nextWeights });
                      })
                    }
                    className={`max-w-full px-2.5 py-1 rounded-md text-[11px] font-medium border text-left break-words transition-colors ${
                      active
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-teal-400'
                    }`}
                  >
                    {active ? '✓ ' : '+ '}
                    {ref.label}
                  </button>
                );
              })}
            </div>
          )}

          {sourceType === 'formula_weighted' && selectedIds.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
              {selectedIds.map((tid) => {
                const refObj = selectableRefs.find((r) => r.id === tid);
                return (
                  <div
                    key={tid}
                    className="flex items-center justify-between gap-2 min-w-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
                  >
                    <span className="text-[11px] text-slate-700 dark:text-slate-300 truncate min-w-0 flex-1">
                      {refObj?.label || tid}
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      step="any"
                      value={formulaWeights?.[tid] ?? 1}
                      onChange={(e) =>
                        onChange({
                          formulaWeights: {
                            ...(formulaWeights || {}),
                            [tid]: Math.max(0, Number(e.target.value) || 0),
                          },
                        })
                      }
                      className="w-16 shrink-0 rounded border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 px-1.5 py-0.5 text-right text-xs font-mono text-slate-900 dark:text-slate-100"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    if (sourceType === 'formula_custom') {
      const insertToken = (tok: string) => {
        const cur = formulaExpression || '';
        const sep = cur && !cur.endsWith(' ') && !cur.endsWith('(') ? ' ' : '';
        onChange({ formulaExpression: `${cur}${sep}${tok}` });
      };
      return (
        <div className="mt-2.5 rounded-lg border border-teal-200 dark:border-teal-800/80 bg-teal-50/40 dark:bg-teal-950/25 p-2.5 sm:p-3 space-y-2 min-w-0">
          <label className="block text-[11px] font-semibold text-teal-800 dark:text-teal-300 break-words">
            Ekspresi Rumus Kustom (contoh:{' '}
            <code className="font-mono break-all">AVG(grp_slm) * 0.6 + col_sas * 0.4</code>)
          </label>
          <input
            type="text"
            value={formulaExpression || ''}
            onChange={(e) => onChange({ formulaExpression: e.target.value })}
            placeholder="AVG(col_a, col_b) atau (col_rata_slm * 2 + col_sas) / 3"
            className="w-full min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
          />
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[10px] text-slate-500 dark:text-slate-400 mr-1">Fungsi:</span>
            {['AVG()', 'SUM()', 'MIN()', 'MAX()', 'ROUND(, 0)', 'IF(, , )'].map((fn) => (
              <button
                key={fn}
                type="button"
                onClick={() => insertToken(fn)}
                className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-[10px] font-mono text-slate-700 dark:text-slate-300 hover:bg-teal-100 dark:hover:bg-teal-900/50"
              >
                {fn}
              </button>
            ))}
          </div>
          {selectableRefs.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[10px] text-slate-500 dark:text-slate-400 mr-1">Kode Kolom:</span>
              {selectableRefs.map((ref) => (
                <button
                  key={ref.id}
                  type="button"
                  onClick={() => insertToken(ref.id)}
                  className="max-w-full truncate px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10px] font-mono text-teal-700 dark:text-teal-300 hover:border-teal-400"
                  title={ref.label}
                >
                  {ref.id}
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }

    if (sourceType === 'predicate_letter' || sourceType === 'completion_status') {
      return (
        <div className="mt-2.5 flex flex-col sm:flex-row sm:items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
          <span className="shrink-0 font-medium">Berpatokan pada kolom nilai:</span>
          <div className="w-full sm:max-w-xs">
            <SeamlessSelect
              size="compact"
              value={formulaTargets?.[0] || ''}
              onChange={(val) => onChange({ formulaTargets: val ? [val] : [] })}
              options={[
                { value: '', label: 'Otomatis (Kolom Nilai Rapor Utama)' },
                ...selectableRefs.map((ref) => ({
                  value: ref.id,
                  label: ref.label,
                  sublabel: ref.id,
                })),
              ]}
              placeholder="Pilih kolom acuan..."
            />
          </div>
        </div>
      );
    }

    return null;
  };

  // ==================== RECURSIVE COLUMN TREE NODE RENDERER (SIAKAD NATIVE) ====================

  const renderColumnTreeNode = (
    col: ReportCardColumnDef,
    idx: number,
    siblingCount: number,
    depth: number,
  ): React.ReactNode => {
    const isOpen = expandedColId === col.id;
    const isGroup = col.kind === 'group';
    const autoExpand = col.autoExpand || 'none';
    const subHeaderMode = col.subHeaderMode || 'none';
    const sourceMeta = REPORT_CARD_DATA_SOURCE_OPTIONS.find((s) => s.value === col.sourceType);
    const subHeaderMeta = REPORT_CARD_SUB_HEADER_OPTIONS.find((s) => s.value === subHeaderMode);
    const isChapterGroupedAutoExpand =
      autoExpand === 'chapter_activities' ||
      autoExpand === 'chapter_formatif_activities' ||
      autoExpand === 'chapter_sumatif_activities' ||
      autoExpand === 'chapter_sumatif_lm_activities' ||
      autoExpand === 'chapter_sumatif_as_activities';
    const hasAutoDbExpand =
      autoExpand === 'chapters' ||
      autoExpand === 'chapters_sumatif_lm' ||
      isChapterGroupedAutoExpand ||
      autoExpand === 'chapter_objectives' ||
      autoExpand === 'daily_activities' ||
      autoExpand === 'formatif_activities' ||
      autoExpand === 'sumatif_activities' ||
      autoExpand === 'sumatif_lm_activities' ||
      autoExpand === 'sumatif_as_activities' ||
      autoExpand === 'mid_activities' ||
      autoExpand === 'sem_activities';
    const canHaveStackedSubHeader = !isGroup || autoExpand !== 'none';

    return (
      <div
        key={col.id}
        className={`min-w-0 rounded-xl border overflow-hidden transition-colors ${
          isOpen
            ? 'border-teal-500/70 dark:border-teal-700 bg-white dark:bg-slate-900 shadow-xs'
            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
        }`}
      >
        {/* Clean Native Row with Direct Inline Name Editing (Zero-Overlap Mobile Portrait Stack) */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-2.5 sm:px-3 py-2">
          <div className="flex items-center gap-1.5 sm:gap-2 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setExpandedColId(isOpen ? null : col.id)}
              aria-expanded={isOpen}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 transition-colors cursor-pointer"
              title={isOpen ? 'Tutup pengaturan' : 'Buka pengaturan kolom'}
            >
              <ChevronRight
                className={`w-4 h-4 transition-transform duration-200 ease-out ${
                  isOpen ? 'rotate-90 text-teal-600 dark:text-teal-400' : ''
                }`}
              />
            </button>

            <span className="inline-flex items-center gap-1 px-1.5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-300 shrink-0">
              <span>{isGroup ? 'Grup' : 'Kolom'}</span>
              <span className="font-mono text-slate-400 dark:text-slate-500">T{depth + 1}</span>
            </span>

            <input
              type="text"
              value={col.label}
              onChange={(e) => handleUpdateNode(col.id, { label: e.target.value })}
              placeholder="Nama header kolom..."
              className="flex-1 min-w-0 sm:flex-none sm:w-56 max-w-full rounded-lg border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-teal-500 bg-transparent focus:bg-slate-50/70 dark:focus:bg-slate-950 px-2 py-1 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none transition-colors"
            />

            <div className="hidden md:flex flex-wrap items-center gap-1.5 min-w-0">
              <code className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                {col.id}
              </code>
              {isGroup ? (
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {autoExpand !== 'none'
                    ? REPORT_CARD_AUTO_EXPAND_OPTIONS.find((a) => a.value === autoExpand)?.label
                    : `${(col.subColumns || []).length} sub-kolom`}
                </span>
              ) : (
                <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                  {autoExpand !== 'none'
                    ? REPORT_CARD_AUTO_EXPAND_OPTIONS.find((a) => a.value === autoExpand)?.label
                    : sourceMeta?.label || col.sourceType}
                </span>
              )}
              {canHaveStackedSubHeader && subHeaderMode !== 'none' && (
                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700">
                  + Sub-baris: {subHeaderMeta?.label || subHeaderMode}
                </span>
              )}
              {col.highlight === 'primary' && (
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200/80 dark:border-teal-800">
                  Utama
                </span>
              )}
            </div>
          </div>

          {/* Clean Action Bar (Wraps cleanly on narrow mobile portrait without overflowing card) */}
          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-1.5 pt-2 sm:pt-0 border-t border-slate-100 dark:border-slate-800/80 sm:border-t-0 shrink-0">
            <div className="flex flex-wrap items-center gap-1 min-w-0">
              {isGroup && autoExpand === 'none' && depth < 5 && (
                <>
                  <button
                    type="button"
                    onClick={() => addChildToGroup(col.id, 'leaf')}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap bg-teal-50/80 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800/80 hover:bg-teal-100/80 dark:hover:bg-teal-950/70 transition-colors cursor-pointer"
                    title="Tambah sub-kolom data di bawah grup ini"
                  >
                    <Plus className="w-3 h-3 shrink-0" />
                    Sub-Kolom
                  </button>
                  <button
                    type="button"
                    onClick={() => addChildToGroup(col.id, 'group')}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    title="Tambah sub-grup bertingkat di bawah grup ini"
                  >
                    <FolderPlus className="w-3 h-3 shrink-0 text-slate-500" />
                    Sub-Grup
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setExpandedColId(isOpen ? null : col.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap border transition-colors cursor-pointer ${
                  isOpen
                    ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {isOpen ? 'Selesai' : 'Atur'}
              </button>
            </div>
            <div className="flex items-center sm:border-l sm:border-slate-200 sm:dark:border-slate-800 sm:pl-1 sm:ml-0.5 gap-0.5 shrink-0 ml-auto sm:ml-0">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => handleMoveNode(col.id, -1)}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                title="Geser ke atas / kiri"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={idx === siblingCount - 1}
                onClick={() => handleMoveNode(col.id, 1)}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                title="Geser ke bawah / kanan"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleDuplicateNode(col.id)}
                className="p-1 rounded-md text-slate-400 hover:text-teal-700 dark:hover:text-teal-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                title="Duplikat"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleRemoveNode(col.id)}
                className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                title="Hapus"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Expanded Node Configuration Panel (Smooth Height + Opacity Motion) */}
        <AnimatePresence initial={false}>
          {isOpen && (
            <motion.div
              key={`col-config-${col.id}`}
              initial={{ height: 0, opacity: 0 }}
              animate={{
                height: 'auto',
                opacity: 1,
                transition: {
                  height: { duration: 0.24, ease: MOTION_EASE_OUT },
                  opacity: { duration: 0.18, ease: MOTION_EASE_OUT },
                },
              }}
              exit={{
                height: 0,
                opacity: 0,
                transition: {
                  height: { duration: 0.19, ease: MOTION_EASE_IN },
                  opacity: { duration: 0.12, ease: MOTION_EASE_IN },
                },
              }}
              className="overflow-hidden"
            >
              <div className="border-t border-slate-200/80 dark:border-slate-800 px-2.5 py-3 sm:px-3.5 sm:py-3.5 space-y-3 sm:space-y-3.5 bg-slate-50/40 dark:bg-slate-950/30">
                {/* Row 1: Identity & Structure */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="min-w-0">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Nama Header / Label
                    </label>
                    <input
                      type="text"
                      value={col.label}
                      onChange={(e) => handleUpdateNode(col.id, { label: e.target.value })}
                      className="w-full min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
                    />
                  </div>

                  <div className="min-w-0">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Kode Kolom (untuk Rumus)
                    </label>
                    <input
                      type="text"
                      value={col.id}
                      onChange={(e) => handleRenameNodeId(col.id, e.target.value, isGroup)}
                      className="w-full min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
                    />
                  </div>

                  <div className="min-w-0">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Jenis Node (Tingkat {depth + 1})
                    </label>
                    <SeamlessSelect
                      size="compact"
                      value={col.kind}
                      disabled={depth >= 5 && col.kind === 'leaf'}
                      onChange={(val) => {
                        const nextKind = val as 'leaf' | 'group';
                        handleUpdateNode(col.id, {
                          kind: nextKind,
                          subColumns:
                            nextKind === 'group' && (!col.subColumns || col.subColumns.length === 0)
                              ? [
                                  {
                                    id: createClientId('sub').slice(0, 16),
                                    label: 'Sub-Kolom 1',
                                    kind: 'leaf',
                                    autoExpand: 'none',
                                    sourceType: 'daily_avg',
                                    align: 'center',
                                    widthPx: 84,
                                  },
                                ]
                              : col.subColumns,
                        });
                      }}
                      options={[
                        { value: 'leaf', label: 'Kolom Data', sublabel: 'Menampilkan isi nilai/data sel' },
                        ...(depth < 5
                          ? [
                              {
                                value: 'group',
                                label: 'Header Grup',
                                sublabel: 'Membawahi sub-kolom / sub-grup',
                              },
                            ]
                          : []),
                      ]}
                    />
                  </div>

                  <div className="min-w-0">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Mode Pengisian Kolom
                    </label>
                    <SeamlessSelect
                      size="compact"
                      value={autoExpand}
                      onChange={(val) =>
                        handleUpdateNode(col.id, {
                          autoExpand: val as ReportCardAutoExpandKind,
                        })
                      }
                      options={REPORT_CARD_AUTO_EXPAND_OPTIONS.map((opt) => ({
                        value: opt.value,
                        label: opt.label,
                        sublabel: opt.hint,
                      }))}
                    />
                  </div>
                </div>

                {/* Row 2: Auto-Expand Template & Manual Series */}
                {autoExpand !== 'none' && (
                  <div
                    className={`grid grid-cols-1 ${
                      autoExpand === 'chapter_activities' ? 'sm:grid-cols-2' : 'sm:grid-cols-3'
                    } gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 sm:p-3`}
                  >
                    <div
                      className={`${
                        autoExpand === 'manual_series' || isChapterGroupedAutoExpand
                          ? ''
                          : 'sm:col-span-3'
                      } min-w-0`}
                    >
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1 break-words">
                        {isChapterGroupedAutoExpand
                          ? 'Pola Nama Header Bab Otomatis'
                          : 'Pola Nama Kolom Otomatis'}{' '}
                        (opsional — <code className="font-mono">{'{n}'}</code>,{' '}
                        <code className="font-mono">{'{title}'}</code>,{' '}
                        <code className="font-mono">{'{bab}'}</code>,{' '}
                        <code className="font-mono">{'{tp}'}</code>,{' '}
                        <code className="font-mono">{'{category}'}</code>)
                      </label>
                      <input
                        type="text"
                        value={col.labelTemplate || ''}
                        onChange={(e) => handleUpdateNode(col.id, { labelTemplate: e.target.value })}
                        placeholder={
                          isChapterGroupedAutoExpand
                            ? 'Kosong = default (mis. Bab {n} atau LM {n}: {title})'
                            : 'Kosong = default (mis. Sumatif {n} atau TP {n})'
                        }
                        className="w-full min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs focus:border-teal-500 focus:outline-none"
                      />
                    </div>
                    {isChapterGroupedAutoExpand && (
                      <div className="min-w-0">
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1 break-words">
                          Pola Nama Sub-Asesmen Otomatis (opsional —{' '}
                          <code className="font-mono">{'{n}'}</code>,{' '}
                          <code className="font-mono">{'{title}'}</code>,{' '}
                          <code className="font-mono">{'{bab}'}</code>,{' '}
                          <code className="font-mono">{'{tp}'}</code>,{' '}
                          <code className="font-mono">{'{category}'}</code>)
                        </label>
                        <input
                          type="text"
                          value={col.subLabelTemplate || ''}
                          onChange={(e) =>
                            handleUpdateNode(col.id, { subLabelTemplate: e.target.value })
                          }
                          placeholder="Kosong = nama asesmen asli (mis. TP {n} atau Asesmen {n})"
                          className="w-full min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs focus:border-teal-500 focus:outline-none"
                        />
                      </div>
                    )}
                    {autoExpand === 'manual_series' && (
                      <>
                        <div className="min-w-0">
                          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                            Awalan Label Seri
                          </label>
                          <input
                            type="text"
                            value={col.manualPrefix || 'Sumatif'}
                            onChange={(e) => handleUpdateNode(col.id, { manualPrefix: e.target.value })}
                            placeholder="Mis. Sumatif"
                            className="w-full min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs focus:border-teal-500 focus:outline-none"
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                            Jumlah Kolom (1–20)
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={20}
                            value={col.manualCount || 5}
                            onChange={(e) =>
                              handleUpdateNode(col.id, {
                                manualCount: Math.max(1, Math.min(20, Number(e.target.value) || 1)),
                              })
                            }
                            className="w-full min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono focus:border-teal-500 focus:outline-none"
                          />
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* Row 3: Data Source (for leaf or manual_series) */}
                {(!isGroup || autoExpand === 'manual_series') && !hasAutoDbExpand && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="sm:col-span-2 min-w-0">
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Sumber Data Sel
                        </label>
                        <SeamlessSelect
                          size="compact"
                          value={col.sourceType}
                          onChange={(val) =>
                            handleUpdateNode(col.id, {
                              sourceType: val as ReportCardDataSource,
                            })
                          }
                          options={REPORT_CARD_DATA_SOURCE_OPTIONS.map((opt) => ({
                            value: opt.value,
                            label: opt.label,
                            sublabel: opt.group,
                          }))}
                        />
                      </div>

                      {(col.sourceType === 'chapter_avg' ||
                        col.sourceType === 'chapter_formatif_avg' ||
                        col.sourceType === 'chapter_sumatif_avg' ||
                        col.sourceType === 'chapter_sumatif_lm_avg' ||
                        col.sourceType === 'chapter_sumatif_as_avg') &&
                        autoExpand !== 'manual_series' && (
                        <div className="min-w-0">
                          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                            Nomor Bab (1, 2, ...)
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={30}
                            value={col.chapterIndex || 1}
                            onChange={(e) =>
                              handleUpdateNode(col.id, {
                                chapterIndex: Math.max(1, Number(e.target.value) || 1),
                              })
                            }
                            className="w-full min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono focus:border-teal-500 focus:outline-none"
                          />
                        </div>
                      )}

                      {col.sourceType === 'manual_text' && (
                        <div className="min-w-0">
                          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                            Isi Teks Manual Tetap
                          </label>
                          <input
                            type="text"
                            value={col.manualValue || ''}
                            onChange={(e) => handleUpdateNode(col.id, { manualValue: e.target.value })}
                            placeholder="Mis. —, Lulus, atau catatan"
                            className="w-full min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs focus:border-teal-500 focus:outline-none"
                          />
                        </div>
                      )}

                      <div className="min-w-0">
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Akhiran / Simbol Kosong
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            value={col.suffix || ''}
                            onChange={(e) => handleUpdateNode(col.id, { suffix: e.target.value })}
                            placeholder="Akhiran (%)"
                            className="w-full min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs focus:border-teal-500 focus:outline-none"
                            title="Tambahan teks setelah angka, mis. %"
                          />
                          <input
                            type="text"
                            value={col.emptyDisplay || ''}
                            onChange={(e) => handleUpdateNode(col.id, { emptyDisplay: e.target.value })}
                            placeholder="Kosong (—)"
                            className="w-full min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs focus:border-teal-500 focus:outline-none"
                            title="Simbol khusus jika nilai kosong pada kolom ini"
                          />
                        </div>
                      </div>
                    </div>

                    {renderFormulaControls(
                      col.id,
                      col.sourceType,
                      col.formulaTargets,
                      col.formulaWeights,
                      col.formulaExpression,
                      (patch) => handleUpdateNode(col.id, patch),
                    )}
                  </div>
                )}

                {/* Row 4: Stacked 1-to-1 Sub-Header Row Beneath This Column (Manual or Database) */}
                {canHaveStackedSubHeader && (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 sm:p-3 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                      <div className="min-w-0">
                        <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Baris Sub-Judul di Bawah Kolom (1-ke-1, Opsional)
                        </label>
                        <SeamlessSelect
                          size="compact"
                          value={subHeaderMode}
                          onChange={(val) =>
                            handleUpdateNode(col.id, {
                              subHeaderMode: val as ReportCardSubHeaderMode,
                            })
                          }
                          options={REPORT_CARD_SUB_HEADER_OPTIONS}
                        />
                      </div>

                      {(subHeaderMode === 'manual' || subHeaderMode === 'custom_template') && (
                        <div className="min-w-0">
                          <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1 break-words">
                            {subHeaderMode === 'manual'
                              ? 'Teks Sub-Judul Manual'
                              : 'Template Sub-Judul ({n}, {title}, {bab}, {tp}, {category}, {date})'}
                          </label>
                          <input
                            type="text"
                            value={col.subHeaderText || ''}
                            onChange={(e) => handleUpdateNode(col.id, { subHeaderText: e.target.value })}
                            placeholder={
                              subHeaderMode === 'manual'
                                ? autoExpand === 'manual_series'
                                  ? 'Pisahkan tiap kolom dengan | (mis. Materi 1 | Materi 2)'
                                  : 'Mis. Proses Bisnis Otomotif'
                                : 'Mis. {title} atau {bab}: {title}'
                            }
                            className="w-full min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs focus:border-teal-500 focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Menambahkan 1 baris sub-judul tepat di bawah kolom ini tanpa memecah jumlah kolom (1-ke-1), seperti nama Bab/materi di bawah Sumatif 1, Sumatif 2, dst.
                    </p>
                  </div>
                )}

                {/* Row 5: Formatting & Layout (Strictly SIAKAD Default Theme — No Custom Color Picker) */}
                <div className="pt-2.5 border-t border-slate-200/70 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3 items-end">
                  <div className="col-span-2 sm:col-span-1 min-w-0">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Sorotan Kolom
                    </label>
                    <SeamlessSelect
                      size="compact"
                      value={col.highlight || 'none'}
                      onChange={(val) =>
                        handleUpdateNode(col.id, {
                          highlight: val as 'none' | 'primary' | 'subtle',
                        })
                      }
                      options={[
                        { value: 'none', label: 'Normal', sublabel: 'Standar tema SIAKAD' },
                        { value: 'subtle', label: 'Ringkasan', sublabel: 'Latar lembut (NA / Rata)' },
                        { value: 'primary', label: 'Utama (Rapor)', sublabel: 'Aksen teal SIAKAD' },
                      ]}
                    />
                  </div>

                  <div className="col-span-2 sm:col-span-1 min-w-0">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Desimal Angka
                    </label>
                    <SeamlessSelect
                      size="compact"
                      value={
                        col.decimalPlaces === null || col.decimalPlaces === undefined
                          ? ''
                          : String(col.decimalPlaces)
                      }
                      onChange={(val) =>
                        handleUpdateNode(col.id, {
                          decimalPlaces: val === '' ? null : Number(val),
                        })
                      }
                      options={[
                        { value: '', label: 'Ikuti Format' },
                        { value: '0', label: '0 Desimal' },
                        { value: '1', label: '1 Desimal' },
                        { value: '2', label: '2 Desimal' },
                      ]}
                    />
                  </div>

                  <div className="min-w-0">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Lebar (px)
                    </label>
                    <input
                      type="number"
                      min={44}
                      max={380}
                      step={4}
                      value={col.widthPx || 90}
                      onChange={(e) =>
                        handleUpdateNode(col.id, {
                          widthPx: Math.max(44, Math.min(380, Number(e.target.value) || 90)),
                        })
                      }
                      className="w-full min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono focus:border-teal-500 focus:outline-none"
                    />
                  </div>

                  <div className="min-w-0">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Perataan Teks
                    </label>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { val: 'left', Icon: AlignLeft },
                          { val: 'center', Icon: AlignCenter },
                          { val: 'right', Icon: AlignRight },
                        ] as const
                      ).map(({ val, Icon }) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => handleUpdateNode(col.id, { align: val })}
                          className={`flex items-center justify-center py-1.5 rounded-lg border transition-colors cursor-pointer ${
                            (col.align || 'center') === val
                              ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="col-span-2 sm:col-span-1 flex flex-wrap items-center gap-x-4 gap-y-2 pt-0.5 sm:pb-1.5 min-w-0">
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(col.fontBold)}
                        onChange={(e) => handleUpdateNode(col.id, { fontBold: e.target.checked })}
                        className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                      />
                      Tebal
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(col.textWrap)}
                        onChange={(e) => handleUpdateNode(col.id, { textWrap: e.target.checked })}
                        className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                      />
                      Wrap
                    </label>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Nested Children Tree (Clean Slate Tree Guide — Compact Indentation on Mobile Portrait) */}
        {isGroup && autoExpand === 'none' && (
          <div className="px-2 pb-2 pt-2 sm:px-3 sm:pb-3 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/40 dark:bg-slate-950/30 rounded-b-xl">
            {(col.subColumns || []).length === 0 ? (
              <div className="text-[11px] text-slate-500 dark:text-slate-400 px-2 py-1.5 flex flex-wrap items-center justify-between gap-1.5">
                <span>Grup ini belum memiliki sub-kolom.</span>
                <button
                  type="button"
                  onClick={() => addChildToGroup(col.id, 'leaf')}
                  className="text-teal-700 dark:text-teal-300 font-semibold hover:underline cursor-pointer"
                >
                  + Tambah Sub-Kolom Pertama
                </button>
              </div>
            ) : (
              <div className="ml-1 sm:ml-3 pl-2 sm:pl-3.5 border-l border-slate-200 dark:border-slate-700/80 space-y-2 min-w-0">
                {(col.subColumns || []).map((child, cIdx, arr) =>
                  renderColumnTreeNode(child, cIdx, arr.length, depth + 1),
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  // ==================== RENDER: ADMIN FORMAT BUILDER ====================

  if (isAdmin && builderOpen && draft) {
    const usingRealPreview = Boolean(schoolClass && subject && students.length > 0);
    return (
      <div className="space-y-5">
        {/* Builder Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setBuilderOpen(false)}
              aria-label="Kembali ke Tabel Nilai Rapor"
              className="mt-0.5 inline-flex items-center justify-center w-9 h-9 min-w-9 min-h-9 shrink-0 aspect-square rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Kembali ke Tabel Nilai Rapor"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 leading-snug">
                  Perancang Tabel Nilai Rapor Resmi
                </h2>
                <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                  Khusus Admin
                </span>
                {builderPreviewTable && (
                  <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    Header {builderPreviewTable.headerDepth} Tingkat • {builderPreviewTable.leafColumns.length} Kolom
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Susun header bertingkat (1–6 tingkat), baris sub-judul 1-ke-1 di bawah kolom, nama manual maupun otomatis database, predikat, dan rumus antar sel.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowBuilderPreview((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              {showBuilderPreview ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {showBuilderPreview ? 'Sembunyikan Pratinjau' : 'Tampilkan Pratinjau'}
            </button>
            <button
              type="button"
              disabled={savingDraft}
              onClick={() => void handleSaveDraft()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {savingDraft ? 'Menyimpan...' : 'Simpan Format Resmi'}
            </button>
          </div>
        </div>

        {statusMessage && (
          <div
            className={`rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
              statusMessage.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
            }`}
          >
            <span>{statusMessage.text}</span>
            <button type="button" onClick={() => setStatusMessage(null)} className="opacity-70 hover:opacity-100">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Saved Formats + Quick Presets */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Format Tersimpan ({formats.length}) & Template Cepat
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => openBuilderForNew('kurmer')}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 hover:bg-teal-100"
              >
                + Kurikulum Merdeka (Sumatif)
              </button>
              <button
                type="button"
                onClick={() => openBuilderForNew('multilevel')}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                + Header Multi-Tingkat
              </button>
              <button
                type="button"
                onClick={() => openBuilderForNew('weighted')}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                + Berbobot
              </button>
              <button
                type="button"
                onClick={() => openBuilderForNew('vertical')}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                + Arah Vertikal
              </button>
              <button
                type="button"
                onClick={() => openBuilderForNew('blank')}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                + Mulai Kosong
              </button>
            </div>
          </div>

          {formats.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {formats.map((f) => {
                const isEditingThis = draft.id === f.id;
                return (
                  <div
                    key={f.id}
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs ${
                      isEditingThis
                        ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => openBuilderForEdit(f)}
                      className="font-medium text-left hover:underline"
                    >
                      {f.name}
                    </button>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                        f.publishedForTeachers
                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {f.publishedForTeachers ? 'Publik' : 'Draf'}
                    </span>
                    <button
                      type="button"
                      onClick={() => openBuilderForDuplicate(f)}
                      className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      title="Duplikat format"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteFormat(f)}
                      className="p-1 text-slate-400 hover:text-rose-600"
                      title="Hapus format"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Section 1: General Settings + Flexible Table & Predicate Options */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Sliders className="w-4 h-4 text-teal-600" />
              1. Identitas, Arah & Pengaturan Fleksibel Tabel
            </h3>
            <button
              type="button"
              onClick={() => setShowAdvancedSettings((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Settings2 className="w-3.5 h-3.5 text-teal-600" />
              {showAdvancedSettings ? 'Tutup Pengaturan Lanjutan' : 'Pengaturan Tampilan & Predikat Kustom'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Nama Format Nilai Rapor *
              </label>
              <input
                type="text"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="Mis. Format Rapor Resmi SMKN 1 — Kurikulum Merdeka"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Nama Sekolah (Kop Dokumen)
              </label>
              <input
                type="text"
                value={draft.schoolName}
                onChange={(e) => setDraft({ ...draft, schoolName: e.target.value })}
                placeholder="Mis. SMK Negeri 1 ..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
              />
            </div>

            <div className="lg:col-span-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Keterangan / Catatan Format
              </label>
              <input
                type="text"
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                placeholder="Catatan singkat bagi guru tentang aturan penilaian rapor sekolah..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Arah Pengisian Tabel
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { value: 'horizontal', label: 'Horizontal', sub: 'Siswa di baris', Icon: Columns3 },
                    { value: 'vertical', label: 'Vertikal', sub: 'Siswa di kolom', Icon: Rows3 },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setDraft({ ...draft, direction: opt.value })}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                      draft.direction === opt.value
                        ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-200'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <opt.Icon className="w-4 h-4 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div className="text-[10px] opacity-75">{opt.sub}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Pembulatan Angka Default
              </label>
              <SeamlessSelect
                size="compact"
                value={draft.roundingMode}
                onChange={(val) =>
                  setDraft({ ...draft, roundingMode: val as ReportCardRoundingMode })
                }
                options={[
                  { value: 'integer', label: 'Bilangan Bulat', sublabel: 'Contoh: 86' },
                  { value: '1_decimal', label: '1 Angka Desimal', sublabel: 'Contoh: 85.7' },
                  { value: '2_decimal', label: '2 Angka Desimal', sublabel: 'Contoh: 85.67' },
                ]}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                KKM Patokan (Kosongkan = Ikuti KKM Mapel)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={draft.kkmOverride ?? ''}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    kkmOverride: e.target.value === '' ? null : Math.max(0, Math.min(100, Number(e.target.value))),
                  })
                }
                placeholder="Otomatis dari KKM Mapel"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Kolom Acuan Nilai Rapor (Untuk Statistik & Ketuntasan)
              </label>
              <SeamlessSelect
                size="compact"
                value={draft.primaryScoreColumnKey}
                onChange={(val) => setDraft({ ...draft, primaryScoreColumnKey: val })}
                options={[
                  { value: '', label: 'Otomatis', sublabel: 'Kolom Utama / Rumus Terakhir' },
                  ...formulaCandidateRefs
                    .filter((r) => !r.isGroup)
                    .map((ref) => ({
                      value: ref.id,
                      label: ref.label,
                      sublabel: ref.id,
                    })),
                ]}
              />
            </div>

            <div className="lg:col-span-2 flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-2.5">
              <div>
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  Publikasikan Format untuk Guru / Pengguna Lain
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Jika aktif, non-admin dapat memilih dan menggunakan format ini pada halaman Nilai Rapor.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={draft.publishedForTeachers}
                onClick={() =>
                  setDraft({ ...draft, publishedForTeachers: !draft.publishedForTeachers })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                  draft.publishedForTeachers ? 'bg-teal-600' : 'bg-slate-300 dark:bg-slate-600'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    draft.publishedForTeachers ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Advanced Flexible Table & Predicate Settings */}
          {showAdvancedSettings && (
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Jumlah Kolom Sticky Kiri (Horizontal)
                  </label>
                  <SeamlessSelect
                    size="compact"
                    value={String(draftOptions.stickyLeftCount)}
                    onChange={(val) =>
                      updateDraftOptions({ stickyLeftCount: Number(val) })
                    }
                    options={[
                      { value: '0', label: '0 Kolom', sublabel: 'Tidak ada kolom sticky' },
                      { value: '1', label: '1 Kolom Kiri' },
                      { value: '2', label: '2 Kolom Kiri', sublabel: 'Mis. No & Nama' },
                      { value: '3', label: '3 Kolom Kiri' },
                      { value: '4', label: '4 Kolom Kiri' },
                    ]}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Kerapatan Baris Tabel
                  </label>
                  <SeamlessSelect
                    size="compact"
                    value={draftOptions.density}
                    onChange={(val) =>
                      updateDraftOptions({
                        density: val as 'compact' | 'normal' | 'comfortable',
                      })
                    }
                    options={[
                      { value: 'compact', label: 'Rapat (Compact)' },
                      { value: 'normal', label: 'Normal' },
                      { value: 'comfortable', label: 'Lega (Comfortable)' },
                    ]}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Gaya Garis Tabel
                  </label>
                  <SeamlessSelect
                    size="compact"
                    value={draftOptions.borderStyle}
                    onChange={(val) =>
                      updateDraftOptions({
                        borderStyle: val as 'grid' | 'horizontal',
                      })
                    }
                    options={[
                      { value: 'grid', label: 'Grid Penuh', sublabel: 'Garis vertikal & horizontal' },
                      { value: 'horizontal', label: 'Minimalis', sublabel: 'Garis horizontal saja' },
                    ]}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Simbol Sel Kosong Default
                  </label>
                  <input
                    type="text"
                    value={draftOptions.emptyCellText}
                    onChange={(e) => updateDraftOptions({ emptyCellText: e.target.value })}
                    placeholder="Mis. — atau - atau 0 atau kosong"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-300">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftOptions.headerUppercase}
                    onChange={(e) => updateDraftOptions({ headerUppercase: e.target.checked })}
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                  />
                  Teks header huruf kapital (UPPERCASE)
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftOptions.showStatsPanel}
                    onChange={(e) => updateDraftOptions({ showStatsPanel: e.target.checked })}
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                  />
                  Tampilkan Kartu Statistik KPI
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftOptions.showPredicateDistribution}
                    onChange={(e) =>
                      updateDraftOptions({ showPredicateDistribution: e.target.checked })
                    }
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                  />
                  Tampilkan Bar Distribusi Predikat
                </label>
              </div>

              {/* Custom Predicate Scale & Labels */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/50 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    Aturan Rentang & Label Predikat
                  </span>
                  <AdaptiveTabGroup
                    layoutGroupId="report-card-predicate-mode"
                    ariaLabel="Mode aturan rentang predikat"
                    variant="surface"
                    size="sm"
                    value={draftOptions.predicateRules.mode}
                    onChange={(nextMode) =>
                      updateDraftOptions({
                        predicateRules: { ...draftOptions.predicateRules, mode: nextMode },
                      })
                    }
                    items={[
                      { id: 'auto_kkm', label: 'Otomatis dari KKM', icon: Sparkles, tone: 'teal' },
                      { id: 'custom', label: 'Rentang Kustom Bebas', icon: Sliders, tone: 'blue' },
                    ]}
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {(
                    [
                      { key: 'A', minKey: 'minA', labelKey: 'labelA', title: 'Tingkat 1 (Tertinggi)' },
                      { key: 'B', minKey: 'minB', labelKey: 'labelB', title: 'Tingkat 2 (Baik)' },
                      { key: 'C', minKey: 'minC', labelKey: 'labelC', title: 'Tingkat 3 (Cukup)' },
                      { key: 'D', minKey: null, labelKey: 'labelD', title: 'Tingkat 4 (< Batas)' },
                    ] as const
                  ).map((tier) => (
                    <div
                      key={tier.key}
                      className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 space-y-1.5"
                    >
                      <div className="text-[10.5px] font-semibold text-slate-500">{tier.title}</div>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={draftOptions.predicateRules[tier.labelKey]}
                          onChange={(e) =>
                            updateDraftOptions({
                              predicateRules: {
                                ...draftOptions.predicateRules,
                                [tier.labelKey]: e.target.value,
                              },
                            })
                          }
                          placeholder={tier.key}
                          className="w-16 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1 text-xs font-bold text-center"
                          title="Label predikat (mis. A / SB / Sangat Baik)"
                        />
                        {tier.minKey && draftOptions.predicateRules.mode === 'custom' ? (
                          <div className="flex items-center gap-1 flex-1">
                            <span className="text-[10px] text-slate-400">&ge;</span>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={draftOptions.predicateRules[tier.minKey]}
                              onChange={(e) =>
                                updateDraftOptions({
                                  predicateRules: {
                                    ...draftOptions.predicateRules,
                                    [tier.minKey]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                                  },
                                })
                              }
                              className="w-full rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-1.5 py-1 text-xs font-mono"
                            />
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-400">
                            {tier.minKey ? 'Auto KKM' : '< Batas C'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Section 2: Free Multi-Level Recursive Column & Sub-Column Tree Builder */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3 sm:p-5 space-y-3.5 sm:space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Layers className="w-4 h-4 shrink-0 text-teal-600" />
                <span>2. Penyusun Bebas Kolom & Sub-Kolom Bertingkat</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Ubah nama langsung pada kotak teks, klik <strong>+ Sub-Kolom</strong> atau <strong>+ Sub-Grup</strong> untuk membuat header 2, 3, 4+ tingkat secara bebas.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
              <button
                type="button"
                onClick={() => addTopLevelColumn('leaf')}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap bg-teal-700 hover:bg-teal-800 text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                Tambah Kolom
              </button>
              <button
                type="button"
                onClick={() => addTopLevelColumn('group')}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5 shrink-0 text-teal-600" />
                Tambah Grup Header
              </button>
            </div>
          </div>

          <div className="space-y-2.5 min-w-0">
            {draft.columns.map((col, idx, arr) => renderColumnTreeNode(col, idx, arr.length, 0))}
          </div>
        </div>

        {/* Section 3: Summary Footer Rows */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-teal-600" />
                3. Baris Ringkasan Bawah Tabel ({draft.footerRows.length})
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Otomatis menghitung rata-rata kelas, tertinggi, terendah, total, atau ketuntasan per kolom.
              </p>
            </div>
            <button
              type="button"
              onClick={addFooterRow}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Ringkasan
            </button>
          </div>
          {draft.footerRows.length > 0 && (
            <div className="space-y-2">
              {draft.footerRows.map((fRow) => (
                <div
                  key={fRow.id}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 p-2.5"
                >
                  <input
                    type="text"
                    value={fRow.label}
                    onChange={(e) => updateFooterRow(fRow.id, { label: e.target.value })}
                    placeholder="Label baris ringkasan"
                    className="sm:col-span-5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs focus:border-teal-500 focus:outline-none"
                  />
                  <div className="sm:col-span-4">
                    <SeamlessSelect
                      size="compact"
                      value={fRow.aggregation}
                      onChange={(val) =>
                        updateFooterRow(fRow.id, {
                          aggregation: val as ReportCardFooterAggregation,
                        })
                      }
                      options={FOOTER_AGG_OPTIONS}
                    />
                  </div>
                  {fRow.aggregation === 'manual' ? (
                    <input
                      type="text"
                      value={fRow.manualValue || ''}
                      onChange={(e) => updateFooterRow(fRow.id, { manualValue: e.target.value })}
                      placeholder="Nilai teks"
                      className="sm:col-span-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs"
                    />
                  ) : (
                    <div className="sm:col-span-2 text-[11px] text-slate-400 px-1">Otomatis per kolom</div>
                  )}
                  <div className="sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => removeFooterRow(fRow.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Section 4: Live Table Preview */}
        {showBuilderPreview && builderPreviewTable && (
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Eye className="w-4 h-4 text-teal-600" />
                  Pratinjau Langsung ({builderPreviewTable.headerDepth} Tingkat Header • {draft.direction === 'vertical' ? 'Vertikal' : 'Horizontal'})
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {usingRealPreview
                    ? `Data aktual kelas ${schoolClass?.name} — ${subject?.name} (hingga 8 siswa pertama).`
                    : 'Menggunakan simulasi 4 siswa contoh karena belum ada kelas/mapel yang dipilih.'}
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs font-mono text-slate-600 dark:text-slate-300">
                <span>
                  Rata-rata:{' '}
                  <strong className="text-teal-700 dark:text-teal-300">
                    {formatNumericDisplay(builderPreviewTable.stats.meanScore, 1)}
                  </strong>
                </span>
                <span>
                  Tuntas:{' '}
                  <strong>
                    {builderPreviewTable.stats.passRate}% ({builderPreviewTable.stats.passedCount}/
                    {builderPreviewTable.stats.gradedCount})
                  </strong>
                </span>
              </div>
            </div>
            <ReportCardDataTableView table={builderPreviewTable} compactPreview />
          </div>
        )}
      </div>
    );
  }

  // ==================== RENDER: MAIN NILAI RAPOR WORKSPACE ====================

  const periodLabel = schoolClass
    ? formatAcademicYearWithSemester(schoolClass.academicYear, schoolClass.semester)
    : '';
  const stats = fullComputedTable?.stats;
  const activeOpts = fullComputedTable?.options;

  return (
    <div className="space-y-5">
      {/* Header & Format Selector Card (Hidden on shared student link view) */}
      {!embedded && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  Nilai Rapor
                </h2>
                {activeFormat && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    {activeFormat.direction === 'vertical' ? (
                      <>
                        <Rows3 className="w-3 h-3 text-teal-600" />
                        Arah Vertikal
                      </>
                    ) : (
                      <>
                        <Columns3 className="w-3 h-3 text-teal-600" />
                        Arah Horizontal
                      </>
                    )}
                  </span>
                )}
                {!effectiveIsAdmin && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300">
                    <Lock className="w-3 h-3" />
                    Format Resmi Sekolah
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {schoolClass && effectiveSubject ? (
                  <>
                    <span className="font-medium text-slate-700 dark:text-slate-200">{schoolClass.name}</span>
                    {schoolClass.majorName ? ` (${schoolClass.majorName})` : ''} •{' '}
                    <span className="font-medium text-slate-700 dark:text-slate-200">{effectiveSubject.name}</span>
                    {periodLabel ? ` • ${periodLabel}` : ''} • KKM{' '}
                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                      {stats?.kkmUsed ?? effectiveSubject.kkm}
                    </span>
                  </>
                ) : (
                  'Pilih kelas dan mata pelajaran pada bilah atas untuk menampilkan rekap nilai rapor, atau kelola format resmi sekolah.'
                )}
              </p>
            </div>

            <div className="w-full lg:w-auto flex flex-wrap items-center gap-2 shrink-0">
              {effectiveIsAdmin && (
                <>
                  {activeFormat && (
                    <button
                      type="button"
                      onClick={() => openBuilderForEdit(activeFormat)}
                      className="flex-auto lg:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-teal-600 text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Settings2 className="w-3.5 h-3.5 shrink-0" />
                      Edit Format
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openBuilderForNew('kurmer')}
                    className="flex-auto lg:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    Buat Format Resmi
                  </button>
                </>
              )}

              {filteredTable && schoolClass && effectiveSubject && (
                <>
                  <button
                    type="button"
                    disabled={exportingExcel}
                    onClick={() => void handleExportExcel()}
                    title="Unduh file Excel asli sesuai template yang diatur di Ekspor Excel"
                    className="flex-auto lg:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    {exportingExcel ? 'Menyiapkan...' : 'Excel'}
                  </button>
                  <button
                    type="button"
                    onClick={handleExportPdf}
                    className="flex-auto lg:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                    PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintPreviewOpen(true)}
                    className="flex-auto lg:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300 shrink-0" />
                    Cetak
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Format Picker & Teacher Non-Tes Source Controls (Non-overlapping responsive grid) */}
          {isInitialFormatsLoading && showFormatSkeleton && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
              <div
                className={`grid grid-cols-1 ${
                  schoolClass && effectiveSubject ? 'md:grid-cols-2' : ''
                } gap-3`}
              >
                <div className="min-w-0 space-y-1.5">
                  <SkeletonBox className="h-3 w-36 rounded" />
                  <SkeletonBox className="h-10 w-full rounded-xl" />
                </div>
                {schoolClass && effectiveSubject && (
                  <div className="min-w-0 space-y-1.5">
                    <SkeletonBox className="h-3 w-56 max-w-full rounded" />
                    <SkeletonBox className="h-10 w-full rounded-xl" />
                  </div>
                )}
              </div>
            </div>
          )}

          {!loadingFormats && formats.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              <div
                className={`grid grid-cols-1 ${
                  schoolClass && effectiveSubject ? 'md:grid-cols-2' : ''
                } gap-3`}
              >
                <div className="min-w-0 space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    Format Penilaian Rapor
                  </label>
                  <SeamlessSelect
                    size="compact"
                    ariaLabel="Pilih Format Penilaian Rapor"
                    value={activeFormat?.id || ''}
                    onChange={handleFormatChange}
                    options={formatDropdownOptions}
                    placeholder="Pilih format resmi sekolah..."
                  />
                </div>

                {schoolClass && effectiveSubject && (
                  <div className="min-w-0 space-y-1">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      Sumber Data Nilai Sumatif Akhir Semester Non Tes
                    </label>
                    <SeamlessSelect
                      size="compact"
                      ariaLabel="Pilih Sumber Data Nilai Sumatif Akhir Semester Non Tes"
                      value={effectiveNonTestSource}
                      onChange={handleNonTestSourceChange}
                      options={nonTestDropdownOptions}
                      placeholder="Pilih sumber nilai sumatif akhir semester non tes..."
                    />
                  </div>
                )}
              </div>

              {schoolClass &&
                effectiveSubject &&
                effectiveNonTestSource === 'manual_activities' &&
                manualEligibleActs.length > 0 && (
                  <ManualNonTestActivityPicker
                    eligibleActivities={manualEligibleActs}
                    chapters={chapters}
                    selectedIds={effectiveManualNonTestIds}
                    onChange={handleManualNonTestActivityIdsChange}
                  />
                )}

              {activeFormat?.description && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  {activeFormat.description}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {statusMessage && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          <span>{statusMessage.text}</span>
          <button type="button" onClick={() => setStatusMessage(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Loading / Empty Format States */}
      {isInitialFormatsLoading ? (
        showFormatSkeleton ? (
          <ReportCardBodySkeleton
            embedded={embedded || externalSearchQuery !== undefined}
            hasSubjectContext={Boolean(schoolClass && effectiveSubject)}
          />
        ) : (
          <div className="min-h-[260px]" aria-hidden="true" />
        )
      ) : formats.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-8 sm:p-10 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center">
            <Award className="w-6 h-6" />
          </div>
          <div className="max-w-lg mx-auto space-y-1.5">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {effectiveIsAdmin
                ? 'Belum Ada Format Nilai Rapor Resmi Sekolah'
                : 'Format Nilai Rapor Belum Tersedia'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {effectiveIsAdmin
                ? 'Buat format tabel resmi sekolah secara bebas dengan header bertingkat (1–6 tingkat), sub-kolom manual maupun otomatis dari database, arah horizontal/vertikal, dan rumus nilai rapor.'
                : embedded
                ? 'Format penilaian rapor resmi sekolah belum tersedia untuk ditampilkan saat ini.'
                : 'Admin sekolah belum mempublikasikan format penilaian rapor resmi. Silakan hubungi Admin agar format resmi sekolah disiapkan terlebih dahulu.'}
            </p>
          </div>
          {effectiveIsAdmin && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => openBuilderForNew('kurmer')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Template Kurikulum Merdeka
              </button>
              <button
                type="button"
                onClick={() => openBuilderForNew('multilevel')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Template Header Multi-Tingkat
              </button>
              <button
                type="button"
                onClick={() => openBuilderForNew('weighted')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Template Berbobot
              </button>
              <button
                type="button"
                onClick={() => openBuilderForNew('blank')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Mulai Bebas dari Kosong
              </button>
            </div>
          )}
        </div>
      ) : !schoolClass || !subject ? (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center space-y-2">
          <Users className="w-8 h-8 text-slate-400 mx-auto" />
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
            Pilih Kelas dan Mata Pelajaran
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Tersedia {formats.length} format resmi nilai rapor. Pilih kelas dan mata pelajaran pada header untuk melihat nilai rapor dan statistik kelas secara otomatis.
          </p>
        </div>
      ) : (
        fullComputedTable &&
        filteredTable &&
        stats &&
        activeOpts && (
          <>
            {/* Supporting KPI Statistics Grid */}
            {activeOpts.showStatsPanel && (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>Rata-rata {stats.primaryColumnLabel}</span>
                    <Award className="w-4 h-4 text-teal-600" />
                  </div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatNumericDisplay(stats.meanScore, 1)}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Median:{' '}
                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                      {formatNumericDisplay(stats.medianScore, 1)}
                    </span>{' '}
                    • {stats.gradedCount}/{stats.totalStudents} siswa dinilai
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>Ketuntasan (KKM {stats.kkmUsed})</span>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {stats.passRate}%
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {stats.passedCount} tuntas • {stats.failedCount} belum
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                      style={{ width: `${Math.min(100, Math.max(0, stats.passRate))}%` }}
                    />
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>Nilai Tertinggi</span>
                    <TrendingUp className="w-4 h-4 text-teal-600" />
                  </div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatNumericDisplay(stats.highestScore, 1)}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate" title={stats.highestStudentName}>
                    {stats.highestStudentName}
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>Nilai Terendah</span>
                    <TrendingDown className="w-4 h-4 text-rose-500" />
                  </div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatNumericDisplay(stats.lowestScore, 1)}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate" title={stats.lowestStudentName}>
                    {stats.lowestStudentName}
                  </div>
                </div>
              </div>
            )}

            {/* Predicate Distribution Visual Strip */}
            {activeOpts.showPredicateDistribution && (
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <BarChart3 className="w-4 h-4 text-teal-600" />
                    Distribusi Predikat Capaian ({stats.totalStudents} Siswa)
                  </span>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-400">
                    {[
                      { key: stats.predicateLabels.A, count: stats.distribution.A, dot: 'bg-teal-600' },
                      { key: stats.predicateLabels.B, count: stats.distribution.B, dot: 'bg-emerald-500' },
                      { key: stats.predicateLabels.C, count: stats.distribution.C, dot: 'bg-amber-500' },
                      { key: stats.predicateLabels.D, count: stats.distribution.D, dot: 'bg-rose-500' },
                    ].map((item, idx) => (
                      <span key={idx} className="inline-flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full ${item.dot}`} />
                        <span>{item.key}:</span>
                        <strong className="font-mono text-slate-800 dark:text-slate-200">{item.count}</strong>
                      </span>
                    ))}
                    {stats.distribution.ungraded > 0 && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-600" />
                        <span>Belum:</span>
                        <strong className="font-mono text-slate-700 dark:text-slate-300">
                          {stats.distribution.ungraded}
                        </strong>
                      </span>
                    )}
                  </div>
                </div>
                {stats.totalStudents > 0 && (
                  <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                    {[
                      { val: stats.distribution.A, cls: 'bg-teal-600', title: `${stats.predicateLabels.A}: ${stats.distribution.A}` },
                      { val: stats.distribution.B, cls: 'bg-emerald-500', title: `${stats.predicateLabels.B}: ${stats.distribution.B}` },
                      { val: stats.distribution.C, cls: 'bg-amber-500', title: `${stats.predicateLabels.C}: ${stats.distribution.C}` },
                      { val: stats.distribution.D, cls: 'bg-rose-500', title: `${stats.predicateLabels.D}: ${stats.distribution.D}` },
                      { val: stats.distribution.ungraded, cls: 'bg-slate-300 dark:bg-slate-600', title: `Belum dinilai: ${stats.distribution.ungraded}` },
                    ]
                      .filter((seg) => seg.val > 0)
                      .map((seg, i) => (
                        <div
                          key={i}
                          title={seg.title}
                          className={`${seg.cls} h-full transition-all duration-300`}
                          style={{ width: `${(seg.val / stats.totalStudents) * 100}%` }}
                        />
                      ))}
                  </div>
                )}
              </div>
            )}

            {/* Unified Seamless Report Card Table Card (Integrated Filter/Search Toolbar + Table) */}
            <AcademicTableCard>
              <div className={`${ACADEMIC_TABLE_TOKENS.toolbar} flex flex-col sm:flex-row sm:items-center justify-between gap-2.5`}>
                <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
                  {externalSearchQuery === undefined && (
                    <div className="relative w-full sm:flex-1 sm:min-w-[170px] sm:max-w-xs">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Cari nama atau NIS siswa..."
                        className="w-full h-[44px] pl-9 pr-8 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600 transition-colors"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          aria-label="Hapus pencarian"
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}

                  <AdaptiveTabGroup
                    layoutGroupId={`report-card-status-tabs-${filterTabsId}`}
                    ariaLabel="Filter status ketuntasan siswa"
                    variant="surface"
                    size="sm"
                    badgeOnlyWhenExpanded
                    value={statusFilter}
                    onChange={(next) => setStatusFilter(next)}
                    items={[
                      {
                        id: 'all',
                        label: 'Semua',
                        icon: Layers,
                        tone: 'slate',
                        badge: (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-200/80 dark:bg-slate-700/80 text-slate-700 dark:text-slate-200 tabular-nums">
                            {statusFilterCounts.all}
                          </span>
                        ),
                      },
                      {
                        id: 'passed',
                        label: 'Tuntas',
                        icon: CheckCircle2,
                        tone: 'emerald',
                        badge: (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 tabular-nums">
                            {statusFilterCounts.passed}
                          </span>
                        ),
                      },
                      {
                        id: 'failed',
                        label: 'Belum Tuntas',
                        icon: AlertCircle,
                        tone: 'rose',
                        badge: (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 tabular-nums">
                            {statusFilterCounts.failed}
                          </span>
                        ),
                      },
                      {
                        id: 'ungraded',
                        label: 'Kosong',
                        icon: EyeOff,
                        tone: 'amber',
                        badge: (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 tabular-nums">
                            {statusFilterCounts.ungraded}
                          </span>
                        ),
                      },
                    ]}
                  />

                  {originClassOptions.length > 1 && (
                    <div className="inline-flex items-center gap-1.5 min-w-[168px]">
                      <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <div className="w-44">
                        <SeamlessSelect
                          value={originClassFilter}
                          onChange={(val) => setOriginClassFilter(val)}
                          options={[
                            { value: 'ALL', label: 'Semua Kelas Asal' },
                            ...originClassOptions.map((cn) => ({
                              value: cn,
                              label: cn,
                            })),
                          ]}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <ReportCardDataTableView table={filteredTable} embeddedInCard />
            </AcademicTableCard>
          </>
        )
      )}

      {/* Print Preview Modal */}
      <AnimatePresence>
        {printPreviewOpen && filteredTable && schoolClass && subject && (
          <ModalOverlay
            key="report-card-print-preview-modal"
            onBackdropClick={() => setPrintPreviewOpen(false)}
            overlayClassName="bg-slate-900/60 p-3 sm:p-6"
            panelClassName="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  <Printer className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                    Pratinjau Cetak Nilai Rapor
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {filteredTable.format.name} · {schoolClass.name} — {subject.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPrintPreviewOpen(false)}
                aria-label="Tutup pratinjau cetak"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div data-popup-scroll="true" className="flex-1 min-h-0 p-4 sm:p-5 overflow-auto overscroll-contain space-y-4">
              <div className="text-center space-y-0.5 pb-2 border-b border-slate-200 dark:border-slate-800">
                {filteredTable.format.schoolName && (
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    {filteredTable.format.schoolName}
                  </div>
                )}
                <div className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {filteredTable.format.name}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  Kelas: {schoolClass.name} • Mapel: {subject.name} • KKM: {filteredTable.stats.kkmUsed}
                  {periodLabel ? ` • ${periodLabel}` : ''}
                </div>
              </div>
              <ReportCardDataTableView table={filteredTable} inModal />
              {teacherName && (
                <div className="flex justify-end pt-4 text-xs text-slate-700 dark:text-slate-300">
                  <div className="text-center min-w-[180px]">
                    <div>Guru Pengampu,</div>
                    <div className="h-14" />
                    <div className="font-semibold underline">{teacherName}</div>
                  </div>
                </div>
              )}
            </div>
            <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPrintPreviewOpen(false)}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">Cetak</span>
                <span className="hidden sm:inline">Cetak Langsung</span>
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">Unduh PDF</span>
                <span className="hidden sm:inline">Unduh PDF Siap Cetak</span>
              </button>
            </div>
          </ModalOverlay>
        )}
      </AnimatePresence>
    </div>
  );
};
