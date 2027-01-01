import React, { useMemo, useRef, useState } from 'react';
import ExcelJS from 'exceljs';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  CloudUpload,
  Download,
  FileSpreadsheet,
  FolderOpen,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { ModalOverlay } from './MotionPrimitives';
import { useDeleteConfirm } from '../context/DeleteConfirmContext';
import {
  deleteExcelTemplateFile,
  loadExcelTemplateFileBuffer,
  updateExcelTemplateFileMeta,
  uploadAndCreateExcelTemplateFile,
} from '../services/academicService';
import {
  ExcelTemplateFile,
  FIELD_LIMITS,
  SchoolExcelFormat,
} from '../types/academic';

interface StagedExcelUpload {
  file: File;
  buffer: ArrayBuffer;
  sheetNames: string[];
  defaultSheetName: string;
  name: string;
  description: string;
}

export interface ExcelTemplateLibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  canManage: boolean;
  currentUserName: string;
  templateFiles: ExcelTemplateFile[];
  loadingFiles: boolean;
  schoolFormats: SchoolExcelFormat[];
  activeTemplateFileId?: string;
  activeCloudinaryPublicId?: string;
  selectingFileId?: string | null;
  onRefresh: () => Promise<void>;
  onSelectFile: (file: ExcelTemplateFile, preloadedBuffer?: ArrayBuffer) => Promise<void>;
  onFilesChanged: (nextFiles: ExcelTemplateFile[]) => void;
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTemplateTimestamp(raw: unknown): string {
  let ms = 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    ms = raw;
  } else if (raw && typeof raw === 'object') {
    const rec = raw as { toMillis?: () => number; seconds?: number };
    if (typeof rec.toMillis === 'function') ms = rec.toMillis();
    else if (typeof rec.seconds === 'number') ms = rec.seconds * 1000;
  }
  if (!ms) return 'Baru diunggah';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return '';
  }
}

export const ExcelTemplateLibraryModal: React.FC<ExcelTemplateLibraryModalProps> = ({
  isOpen,
  onClose,
  canManage,
  currentUserName,
  templateFiles,
  loadingFiles,
  schoolFormats,
  activeTemplateFileId,
  activeCloudinaryPublicId,
  selectingFileId,
  onRefresh,
  onSelectFile,
  onFilesChanged,
}) => {
  const { requestDelete } = useDeleteConfirm();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [parsingFile, setParsingFile] = useState(false);
  const [stagedUpload, setStagedUpload] = useState<StagedExcelUpload | null>(null);
  const [uploading, setUploading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalSuccess, setModalSuccess] = useState<string | null>(null);

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const usageCountByFileId = useMemo(() => {
    const map = new Map<string, number>();
    for (const fmt of schoolFormats) {
      for (const f of templateFiles) {
        if (
          (fmt.templateFileId && fmt.templateFileId === f.id) ||
          (fmt.fileCloudinaryPublicId && fmt.fileCloudinaryPublicId === f.cloudinaryPublicId)
        ) {
          map.set(f.id, (map.get(f.id) || 0) + 1);
        }
      }
    }
    return map;
  }, [schoolFormats, templateFiles]);

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return templateFiles;
    return templateFiles.filter((item) => {
      if (item.name.toLowerCase().includes(q)) return true;
      if (item.fileName.toLowerCase().includes(q)) return true;
      if (item.description?.toLowerCase().includes(q)) return true;
      if (item.sheetNames?.some((s) => s.toLowerCase().includes(q))) return true;
      return false;
    });
  }, [templateFiles, searchQuery]);

  const stageExcelFile = async (file: File) => {
    setModalError(null);
    setModalSuccess(null);

    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      setModalError('Hanya file Excel berformat .xlsx yang didukung sebagai file patokan.');
      return;
    }

    if (file.size <= 0) {
      setModalError('File Excel kosong. Pilih file .xlsx yang valid.');
      return;
    }

    if (file.size > FIELD_LIMITS.excelTemplateMaxBytes) {
      setModalError('Ukuran file Excel melebihi batas maksimal 5 MB untuk penyimpanan Cloudinary.');
      return;
    }

    setParsingFile(true);
    try {
      const buffer = await file.arrayBuffer();
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer);
      const sheetNames = wb.worksheets.map((w) => w.name).filter(Boolean);
      if (sheetNames.length === 0) {
        setModalError('File Excel tidak memiliki worksheet yang dapat dibaca.');
        return;
      }

      const defaultName = file.name
        .replace(/\.xlsx$/i, '')
        .replace(/[_-]+/g, ' ')
        .trim()
        .slice(0, FIELD_LIMITS.excelTemplateNameMax);

      setStagedUpload({
        file,
        buffer,
        sheetNames,
        defaultSheetName: sheetNames[0],
        name: defaultName || 'Template Excel Patokan',
        description: '',
      });
    } catch {
      setModalError(
        'File .xlsx gagal dibaca. Pastikan file tidak rusak, tidak terkunci kata sandi, dan berformat Office Open XML (.xlsx).',
      );
    } finally {
      setParsingFile(false);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void stageExcelFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (!canManage || uploading || parsingFile) return;
    const file = e.dataTransfer.files?.[0];
    if (file) void stageExcelFile(file);
  };

  const handleConfirmUpload = async (selectImmediately: boolean) => {
    if (!canManage || !stagedUpload || uploading) return;
    const trimmedName = stagedUpload.name.trim();
    if (!trimmedName) {
      setModalError('Nama file patokan wajib diisi.');
      return;
    }

    setModalError(null);
    setModalSuccess(null);
    setUploading(true);
    try {
      const created = await uploadAndCreateExcelTemplateFile({
        name: trimmedName,
        description: stagedUpload.description.trim(),
        fileName: stagedUpload.file.name,
        buffer: stagedUpload.buffer,
        sheetNames: stagedUpload.sheetNames,
        defaultSheetName: stagedUpload.defaultSheetName,
        uploadedByName: currentUserName,
      });

      const uploadedBuffer = stagedUpload.buffer;
      const nextList = [created, ...templateFiles.filter((f) => f.id !== created.id)];
      onFilesChanged(nextList);
      setStagedUpload(null);

      if (selectImmediately) {
        await onSelectFile(created, uploadedBuffer);
        onClose();
      } else {
        setModalSuccess(
          `File "${created.name}" (${formatFileSize(created.fileSizeBytes)}) berhasil diunggah ke Cloudinary.`,
        );
      }
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'Gagal mengunggah file Excel patokan ke Cloudinary.',
      );
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadOriginal = async (file: ExcelTemplateFile) => {
    setModalError(null);
    setDownloadingId(file.id);
    try {
      const buffer = await loadExcelTemplateFileBuffer(file);
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.fileName.toLowerCase().endsWith('.xlsx')
        ? file.fileName
        : `${file.fileName}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'Gagal mengunduh file asli dari Cloudinary.',
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const startEditItem = (file: ExcelTemplateFile) => {
    setEditingId(file.id);
    setEditName(file.name);
    setEditDescription(file.description || '');
    setModalError(null);
  };

  const handleSaveEdit = async (fileId: string) => {
    if (!editName.trim()) {
      setModalError('Nama file patokan tidak boleh kosong.');
      return;
    }
    setSavingEdit(true);
    setModalError(null);
    try {
      await updateExcelTemplateFileMeta(fileId, {
        name: editName.trim(),
        description: editDescription.trim(),
      });
      onFilesChanged(
        templateFiles.map((item) =>
          item.id === fileId
            ? {
                ...item,
                name: editName.trim().slice(0, FIELD_LIMITS.excelTemplateNameMax),
                description: editDescription.trim().slice(0, FIELD_LIMITS.excelTemplateDescMax),
              }
            : item,
        ),
      );
      setEditingId(null);
      setModalSuccess('Informasi file patokan berhasil diperbarui.');
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'Gagal memperbarui nama file patokan.',
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteItem = (file: ExcelTemplateFile) => {
    if (!canManage) return;
    const usageCount = usageCountByFileId.get(file.id) || 0;
    requestDelete({
      key: `excel-template-file:${file.id}`,
      title: 'Hapus File Excel Patokan',
      targetLabel: file.name,
      description:
        usageCount > 0
          ? `Perhatian: File ini sedang tertaut pada ${usageCount} format sekolah. Menghapusnya dari Cloudinary akan membuat format tersebut perlu memilih file patokan pengganti.`
          : `File "${file.fileName}" akan dihapus permanen dari pustaka dan penyimpanan Cloudinary.`,
      onConfirm: async () => {
        await deleteExcelTemplateFile(file);
        onFilesChanged(templateFiles.filter((item) => item.id !== file.id));
        setModalSuccess(`File "${file.name}" berhasil dihapus dari Cloudinary.`);
      },
    });
  };

  const handleRefreshClick = async () => {
    setRefreshing(true);
    setModalError(null);
    try {
      await onRefresh();
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'Gagal memuat ulang daftar file Excel patokan.',
      );
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <ModalOverlay
          key="excel-template-library-modal"
          onBackdropClick={() => {
            if (!uploading && !selectingFileId) onClose();
          }}
          panelClassName="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-3xl max-h-[90dvh] flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="shrink-0 p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/80 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                <CloudUpload className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 truncate">
                  Manajemen File Excel Patokan
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  Unggah, kelola daftar, dan pilih file patokan .xlsx tersimpan aman di Cloudinary (maks. 5 MB).
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={refreshing || loadingFiles}
                onClick={() => void handleRefreshClick()}
                title="Muat ulang daftar file"
                aria-label="Muat ulang daftar file"
                className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing || loadingFiles ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                disabled={uploading || Boolean(selectingFileId)}
                onClick={onClose}
                aria-label="Tutup manajemen file patokan"
                className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0 disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Scrollable Body */}
          <div
            data-popup-scroll="true"
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-5"
          >
            {/* Alerts */}
            {modalError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-800 dark:text-rose-200 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="flex-1">{modalError}</span>
              </div>
            )}

            {modalSuccess && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="flex-1">{modalSuccess}</span>
              </div>
            )}

            {/* Upload Area (Admin / Permitted Operator) */}
            {canManage && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                    Unggah File Patokan Baru ke Cloudinary
                  </h4>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                    <Cloud className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                    Penyimpanan Privat · Maks. 5 MB
                  </span>
                </div>

                {!stagedUpload ? (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      setDragActive(false);
                    }}
                    onDrop={handleDrop}
                    onClick={() => !parsingFile && fileInputRef.current?.click()}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ' ') && !parsingFile) {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors cursor-pointer ${
                      dragActive
                        ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/30'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/50 hover:border-teal-400 dark:hover:border-teal-600 hover:bg-teal-50/30 dark:hover:bg-teal-950/20'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx"
                      onChange={handleFileInputChange}
                      className="hidden"
                    />
                    <div className="w-11 h-11 mx-auto mb-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-teal-700 dark:text-teal-400 flex items-center justify-center shadow-xs">
                      {parsingFile ? (
                        <Loader2 className="w-5 h-5 animate-spin" />
                      ) : (
                        <Upload className="w-5 h-5" />
                      )}
                    </div>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                      {parsingFile
                        ? 'Memeriksa struktur worksheet Excel...'
                        : 'Klik atau seret file Excel (.xlsx) ke sini'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Format .xlsx asli dengan tata letak, merge cell, border, dan rumus akan diunggah ke Cloudinary agar dapat dipilih kapan saja.
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-teal-200 dark:border-teal-800/80 bg-teal-50/40 dark:bg-teal-950/25 p-4 space-y-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-teal-100 dark:bg-teal-900/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0 mt-0.5">
                          <FileSpreadsheet className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-100 break-all">
                            {stagedUpload.file.name}
                          </p>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                            {formatFileSize(stagedUpload.file.size)} · {stagedUpload.sheetNames.length} sheet (
                            {stagedUpload.sheetNames.slice(0, 3).join(', ')}
                            {stagedUpload.sheetNames.length > 3
                              ? ` +${stagedUpload.sheetNames.length - 3}`
                              : ''}
                            )
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => setStagedUpload(null)}
                        className="p-1.5 rounded-lg text-slate-400 hover:bg-white dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0 disabled:opacity-50"
                        title="Batalkan file terpilih"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Nama Label File Patokan *
                        </label>
                        <input
                          type="text"
                          value={stagedUpload.name}
                          maxLength={FIELD_LIMITS.excelTemplateNameMax}
                          disabled={uploading}
                          onChange={(e) =>
                            setStagedUpload((prev) =>
                              prev ? { ...prev, name: e.target.value } : prev,
                            )
                          }
                          placeholder="Mis. Leger Nilai Kurikulum Merdeka 2026"
                          className="w-full min-h-[38px] px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Catatan Singkat (Opsional)
                        </label>
                        <input
                          type="text"
                          value={stagedUpload.description}
                          maxLength={FIELD_LIMITS.excelTemplateDescMax}
                          disabled={uploading}
                          onChange={(e) =>
                            setStagedUpload((prev) =>
                              prev ? { ...prev, description: e.target.value } : prev,
                            )
                          }
                          placeholder="Mis. Untuk semua jurusan Semester Genap"
                          className="w-full min-h-[38px] px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => void handleConfirmUpload(false)}
                        className="min-h-[38px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {uploading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CloudUpload className="w-3.5 h-3.5" />
                        )}
                        <span>Simpan ke Pustaka</span>
                      </button>
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => void handleConfirmUpload(true)}
                        className="min-h-[38px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {uploading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        <span>{uploading ? 'Mengunggah ke Cloudinary...' : 'Unggah & Langsung Pilih'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* File Library List */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                    Daftar File Patokan Tersimpan
                  </h4>
                  <span className="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-bold font-mono">
                    {templateFiles.length}
                  </span>
                </div>

                {templateFiles.length > 0 && (
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Cari nama file atau sheet..."
                      className="w-full h-9 pl-8 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-teal-600"
                    />
                  </div>
                )}
              </div>

              {loadingFiles && templateFiles.length === 0 ? (
                <div className="p-8 text-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
                  <Loader2 className="w-6 h-6 text-teal-600 dark:text-teal-400 animate-spin mx-auto mb-2" />
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Memuat daftar file Excel patokan dari cloud...
                  </p>
                </div>
              ) : filteredFiles.length === 0 ? (
                <div className="p-8 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-700">
                  <FolderOpen className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto mb-2.5" />
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    {templateFiles.length === 0
                      ? 'Belum ada file Excel patokan di pustaka Cloudinary'
                      : 'Tidak ada file yang cocok dengan pencarian'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                    {templateFiles.length === 0
                      ? 'Unggah file .xlsx patokan melalui area unggah di atas agar dapat dikelola dan dipilih untuk format ekspor nilai.'
                      : 'Coba kata kunci lain atau hapus teks pencarian.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredFiles.map((file) => {
                    const isActive =
                      (Boolean(activeTemplateFileId) && activeTemplateFileId === file.id) ||
                      (Boolean(activeCloudinaryPublicId) &&
                        activeCloudinaryPublicId === file.cloudinaryPublicId);
                    const usageCount = usageCountByFileId.get(file.id) || 0;
                    const isSelecting = selectingFileId === file.id;
                    const isEditing = editingId === file.id;

                    return (
                      <div
                        key={file.id}
                        className={`p-3.5 rounded-xl border transition-colors ${
                          isActive
                            ? 'border-teal-400 dark:border-teal-600 bg-teal-50/45 dark:bg-teal-950/25'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        {isEditing ? (
                          <div className="space-y-2.5">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <input
                                type="text"
                                value={editName}
                                maxLength={FIELD_LIMITS.excelTemplateNameMax}
                                disabled={savingEdit}
                                onChange={(e) => setEditName(e.target.value)}
                                placeholder="Nama file patokan"
                                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600"
                              />
                              <input
                                type="text"
                                value={editDescription}
                                maxLength={FIELD_LIMITS.excelTemplateDescMax}
                                disabled={savingEdit}
                                onChange={(e) => setEditDescription(e.target.value)}
                                placeholder="Catatan singkat (opsional)"
                                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600"
                              />
                            </div>
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                disabled={savingEdit}
                                onClick={() => setEditingId(null)}
                                className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                Batal
                              </button>
                              <button
                                type="button"
                                disabled={savingEdit}
                                onClick={() => void handleSaveEdit(file.id)}
                                className="h-8 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                {savingEdit && <Loader2 className="w-3 h-3 animate-spin" />}
                                <span>Simpan</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <div
                                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                                  isActive
                                    ? 'bg-teal-100 dark:bg-teal-900/60 border-teal-300 dark:border-teal-700 text-teal-700 dark:text-teal-300'
                                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-teal-700 dark:text-teal-400'
                                }`}
                              >
                                <FileSpreadsheet className="w-5 h-5" />
                              </div>

                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug break-words">
                                    {file.name}
                                  </p>
                                  {isActive && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-700 text-white text-[10px] font-bold">
                                      <Check className="w-3 h-3" />
                                      Dipakai Sekarang
                                    </span>
                                  )}
                                  {usageCount > 0 && !isActive && (
                                    <span className="px-2 py-0.5 rounded-md bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-semibold">
                                      Dipakai {usageCount} format
                                    </span>
                                  )}
                                </div>

                                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 break-all">
                                  {file.fileName}
                                </p>

                                {file.description && (
                                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                    {file.description}
                                  </p>
                                )}

                                <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/40 border border-sky-200/70 dark:border-sky-800/70 text-sky-700 dark:text-sky-300 font-semibold">
                                    <Cloud className="w-3 h-3" />
                                    Cloudinary
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                                    {formatFileSize(file.fileSizeBytes)}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-medium text-slate-700 dark:text-slate-300">
                                    {file.sheetNames.length} sheet
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="w-3 h-3" />
                                    {formatTemplateTimestamp(file.createdAt)}
                                  </span>
                                </div>

                                {file.sheetNames.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                    {file.sheetNames.slice(0, 4).map((sn) => (
                                      <span
                                        key={sn}
                                        className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800/90 text-[10px] font-medium text-slate-600 dark:text-slate-300"
                                      >
                                        {sn}
                                      </span>
                                    ))}
                                    {file.sheetNames.length > 4 && (
                                      <span className="text-[10px] text-slate-400">
                                        +{file.sheetNames.length - 4} lainnya
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Actions */}
                            <div className="flex items-center justify-end gap-1.5 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-200/70 dark:border-slate-800">
                              <button
                                type="button"
                                disabled={Boolean(selectingFileId) || uploading}
                                onClick={async () => {
                                  setModalError(null);
                                  try {
                                    await onSelectFile(file);
                                    onClose();
                                  } catch (err) {
                                    setModalError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Gagal memuat file Excel dari Cloudinary.',
                                    );
                                  }
                                }}
                                className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                                  isActive
                                    ? 'bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-200 border border-teal-300 dark:border-teal-700 hover:bg-teal-200/70'
                                    : 'bg-teal-700 hover:bg-teal-800 text-white'
                                }`}
                              >
                                {isSelecting ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Check className="w-3.5 h-3.5" />
                                )}
                                <span>
                                  {isSelecting
                                    ? 'Memuat...'
                                    : isActive
                                      ? 'Muat Ulang'
                                      : 'Pilih'}
                                </span>
                              </button>

                              <button
                                type="button"
                                disabled={downloadingId === file.id}
                                onClick={() => void handleDownloadOriginal(file)}
                                title="Unduh file .xlsx asli dari Cloudinary"
                                aria-label={`Unduh ${file.name}`}
                                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                              >
                                {downloadingId === file.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Download className="w-3.5 h-3.5" />
                                )}
                              </button>

                              {canManage && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => startEditItem(file)}
                                    title="Ubah nama atau catatan"
                                    aria-label={`Ubah informasi ${file.name}`}
                                    className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleDeleteItem(file)}
                                    title="Hapus file dari pustaka & Cloudinary"
                                    aria-label={`Hapus ${file.name}`}
                                    className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl border border-rose-200 dark:border-rose-800/70 bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              File tersimpan terenkripsi di penyimpanan privat Cloudinary &amp; di-cache lokal untuk akses instan.
            </p>
            <button
              type="button"
              disabled={uploading || Boolean(selectingFileId)}
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              Tutup
            </button>
          </div>
        </ModalOverlay>
      )}
    </AnimatePresence>
  );
};
