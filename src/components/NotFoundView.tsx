import React from 'react';
import { FileQuestion, GraduationCap, Home } from 'lucide-react';

interface Props {
  requestedCode?: string;
  requestedPath?: string;
}

export const NotFoundView: React.FC<Props> = ({ requestedCode, requestedPath }) => {
  const displayTarget = requestedCode || requestedPath || '';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-4 pt-[calc(1rem+env(safe-area-inset-top,0px))]">
      <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 text-center space-y-5 shadow-sm">
        <div className="flex items-center justify-center gap-2 text-slate-700 dark:text-slate-200">
          <div className="w-8 h-8 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
            <GraduationCap className="w-4 h-4" />
          </div>
          <span className="text-sm font-bold font-display tracking-tight">SIAKAD Presisi</span>
        </div>

        <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
          <FileQuestion className="w-6 h-6" />
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-mono font-semibold tracking-wider uppercase text-rose-600 dark:text-rose-400">
            404 · Tidak Ditemukan
          </p>
          <h1 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
            Tautan atau Halaman Tidak Ditemukan
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
            Kode tautan berbagi atau alamat halaman yang Anda buka tidak valid, sudah tidak tersedia, atau salah ketik. Silakan periksa kembali tautan dari guru pengampu.
          </p>
          {displayTarget && (
            <p className="pt-1 text-xs font-mono text-slate-500 dark:text-slate-400 break-all">
              Alamat / ID: <span className="font-semibold text-slate-700 dark:text-slate-200">{displayTarget}</span>
            </p>
          )}
        </div>

        <div className="pt-1 flex items-center justify-center">
          <a
            href="/"
            className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold transition-colors"
          >
            <Home className="w-4 h-4" />
            Kembali ke Halaman Utama
          </a>
        </div>
      </div>
    </div>
  );
};
