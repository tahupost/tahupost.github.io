import React, { useCallback, useEffect, useState } from 'react';
import {
  CloudOff,
  Download,
  HardDriveDownload,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  DesktopFrontendStatusSnapshot,
  DesktopRuntimeUpdateStatus,
} from '../types/desktop';
import {
  getDesktopBridge,
  isUserActivelyEditingInput,
} from '../utils/desktopBridge';

interface DesktopUpdateBannerProps {
  hasPendingWrites: boolean;
}

export const DesktopUpdateBanner: React.FC<DesktopUpdateBannerProps> = ({
  hasPendingWrites,
}) => {
  const bridge = getDesktopBridge();
  const [frontendStatus, setFrontendStatus] =
    useState<DesktopFrontendStatusSnapshot | null>(null);
  const [runtimeStatus, setRuntimeStatus] =
    useState<DesktopRuntimeUpdateStatus | null>(null);
  const [dismissedFrontendVersion, setDismissedFrontendVersion] = useState<
    string | null
  >(null);
  const [dismissedRuntimeVersion, setDismissedRuntimeVersion] = useState<
    string | null
  >(null);
  const [dismissedFallbackNotice, setDismissedFallbackNotice] = useState(false);
  const [busyAction, setBusyAction] = useState<
    'frontend' | 'reconnect' | 'runtime-download' | 'runtime-install' | null
  >(null);
  const [actionWarning, setActionWarning] = useState<string | null>(null);

  useEffect(() => {
    if (!bridge) return;
    void bridge.setDirtyState(hasPendingWrites).catch(() => {});
  }, [bridge, hasPendingWrites]);

  useEffect(() => {
    if (!bridge) return;

    let active = true;
    void bridge
      .getFrontendStatus()
      .then((status) => {
        if (active) setFrontendStatus(status);
      })
      .catch(() => {});
    void bridge
      .getRuntimeUpdateStatus()
      .then((status) => {
        if (active) setRuntimeStatus(status);
      })
      .catch(() => {});

    const unsubFrontend = bridge.onFrontendStatusChanged((status) => {
      setFrontendStatus(status);
      if (status.mode === 'remote') {
        setDismissedFallbackNotice(false);
      }
    });
    const unsubRuntime = bridge.onRuntimeUpdateChanged((status) => {
      setRuntimeStatus(status);
    });

    const handleOnline = () => {
      void bridge.checkFrontendUpdate().catch(() => {});
    };
    window.addEventListener('online', handleOnline);

    return () => {
      active = false;
      unsubFrontend();
      unsubRuntime();
      window.removeEventListener('online', handleOnline);
    };
  }, [bridge]);

  const handleApplyFrontendUpdate = useCallback(async () => {
    if (!bridge || busyAction) return;
    if (hasPendingWrites) {
      setActionWarning(
        'Masih ada perubahan data yang sedang disinkronkan. Tunggu hingga selesai sebelum memuat ulang.',
      );
      return;
    }
    if (isUserActivelyEditingInput()) {
      setActionWarning(
        'Selesaikan pengisian input yang sedang aktif terlebih dahulu, lalu klik Muat Ulang.',
      );
      return;
    }
    setActionWarning(null);
    setBusyAction('frontend');
    try {
      const res = await bridge.applyFrontendUpdate();
      if (!res.ok && res.message) {
        setActionWarning(res.message);
      }
    } catch {
      setActionWarning('Gagal menerapkan pembaruan tampilan.');
    } finally {
      setBusyAction(null);
    }
  }, [bridge, busyAction, hasPendingWrites]);

  const handleRetryRemote = useCallback(async () => {
    if (!bridge || busyAction) return;
    if (hasPendingWrites) {
      setActionWarning(
        'Masih ada perubahan data yang menunggu sinkronisasi. Data tetap aman di cache lokal.',
      );
      return;
    }
    setActionWarning(null);
    setBusyAction('reconnect');
    try {
      const res = await bridge.retryRemoteConnection();
      if (!res.ok && res.message) {
        setActionWarning(res.message);
      }
    } catch {
      setActionWarning('Server frontend masih belum merespons.');
    } finally {
      setBusyAction(null);
    }
  }, [bridge, busyAction, hasPendingWrites]);

  const handleDownloadRuntimeUpdate = useCallback(async () => {
    if (!bridge || busyAction) return;
    setActionWarning(null);
    setBusyAction('runtime-download');
    try {
      const res = await bridge.downloadRuntimeUpdate();
      if (!res.ok && res.message) {
        setActionWarning(res.message);
      }
    } finally {
      setBusyAction(null);
    }
  }, [bridge, busyAction]);

  const handleInstallRuntimeUpdate = useCallback(async () => {
    if (!bridge || busyAction) return;
    if (hasPendingWrites) {
      setActionWarning(
        'Tunggu sinkronisasi data selesai sebelum memulai ulang aplikasi desktop.',
      );
      return;
    }
    setActionWarning(null);
    setBusyAction('runtime-install');
    try {
      await bridge.installRuntimeUpdate();
    } finally {
      setBusyAction(null);
    }
  }, [bridge, busyAction, hasPendingWrites]);

  if (!bridge) return null;

  const showLocalFallbackBanner =
    frontendStatus?.mode === 'local-fallback' && !dismissedFallbackNotice;

  const latestFrontendKey =
    frontendStatus?.latestRemoteVersion || frontendStatus?.remoteUrl || 'new';
  const showFrontendUpdateBanner =
    Boolean(frontendStatus?.updateAvailable) &&
    frontendStatus?.mode === 'remote' &&
    dismissedFrontendVersion !== latestFrontendKey;

  const runtimeVersionKey = runtimeStatus?.availableVersion || 'runtime';
  const showRuntimeUpdateBanner =
    Boolean(
      runtimeStatus &&
        (runtimeStatus.stage === 'available' ||
          runtimeStatus.stage === 'downloading' ||
          runtimeStatus.stage === 'downloaded'),
    ) && dismissedRuntimeVersion !== runtimeVersionKey;

  if (
    !showLocalFallbackBanner &&
    !showFrontendUpdateBanner &&
    !showRuntimeUpdateBanner
  ) {
    return null;
  }

  return (
    <div
      className="fixed bottom-4 right-4 z-[90] flex flex-col gap-2.5 max-w-md w-[calc(100vw-2rem)] pointer-events-none"
      role="region"
      aria-label="Notifikasi Aplikasi Desktop"
    >
      {showLocalFallbackBanner && frontendStatus && (
        <div className="pointer-events-auto rounded-2xl border border-amber-200 dark:border-amber-800/80 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-lg p-3.5 text-xs">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <CloudOff className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  Mode Cache Lokal Terverifikasi
                </p>
                <button
                  type="button"
                  onClick={() => setDismissedFallbackNotice(true)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  aria-label="Tutup pemberitahuan mode cache lokal"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                Server frontend sedang tidak terjangkau. Aplikasi menggunakan salinan lokal
                terverifikasi{' '}
                {frontendStatus.loadedVersion ? `(${frontendStatus.loadedVersion})` : ''}.
              </p>
              {actionWarning && (
                <p className="text-amber-700 dark:text-amber-300 mt-1.5 font-medium">
                  {actionWarning}
                </p>
              )}
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null || hasPendingWrites}
                  onClick={() => void handleRetryRemote()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-semibold transition-colors cursor-pointer"
                >
                  <RotateCcw
                    className={`w-3.5 h-3.5 ${busyAction === 'reconnect' ? 'animate-spin' : ''}`}
                  />
                  {busyAction === 'reconnect'
                    ? 'Menghubungkan...'
                    : 'Hubungkan ke Server'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showFrontendUpdateBanner && frontendStatus && (
        <div className="pointer-events-auto rounded-2xl border border-teal-200 dark:border-teal-800/80 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-lg p-3.5 text-xs">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  Versi Tampilan Baru Tersedia
                </p>
                <button
                  type="button"
                  onClick={() => setDismissedFrontendVersion(latestFrontendKey)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  aria-label="Tunda pembaruan tampilan"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                Pembaruan frontend{' '}
                {frontendStatus.latestRemoteVersion
                  ? `(${frontendStatus.latestRemoteVersion})`
                  : ''}{' '}
                telah siap tanpa perlu menginstal ulang aplikasi.
                {hasPendingWrites
                  ? ' Menunggu sinkronisasi data selesai sebelum memuat ulang.'
                  : ' Muat ulang saat Anda selesai mengisi data.'}
              </p>
              {actionWarning && (
                <p className="text-amber-700 dark:text-amber-300 mt-1.5 font-medium">
                  {actionWarning}
                </p>
              )}
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null || hasPendingWrites}
                  onClick={() => void handleApplyFrontendUpdate()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-semibold transition-colors cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${busyAction === 'frontend' ? 'animate-spin' : ''}`}
                  />
                  {busyAction === 'frontend' ? 'Memuat Ulang...' : 'Terapkan Sekarang'}
                </button>
                <button
                  type="button"
                  onClick={() => setDismissedFrontendVersion(latestFrontendKey)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium transition-colors cursor-pointer"
                >
                  Nanti
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showRuntimeUpdateBanner && runtimeStatus && (
        <div className="pointer-events-auto rounded-2xl border border-indigo-200 dark:border-indigo-800/80 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-lg p-3.5 text-xs">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <HardDriveDownload className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  Pembaruan Aplikasi Desktop{' '}
                  {runtimeStatus.availableVersion
                    ? `v${runtimeStatus.availableVersion}`
                    : ''}
                </p>
                {runtimeStatus.stage !== 'downloading' && (
                  <button
                    type="button"
                    onClick={() => setDismissedRuntimeVersion(runtimeVersionKey)}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    aria-label="Tunda pembaruan runtime desktop"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <p className="text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                {runtimeStatus.stage === 'downloading'
                  ? `Mengunduh pembaruan runtime desktop (${runtimeStatus.downloadPercent}%)...`
                  : runtimeStatus.stage === 'downloaded'
                    ? 'Pembaruan runtime desktop siap dipasang. Aplikasi akan dimulai ulang setelah Anda menyetujui.'
                    : 'Versi baru runtime Electron Windows tersedia untuk stabilitas dan keamanan.'}
              </p>
              {runtimeStatus.stage === 'downloading' && (
                <div className="mt-2 h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-indigo-600 dark:bg-indigo-400 transition-all duration-200"
                    style={{
                      width: `${Math.min(100, Math.max(0, runtimeStatus.downloadPercent))}%`,
                    }}
                  />
                </div>
              )}
              <div className="mt-2.5 flex items-center gap-2">
                {runtimeStatus.stage === 'available' && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleDownloadRuntimeUpdate()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Unduh Pembaruan
                  </button>
                )}
                {runtimeStatus.stage === 'downloaded' && (
                  <button
                    type="button"
                    disabled={busyAction !== null || hasPendingWrites}
                    onClick={() => void handleInstallRuntimeUpdate()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Pasang & Mulai Ulang
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
