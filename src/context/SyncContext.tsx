import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { CloudOff, CheckCircle2, Info, AlertTriangle, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { isPersistentCacheActive, safeClearIndexedDbPersistence } from '../lib/firebase';
import {
  SyncRuntimeSnapshot,
  SyncToastPayload,
  clearNetworkFailureSignal,
  getSyncRuntimeSnapshot,
  subscribeSyncRuntime,
  subscribeSyncToasts,
} from '../lib/syncRuntime';

export type SyncStatus = 'online' | 'syncing' | 'offline';

const SHARED_DEVICE_STORAGE_KEY = 'siakad_shared_device_mode';
const SYNCING_MIN_DISPLAY_MS = 900;
const NETWORK_FAIL_GRACE_MS = 18_000;

function readSharedDeviceMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SHARED_DEVICE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export interface SyncContextValue {
  syncStatus: SyncStatus;
  isOnline: boolean;
  hasPendingWrites: boolean;
  fromCache: boolean;
  pendingCount: number;
  lastSyncedAt: number | null;
  isPersistentCache: boolean;
  sharedDeviceMode: boolean;
  setSharedDeviceMode: (enabled: boolean) => void;
  clearLocalCache: (options?: { reloadAfter?: boolean }) => Promise<{
    cleared: boolean;
    reason?: string;
  }>;
  clearingCache: boolean;
}

const SyncContext = createContext<SyncContextValue | null>(null);

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const [browserOnline, setBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
  );
  const [runtimeSnap, setRuntimeSnap] = useState<SyncRuntimeSnapshot>(() =>
    getSyncRuntimeSnapshot(),
  );
  const [syncingHoldActive, setSyncingHoldActive] = useState(false);
  const [sharedDeviceMode, setSharedDeviceModeState] = useState<boolean>(() =>
    readSharedDeviceMode(),
  );
  const [clearingCache, setClearingCache] = useState(false);
  const [activeToast, setActiveToast] = useState<SyncToastPayload | null>(null);

  const syncingStartedAtRef = useRef<number>(0);
  const syncingHoldTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Browser online/offline listeners
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      setBrowserOnline(true);
      clearNetworkFailureSignal();
    };
    const handleOffline = () => {
      setBrowserOnline(false);
    };
    setBrowserOnline(navigator.onLine !== false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Subscribe to Firestore snapshot metadata & queued writes runtime
  useEffect(() => {
    return subscribeSyncRuntime((next) => {
      setRuntimeSnap(next);
    });
  }, []);

  // Subscribe to offline-save toast events
  useEffect(() => {
    return subscribeSyncToasts((toast) => {
      setActiveToast(toast);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        toastTimerRef.current = null;
        setActiveToast((curr) => (curr?.id === toast.id ? null : curr));
      }, 5200);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (syncingHoldTimerRef.current !== null) {
        window.clearTimeout(syncingHoldTimerRef.current);
      }
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const hasRecentNetworkFailure =
    runtimeSnap.networkWriteErrorAt !== null &&
    Date.now() - runtimeSnap.networkWriteErrorAt < NETWORK_FAIL_GRACE_MS &&
    !runtimeSnap.hasServerConfirmedSnapshot;

  const effectiveOnline = browserOnline && !hasRecentNetworkFailure;
  const hasPendingWrites = runtimeSnap.hasPendingWrites;

  // Smooth transition hold so yellow 'syncing' state doesn't flicker too fast (< 900ms)
  useEffect(() => {
    if (effectiveOnline && hasPendingWrites) {
      if (!syncingHoldActive) {
        syncingStartedAtRef.current = Date.now();
        setSyncingHoldActive(true);
      }
      if (syncingHoldTimerRef.current !== null) {
        window.clearTimeout(syncingHoldTimerRef.current);
        syncingHoldTimerRef.current = null;
      }
      return;
    }

    if (syncingHoldActive) {
      const elapsed = Date.now() - syncingStartedAtRef.current;
      const remaining = Math.max(0, SYNCING_MIN_DISPLAY_MS - elapsed);
      if (remaining === 0) {
        setSyncingHoldActive(false);
      } else {
        if (syncingHoldTimerRef.current !== null) {
          window.clearTimeout(syncingHoldTimerRef.current);
        }
        syncingHoldTimerRef.current = window.setTimeout(() => {
          syncingHoldTimerRef.current = null;
          setSyncingHoldActive(false);
        }, remaining);
      }
    }
  }, [effectiveOnline, hasPendingWrites, syncingHoldActive]);

  const syncStatus: SyncStatus = !effectiveOnline
    ? 'offline'
    : hasPendingWrites || syncingHoldActive
      ? 'syncing'
      : 'online';

  // Browser tab close protection when local IndexedDB write queue is non-empty
  useEffect(() => {
    if (typeof window === 'undefined' || !hasPendingWrites) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [hasPendingWrites]);

  const setSharedDeviceMode = useCallback((enabled: boolean) => {
    setSharedDeviceModeState(enabled);
    try {
      window.localStorage.setItem(SHARED_DEVICE_STORAGE_KEY, enabled ? 'true' : 'false');
    } catch {
      // ignore storage errors
    }
  }, []);

  const clearLocalCache = useCallback(
    async (options?: { reloadAfter?: boolean }) => {
      if (hasPendingWrites) {
        return {
          cleared: false,
          reason:
            'Tidak dapat menghapus cache lokal karena masih ada antrean data yang belum terkirim ke server.',
        };
      }
      setClearingCache(true);
      try {
        const res = await safeClearIndexedDbPersistence({ hasPendingWrites });
        if (res.cleared && options?.reloadAfter !== false && typeof window !== 'undefined') {
          window.location.reload();
        }
        return res;
      } finally {
        setClearingCache(false);
      }
    },
    [hasPendingWrites],
  );

  const value = useMemo<SyncContextValue>(
    () => ({
      syncStatus,
      isOnline: effectiveOnline,
      hasPendingWrites,
      fromCache: runtimeSnap.anyFromCache,
      pendingCount: Math.max(runtimeSnap.pendingSourceCount, runtimeSnap.pendingWriteCount),
      lastSyncedAt: runtimeSnap.lastServerSyncAt,
      isPersistentCache: isPersistentCacheActive,
      sharedDeviceMode,
      setSharedDeviceMode,
      clearLocalCache,
      clearingCache,
    }),
    [
      syncStatus,
      effectiveOnline,
      hasPendingWrites,
      runtimeSnap.anyFromCache,
      runtimeSnap.pendingSourceCount,
      runtimeSnap.pendingWriteCount,
      runtimeSnap.lastServerSyncAt,
      sharedDeviceMode,
      setSharedDeviceMode,
      clearLocalCache,
      clearingCache,
    ],
  );

  return (
    <SyncContext.Provider value={value}>
      {children}

      {/* Global non-blocking offline / sync status toast */}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-5 z-[95] flex justify-center px-3 sm:px-4"
      >
        <AnimatePresence>
          {activeToast && (
            <motion.div
              key={activeToast.id}
              initial={{ opacity: 0, y: 14, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.98 }}
              transition={{ duration: 0.2 }}
              className={`pointer-events-auto max-w-md w-full rounded-2xl border px-3.5 py-3 shadow-xl backdrop-blur-md flex items-start gap-2.5 text-xs ${
                activeToast.tone === 'offline_queued'
                  ? 'bg-amber-50/95 dark:bg-amber-950/95 border-amber-300/90 dark:border-amber-700/80 text-amber-950 dark:text-amber-100'
                  : activeToast.tone === 'synced'
                    ? 'bg-emerald-50/95 dark:bg-emerald-950/95 border-emerald-300/90 dark:border-emerald-700/80 text-emerald-950 dark:text-emerald-100'
                    : activeToast.tone === 'warning'
                      ? 'bg-rose-50/95 dark:bg-rose-950/95 border-rose-300/90 dark:border-rose-700/80 text-rose-950 dark:text-rose-100'
                      : 'bg-white/95 dark:bg-slate-900/95 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
              }`}
            >
              <span className="mt-0.5 shrink-0">
                {activeToast.tone === 'offline_queued' ? (
                  <CloudOff className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                ) : activeToast.tone === 'synced' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                ) : activeToast.tone === 'warning' ? (
                  <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                ) : (
                  <Info className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                )}
              </span>
              <p className="flex-1 leading-relaxed font-medium">{activeToast.message}</p>
              <button
                type="button"
                onClick={() => setActiveToast(null)}
                aria-label="Tutup pemberitahuan"
                className="p-1 -mr-1 -mt-0.5 rounded-lg opacity-70 hover:opacity-100 transition-opacity cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </SyncContext.Provider>
  );
}

export function useSyncStatus(): SyncContextValue {
  const ctx = useContext(SyncContext);
  if (!ctx) {
    throw new Error('useSyncStatus must be used inside SyncProvider');
  }
  return ctx;
}
