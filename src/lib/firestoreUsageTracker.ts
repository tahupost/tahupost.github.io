import type { User } from 'firebase/auth';
import { buildApiUrl } from './apiBase';

/**
 * Cumulative Firestore request & file compression efficiency tracker.
 *
 * - Consumes ZERO Firestore quota (0 reads, 0 writes, 0 deletes).
 * - Accumulates permanently across browser sessions (no session expiration)
 *   via localStorage persistence + periodic server sync into data/app-usage-metrics.json.
 */

export type FirestoreFeatureArea =
  | 'Auth & Profil'
  | 'Data Induk'
  | 'Kelas & Mapel'
  | 'Penilaian'
  | 'Daftar Hadir'
  | 'Rekap Gabungan'
  | 'Nilai Rapor'
  | 'Ekspor Excel'
  | 'Riwayat'
  | 'Berbagi Laporan'
  | 'Preferensi'
  | 'Notifikasi';

export type TrackedOpKind = 'read' | 'write' | 'delete';

export interface FeatureUsageBreakdown {
  feature: FirestoreFeatureArea;
  reads: number;
  writes: number;
  deletes: number;
  cacheHits: number;
  deduped: number;
  skippedWrites: number;
  operations: number;
  lastActivityAt: number;
}

export interface OperationUsageBreakdown {
  operation: string;
  feature: FirestoreFeatureArea;
  reads: number;
  writes: number;
  deletes: number;
  cacheHits: number;
  calls: number;
  lastActivityAt: number;
}

export interface RecentUsageEvent {
  id: number;
  timestamp: number;
  kind: TrackedOpKind | 'cache_hit' | 'dedupe' | 'noop_skip' | 'compression';
  feature: FirestoreFeatureArea;
  operation: string;
  count: number;
  target?: string;
}

export interface CompressionUploadRecord {
  id: string;
  timestamp: number;
  fileKind: 'image' | 'document';
  fileName: string;
  mimeType: string;
  method: string;
  originalBytes: number;
  compressedBytes: number;
  savedBytes: number;
  savedPercent: number;
  dimensions?: string;
  storageProvider?: 'cloudinary' | 'firestore';
}

export interface CompressionSummarySnapshot {
  totalFiles: number;
  imageFiles: number;
  documentFiles: number;
  totalOriginalBytes: number;
  totalCompressedBytes: number;
  totalSavedBytes: number;
  imageOriginalBytes: number;
  imageCompressedBytes: number;
  imageSavedBytes: number;
  documentOriginalBytes: number;
  documentCompressedBytes: number;
  documentSavedBytes: number;
  recentUploads: CompressionUploadRecord[];
}

export interface DailyTelemetryBucket {
  date: string;
  reads: number;
  writes: number;
  deletes: number;
  cacheHits: number;
  filesCompressed: number;
  bytesSaved: number;
}

export interface InternalUsageSnapshot {
  startedAt: string;
  updatedAt: string;
  totals: {
    reads: number;
    writes: number;
    deletes: number;
    cacheHits: number;
    dedupedRequests: number;
    skippedNoOpWrites: number;
    totalNetworkOps: number;
  };
  byFeature: FeatureUsageBreakdown[];
  byOperation: OperationUsageBreakdown[];
  dailySeries: DailyTelemetryBucket[];
  recentEvents: RecentUsageEvent[];
  compression: CompressionSummarySnapshot;
  pendingSyncCount: number;
}

const LOCAL_STORAGE_KEY = 'siakad_cumulative_telemetry_v1';
const MAX_RECENT_EVENTS = 50;
const MAX_RECENT_UPLOADS = 50;
const MAX_LOCAL_DAILY_DAYS = 90;
const FLUSH_INTERVAL_MS = 8_000;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function getTodayDateKeyWib(nowMs: number = Date.now()): string {
  return new Date(nowMs + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

let startedAtIso = new Date().toISOString();
let updatedAtIso = startedAtIso;
let eventSeq = 0;

const totals = {
  reads: 0,
  writes: 0,
  deletes: 0,
  cacheHits: 0,
  dedupedRequests: 0,
  skippedNoOpWrites: 0,
};

const compressionTotals: Omit<CompressionSummarySnapshot, 'recentUploads'> = {
  totalFiles: 0,
  imageFiles: 0,
  documentFiles: 0,
  totalOriginalBytes: 0,
  totalCompressedBytes: 0,
  totalSavedBytes: 0,
  imageOriginalBytes: 0,
  imageCompressedBytes: 0,
  imageSavedBytes: 0,
  documentOriginalBytes: 0,
  documentCompressedBytes: 0,
  documentSavedBytes: 0,
};

const featureMap = new Map<FirestoreFeatureArea, FeatureUsageBreakdown>();
const operationMap = new Map<string, OperationUsageBreakdown>();
const dailyMap = new Map<string, DailyTelemetryBucket>();
const recentEvents: RecentUsageEvent[] = [];
const recentUploads: CompressionUploadRecord[] = [];
const listeners = new Set<() => void>();

function getOrCreateDailyBucket(dateKey: string): DailyTelemetryBucket {
  let entry = dailyMap.get(dateKey);
  if (!entry) {
    entry = {
      date: dateKey,
      reads: 0,
      writes: 0,
      deletes: 0,
      cacheHits: 0,
      filesCompressed: 0,
      bytesSaved: 0,
    };
    dailyMap.set(dateKey, entry);
  }
  return entry;
}

function pruneDailyMap(): void {
  if (dailyMap.size <= MAX_LOCAL_DAILY_DAYS) return;
  const sortedKeys = Array.from(dailyMap.keys()).sort();
  const removeCount = sortedKeys.length - MAX_LOCAL_DAILY_DAYS;
  for (let i = 0; i < removeCount; i += 1) {
    dailyMap.delete(sortedKeys[i]);
  }
}

// Pending delta buffers to flush to server's data/app-usage-metrics.json
const pendingFeatureDelta = new Map<FirestoreFeatureArea, FeatureUsageBreakdown>();
const pendingOpDelta = new Map<string, OperationUsageBreakdown>();
const pendingCompressionEvents: CompressionUploadRecord[] = [];
let pendingNewSessionFlag = true;
let pendingDeltaCount = 0;

let authUserRef: User | null = null;
let cachedIdToken: string | null = null;
let cachedTokenFetchedAt = 0;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let localSaveTimer: ReturnType<typeof setTimeout> | null = null;
let isFlushing = false;

function hydrateFromLocalStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as {
      startedAt?: string;
      updatedAt?: string;
      totals?: Partial<typeof totals>;
      byFeature?: FeatureUsageBreakdown[];
      byOperation?: OperationUsageBreakdown[];
      dailySeries?: DailyTelemetryBucket[];
      compression?: Partial<CompressionSummarySnapshot>;
    };
    if (typeof parsed.startedAt === 'string' && parsed.startedAt) {
      startedAtIso = parsed.startedAt;
    }
    if (typeof parsed.updatedAt === 'string' && parsed.updatedAt) {
      updatedAtIso = parsed.updatedAt;
    }
    if (parsed.totals) {
      totals.reads = Math.max(0, Number(parsed.totals.reads) || 0);
      totals.writes = Math.max(0, Number(parsed.totals.writes) || 0);
      totals.deletes = Math.max(0, Number(parsed.totals.deletes) || 0);
      totals.cacheHits = Math.max(0, Number(parsed.totals.cacheHits) || 0);
      totals.dedupedRequests = Math.max(0, Number(parsed.totals.dedupedRequests) || 0);
      totals.skippedNoOpWrites = Math.max(0, Number(parsed.totals.skippedNoOpWrites) || 0);
    }
    if (Array.isArray(parsed.byFeature)) {
      parsed.byFeature.forEach((f) => {
        if (f && f.feature) {
          featureMap.set(f.feature, { ...f });
        }
      });
    }
    if (Array.isArray(parsed.byOperation)) {
      parsed.byOperation.forEach((op) => {
        if (op && op.feature && op.operation) {
          operationMap.set(`${op.feature}::${op.operation}`, { ...op });
        }
      });
    }
    if (Array.isArray(parsed.dailySeries)) {
      parsed.dailySeries.forEach((d) => {
        if (d && typeof d.date === 'string' && DATE_KEY_RE.test(d.date)) {
          dailyMap.set(d.date, {
            date: d.date,
            reads: Math.max(0, Math.floor(Number(d.reads) || 0)),
            writes: Math.max(0, Math.floor(Number(d.writes) || 0)),
            deletes: Math.max(0, Math.floor(Number(d.deletes) || 0)),
            cacheHits: Math.max(0, Math.floor(Number(d.cacheHits) || 0)),
            filesCompressed: Math.max(0, Math.floor(Number(d.filesCompressed) || 0)),
            bytesSaved: Math.max(0, Math.floor(Number(d.bytesSaved) || 0)),
          });
        }
      });
      pruneDailyMap();
    }
    if (parsed.compression) {
      compressionTotals.totalFiles = Math.max(0, Number(parsed.compression.totalFiles) || 0);
      compressionTotals.imageFiles = Math.max(0, Number(parsed.compression.imageFiles) || 0);
      compressionTotals.documentFiles = Math.max(0, Number(parsed.compression.documentFiles) || 0);
      compressionTotals.totalOriginalBytes = Math.max(0, Number(parsed.compression.totalOriginalBytes) || 0);
      compressionTotals.totalCompressedBytes = Math.max(0, Number(parsed.compression.totalCompressedBytes) || 0);
      compressionTotals.totalSavedBytes = Math.max(0, Number(parsed.compression.totalSavedBytes) || 0);
      compressionTotals.imageOriginalBytes = Math.max(0, Number(parsed.compression.imageOriginalBytes) || 0);
      compressionTotals.imageCompressedBytes = Math.max(0, Number(parsed.compression.imageCompressedBytes) || 0);
      compressionTotals.imageSavedBytes = Math.max(0, Number(parsed.compression.imageSavedBytes) || 0);
      compressionTotals.documentOriginalBytes = Math.max(0, Number(parsed.compression.documentOriginalBytes) || 0);
      compressionTotals.documentCompressedBytes = Math.max(0, Number(parsed.compression.documentCompressedBytes) || 0);
      compressionTotals.documentSavedBytes = Math.max(0, Number(parsed.compression.documentSavedBytes) || 0);
      if (Array.isArray(parsed.compression.recentUploads)) {
        recentUploads.push(...parsed.compression.recentUploads.slice(0, MAX_RECENT_UPLOADS));
      }
    }
    // Migrate legacy localStorage snapshots that had totals before dailySeries was added
    if (
      dailyMap.size === 0 &&
      (totals.reads > 0 ||
        totals.writes > 0 ||
        totals.deletes > 0 ||
        totals.cacheHits > 0 ||
        compressionTotals.totalFiles > 0)
    ) {
      const parsedUpdatedMs = Date.parse(updatedAtIso);
      const fallbackDateKey = getTodayDateKeyWib(
        Number.isFinite(parsedUpdatedMs) ? parsedUpdatedMs : Date.now(),
      );
      dailyMap.set(fallbackDateKey, {
        date: fallbackDateKey,
        reads: totals.reads,
        writes: totals.writes,
        deletes: totals.deletes,
        cacheHits: totals.cacheHits,
        filesCompressed: compressionTotals.totalFiles,
        bytesSaved: compressionTotals.totalSavedBytes,
      });
    }
  } catch {
    // Ignore malformed localStorage entries
  }
}

hydrateFromLocalStorage();

function scheduleLocalSave(): void {
  if (typeof window === 'undefined' || localSaveTimer !== null) return;
  localSaveTimer = setTimeout(() => {
    localSaveTimer = null;
    try {
      pruneDailyMap();
      const payload = {
        startedAt: startedAtIso,
        updatedAt: updatedAtIso,
        totals: { ...totals },
        byFeature: Array.from(featureMap.values()),
        byOperation: Array.from(operationMap.values()).slice(0, 60),
        dailySeries: Array.from(dailyMap.values())
          .sort((a, b) => a.date.localeCompare(b.date))
          .slice(-MAX_LOCAL_DAILY_DAYS),
        compression: {
          ...compressionTotals,
          recentUploads: recentUploads.slice(0, MAX_RECENT_UPLOADS),
        },
      };
      window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, 1000);
}

let notifyScheduled = false;
function scheduleNotify(): void {
  scheduleLocalSave();
  if (notifyScheduled || listeners.size === 0) return;
  notifyScheduled = true;
  queueMicrotask(() => {
    notifyScheduled = false;
    listeners.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore subscriber errors
      }
    });
  });
}

function getOrCreateFeature(
  map: Map<FirestoreFeatureArea, FeatureUsageBreakdown>,
  feature: FirestoreFeatureArea,
): FeatureUsageBreakdown {
  let entry = map.get(feature);
  if (!entry) {
    entry = {
      feature,
      reads: 0,
      writes: 0,
      deletes: 0,
      cacheHits: 0,
      deduped: 0,
      skippedWrites: 0,
      operations: 0,
      lastActivityAt: Date.now(),
    };
    map.set(feature, entry);
  }
  return entry;
}

function getOrCreateOperation(
  map: Map<string, OperationUsageBreakdown>,
  operation: string,
  feature: FirestoreFeatureArea,
): OperationUsageBreakdown {
  const key = `${feature}::${operation}`;
  let entry = map.get(key);
  if (!entry) {
    entry = {
      operation,
      feature,
      reads: 0,
      writes: 0,
      deletes: 0,
      cacheHits: 0,
      calls: 0,
      lastActivityAt: Date.now(),
    };
    map.set(key, entry);
  }
  return entry;
}

function pushEvent(
  kind: RecentUsageEvent['kind'],
  feature: FirestoreFeatureArea,
  operation: string,
  count: number,
  target?: string,
): void {
  recentEvents.unshift({
    id: ++eventSeq,
    timestamp: Date.now(),
    kind,
    feature,
    operation,
    count,
    target,
  });
  if (recentEvents.length > MAX_RECENT_EVENTS) {
    recentEvents.length = MAX_RECENT_EVENTS;
  }
}

async function getValidIdToken(): Promise<string | null> {
  if (!authUserRef) return null;
  const now = Date.now();
  if (cachedIdToken && now - cachedTokenFetchedAt < 45 * 60 * 1000) {
    return cachedIdToken;
  }
  try {
    const token = await authUserRef.getIdToken();
    cachedIdToken = token;
    cachedTokenFetchedAt = now;
    return token;
  } catch {
    return cachedIdToken;
  }
}

function scheduleServerFlush(immediate = false): void {
  if (typeof window === 'undefined' || !authUserRef) return;
  if (immediate) {
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    void flushPendingTelemetryNow(false);
    return;
  }
  if (flushTimer !== null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushPendingTelemetryNow(false);
  }, FLUSH_INTERVAL_MS);
}

export async function flushPendingTelemetryNow(keepalive = false): Promise<boolean> {
  if (typeof window === 'undefined' || !authUserRef) return false;
  if (isFlushing && !keepalive) return false;

  const hasPayload =
    pendingFeatureDelta.size > 0 ||
    pendingOpDelta.size > 0 ||
    pendingCompressionEvents.length > 0;
  if (!hasPayload) return true;

  const token = keepalive ? cachedIdToken : await getValidIdToken();
  if (!token) return false;

  // Snapshot and clear deltas optimistically; restore on network failure
  const featuresBatch = Array.from(pendingFeatureDelta.values());
  const opsBatch = Array.from(pendingOpDelta.values());
  const compressionsBatch = [...pendingCompressionEvents];
  const newSessionBatch = pendingNewSessionFlag;
  const countSnapshot = pendingDeltaCount;

  pendingFeatureDelta.clear();
  pendingOpDelta.clear();
  pendingCompressionEvents.length = 0;
  pendingNewSessionFlag = false;
  pendingDeltaCount = 0;

  isFlushing = true;
  try {
    const res = await fetch(buildApiUrl('/api/telemetry/usage'), {
      method: 'POST',
      keepalive,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        newSession: newSessionBatch,
        features: featuresBatch,
        operations: opsBatch,
        compressionEvents: compressionsBatch,
      }),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    scheduleNotify();
    return true;
  } catch {
    // Restore unsent deltas so nothing is lost on transient disconnects
    featuresBatch.forEach((f) => {
      const target = getOrCreateFeature(pendingFeatureDelta, f.feature);
      target.reads += f.reads;
      target.writes += f.writes;
      target.deletes += f.deletes;
      target.cacheHits += f.cacheHits;
      target.deduped += f.deduped;
      target.skippedWrites += f.skippedWrites;
      target.operations += f.operations;
      target.lastActivityAt = Math.max(target.lastActivityAt, f.lastActivityAt);
    });
    opsBatch.forEach((op) => {
      const target = getOrCreateOperation(pendingOpDelta, op.operation, op.feature);
      target.reads += op.reads;
      target.writes += op.writes;
      target.deletes += op.deletes;
      target.cacheHits += op.cacheHits;
      target.calls += op.calls;
      target.lastActivityAt = Math.max(target.lastActivityAt, op.lastActivityAt);
    });
    pendingCompressionEvents.unshift(...compressionsBatch);
    if (newSessionBatch) pendingNewSessionFlag = true;
    pendingDeltaCount += countSnapshot;
    return false;
  } finally {
    isFlushing = false;
  }
}

let lifecycleBound = false;
function bindLifecycleFlushListeners(): void {
  if (typeof window === 'undefined' || lifecycleBound) return;
  lifecycleBound = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      void flushPendingTelemetryNow(true);
    }
  });
  window.addEventListener('pagehide', () => {
    void flushPendingTelemetryNow(true);
  });
}

export function setTelemetryAuthUser(user: User | null): void {
  authUserRef = user;
  cachedIdToken = null;
  cachedTokenFetchedAt = 0;
  if (user) {
    bindLifecycleFlushListeners();
    void getValidIdToken().then(() => {
      if (pendingDeltaCount > 0 || pendingCompressionEvents.length > 0) {
        scheduleServerFlush(false);
      }
    });
  }
}

export function trackFirestoreRead(
  feature: FirestoreFeatureArea,
  operation: string,
  docCount: number,
  target?: string,
): void {
  const billed = Math.max(1, Math.floor(docCount));
  const now = Date.now();
  updatedAtIso = new Date(now).toISOString();
  totals.reads += billed;
  getOrCreateDailyBucket(getTodayDateKeyWib(now)).reads += billed;

  const f = getOrCreateFeature(featureMap, feature);
  f.reads += billed;
  f.operations += 1;
  f.lastActivityAt = now;

  const pf = getOrCreateFeature(pendingFeatureDelta, feature);
  pf.reads += billed;
  pf.operations += 1;
  pf.lastActivityAt = now;

  const op = getOrCreateOperation(operationMap, operation, feature);
  op.reads += billed;
  op.calls += 1;
  op.lastActivityAt = now;

  const pop = getOrCreateOperation(pendingOpDelta, operation, feature);
  pop.reads += billed;
  pop.calls += 1;
  pop.lastActivityAt = now;

  pendingDeltaCount += 1;
  pushEvent('read', feature, operation, billed, target);
  scheduleNotify();
  scheduleServerFlush(false);
}

export function trackFirestoreWrite(
  feature: FirestoreFeatureArea,
  operation: string,
  docCount = 1,
  target?: string,
): void {
  const billed = Math.max(1, Math.floor(docCount));
  const now = Date.now();
  updatedAtIso = new Date(now).toISOString();
  totals.writes += billed;
  getOrCreateDailyBucket(getTodayDateKeyWib(now)).writes += billed;

  const f = getOrCreateFeature(featureMap, feature);
  f.writes += billed;
  f.operations += 1;
  f.lastActivityAt = now;

  const pf = getOrCreateFeature(pendingFeatureDelta, feature);
  pf.writes += billed;
  pf.operations += 1;
  pf.lastActivityAt = now;

  const op = getOrCreateOperation(operationMap, operation, feature);
  op.writes += billed;
  op.calls += 1;
  op.lastActivityAt = now;

  const pop = getOrCreateOperation(pendingOpDelta, operation, feature);
  pop.writes += billed;
  pop.calls += 1;
  pop.lastActivityAt = now;

  pendingDeltaCount += 1;
  pushEvent('write', feature, operation, billed, target);
  scheduleNotify();
  scheduleServerFlush(false);
}

export function trackFirestoreDelete(
  feature: FirestoreFeatureArea,
  operation: string,
  docCount = 1,
  target?: string,
): void {
  const billed = Math.max(1, Math.floor(docCount));
  const now = Date.now();
  updatedAtIso = new Date(now).toISOString();
  totals.deletes += billed;
  getOrCreateDailyBucket(getTodayDateKeyWib(now)).deletes += billed;

  const f = getOrCreateFeature(featureMap, feature);
  f.deletes += billed;
  f.operations += 1;
  f.lastActivityAt = now;

  const pf = getOrCreateFeature(pendingFeatureDelta, feature);
  pf.deletes += billed;
  pf.operations += 1;
  pf.lastActivityAt = now;

  const op = getOrCreateOperation(operationMap, operation, feature);
  op.deletes += billed;
  op.calls += 1;
  op.lastActivityAt = now;

  const pop = getOrCreateOperation(pendingOpDelta, operation, feature);
  pop.deletes += billed;
  pop.calls += 1;
  pop.lastActivityAt = now;

  pendingDeltaCount += 1;
  pushEvent('delete', feature, operation, billed, target);
  scheduleNotify();
  scheduleServerFlush(false);
}

export function trackFirestoreCacheHit(
  feature: FirestoreFeatureArea,
  operation: string,
  estimatedSavedReads = 1,
  target?: string,
): void {
  const saved = Math.max(1, Math.floor(estimatedSavedReads));
  const now = Date.now();
  updatedAtIso = new Date(now).toISOString();
  totals.cacheHits += saved;
  getOrCreateDailyBucket(getTodayDateKeyWib(now)).cacheHits += saved;

  const f = getOrCreateFeature(featureMap, feature);
  f.cacheHits += saved;
  f.lastActivityAt = now;

  const pf = getOrCreateFeature(pendingFeatureDelta, feature);
  pf.cacheHits += saved;
  pf.lastActivityAt = now;

  const op = getOrCreateOperation(operationMap, operation, feature);
  op.cacheHits += saved;
  op.lastActivityAt = now;

  const pop = getOrCreateOperation(pendingOpDelta, operation, feature);
  pop.cacheHits += saved;
  pop.lastActivityAt = now;

  pendingDeltaCount += 1;
  pushEvent('cache_hit', feature, operation, saved, target);
  scheduleNotify();
  scheduleServerFlush(false);
}

export function trackFirestoreDedupe(
  feature: FirestoreFeatureArea,
  operation: string,
  target?: string,
): void {
  const now = Date.now();
  updatedAtIso = new Date(now).toISOString();
  totals.dedupedRequests += 1;

  const f = getOrCreateFeature(featureMap, feature);
  f.deduped += 1;
  f.lastActivityAt = now;

  const pf = getOrCreateFeature(pendingFeatureDelta, feature);
  pf.deduped += 1;
  pf.lastActivityAt = now;

  pendingDeltaCount += 1;
  pushEvent('dedupe', feature, operation, 1, target);
  scheduleNotify();
  scheduleServerFlush(false);
}

export function trackFirestoreSkippedNoOpWrite(
  feature: FirestoreFeatureArea,
  operation: string,
  count = 1,
  target?: string,
): void {
  const saved = Math.max(1, Math.floor(count));
  const now = Date.now();
  updatedAtIso = new Date(now).toISOString();
  totals.skippedNoOpWrites += saved;

  const f = getOrCreateFeature(featureMap, feature);
  f.skippedWrites += saved;
  f.lastActivityAt = now;

  const pf = getOrCreateFeature(pendingFeatureDelta, feature);
  pf.skippedWrites += saved;
  pf.lastActivityAt = now;

  pendingDeltaCount += 1;
  pushEvent('noop_skip', feature, operation, saved, target);
  scheduleNotify();
  scheduleServerFlush(false);
}

export function trackFileCompression(event: {
  fileKind: 'image' | 'document';
  fileName: string;
  mimeType: string;
  method: string;
  originalBytes: number;
  compressedBytes: number;
  dimensions?: string;
  storageProvider?: 'cloudinary' | 'firestore';
}): void {
  const orig = Math.max(1, Math.floor(event.originalBytes));
  const comp = Math.max(1, Math.floor(event.compressedBytes));
  const saved = Math.max(0, orig - comp);
  const savedPercent = Number(((saved / orig) * 100).toFixed(1));
  const now = Date.now();
  updatedAtIso = new Date(now).toISOString();

  const record: CompressionUploadRecord = {
    id: `cmp_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: now,
    fileKind: event.fileKind,
    fileName: event.fileName.slice(0, 140),
    mimeType: event.mimeType.slice(0, 100),
    method: event.method.slice(0, 60),
    originalBytes: orig,
    compressedBytes: comp,
    savedBytes: saved,
    savedPercent,
    ...(event.dimensions ? { dimensions: event.dimensions } : {}),
    ...(event.storageProvider ? { storageProvider: event.storageProvider } : {}),
  };

  compressionTotals.totalFiles += 1;
  compressionTotals.totalOriginalBytes += orig;
  compressionTotals.totalCompressedBytes += comp;
  compressionTotals.totalSavedBytes += saved;
  const dailyBucket = getOrCreateDailyBucket(getTodayDateKeyWib(now));
  dailyBucket.filesCompressed += 1;
  dailyBucket.bytesSaved += saved;

  if (event.fileKind === 'image') {
    compressionTotals.imageFiles += 1;
    compressionTotals.imageOriginalBytes += orig;
    compressionTotals.imageCompressedBytes += comp;
    compressionTotals.imageSavedBytes += saved;
  } else {
    compressionTotals.documentFiles += 1;
    compressionTotals.documentOriginalBytes += orig;
    compressionTotals.documentCompressedBytes += comp;
    compressionTotals.documentSavedBytes += saved;
  }

  recentUploads.unshift(record);
  if (recentUploads.length > MAX_RECENT_UPLOADS) {
    recentUploads.length = MAX_RECENT_UPLOADS;
  }

  pendingCompressionEvents.push(record);
  pendingDeltaCount += 1;
  pushEvent(
    'compression',
    'Penilaian',
    event.fileKind === 'image' ? 'compressActivityPhoto' : 'compressActivityDocument',
    1,
    `${record.fileName} (-${savedPercent}%)`,
  );
  scheduleNotify();
  scheduleServerFlush(true);
}

export function mergeServerDailyHistory(serverDaily: DailyTelemetryBucket[]): void {
  if (!Array.isArray(serverDaily) || serverDaily.length === 0) return;
  let changed = false;
  for (const row of serverDaily) {
    if (!row || typeof row.date !== 'string' || !DATE_KEY_RE.test(row.date)) continue;
    const existing = dailyMap.get(row.date);
    const nextReads = Math.max(existing?.reads ?? 0, Math.max(0, Math.floor(Number(row.reads) || 0)));
    const nextWrites = Math.max(existing?.writes ?? 0, Math.max(0, Math.floor(Number(row.writes) || 0)));
    const nextDeletes = Math.max(existing?.deletes ?? 0, Math.max(0, Math.floor(Number(row.deletes) || 0)));
    const nextCacheHits = Math.max(
      existing?.cacheHits ?? 0,
      Math.max(0, Math.floor(Number(row.cacheHits) || 0)),
    );
    const nextFilesCompressed = Math.max(
      existing?.filesCompressed ?? 0,
      Math.max(0, Math.floor(Number(row.filesCompressed) || 0)),
    );
    const nextBytesSaved = Math.max(
      existing?.bytesSaved ?? 0,
      Math.max(0, Math.floor(Number(row.bytesSaved) || 0)),
    );
    if (
      !existing ||
      existing.reads !== nextReads ||
      existing.writes !== nextWrites ||
      existing.deletes !== nextDeletes ||
      existing.cacheHits !== nextCacheHits ||
      existing.filesCompressed !== nextFilesCompressed ||
      existing.bytesSaved !== nextBytesSaved
    ) {
      dailyMap.set(row.date, {
        date: row.date,
        reads: nextReads,
        writes: nextWrites,
        deletes: nextDeletes,
        cacheHits: nextCacheHits,
        filesCompressed: nextFilesCompressed,
        bytesSaved: nextBytesSaved,
      });
      changed = true;
    }
  }
  if (changed) {
    pruneDailyMap();
    scheduleNotify();
  }
}

export function getInternalUsageSnapshot(): InternalUsageSnapshot {
  const byFeature = Array.from(featureMap.values()).sort(
    (a, b) =>
      b.reads + b.writes + b.deletes - (a.reads + a.writes + a.deletes) ||
      b.lastActivityAt - a.lastActivityAt,
  );
  const byOperation = Array.from(operationMap.values())
    .sort(
      (a, b) =>
        b.reads + b.writes + b.deletes - (a.reads + a.writes + a.deletes) ||
        b.calls - a.calls,
    )
    .slice(0, 20);
  const dailySeries = Array.from(dailyMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-MAX_LOCAL_DAILY_DAYS)
    .map((d) => ({ ...d }));

  return {
    startedAt: startedAtIso,
    updatedAt: updatedAtIso,
    totals: {
      ...totals,
      totalNetworkOps: totals.reads + totals.writes + totals.deletes,
    },
    byFeature,
    byOperation,
    dailySeries,
    recentEvents: [...recentEvents],
    compression: {
      ...compressionTotals,
      recentUploads: [...recentUploads],
    },
    pendingSyncCount: pendingDeltaCount,
  };
}

export function subscribeInternalUsage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetLocalCumulativeTelemetry(scope: 'all' | 'firestore' | 'compression' = 'all'): void {
  const nowIso = new Date().toISOString();
  updatedAtIso = nowIso;
  if (scope === 'all') {
    startedAtIso = nowIso;
    dailyMap.clear();
  }
  if (scope === 'all' || scope === 'firestore') {
    totals.reads = 0;
    totals.writes = 0;
    totals.deletes = 0;
    totals.cacheHits = 0;
    totals.dedupedRequests = 0;
    totals.skippedNoOpWrites = 0;
    featureMap.clear();
    operationMap.clear();
    pendingFeatureDelta.clear();
    pendingOpDelta.clear();
    recentEvents.length = 0;
    if (scope === 'firestore') {
      for (const [dateKey, bucket] of dailyMap.entries()) {
        bucket.reads = 0;
        bucket.writes = 0;
        bucket.deletes = 0;
        bucket.cacheHits = 0;
        if (bucket.filesCompressed === 0 && bucket.bytesSaved === 0) {
          dailyMap.delete(dateKey);
        }
      }
    }
  }
  if (scope === 'all' || scope === 'compression') {
    compressionTotals.totalFiles = 0;
    compressionTotals.imageFiles = 0;
    compressionTotals.documentFiles = 0;
    compressionTotals.totalOriginalBytes = 0;
    compressionTotals.totalCompressedBytes = 0;
    compressionTotals.totalSavedBytes = 0;
    compressionTotals.imageOriginalBytes = 0;
    compressionTotals.imageCompressedBytes = 0;
    compressionTotals.imageSavedBytes = 0;
    compressionTotals.documentOriginalBytes = 0;
    compressionTotals.documentCompressedBytes = 0;
    compressionTotals.documentSavedBytes = 0;
    recentUploads.length = 0;
    pendingCompressionEvents.length = 0;
    if (scope === 'compression') {
      for (const [dateKey, bucket] of dailyMap.entries()) {
        bucket.filesCompressed = 0;
        bucket.bytesSaved = 0;
        if (
          bucket.reads === 0 &&
          bucket.writes === 0 &&
          bucket.deletes === 0 &&
          bucket.cacheHits === 0
        ) {
          dailyMap.delete(dateKey);
        }
      }
    }
  }
  pendingDeltaCount = 0;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(LOCAL_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  scheduleNotify();
}
