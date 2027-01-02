import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useSyncStatus } from '../context/SyncContext';
import { isElectronDesktop } from '../utils/desktopBridge';

export type DeviceLabel = 'laptop' | 'HP' | 'tablet';

/**
 * Detects a friendly Indonesian device label ('tablet', 'HP', or 'laptop')
 * based on userAgent, platform, and touch capabilities.
 */
export function getDeviceLabel(): DeviceLabel {
  if (typeof navigator === 'undefined') return 'laptop';
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const maxTouchPoints = typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;

  // iPadOS 13+ reports MacIntel with multi-touch (> 1 touch point)
  const isIpadOs = platform === 'MacIntel' && maxTouchPoints > 1;
  const isTabletUa =
    /iPad|Tablet|PlayBook|Silk/i.test(ua) ||
    (/Android/i.test(ua) && !/Mobile/i.test(ua));

  if (isIpadOs || isTabletUa) {
    return 'tablet';
  }

  const isPhoneUa = /iPhone|iPod|Android.*Mobile|Windows Phone|IEMobile|Opera Mini/i.test(ua);
  if (isPhoneUa) {
    return 'HP';
  }

  return 'laptop';
}

function isDesktopAppRuntime(): boolean {
  if (isElectronDesktop()) return true;
  if (typeof navigator !== 'undefined' && /\bElectron\b/i.test(navigator.userAgent || '')) {
    return true;
  }
  return false;
}

function isStandalonePwaRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  if (isDesktopAppRuntime()) return false;
  const matchesDisplayMode = [
    'standalone',
    'fullscreen',
    'minimal-ui',
    'window-controls-overlay',
  ].some((mode) => window.matchMedia?.(`(display-mode: ${mode})`)?.matches);
  const iosStandalone =
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  const androidTwa =
    typeof document !== 'undefined' && document.referrer.startsWith('android-app://');
  return Boolean(matchesDisplayMode || iosStandalone || androidTwa);
}

function formatSyncTimeHHMM(timestampMs: number | null): string | null {
  if (!timestampMs || !Number.isFinite(timestampMs)) return null;
  try {
    const date = new Date(timestampMs);
    if (Number.isNaN(date.getTime())) return null;
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${hours}:${minutes}`;
  } catch {
    return null;
  }
}

interface SidebarSyncStatusCardProps {
  collapsed?: boolean;
}

export const SidebarSyncStatusCard: React.FC<SidebarSyncStatusCardProps> = ({
  collapsed = false,
}) => {
  const { syncStatus, isOnline, hasPendingWrites, lastSyncedAt } = useSyncStatus();
  const [infoOpen, setInfoOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const deviceLabel = useMemo<DeviceLabel>(() => getDeviceLabel(), []);
  const isDesktopApp = useMemo<boolean>(() => isDesktopAppRuntime(), []);
  const [isStandalonePwa, setIsStandalonePwa] = useState<boolean>(() => isStandalonePwaRuntime());
  const formattedLastSync = useMemo(() => formatSyncTimeHHMM(lastSyncedAt), [lastSyncedAt]);

  useEffect(() => {
    if (typeof window === 'undefined' || isDesktopApp) return;
    const standaloneQuery = window.matchMedia?.('(display-mode: standalone)');
    const handleDisplayModeChange = () => {
      setIsStandalonePwa(isStandalonePwaRuntime());
    };
    standaloneQuery?.addEventListener?.('change', handleDisplayModeChange);
    return () => {
      standaloneQuery?.removeEventListener?.('change', handleDisplayModeChange);
    };
  }, [isDesktopApp]);

  // Auto-close popover if sidebar collapses
  useEffect(() => {
    if (collapsed && infoOpen) {
      setInfoOpen(false);
    }
  }, [collapsed, infoOpen]);

  // Close popover when clicking/tapping outside or pressing Escape
  useEffect(() => {
    if (!infoOpen) return;

    const handleOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        setInfoOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setInfoOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [infoOpen]);

  // Derive visual mode from connectivity + Firestore snapshot metadata
  const mode: 'offline' | 'syncing' | 'online' = !isOnline
    ? 'offline'
    : syncStatus === 'syncing' || hasPendingWrites
      ? 'syncing'
      : 'online';

  const statusMeta = useMemo(() => {
    const isInstalledApp = isDesktopApp || isStandalonePwa;
    const appDevicePhrase =
      isDesktopApp || deviceLabel === 'laptop'
        ? 'komputer ini'
        : deviceLabel === 'tablet'
          ? 'tablet ini'
          : 'HP ini';
    const storageTarget = isInstalledApp ? appDevicePhrase : deviceLabel;
    const browserDeviceLabel = deviceLabel === 'laptop' ? 'laptop/komputer' : deviceLabel;

    if (mode === 'offline') {
      const offlinePopoverDescription = isInstalledApp
        ? `Internet sedang terputus. Data tetap aman tersimpan di penyimpanan lokal aplikasi di ${appDevicePhrase} dan akan dikirim otomatis ke server saat online kembali. Jangan hapus data aplikasi sebelum online.`
        : `Internet sedang terputus. Data tetap aman tersimpan di memori browser ${browserDeviceLabel} ini dan akan dikirim otomatis ke server saat online kembali. Jangan hapus data browser sebelum online.`;

      return {
        label: 'Offline',
        dbLabel: 'Database: Lokal (IndexedDB)',
        storageDetail: `Disimpan sementara di ${storageTarget}`,
        dotClass: 'bg-orange-500 ring-2 ring-orange-500/20',
        labelClass: 'text-orange-700 dark:text-orange-400',
        cardBorderClass:
          'border-orange-200/80 dark:border-orange-900/60 bg-orange-50/50 dark:bg-orange-950/20',
        popoverTitle: 'Mode Offline Aktif',
        popoverDescription: offlinePopoverDescription,
        tooltip: `Offline · Database: Lokal (IndexedDB) · Disimpan sementara di ${storageTarget}`,
      };
    }

    if (mode === 'syncing') {
      return {
        label: 'Menyinkronkan',
        dbLabel: 'Database: Cloud & Lokal',
        storageDetail: `Mengirim dari ${storageTarget} ke server...`,
        dotClass: 'bg-amber-400 ring-2 ring-amber-400/25 animate-pulse',
        labelClass: 'text-amber-700 dark:text-amber-400',
        cardBorderClass:
          'border-amber-200/80 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20',
        popoverTitle: 'Sedang Menyinkronkan',
        popoverDescription: `Koneksi baru pulih. Perubahan yang sebelumnya tersimpan di ${storageTarget} sedang dikirim otomatis ke server.`,
        tooltip: `Menyinkronkan · Database: Cloud & Lokal · Mengirim dari ${storageTarget} ke server...`,
      };
    }

    return {
      label: 'Online',
      dbLabel: 'Database: Firestore (Cloud)',
      storageDetail: formattedLastSync
        ? `Tersimpan di server • ${formattedLastSync}`
        : 'Tersimpan di server',
      dotClass: 'bg-emerald-500 ring-2 ring-emerald-500/20',
      labelClass: 'text-emerald-700 dark:text-emerald-400',
      cardBorderClass:
        'border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/80',
      popoverTitle: 'Tersambung & Tersinkron',
      popoverDescription:
        'Semua perubahan nilai dan absensi sudah tersimpan aman di server cloud (Firestore) dan bisa langsung diakses dari perangkat lain.',
      tooltip: formattedLastSync
        ? `Online · Database: Firestore (Cloud) · Tersimpan di server (${formattedLastSync})`
        : 'Online · Database: Firestore (Cloud) · Tersimpan di server',
    };
  }, [mode, deviceLabel, isDesktopApp, isStandalonePwa, formattedLastSync]);

  if (collapsed) {
    return (
      <div
        title={statusMeta.tooltip}
        aria-label={statusMeta.tooltip}
        role="status"
        className="w-full min-h-[38px] flex items-center justify-center rounded-xl bg-slate-50 dark:bg-slate-950/80 border border-slate-200/80 dark:border-slate-800"
      >
        <span
          aria-hidden="true"
          className={`w-2.5 h-2.5 rounded-full shrink-0 ${statusMeta.dotClass}`}
        />
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <AnimatePresence>
        {infoOpen && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            role="dialog"
            aria-label={statusMeta.popoverTitle}
            className="absolute bottom-full left-0 right-0 mb-2 z-30 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 shadow-lg shadow-slate-900/10 dark:shadow-black/50"
          >
            <div className="flex items-center gap-2 mb-1.5">
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-full shrink-0 ${statusMeta.dotClass}`}
              />
              <p className="text-[11px] font-bold text-slate-900 dark:text-slate-100 leading-tight">
                {statusMeta.popoverTitle}
              </p>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
              {statusMeta.popoverDescription}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      <div
        role="status"
        aria-live="polite"
        className={`px-3 py-2.5 rounded-xl border transition-colors ${statusMeta.cardBorderClass}`}
      >
        {/* Baris 1: Indikator warna + status mode + tombol info */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              aria-hidden="true"
              className={`w-2 h-2 rounded-full shrink-0 ${statusMeta.dotClass}`}
            />
            <span className={`text-xs font-bold truncate leading-tight ${statusMeta.labelClass}`}>
              {statusMeta.label}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setInfoOpen((prev) => !prev)}
            aria-expanded={infoOpen}
            aria-label="Informasi status sinkronisasi dan database"
            title="Detail status sinkronisasi"
            className={`w-6 h-6 -mr-1 flex items-center justify-center rounded-lg transition-colors cursor-pointer shrink-0 ${
              infoOpen
                ? 'bg-teal-100 dark:bg-teal-900/60 text-teal-700 dark:text-teal-300'
                : 'text-slate-400 dark:text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            <Info className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Baris 2: Label database aktif */}
        <p className="mt-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate leading-snug">
          {statusMeta.dbLabel}
        </p>

        {/* Baris 3: Keterangan status penyimpanan dengan label perangkat dinamis */}
        <p className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400 leading-snug break-words">
          {statusMeta.storageDetail}
        </p>
      </div>
    </div>
  );
};
