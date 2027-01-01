import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Award, Eye, FileSpreadsheet, Info, Loader2, ZoomIn, ZoomOut } from 'lucide-react';
import { useStickyTableScroll } from '../hooks/useTableInteractions';
import { TableSkeleton } from './SkeletonPrimitives';
import { useDelayedLoading } from '../hooks/useDelayedLoading';
import { AdaptiveTabGroup } from './AdaptiveTabGroup';
import { FloatingTableScrollbars } from './AcademicTable';
import {
  AttendanceSession,
  SchoolExcelFormat,
  SharedAcademicLink,
  SharedActivitySnapshot,
  SharedChapterSnapshot,
  SharedStudentSnapshot,
  TeacherNonTestSourceType,
} from '../types/academic';
import {
  WorkbookFormulaSnapshot,
  evaluateWorkbookFormulas,
  formatWithExcelNumFmt,
} from '../utils/excelFormulaEngine';
import {
  DetectedCell,
  colNumberToLetter,
  computeAllWorkbookInjections,
  computeStudentExcelMetrics,
  formatExcelInjectedDisplay,
  formatNonTestSourceLabel,
  indexWorkbookBuffer,
  inspectWorkbookSheet,
  pickDefaultSumatifSheet,
  resolveDefaultNonTestSource,
  resolveEffectiveNonTestActivityIds,
} from '../utils/excelPreviewEngine';
import {
  hasSchoolExcelFormatFile,
  loadSchoolExcelFormatBuffer,
} from '../services/academicService';

interface CombinedSourceData {
  students: SharedStudentSnapshot[];
  chapters: SharedChapterSnapshot[];
  activities: SharedActivitySnapshot[];
  grades: Record<string, Record<string, number | null>>;
  sessions: AttendanceSession[];
}

interface Props {
  link: SharedAcademicLink;
  source: CombinedSourceData;
  formats: SchoolExcelFormat[];
  loadingFormats: boolean;
  searchQuery: string;
}

const ZOOM_LEVELS: Array<0.85 | 1 | 1.2> = [0.85, 1, 1.2];

export const StudentReportCardPreview: React.FC<Props> = ({
  link,
  source,
  formats,
  loadingFormats,
  searchQuery,
}) => {
  const previewBoxRef = useRef<HTMLDivElement>(null);
  const gridScrollRef = useRef<HTMLDivElement>(null);

  const [selectedFormatId, setSelectedFormatId] = useState<string>('');
  const [rawBuffer, setRawBuffer] = useState<ArrayBuffer | null>(null);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const [sheetRowsIndex, setSheetRowsIndex] = useState<
    Record<string, Record<string, Record<string, number>>>
  >({});
  const [sheetMergeLookup, setSheetMergeLookup] = useState<
    Record<string, Record<string, string>>
  >({});
  const [workbookSnapshot, setWorkbookSnapshot] = useState<WorkbookFormulaSnapshot>({});
  const [gridRows, setGridRows] = useState<DetectedCell[][]>([]);
  const [colWidths, setColWidths] = useState<number[]>([]);
  const [rowHeights, setRowHeights] = useState<number[]>([]);
  const [parsingWorkbook, setParsingWorkbook] = useState<boolean>(false);
  const [parsingSheet, setParsingSheet] = useState<boolean>(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [gridZoom, setGridZoom] = useState<0.85 | 1 | 1.2>(1);

  const activeFormat = useMemo(() => {
    if (formats.length === 0) return null;
    if (selectedFormatId) {
      const explicit = formats.find((f) => f.id === selectedFormatId);
      if (explicit) return explicit;
    }
    if (link.meta?.reportFormatId) {
      const configured = formats.find((f) => f.id === link.meta.reportFormatId);
      if (configured) return configured;
    }
    return formats[0];
  }, [formats, selectedFormatId, link.meta?.reportFormatId]);

  useStickyTableScroll(
    gridScrollRef,
    `${activeFormat?.id || 'none'}:${selectedSheet}:${gridRows.length}`,
    { anchorRef: previewBoxRef },
  );

  // Load & index workbook whenever activeFormat changes, defaulting directly to the Sumatif sheet
  useEffect(() => {
    if (!activeFormat || !hasSchoolExcelFormatFile(activeFormat)) {
      setRawBuffer(null);
      setSheetNames([]);
      setSelectedSheet('');
      setGridRows([]);
      setColWidths([]);
      setRowHeights([]);
      setSheetRowsIndex({});
      setSheetMergeLookup({});
      setWorkbookSnapshot({});
      return;
    }

    let cancelled = false;
    setParsingWorkbook(true);
    setParseError(null);

    void (async () => {
      try {
        const buffer = await loadSchoolExcelFormatBuffer(activeFormat, { publicAccess: true });
        const indexed = await indexWorkbookBuffer(buffer);
        if (cancelled) return;

        const targetSheet = pickDefaultSumatifSheet(
          indexed.sheetNames,
          activeFormat.sheetName,
        );
        const inspected = targetSheet
          ? await inspectWorkbookSheet(buffer, targetSheet)
          : null;
        if (cancelled) return;

        setRawBuffer(buffer);
        setSheetNames(indexed.sheetNames);
        setSheetRowsIndex(indexed.sheetRowsIndex);
        setSheetMergeLookup(indexed.sheetMergeLookup);
        setWorkbookSnapshot(indexed.workbookSnapshot);
        setSelectedSheet(targetSheet);
        if (inspected) {
          setGridRows(inspected.gridRows);
          setColWidths(inspected.colWidths);
          setRowHeights(inspected.rowHeights);
        } else {
          setGridRows([]);
          setColWidths([]);
          setRowHeights([]);
        }
      } catch (err) {
        if (!cancelled) {
          setParseError(
            err instanceof Error
              ? err.message
              : 'Gagal memuat pratinjau Nilai Rapor.',
          );
          setGridRows([]);
        }
      } finally {
        if (!cancelled) {
          setParsingWorkbook(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeFormat]);

  const handleSelectSheet = async (sheetName: string) => {
    if (!rawBuffer || !sheetName || sheetName === selectedSheet) return;
    setSelectedSheet(sheetName);
    setParsingSheet(true);
    try {
      const inspected = await inspectWorkbookSheet(rawBuffer, sheetName);
      if (inspected) {
        setGridRows(inspected.gridRows);
        setColWidths(inspected.colWidths);
        setRowHeights(inspected.rowHeights);
      }
      if (gridScrollRef.current) {
        gridScrollRef.current.scrollTop = 0;
        gridScrollRef.current.scrollLeft = 0;
      }
    } finally {
      setParsingSheet(false);
    }
  };

  const kkm = link.meta?.kkm || 75;
  const weights = useMemo(
    () =>
      link.meta?.weights || {
        attendance: 15,
        daily: 35,
        midSemester: 25,
        semester: 25,
      },
    [link.meta?.weights],
  );

  const studentComputedMap = useMemo(
    () =>
      computeStudentExcelMetrics({
        students: source.students,
        chapters: source.chapters,
        activities: source.activities,
        grades: source.grades,
        sessions: source.sessions,
        weights,
        kkm,
        subjectName: link.meta.subjectName,
        defaultClassName: link.meta.className,
        defaultMajorName: link.meta.majorName || '',
      }),
    [source, weights, kkm, link.meta.subjectName, link.meta.className, link.meta.majorName],
  );

  const nonTestMapping = useMemo(
    () => (activeFormat?.mappings || []).find((m) => m.dataKey === 'series:non_test') || null,
    [activeFormat],
  );

  const effectiveNonTestSource: TeacherNonTestSourceType = useMemo(
    () =>
      resolveDefaultNonTestSource(
        source.activities,
        link.meta?.nonTestSource || nonTestMapping?.nonTestSource,
      ),
    [source.activities, link.meta?.nonTestSource, nonTestMapping],
  );

  const effectiveManualNonTestIds = useMemo(
    () => resolveEffectiveNonTestActivityIds(source.activities, link.meta?.nonTestActivityIds),
    [source.activities, link.meta?.nonTestActivityIds],
  );

  const nonTestSourceLabel = useMemo(
    () => formatNonTestSourceLabel(effectiveNonTestSource, effectiveManualNonTestIds.length),
    [effectiveNonTestSource, effectiveManualNonTestIds.length],
  );

  const { allSheetInjections, cellDecimalsBySheet } = useMemo(() => {
    if (!activeFormat) {
      return {
        allSheetInjections: {} as Record<string, Record<string, string | number>>,
        cellDecimalsBySheet: {} as Record<string, Record<string, number>>,
      };
    }
    const decimalsOut: Record<string, Record<string, number>> = {};
    const injections = computeAllWorkbookInjections({
      mappings: activeFormat.mappings || [],
      sheetNames,
      defaultSheet: activeFormat.sheetName || selectedSheet,
      selectedSheet,
      sheetRowsIndex,
      sheetMergeLookup,
      startRow: activeFormat.startRow || 2,
      matchByColumn: activeFormat.matchByColumn || '',
      chapters: source.chapters,
      activities: source.activities,
      students: source.students,
      studentComputedMap,
      nonTestSourceOverride: link.meta?.nonTestSource,
      nonTestActivityIdsOverride: link.meta?.nonTestActivityIds,
      cellDecimalsOut: decimalsOut,
      metaValues: {
        className: link.meta.className,
        majorName: link.meta.majorName || '',
        subjectName: link.meta.subjectName,
        teacherName: link.meta.teacherName || '-',
        homeroomTeacher: link.meta.homeroomTeacher || '-',
        kkm,
        academicYear: link.meta.academicYear,
        semester: link.meta.semester,
      },
    });
    return {
      allSheetInjections: injections,
      cellDecimalsBySheet: decimalsOut,
    };
  }, [
    activeFormat,
    sheetNames,
    selectedSheet,
    sheetRowsIndex,
    sheetMergeLookup,
    source,
    studentComputedMap,
    link.meta,
    kkm,
  ]);

  const liveFormulaBySheet = useMemo(
    () => evaluateWorkbookFormulas(workbookSnapshot, allSheetInjections),
    [workbookSnapshot, allSheetInjections],
  );

  const previewInjections = useMemo(
    () => allSheetInjections[selectedSheet] || {},
    [allSheetInjections, selectedSheet],
  );

  const previewSheetSnapshot = workbookSnapshot[selectedSheet];
  const previewFormulaValues = liveFormulaBySheet[selectedSheet] || {};

  // Highlight matching rows when the student types their name/NIS in the top search input
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const matchedRowNumbers = useMemo(() => {
    const matched = new Set<number>();
    if (!normalizedQuery) return matched;
    gridRows.forEach((row, rIdx) => {
      const rowNum = rIdx + 1;
      for (const cell of row) {
        if (cell.isCoveredByMerge) continue;
        const injected = previewInjections[cell.address];
        const cellFormula = previewSheetSnapshot?.formulas[cell.address];
        const liveVal =
          injected === undefined && cellFormula
            ? previewFormulaValues[cell.address]
            : undefined;
        const text =
          injected !== undefined
            ? String(injected)
            : liveVal !== undefined && liveVal !== ''
              ? String(liveVal)
              : cell.displayValue;
        if (text && text.toLowerCase().includes(normalizedQuery)) {
          matched.add(rowNum);
          break;
        }
      }
    });
    return matched;
  }, [
    normalizedQuery,
    gridRows,
    previewInjections,
    previewSheetSnapshot,
    previewFormulaValues,
  ]);

  const isInitialPreviewLoading = loadingFormats || parsingWorkbook;
  const showPreviewSkeleton = useDelayedLoading(isInitialPreviewLoading, 160);

  if (isInitialPreviewLoading) {
    return showPreviewSkeleton ? (
      <TableSkeleton variant="spreadsheet" rows={8} />
    ) : (
      <div className="min-h-[320px]" aria-hidden="true" />
    );
  }

  if (parseError) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-2">
        <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">
          Pratinjau Nilai Rapor Belum Dapat Ditampilkan
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">{parseError}</p>
      </div>
    );
  }

  if (!activeFormat || gridRows.length === 0) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
        <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-400 flex items-center justify-center mx-auto">
          <Award className="w-5 h-5" />
        </div>
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
          Format Nilai Rapor Belum Tersedia
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          Sekolah belum menetapkan format Nilai Rapor untuk pratinjau siswa pada mata pelajaran ini.
        </p>
      </div>
    );
  }

  const rowNumColWidth = Math.round(42 * gridZoom);
  const scaledWidths = colWidths.map((w) =>
    w === 0 ? 0 : Math.max(26, Math.round(w * gridZoom)),
  );
  const totalTableWidth =
    rowNumColWidth + scaledWidths.reduce((sum, w) => sum + w, 0);

  return (
    <div
      ref={previewBoxRef}
      data-academic-table-card="true"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col"
    >
      {/* Top Toolbar */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="inline-flex items-center gap-2 text-sm font-bold font-display text-slate-900 dark:text-slate-100">
            <Award className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span>Nilai Rapor</span>
          </div>
          {selectedSheet && (
            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
              Lembar: {selectedSheet}
            </span>
          )}
          <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
            <Eye className="w-3 h-3" />
            Pratinjau Hanya Baca
          </span>
          {normalizedQuery && (
            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
              {matchedRowNumbers.size > 0
                ? `${matchedRowNumbers.size} baris cocok`
                : 'Nama tidak ditemukan di lembar ini'}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {formats.length > 1 && (
            <select
              aria-label="Pilih Format Nilai Rapor"
              value={activeFormat.id}
              onChange={(e) => setSelectedFormatId(e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              {formats.map((fmt) => (
                <option key={fmt.id} value={fmt.id}>
                  {fmt.schoolName}
                </option>
              ))}
            </select>
          )}

          {/* Zoom Controls */}
          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-0.5">
            <button
              type="button"
              onClick={() => {
                const idx = ZOOM_LEVELS.indexOf(gridZoom);
                if (idx > 0) setGridZoom(ZOOM_LEVELS[idx - 1]);
              }}
              disabled={gridZoom === ZOOM_LEVELS[0]}
              aria-label="Perkecil tampilan"
              className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 text-[11px] font-mono font-semibold text-slate-700 dark:text-slate-200 min-w-[44px] text-center">
              {Math.round(gridZoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => {
                const idx = ZOOM_LEVELS.indexOf(gridZoom);
                if (idx < ZOOM_LEVELS.length - 1) setGridZoom(ZOOM_LEVELS[idx + 1]);
              }}
              disabled={gridZoom === ZOOM_LEVELS[ZOOM_LEVELS.length - 1]}
              aria-label="Perbesar tampilan"
              className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Sheet Switcher Bar (Single Row Adaptive, No Mobile Scroll) */}
      {sheetNames.length > 1 && (
        <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <AdaptiveTabGroup
            layoutGroupId="student-report-sheet-tabs"
            ariaLabel="Daftar lembar nilai rapor"
            variant="surface"
            compact
            fullWidth
            value={selectedSheet}
            onChange={(name) => void handleSelectSheet(name)}
            items={sheetNames.map((name) => ({
              id: name,
              label: name,
              icon: FileSpreadsheet,
              tone: 'teal' as const,
            }))}
          />
        </div>
      )}

      {/* Keterangan Sumber Nilai Non Tes */}
      {nonTestMapping && (
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-teal-50/60 dark:bg-teal-950/30 flex items-start sm:items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
          <Info className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5 sm:mt-0" />
          <p className="leading-relaxed">
            <span className="font-semibold text-teal-900 dark:text-teal-200">
              Ketentuan Nilai Sumatif Akhir Semester Non Tes:
            </span>{' '}
            Berpatokan pada opsi{' '}
            <span className="font-semibold text-slate-900 dark:text-white">
              {nonTestSourceLabel}
            </span>{' '}
            yang ditentukan oleh guru pengampu.
          </p>
        </div>
      )}

      {/* Spreadsheet Preview Canvas */}
      <div className="relative">
        {parsingSheet && (
          <div className="absolute inset-0 z-30 bg-white/70 dark:bg-slate-950/70 backdrop-blur-[1px] flex items-center justify-center">
            <Loader2 className="w-5 h-5 text-teal-700 animate-spin" />
          </div>
        )}
        <div
          ref={gridScrollRef}
          className="overflow-auto max-h-[max(18rem,calc(100dvh-11.5rem-env(safe-area-inset-top,0px)))] academic-scroll bg-white text-slate-900"
        >
          <table
            style={{
              width: `${totalTableWidth}px`,
              minWidth: `${totalTableWidth}px`,
              tableLayout: 'fixed',
            }}
            className="border-separate border-spacing-0"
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
                  const colLetter = colNumberToLetter(i + 1);
                  return (
                    <th
                      key={colLetter}
                      className="border-r border-b border-slate-200/90 px-1 py-1.5 text-center text-[11px] font-mono font-semibold bg-[#f8fafc] text-slate-600"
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
                const isSearchMatchedRow = matchedRowNumbers.has(rowNum);

                return (
                  <tr key={rowNum} style={{ height: `${rowH}px` }}>
                    <td
                      style={{
                        width: `${rowNumColWidth}px`,
                        minWidth: `${rowNumColWidth}px`,
                        maxWidth: `${rowNumColWidth}px`,
                      }}
                      className={`sticky left-0 z-10 border-r border-b border-slate-200/90 px-1 py-0.5 text-center text-[11px] font-mono font-semibold tabular-nums sticky-col-shadow transition-colors ${
                        isSearchMatchedRow
                          ? 'bg-teal-600 text-white'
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
                        liveFormulaVal !== undefined &&
                        liveFormulaVal !== '';

                      const explicitDec = cellDecimalsBySheet[selectedSheet]?.[cell.address];
                      const formattedDisplay = hasInjection
                        ? explicitDec !== undefined
                          ? formatExcelInjectedDisplay(injected, explicitDec)
                          : typeof injected === 'number'
                            ? formatWithExcelNumFmt(injected, cellNumFmt)
                            : String(injected)
                        : hasLiveFormula
                          ? formatWithExcelNumFmt(liveFormulaVal, cellNumFmt)
                          : cell.displayValue;

                      const baseBg = cell.style.backgroundColor || '#ffffff';
                      const effectiveBg = isSearchMatchedRow
                        ? cell.style.backgroundColor
                          ? cell.style.backgroundColor
                          : '#f0fdfa'
                        : baseBg;

                      const scaledFontPx = cell.style.fontSize
                        ? `${Math.max(9, Math.round(parseFloat(cell.style.fontSize) * gridZoom))}px`
                        : `${Math.round(12 * gridZoom)}px`;

                      return (
                        <td
                          key={cell.address}
                          rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
                          colSpan={cell.colSpan > 1 ? cell.colSpan : undefined}
                          style={{
                            textAlign: cell.style.textAlign,
                            verticalAlign: cell.style.verticalAlign,
                            whiteSpace: cell.style.whiteSpace,
                            fontWeight: cell.style.fontWeight,
                            fontStyle: cell.style.fontStyle,
                            fontSize: scaledFontPx,
                            color: cell.style.color || '#0f172a',
                            backgroundColor: effectiveBg,
                            borderTop: cell.style.borderTop || '1px solid #e2e8f0',
                            borderRight: cell.style.borderRight || '1px solid #e2e8f0',
                            borderBottom: cell.style.borderBottom || '1px solid #e2e8f0',
                            borderLeft: cell.style.borderLeft || '1px solid #e2e8f0',
                            boxShadow: isSearchMatchedRow
                              ? 'inset 0 1px 0 rgba(13,148,136,0.35), inset 0 -1px 0 rgba(13,148,136,0.35)'
                              : undefined,
                          }}
                          className="px-1.5 py-0.5 overflow-hidden text-ellipsis leading-snug"
                        >
                          {formattedDisplay}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <FloatingTableScrollbars scrollRef={gridScrollRef} />
      </div>
    </div>
  );
};
