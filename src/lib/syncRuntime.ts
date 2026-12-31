// Lightweight runtime bridge between Firestore services (non-React) and SyncContext (React).
// Tracks active onSnapshot metadata (hasPendingWrites, fromCache), background queued writes,
// network failure signals, and offline-save toast notifications.

export type SyncToastTone = 'offline_queued' | 'synced' | 'info' | 'warning';

export interface SyncToastPayload {
  id: string;
  message: string;
  tone: SyncToastTone;
  createdAt: number;
}

export interface SnapshotSyncMeta {
  hasPendingWrites: boolean;
  fromCache: boolean;
}

export interface SyncRuntimeSnapshot {
  hasPendingWrites: boolean;
  pendingSourceCount: number;
  pendingWriteCount: number;
  anyFromCache: boolean;
  hasServerConfirmedSnapshot: boolean;
  networkWriteErrorAt: number | null;
  lastServerSyncAt: number | null;
}

const LAST_SYNCED_STORAGE_KEY = 'siakad_last_synced_at';

function readPersistedLastSyncedAt(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LAST_SYNCED_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function persistLastSyncedAt(ts: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAST_SYNCED_STORAGE_KEY, String(ts));
  } catch {
    // ignore storage quota errors
  }
}

const snapshotMetaBySource = new Map<string, SnapshotSyncMeta>();
const activeQueuedWriteIds = new Set<string>();
let networkWriteErrorAt: number | null = null;
let lastServerSyncAt: number | null = readPersistedLastSyncedAt();
let lastToastEmitAt = 0;
let lastToastMessage = '';

const stateListeners = new Set<(snap: SyncRuntimeSnapshot) => void>();
const toastListeners = new Set<(toast: SyncToastPayload) => void>();

export const OFFLINE_SAVED_TOAST_MESSAGE =
  'Tersimpan sementara di perangkat. Data akan dikirim otomatis & antrean dibersihkan saat kembali online.';

export const OFFLINE_DELETED_TOAST_MESSAGE =
  'Data dihapus sementara di perangkat. Penghapusan akan disinkronkan ke server saat kembali online.';

export function getSyncRuntimeSnapshot(): SyncRuntimeSnapshot {
  let pendingSourceCount = 0;
  let anyFromCache = false;
  let hasServerConfirmedSnapshot = false;

  snapshotMetaBySource.forEach((meta) => {
    if (meta.hasPendingWrites) pendingSourceCount += 1;
    if (meta.fromCache) anyFromCache = true;
    else hasServerConfirmedSnapshot = true;
  });

  const pendingWriteCount = activeQueuedWriteIds.size;
  const hasPendingWrites = pendingSourceCount > 0 || pendingWriteCount > 0;

  return {
    hasPendingWrites,
    pendingSourceCount,
    pendingWriteCount,
    anyFromCache,
    hasServerConfirmedSnapshot,
    networkWriteErrorAt,
    lastServerSyncAt,
  };
}

function notifyStateListeners(): void {
  const snapshot = getSyncRuntimeSnapshot();
  stateListeners.forEach((listener) => {
    try {
      listener(snapshot);
    } catch {
      // ignore subscriber errors
    }
  });
}

export function subscribeSyncRuntime(
  listener: (snap: SyncRuntimeSnapshot) => void,
): () => void {
  stateListeners.add(listener);
  listener(getSyncRuntimeSnapshot());
  return () => {
    stateListeners.delete(listener);
  };
}

export function subscribeSyncToasts(
  listener: (toast: SyncToastPayload) => void,
): () => void {
  toastListeners.add(listener);
  return () => {
    toastListeners.delete(listener);
  };
}

export function emitSyncToast(
  message: string,
  tone: SyncToastTone = 'offline_queued',
  dedupeMs = 1500,
): void {
  const now = Date.now();
  if (
    tone === 'offline_queued' &&
    message === lastToastMessage &&
    now - lastToastEmitAt < dedupeMs
  ) {
    return;
  }
  lastToastEmitAt = now;
  lastToastMessage = message;
  const payload: SyncToastPayload = {
    id: `sync_toast_${now}_${Math.random().toString(36).slice(2, 7)}`,
    message,
    tone,
    createdAt: now,
  };
  toastListeners.forEach((listener) => {
    try {
      listener(payload);
    } catch {
      // ignore
    }
  });
}

export function reportSnapshotSyncMeta(sourceKey: string, meta: SnapshotSyncMeta): void {
  const prev = snapshotMetaBySource.get(sourceKey);
  snapshotMetaBySource.set(sourceKey, meta);

  const isBrowserOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  if (!meta.fromCache) {
    networkWriteErrorAt = null;
  }

  // Record lastServerSyncAt when server-confirmed snapshot arrives with no pending writes
  const current = getSyncRuntimeSnapshot();
  if (isBrowserOnline && !current.hasPendingWrites && !meta.fromCache) {
    const now = Date.now();
    lastServerSyncAt = now;
    persistLastSyncedAt(now);
  } else if (
    prev &&
    prev.hasPendingWrites &&
    !meta.hasPendingWrites &&
    isBrowserOnline &&
    !current.hasPendingWrites
  ) {
    const now = Date.now();
    lastServerSyncAt = now;
    persistLastSyncedAt(now);
  }

  notifyStateListeners();
}

export function unregisterSnapshotSyncSource(sourceKey: string): void {
  if (snapshotMetaBySource.delete(sourceKey)) {
    notifyStateListeners();
  }
}

export function markWriteQueued(writeId: string): void {
  activeQueuedWriteIds.add(writeId);
  notifyStateListeners();
}

export function markWriteSettled(writeId: string, succeeded: boolean): void {
  const removed = activeQueuedWriteIds.delete(writeId);
  if (succeeded) {
    networkWriteErrorAt = null;
    const isBrowserOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    const current = getSyncRuntimeSnapshot();
    if (isBrowserOnline && !current.hasPendingWrites) {
      const now = Date.now();
      lastServerSyncAt = now;
      persistLastSyncedAt(now);
    }
  }
  if (removed || succeeded) {
    notifyStateListeners();
  }
}

export function reportNetworkFailure(): void {
  networkWriteErrorAt = Date.now();
  notifyStateListeners();
}

export function clearNetworkFailureSignal(): void {
  if (networkWriteErrorAt !== null) {
    networkWriteErrorAt = null;
    notifyStateListeners();
  }
}

export function recordSuccessfulServerSync(timestampMs = Date.now()): void {
  networkWriteErrorAt = null;
  const current = getSyncRuntimeSnapshot();
  if (!current.hasPendingWrites) {
    lastServerSyncAt = timestampMs;
    persistLastSyncedAt(timestampMs);
  }
  notifyStateListeners();
}

export function hasAnyPendingWritesRuntime(): boolean {
  return getSyncRuntimeSnapshot().hasPendingWrites;
}
