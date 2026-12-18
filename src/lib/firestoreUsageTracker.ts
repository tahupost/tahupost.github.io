/**
 * Lightweight, 100% in-memory Firestore client activity tracker.
 *
 * IMPORTANT:
 * - Stores ZERO data in Firestore (0 reads, 0 writes, 0 deletes).
 * - Measures ONLY client-side SDK operations triggered during the current browser session.
 * - Cannot and does not claim to measure total project-wide billing quota across all users
 *   or security-rules internal evaluations; actual project quota comes strictly from
 *   Google Cloud Monitoring via the server-side admin endpoint.
 */

export type FirestoreFeatureArea =
  | 'Auth & Profil'
  | 'Data Induk'
  | 'Kelas & Mapel'
  | 'Penilaian'
  | 'Daftar Hadir'
  | 'Rekap Gabungan'
  | 'Ekspor Excel'
  | 'Riwayat'
  | 'Berbagi Laporan'
  | 'Preferensi';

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
  kind: TrackedOpKind | 'cache_hit' | 'dedupe' | 'noop_skip';
  feature: FirestoreFeatureArea;
  operation: string;
  count: number;
  target?: string;
}

export interface InternalUsageSnapshot {
  sessionStartedAt: number;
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
  recentEvents: RecentUsageEvent[];
}

const MAX_RECENT_EVENTS = 40;

let sessionStartedAt = Date.now();
let eventSeq = 0;

const totals = {
  reads: 0,
  writes: 0,
  deletes: 0,
  cacheHits: 0,
  dedupedRequests: 0,
  skippedNoOpWrites: 0,
};

const featureMap = new Map<FirestoreFeatureArea, FeatureUsageBreakdown>();
const operationMap = new Map<string, OperationUsageBreakdown>();
const recentEvents: RecentUsageEvent[] = [];
const listeners = new Set<() => void>();

let notifyScheduled = false;
function scheduleNotify(): void {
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

function getOrCreateFeature(feature: FirestoreFeatureArea): FeatureUsageBreakdown {
  let entry = featureMap.get(feature);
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
    featureMap.set(feature, entry);
  }
  return entry;
}

function getOrCreateOperation(
  operation: string,
  feature: FirestoreFeatureArea,
): OperationUsageBreakdown {
  const key = `${feature}::${operation}`;
  let entry = operationMap.get(key);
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
    operationMap.set(key, entry);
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

export function trackFirestoreRead(
  feature: FirestoreFeatureArea,
  operation: string,
  docCount: number,
  target?: string,
): void {
  // Firestore bills at least 1 document read for an empty query/missing doc lookup
  const billed = Math.max(1, Math.floor(docCount));
  const now = Date.now();
  totals.reads += billed;

  const f = getOrCreateFeature(feature);
  f.reads += billed;
  f.operations += 1;
  f.lastActivityAt = now;

  const op = getOrCreateOperation(operation, feature);
  op.reads += billed;
  op.calls += 1;
  op.lastActivityAt = now;

  pushEvent('read', feature, operation, billed, target);
  scheduleNotify();
}

export function trackFirestoreWrite(
  feature: FirestoreFeatureArea,
  operation: string,
  docCount = 1,
  target?: string,
): void {
  const billed = Math.max(1, Math.floor(docCount));
  const now = Date.now();
  totals.writes += billed;

  const f = getOrCreateFeature(feature);
  f.writes += billed;
  f.operations += 1;
  f.lastActivityAt = now;

  const op = getOrCreateOperation(operation, feature);
  op.writes += billed;
  op.calls += 1;
  op.lastActivityAt = now;

  pushEvent('write', feature, operation, billed, target);
  scheduleNotify();
}

export function trackFirestoreDelete(
  feature: FirestoreFeatureArea,
  operation: string,
  docCount = 1,
  target?: string,
): void {
  const billed = Math.max(1, Math.floor(docCount));
  const now = Date.now();
  totals.deletes += billed;

  const f = getOrCreateFeature(feature);
  f.deletes += billed;
  f.operations += 1;
  f.lastActivityAt = now;

  const op = getOrCreateOperation(operation, feature);
  op.deletes += billed;
  op.calls += 1;
  op.lastActivityAt = now;

  pushEvent('delete', feature, operation, billed, target);
  scheduleNotify();
}

export function trackFirestoreCacheHit(
  feature: FirestoreFeatureArea,
  operation: string,
  estimatedSavedReads = 1,
  target?: string,
): void {
  const saved = Math.max(1, Math.floor(estimatedSavedReads));
  const now = Date.now();
  totals.cacheHits += saved;

  const f = getOrCreateFeature(feature);
  f.cacheHits += saved;
  f.lastActivityAt = now;

  const op = getOrCreateOperation(operation, feature);
  op.cacheHits += saved;
  op.lastActivityAt = now;

  pushEvent('cache_hit', feature, operation, saved, target);
  scheduleNotify();
}

export function trackFirestoreDedupe(
  feature: FirestoreFeatureArea,
  operation: string,
  target?: string,
): void {
  const now = Date.now();
  totals.dedupedRequests += 1;

  const f = getOrCreateFeature(feature);
  f.deduped += 1;
  f.lastActivityAt = now;

  pushEvent('dedupe', feature, operation, 1, target);
  scheduleNotify();
}

export function trackFirestoreSkippedNoOpWrite(
  feature: FirestoreFeatureArea,
  operation: string,
  count = 1,
  target?: string,
): void {
  const saved = Math.max(1, Math.floor(count));
  const now = Date.now();
  totals.skippedNoOpWrites += saved;

  const f = getOrCreateFeature(feature);
  f.skippedWrites += saved;
  f.lastActivityAt = now;

  pushEvent('noop_skip', feature, operation, saved, target);
  scheduleNotify();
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
    .slice(0, 15);

  return {
    sessionStartedAt,
    totals: {
      ...totals,
      totalNetworkOps: totals.reads + totals.writes + totals.deletes,
    },
    byFeature,
    byOperation,
    recentEvents: [...recentEvents],
  };
}

export function subscribeInternalUsage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetInternalUsageSession(): void {
  sessionStartedAt = Date.now();
  totals.reads = 0;
  totals.writes = 0;
  totals.deletes = 0;
  totals.cacheHits = 0;
  totals.dedupedRequests = 0;
  totals.skippedNoOpWrites = 0;
  featureMap.clear();
  operationMap.clear();
  recentEvents.length = 0;
  scheduleNotify();
}
