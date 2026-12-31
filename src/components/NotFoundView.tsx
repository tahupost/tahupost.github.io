import React, { useEffect } from 'react';
import { FolderX, GraduationCap, Home, Link2Off, RefreshCw } from 'lucide-react';
import { NotFoundReason } from '../types/academic';

const LOCKED_VIEWPORT_CONTENT =
  'width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no, viewport-fit=cover';

/**
 * Completely disables scrolling and zooming (wheel, Ctrl/Cmd+zoom, pinch-zoom, double-tap zoom,
 * and keyboard scroll/zoom shortcuts) while the Not Found screen is active.
 */
export function useLockScrollAndZoom(active: boolean) {
  useEffect(() => {
    if (!active || typeof window === 'undefined' || typeof document === 'undefined') return;

    const html = document.documentElement;
    const body = document.body;
    const viewportMeta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    const prevViewport = viewportMeta?.getAttribute('content') || '';

    const prevHtmlStyles = {
      overflow: html.style.overflow,
      overscrollBehavior: html.style.overscrollBehavior,
      touchAction: html.style.touchAction,
      height: html.style.height,
      position: html.style.position,
      inset: html.style.inset,
    };
    const prevBodyStyles = {
      overflow: body.style.overflow,
      overscrollBehavior: body.style.overscrollBehavior,
      touchAction: body.style.touchAction,
      height: body.style.height,
      position: body.style.position,
      inset: body.style.inset,
    };

    if (viewportMeta) {
      viewportMeta.setAttribute('content', LOCKED_VIEWPORT_CONTENT);
    }

    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    html.style.touchAction = 'none';
    html.style.height = '100dvh';
    html.style.position = 'fixed';
    html.style.inset = '0';

    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';
    body.style.touchAction = 'none';
    body.style.height = '100dvh';
    body.style.position = 'fixed';
    body.style.inset = '0';

    const preventEvent = (e: Event) => {
      e.preventDefault();
    };

    const preventKeyZoomOrScroll = (e: KeyboardEvent) => {
      const k = e.key;
      if (
        ((e.ctrlKey || e.metaKey) &&
          (k === '+' || k === '-' || k === '=' || k === '_' || k === '0')) ||
        k === 'ArrowUp' ||
        k === 'ArrowDown' ||
        k === 'PageUp' ||
        k === 'PageDown' ||
        k === 'Home' ||
        k === 'End' ||
        k === ' '
      ) {
        e.preventDefault();
      }
    };

    window.addEventListener('wheel', preventEvent, { passive: false });
    window.addEventListener('touchmove', preventEvent, { passive: false });
    window.addEventListener('gesturestart', preventEvent, { passive: false });
    window.addEventListener('gesturechange', preventEvent, { passive: false });
    window.addEventListener('gestureend', preventEvent, { passive: false });
    window.addEventListener('keydown', preventKeyZoomOrScroll, { passive: false });

    return () => {
      window.removeEventListener('wheel', preventEvent);
      window.removeEventListener('touchmove', preventEvent);
      window.removeEventListener('gesturestart', preventEvent);
      window.removeEventListener('gesturechange', preventEvent);
      window.removeEventListener('gestureend', preventEvent);
      window.removeEventListener('keydown', preventKeyZoomOrScroll);

      if (viewportMeta && prevViewport) {
        viewportMeta.setAttribute('content', prevViewport);
      }
      html.style.overflow = prevHtmlStyles.overflow;
      html.style.overscrollBehavior = prevHtmlStyles.overscrollBehavior;
      html.style.touchAction = prevHtmlStyles.touchAction;
      html.style.height = prevHtmlStyles.height;
      html.style.position = prevHtmlStyles.position;
      html.style.inset = prevHtmlStyles.inset;

      body.style.overflow = prevBodyStyles.overflow;
      body.style.overscrollBehavior = prevBodyStyles.overscrollBehavior;
      body.style.touchAction = prevBodyStyles.touchAction;
      body.style.height = prevBodyStyles.height;
      body.style.position = prevBodyStyles.position;
      body.style.inset = prevBodyStyles.inset;
    };
  }, [active]);
}

interface Props {
  reason: NotFoundReason;
  requestedCode?: string;
  requestedPath?: string;
  customDescription?: string;
  onRetry?: () => void;
  retrying?: boolean;
}

export const NotFoundView: React.FC<Props> = ({
  reason,
  requestedCode,
  requestedPath,
  customDescription,
  onRetry,
  retrying = false,
}) => {
  useLockScrollAndZoom(true);

  const isShareLink = reason === 'share_link';
  const eyebrow = isShareLink
    ? '404 · Tautan Laporan Tidak Ditemukan'
    : '404 · Direktori Web App Tidak Ditemukan';
  const title = isShareLink
    ? 'Tautan Nilai, Kehadiran & Rekap Tidak Ditemukan'
    : 'Direktori atau Halaman Aplikasi Tidak Ditemukan';
  const description =
    customDescription ||
    (isShareLink
      ? 'Kode tautan berbagi nilai, daftar hadir, dan evaluasi belajar yang Anda akses tidak valid atau tidak terdaftar. Pastikan tautan dari guru pengampu sudah benar.'
      : 'Direktori atau alamat halaman web app yang Anda tuju tidak tersedia di SIAKAD Presisi. Periksa kembali penulisan alamat URL atau kembali ke halaman utama.');

  const targetLabel = isShareLink ? 'Kode Tautan' : 'Direktori';
  const targetValue = isShareLink ? requestedCode || '' : requestedPath || '';

  return (
    <div className="fixed inset-0 h-dvh w-screen overflow-hidden overscroll-none touch-none select-none bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-4 pt-[calc(1rem+env(safe-area-inset-top,0px)+var(--wco-titlebar-height,0px))]">
      <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 text-center space-y-5 shadow-sm">
        <div className="flex items-center justify-center gap-2 text-slate-700 dark:text-slate-200">
          <div className="w-8 h-8 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
            <GraduationCap className="w-4 h-4" />
          </div>
          <span className="text-sm font-bold font-display tracking-tight">SIAKAD Presisi</span>
        </div>

        <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
          {isShareLink ? <Link2Off className="w-6 h-6" /> : <FolderX className="w-6 h-6" />}
        </div>

        <div className="space-y-1.5">
          <p className="text-[11px] font-mono font-semibold tracking-wider uppercase text-rose-600 dark:text-rose-400">
            {eyebrow}
          </p>
          <h1 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-snug">
            {title}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
            {description}
          </p>
          {targetValue && (
            <p className="pt-1 text-xs font-mono text-slate-500 dark:text-slate-400 break-all">
              {targetLabel}:{' '}
              <span className="font-semibold text-slate-700 dark:text-slate-200">{targetValue}</span>
            </p>
          )}
        </div>

        <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} />
              Coba Lagi
            </button>
          )}
          <a
            href="/"
            className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold transition-colors"
          >
            <Home className="w-4 h-4" />
            Halaman Utama
          </a>
        </div>
      </div>
    </div>
  );
};
