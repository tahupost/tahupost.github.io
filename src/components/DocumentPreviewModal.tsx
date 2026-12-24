import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Info,
  Lock,
  Maximize2,
  Presentation,
  RotateCw,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { INDICATOR_SPRING, ModalOverlay } from './MotionPrimitives';
import {
  DocTextRun,
  ParsedPreviewContent,
  parseFileForInAppPreview,
} from '../lib/documentPreviewParser';
import { formatBytesId } from '../lib/fileCompression';

export interface DocumentPreviewPayload {
  kind?: 'document' | 'image';
  fileName: string;
  mimeType: string;
  blob?: Blob;
  imageUrl?: string;
  originalSize?: number;
  storedSize?: number;
  decompressedFromGzip?: boolean;
  storageProvider?: 'cloudinary' | 'firestore';
  subtitle?: string;
}

interface Props {
  preview: DocumentPreviewPayload | null;
  onClose: () => void;
}

function getColumnLetter(colIdx: number): string {
  let n = colIdx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

const LIST_INDENT_CLASSES = [
  'pl-3',
  'pl-7',
  'pl-11',
  'pl-16',
  'pl-20',
  'pl-24',
  'pl-28',
  'pl-32',
  'pl-36',
];

function getListIndentClass(depth?: number): string {
  const idx = Math.min(LIST_INDENT_CLASSES.length - 1, Math.max(0, depth || 0));
  return LIST_INDENT_CLASSES[idx];
}

function getTextAlignClass(align?: 'left' | 'center' | 'right' | 'justify'): string {
  if (align === 'center') return 'text-center';
  if (align === 'right') return 'text-right';
  if (align === 'justify') return 'text-justify';
  return 'text-left';
}

function renderDocRuns(runs: DocTextRun[]): React.ReactNode {
  return runs.map((run, idx) => {
    const cls = [
      run.bold ? 'font-bold text-slate-950 dark:text-white' : '',
      run.italic ? 'italic' : '',
      run.underline ? 'underline underline-offset-2' : '',
    ]
      .filter(Boolean)
      .join(' ');
    return cls ? (
      <span key={idx} className={cls}>
        {run.text}
      </span>
    ) : (
      <React.Fragment key={idx}>{run.text}</React.Fragment>
    );
  });
}

export const DocumentPreviewModal: React.FC<Props> = ({ preview, onClose }) => {
  const [parsed, setParsed] = useState<ParsedPreviewContent | null>(null);
  const [loading, setLoading] = useState(false);

  // Image viewer controls
  const [zoomPercent, setZoomPercent] = useState(100);
  const [rotationDeg, setRotationDeg] = useState(0);

  // Spreadsheet controls
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [sheetSearch, setSheetSearch] = useState('');

  // Presentation controls
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [slideViewMode, setSlideViewMode] = useState<'single' | 'all'>('single');

  // Parse file into safe in-app preview whenever payload changes
  useEffect(() => {
    if (!preview) {
      setParsed(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    let urlsToRevoke: string[] = [];

    setLoading(true);
    setParsed(null);
    setZoomPercent(100);
    setRotationDeg(0);
    setActiveSheetIdx(0);
    setSheetSearch('');
    setActiveSlideIdx(0);
    setSlideViewMode('single');

    parseFileForInAppPreview({
      fileName: preview.fileName,
      mimeType: preview.mimeType,
      blob: preview.blob,
      imageUrl: preview.imageUrl,
    })
      .then((result) => {
        if (cancelled) {
          result.ownedUrls.forEach((u) => URL.revokeObjectURL(u));
          return;
        }
        urlsToRevoke = result.ownedUrls;
        setParsed(result);
      })
      .catch(() => {
        if (!cancelled) {
          setParsed({
            kind: 'unsupported',
            reason: 'Gagal memuat pratinjau file di dalam aplikasi.',
            ownedUrls: [],
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      urlsToRevoke.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [preview]);

  // Escape key to close cleanly
  useEffect(() => {
    if (!preview) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [preview, onClose]);

  const handleDownload = () => {
    if (!preview) return;
    if (preview.blob) {
      const url = URL.createObjectURL(preview.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = preview.fileName || 'dokumen';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      return;
    }
    if (preview.imageUrl) {
      const a = document.createElement('a');
      a.href = preview.imageUrl;
      a.download = preview.fileName || 'foto-dokumentasi.webp';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  };

  const activeSheet = useMemo(() => {
    if (!parsed || parsed.kind !== 'spreadsheet') return null;
    return parsed.sheets[activeSheetIdx] || parsed.sheets[0] || null;
  }, [parsed, activeSheetIdx]);

  const filteredSheetRows = useMemo(() => {
    if (!activeSheet) return [];
    const q = sheetSearch.trim().toLowerCase();
    if (!q) {
      return activeSheet.rows.map((cells, idx) => ({ rowNumber: idx + 1, cells }));
    }
    return activeSheet.rows
      .map((cells, idx) => ({ rowNumber: idx + 1, cells }))
      .filter((r) => r.cells.some((c) => c.toLowerCase().includes(q)));
  }, [activeSheet, sheetSearch]);

  const headerIcon = useMemo(() => {
    if (parsed?.kind === 'image' || preview?.kind === 'image') {
      return <ImageIcon className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />;
    }
    if (parsed?.kind === 'spreadsheet') {
      return <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />;
    }
    if (parsed?.kind === 'presentation') {
      return <Presentation className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />;
    }
    return <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />;
  }, [parsed?.kind, preview?.kind]);

  const displaySize = preview
    ? preview.blob?.size || preview.originalSize || preview.storedSize || 0
    : 0;

  return (
    <AnimatePresence>
      {preview && (
        <ModalOverlay
          key="inapp-document-preview-modal"
          onBackdropClick={onClose}
          panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-5xl w-full max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl"
        >
          {/* Header */}
          <div className="shrink-0 px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                {headerIcon}
              </div>
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                  {preview.fileName}
                </h3>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-semibold">
                    <Lock className="w-3 h-3" />
                    {preview.storageProvider === 'cloudinary'
                      ? 'Pratinjau Privat · Cloudinary'
                      : preview.kind === 'image'
                        ? 'Pratinjau Gambar Aplikasi'
                        : 'Pratinjau Dokumen Aplikasi'}
                  </span>
                  {preview.subtitle && <span>{preview.subtitle}</span>}
                  {displaySize > 0 && (
                    <span className="font-mono">
                      Ukuran: {formatBytesId(displaySize)}
                    </span>
                  )}
                  {preview.decompressedFromGzip && (
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                      <CheckCircle2 className="w-3 h-3" />
                      Dekompresi GZIP otomatis
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Contextual Toolbar for Image Zoom/Rotate */}
              {parsed?.kind === 'image' && (
                <div className="hidden sm:inline-flex items-center gap-1 mr-1 px-1.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => setZoomPercent((z) => Math.max(50, z - 25))}
                    aria-label="Perkecil gambar"
                    title="Perkecil"
                    className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-900 cursor-pointer"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-1.5 text-[11px] font-mono font-bold text-slate-700 dark:text-slate-200 min-w-[42px] text-center">
                    {zoomPercent}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoomPercent((z) => Math.min(300, z + 25))}
                    aria-label="Perbesar gambar"
                    title="Perbesar"
                    className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-900 cursor-pointer"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setRotationDeg((r) => (r + 90) % 360)}
                    aria-label="Putar gambar 90 derajat"
                    title="Putar 90°"
                    className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-900 cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                  {(zoomPercent !== 100 || rotationDeg !== 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        setZoomPercent(100);
                        setRotationDeg(0);
                      }}
                      title="Reset tampilan"
                      className="px-2 py-1 rounded-lg text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:bg-white dark:hover:bg-slate-900 cursor-pointer"
                    >
                      Reset
                    </button>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup pratinjau"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Mobile Image Toolbar */}
          {parsed?.kind === 'image' && (
            <div className="sm:hidden shrink-0 px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-center gap-1.5">
              <button
                type="button"
                onClick={() => setZoomPercent((z) => Math.max(50, z - 25))}
                className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 text-xs font-mono font-bold text-slate-700 dark:text-slate-200">
                {zoomPercent}%
              </span>
              <button
                type="button"
                onClick={() => setZoomPercent((z) => Math.min(300, z + 25))}
                className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setRotationDeg((r) => (r + 90) % 360)}
                className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Putar
              </button>
              {(zoomPercent !== 100 || rotationDeg !== 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setZoomPercent(100);
                    setRotationDeg(0);
                  }}
                  className="min-h-[34px] px-2.5 rounded-lg text-xs font-semibold text-teal-700 dark:text-teal-400 cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
          )}

          {/* Body */}
          <div
            data-popup-scroll="true"
            className="flex-1 min-h-0 overflow-auto overscroll-contain bg-slate-100/90 dark:bg-slate-950"
          >
            {loading || !parsed ? (
              <div className="p-8 sm:p-12 flex flex-col items-center justify-center gap-3 text-center">
                <div className="w-10 h-10 rounded-full border-2 border-teal-600/30 border-t-teal-600 animate-spin" />
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Menyiapkan pratinjau langsung di aplikasi...
                </p>
              </div>
            ) : parsed.kind === 'image' ? (
              <div className="min-h-[55dvh] p-4 sm:p-6 flex items-center justify-center overflow-auto">
                <motion.img
                  src={parsed.imageUrl}
                  alt={preview.fileName}
                  onClick={() => setZoomPercent((z) => (z === 100 ? 175 : 100))}
                  animate={{ scale: zoomPercent / 100, rotate: rotationDeg }}
                  transition={INDICATOR_SPRING}
                  className={`max-w-full max-h-[68dvh] origin-center object-contain rounded-xl shadow-md border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 ${
                    zoomPercent > 100 ? 'cursor-zoom-out' : 'cursor-zoom-in'
                  }`}
                />
              </div>
            ) : parsed.kind === 'pdf' ? (
              <div className="w-full h-[70dvh] bg-slate-200 dark:bg-slate-900">
                <iframe
                  src={`${parsed.pdfUrl}#toolbar=1&navpanes=0`}
                  title={`Pratinjau ${preview.fileName}`}
                  className="w-full h-full border-0 bg-white"
                />
              </div>
            ) : parsed.kind === 'word' ? (
              <div className="p-4 sm:p-6">
                <div className="max-w-3xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm p-6 sm:p-10 space-y-3.5 text-slate-800 dark:text-slate-200">
                  <div className="pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-indigo-700 dark:text-indigo-400">
                      {parsed.formatLabel}
                    </span>
                    <span>{parsed.blocks.length} elemen konten</span>
                  </div>
                  {parsed.note && (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                      <Info className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{parsed.note}</span>
                    </div>
                  )}
                  {parsed.blocks.map((block, bIdx) => {
                    if (block.type === 'heading') {
                      const headingCls =
                        block.level === 1
                          ? 'text-xl sm:text-2xl font-bold font-display text-slate-950 dark:text-white pt-2'
                          : block.level === 2
                            ? 'text-lg font-bold font-display text-slate-900 dark:text-slate-100 pt-1.5'
                            : 'text-base font-bold text-slate-900 dark:text-slate-100 pt-1';
                      const alignCls = getTextAlignClass(block.align);
                      if (block.listMarker) {
                        if (block.align === 'center' || block.align === 'right') {
                          return (
                            <h4 key={bIdx} className={`${headingCls} ${alignCls}`}>
                              <span className="mr-2 tabular-nums">{block.listMarker}</span>
                              {renderDocRuns(block.runs)}
                            </h4>
                          );
                        }
                        return (
                          <h4
                            key={bIdx}
                            className={`${headingCls} ${alignCls} flex items-baseline gap-2.5`}
                          >
                            <span className="shrink-0 tabular-nums select-none">
                              {block.listMarker}
                            </span>
                            <span className="flex-1 min-w-0 break-words">
                              {renderDocRuns(block.runs)}
                            </span>
                          </h4>
                        );
                      }
                      return (
                        <h4 key={bIdx} className={`${headingCls} ${alignCls}`}>
                          {renderDocRuns(block.runs)}
                        </h4>
                      );
                    }
                    if (block.type === 'paragraph') {
                      const alignCls = getTextAlignClass(block.align);
                      if (block.isListItem) {
                        const indentCls = getListIndentClass(block.listDepth);
                        if (block.listMarkerType === 'none' || !block.listMarker) {
                          return (
                            <p
                              key={bIdx}
                              className={`text-sm leading-relaxed whitespace-pre-wrap break-words ${indentCls} ${alignCls}`}
                            >
                              {renderDocRuns(block.runs)}
                            </p>
                          );
                        }
                        const isOrdered = block.listMarkerType === 'ordered';
                        return (
                          <div
                            key={bIdx}
                            className={`text-sm leading-relaxed flex items-start gap-2 ${indentCls} ${alignCls}`}
                          >
                            <span
                              className={
                                isOrdered
                                  ? 'shrink-0 min-w-[1.5rem] font-semibold tabular-nums text-slate-700 dark:text-slate-300 select-none'
                                  : 'shrink-0 min-w-[1.15rem] text-center text-slate-700 dark:text-slate-300 select-none'
                              }
                            >
                              {block.listMarker}
                            </span>
                            <span className="flex-1 min-w-0 whitespace-pre-wrap break-words">
                              {renderDocRuns(block.runs)}
                            </span>
                          </div>
                        );
                      }
                      return (
                        <p
                          key={bIdx}
                          className={`text-sm leading-relaxed whitespace-pre-wrap break-words ${alignCls}`}
                        >
                          {renderDocRuns(block.runs)}
                        </p>
                      );
                    }
                    if (block.type === 'image') {
                      return (
                        <div key={bIdx} className="py-2 flex justify-center">
                          <img
                            src={block.url}
                            alt={block.alt}
                            className="max-w-full max-h-96 object-contain rounded-xl border border-slate-200 dark:border-slate-700"
                          />
                        </div>
                      );
                    }
                    // Table block
                    return (
                      <div
                        key={bIdx}
                        className="my-3 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700"
                      >
                        <table className="w-full text-xs border-collapse">
                          <tbody>
                            {block.rows.map((row, rIdx) => (
                              <tr
                                key={rIdx}
                                className={
                                  row.isHeader
                                    ? 'bg-slate-100 dark:bg-slate-800 font-semibold text-slate-900 dark:text-slate-100'
                                    : 'border-t border-slate-200 dark:border-slate-800 odd:bg-white even:bg-slate-50/50 dark:odd:bg-slate-900 dark:even:bg-slate-950/40'
                                }
                              >
                                {row.cells.map((cell, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className="px-3 py-2 border-r last:border-r-0 border-slate-200 dark:border-slate-800 whitespace-pre-wrap break-words align-top"
                                  >
                                    {cell || '\u00A0'}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : parsed.kind === 'spreadsheet' ? (
              <div className="p-4 sm:p-5 space-y-3">
                {/* Sheet selector & filter bar */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 px-2">
                      {parsed.formatLabel}
                    </span>
                    {parsed.sheets.length > 1 && (
                      <LayoutGroup id="preview-sheet-tabs">
                        <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 overflow-x-auto max-w-full">
                          {parsed.sheets.map((sheet, sIdx) => {
                            const isActive = sIdx === activeSheetIdx;
                            return (
                              <button
                                key={`${sheet.name}-${sIdx}`}
                                type="button"
                                onClick={() => setActiveSheetIdx(sIdx)}
                                className={`relative min-h-[30px] px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                                  isActive
                                    ? 'text-white'
                                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                }`}
                              >
                                {isActive && (
                                  <motion.span
                                    layoutId="preview-sheet-pill"
                                    transition={INDICATOR_SPRING}
                                    aria-hidden="true"
                                    className="absolute inset-0 rounded-md bg-emerald-600 shadow-xs"
                                  />
                                )}
                                <span className="relative z-10">{sheet.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      </LayoutGroup>
                    )}
                  </div>
                  <div className="relative w-full sm:w-56">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={sheetSearch}
                      onChange={(e) => setSheetSearch(e.target.value)}
                      placeholder="Cari isi tabel..."
                      className="w-full min-h-[34px] pl-8 pr-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400"
                    />
                  </div>
                </div>

                {activeSheet && activeSheet.rows.length > 0 ? (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs">
                    <div className="overflow-auto max-h-[58dvh]">
                      <table className="w-full text-xs border-separate border-spacing-0">
                        <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          <tr>
                            <th className="w-10 px-2 py-2 text-center font-mono text-[10.5px] border-b border-r border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 sticky left-0 z-20">
                              #
                            </th>
                            {Array.from({ length: activeSheet.colCount }).map((_, cIdx) => (
                              <th
                                key={cIdx}
                                className="px-3 py-2 text-left font-mono text-[10.5px] font-bold border-b border-r last:border-r-0 border-slate-200 dark:border-slate-700 whitespace-nowrap"
                              >
                                {getColumnLetter(cIdx)}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {filteredSheetRows.map(({ rowNumber, cells }) => (
                            <tr
                              key={rowNumber}
                              className={
                                rowNumber === 1
                                  ? 'bg-teal-50/70 dark:bg-teal-950/30 font-semibold text-slate-900 dark:text-slate-100'
                                  : 'odd:bg-white even:bg-slate-50/40 dark:odd:bg-slate-900 dark:even:bg-slate-950/40 text-slate-700 dark:text-slate-200'
                              }
                            >
                              <td className="px-2 py-2 text-center font-mono text-[10.5px] text-slate-400 border-b border-r border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 sticky left-0">
                                {rowNumber}
                              </td>
                              {cells.map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  className="px-3 py-2 border-b border-r last:border-r-0 border-slate-200/80 dark:border-slate-800 whitespace-pre-wrap max-w-xs break-words align-top"
                                >
                                  {cell || '\u00A0'}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="px-3.5 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>
                        Menampilkan {filteredSheetRows.length} dari {activeSheet.rows.length} baris ·{' '}
                        {activeSheet.colCount} kolom
                      </span>
                      {activeSheet.truncated && (
                        <span className="text-amber-700 dark:text-amber-400 font-medium">
                          Pratinjau dibatasi 400 baris pertama agar tetap ringan.
                        </span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
                    Sheet ini kosong atau tidak memiliki data sel.
                  </div>
                )}
              </div>
            ) : parsed.kind === 'presentation' ? (
              <div className="p-4 sm:p-6 space-y-4">
                {/* Presentation Deck Bar */}
                <div className="max-w-4xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-bold text-amber-700 dark:text-amber-400 px-1.5">
                      {parsed.formatLabel}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {parsed.slides.length} slide
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {slideViewMode === 'single' && parsed.slides.length > 1 && (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={activeSlideIdx <= 0}
                          onClick={() => setActiveSlideIdx((i) => Math.max(0, i - 1))}
                          className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          Sebelumnya
                        </button>
                        <span className="px-2 text-xs font-mono font-bold text-slate-700 dark:text-slate-200">
                          {activeSlideIdx + 1} / {parsed.slides.length}
                        </span>
                        <button
                          type="button"
                          disabled={activeSlideIdx >= parsed.slides.length - 1}
                          onClick={() =>
                            setActiveSlideIdx((i) => Math.min(parsed.slides.length - 1, i + 1))
                          }
                          className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
                        >
                          Berikutnya
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {parsed.slides.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setSlideViewMode((m) => (m === 'single' ? 'all' : 'single'))
                        }
                        className="min-h-[32px] px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        {slideViewMode === 'single' ? 'Tampilkan Semua Slide' : 'Mode Per Slide'}
                      </button>
                    )}
                  </div>
                </div>

                {parsed.slides.length === 0 ? (
                  <div className="max-w-4xl mx-auto p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
                    Presentasi tidak memiliki konten slide yang terbaca.
                  </div>
                ) : (
                  <div className="max-w-4xl mx-auto space-y-5">
                    {(slideViewMode === 'single'
                      ? [parsed.slides[activeSlideIdx] || parsed.slides[0]]
                      : parsed.slides
                    ).map((slide) => (
                      <div
                        key={slide.index}
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden"
                      >
                        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                          <h4 className="text-sm sm:text-base font-bold font-display text-slate-900 dark:text-slate-100">
                            {slide.title}
                          </h4>
                          <span className="px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[11px] font-mono font-bold text-amber-800 dark:text-amber-300 shrink-0">
                            Slide {slide.index}
                          </span>
                        </div>
                        <div className="p-5 sm:p-7 space-y-4">
                          {slide.items.length > 0 && (
                            <div className="space-y-2 text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                              {slide.items.map((item, pIdx) => {
                                const alignCls = getTextAlignClass(item.align);
                                const hasIndent = (item.listDepth || 0) > 0;
                                const indentCls =
                                  item.listMarker || item.listMarkerType === 'none' || hasIndent
                                    ? getListIndentClass(item.listDepth)
                                    : '';

                                if (item.listMarker) {
                                  const isOrdered = item.listMarkerType === 'ordered';
                                  return (
                                    <div
                                      key={pIdx}
                                      className={`flex items-start gap-2.5 ${indentCls} ${alignCls}`}
                                    >
                                      <span
                                        className={
                                          isOrdered
                                            ? 'shrink-0 min-w-[1.5rem] font-semibold tabular-nums text-slate-700 dark:text-slate-300 select-none'
                                            : 'shrink-0 min-w-[1.15rem] text-center text-slate-700 dark:text-slate-300 select-none'
                                        }
                                      >
                                        {item.listMarker}
                                      </span>
                                      <span className="flex-1 min-w-0 whitespace-pre-wrap break-words">
                                        {renderDocRuns(item.runs)}
                                      </span>
                                    </div>
                                  );
                                }

                                return (
                                  <p
                                    key={pIdx}
                                    className={`whitespace-pre-wrap break-words ${indentCls} ${alignCls}`}
                                  >
                                    {renderDocRuns(item.runs)}
                                  </p>
                                );
                              })}
                            </div>
                          )}

                          {slide.tables.map((tbl, tIdx) => (
                            <div
                              key={tIdx}
                              className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700"
                            >
                              <table className="w-full text-xs border-collapse">
                                <tbody>
                                  {tbl.map((row, rIdx) => (
                                    <tr
                                      key={rIdx}
                                      className={
                                        rIdx === 0
                                          ? 'bg-slate-100 dark:bg-slate-800 font-semibold'
                                          : 'border-t border-slate-200 dark:border-slate-800'
                                      }
                                    >
                                      {row.map((cell, cIdx) => (
                                        <td
                                          key={cIdx}
                                          className="px-3 py-2 border-r last:border-r-0 border-slate-200 dark:border-slate-800 whitespace-pre-wrap"
                                        >
                                          {cell || '\u00A0'}
                                        </td>
                                      ))}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ))}

                          {slide.images.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                              {slide.images.map((imgUrl, iIdx) => (
                                <img
                                  key={iIdx}
                                  src={imgUrl}
                                  alt={`Gambar slide ${slide.index}`}
                                  className="w-full max-h-72 object-contain rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                                />
                              ))}
                            </div>
                          )}

                          {slide.items.length === 0 &&
                            slide.tables.length === 0 &&
                            slide.images.length === 0 && (
                              <p className="text-xs text-slate-400 italic">
                                (Slide hanya berisi judul atau elemen grafis)
                              </p>
                            )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : parsed.kind === 'text' ? (
              <div className="p-4 sm:p-6">
                <div className="max-w-4xl mx-auto space-y-3">
                  {parsed.note && (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                      <Info className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{parsed.note}</span>
                    </div>
                  )}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xs">
                    <div className="pb-2.5 mb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-indigo-700 dark:text-indigo-400">
                        {parsed.formatLabel}
                      </span>
                      {parsed.truncated && <span>Ditampilkan 250.000 karakter pertama</span>}
                    </div>
                    <pre className="text-xs sm:text-[13px] font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words leading-relaxed overflow-x-auto">
                      {parsed.text || '(Dokumen kosong)'}
                    </pre>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-8 sm:p-10 flex flex-col items-center justify-center text-center space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center border border-indigo-200 dark:border-indigo-800">
                  <FileText className="w-7 h-7" />
                </div>
                <div className="max-w-md space-y-1.5">
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100 break-words">
                    {preview.fileName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {parsed.reason}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Unduh Salinan File
                </button>
              </div>
            )}
          </div>

          {/* Footer (matching header background in light & dark mode) */}
          <div className="shrink-0 px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end sm:justify-between gap-2">
            <p className="hidden sm:flex text-[11px] text-slate-500 dark:text-slate-400 items-center gap-1.5 min-w-0">
              <Maximize2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
              <span className="truncate">
                {parsed?.kind === 'image'
                  ? 'Klik gambar untuk zoom cepat · Langsung dibuka di pratinjau SIAKAD tanpa perlu mengunduh.'
                  : 'Dibuka langsung di pratinjau SIAKAD tanpa perlu mengunduh file ke perangkat.'}
              </span>
            </p>
            <div className="flex flex-nowrap items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDownload}
                className="min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                Unduh Salinan
              </button>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[36px] px-4 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                Tutup
              </button>
            </div>
          </div>
        </ModalOverlay>
      )}
    </AnimatePresence>
  );
};
