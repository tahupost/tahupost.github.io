import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileText,
  Lock,
  X,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { ModalOverlay } from './MotionPrimitives';
import { isPdfDocument, isPlainTextDocument } from '../lib/cloudinaryClient';
import { formatBytesId } from '../lib/fileCompression';

export interface DocumentPreviewPayload {
  fileName: string;
  mimeType: string;
  blob: Blob;
  originalSize?: number;
  storedSize?: number;
  decompressedFromGzip?: boolean;
  storageProvider?: 'cloudinary' | 'firestore';
}

interface Props {
  preview: DocumentPreviewPayload | null;
  onClose: () => void;
}

export const DocumentPreviewModal: React.FC<Props> = ({ preview, onClose }) => {
  const [blobUrl, setBlobUrl] = useState<string>('');
  const [textContent, setTextContent] = useState<string | null>(null);
  const [loadingText, setLoadingText] = useState(false);

  const isPdf = preview ? isPdfDocument(preview.mimeType, preview.fileName) : false;
  const isText = preview ? isPlainTextDocument(preview.mimeType, preview.fileName) : false;

  useEffect(() => {
    if (!preview) {
      setBlobUrl('');
      setTextContent(null);
      return;
    }

    const url = URL.createObjectURL(preview.blob);
    setBlobUrl(url);

    let cancelled = false;
    if (isPlainTextDocument(preview.mimeType, preview.fileName)) {
      setLoadingText(true);
      preview.blob
        .text()
        .then((txt) => {
          if (!cancelled) {
            setTextContent(txt.slice(0, 200_000));
          }
        })
        .catch(() => {
          if (!cancelled) setTextContent('Tidak dapat membaca isi teks dokumen.');
        })
        .finally(() => {
          if (!cancelled) setLoadingText(false);
        });
    } else {
      setTextContent(null);
    }

    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
    };
  }, [preview]);

  const handleDownload = () => {
    if (!preview || !blobUrl) return;
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = preview.fileName || 'dokumen';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <AnimatePresence>
      {preview && (
        <ModalOverlay
          key="inapp-document-preview-modal"
          panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-4xl w-full max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl"
        >
          {/* Header */}
          <div className="shrink-0 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <h3 className="text-sm sm:text-base font-bold font-display text-slate-900 dark:text-slate-100 truncate">
                  {preview.fileName}
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-semibold">
                  <Lock className="w-3 h-3" />
                  {preview.storageProvider === 'cloudinary'
                    ? 'Dokumen Privat (Cloudinary)'
                    : 'Dokumen Lampiran'}
                </span>
                <span className="font-mono">
                  Ukuran asli: {formatBytesId(preview.blob.size || preview.originalSize || 0)}
                </span>
                {preview.decompressedFromGzip && (
                  <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                    <CheckCircle2 className="w-3 h-3" />
                    Dekompresi GZIP otomatis selesai
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup pratinjau dokumen"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Body */}
          <div
            data-popup-scroll="true"
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain bg-slate-50 dark:bg-slate-950"
          >
            {isPdf && blobUrl ? (
              <iframe
                src={blobUrl}
                title={`Pratinjau ${preview.fileName}`}
                className="w-full h-[68dvh] border-0 bg-white"
              />
            ) : isText ? (
              <div className="p-4 sm:p-5">
                {loadingText ? (
                  <div className="h-48 rounded-xl bg-slate-200/70 dark:bg-slate-800 animate-pulse" />
                ) : (
                  <pre className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words leading-relaxed overflow-x-auto">
                    {textContent || '(Dokumen kosong)'}
                  </pre>
                )}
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
                    File telah didekompresi otomatis dari penyimpanan privat menjadi file asli utuh ({formatBytesId(preview.blob.size)}). Browser tidak menampilkan pratinjau langsung untuk format dokumen perkantoran ini—klik tombol di bawah untuk mengunduh dan membukanya di perangkat Anda.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Unduh &amp; Buka Dokumen
                </button>
              </div>
            )}
          </div>

          {/* Footer (matching header background in light & dark mode) */}
          <div className="shrink-0 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Akses privat melalui aplikasi · File asli terjaga utuh tanpa kerusakan format.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownload}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh
              </button>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[38px] px-4 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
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
