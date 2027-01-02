import {
  FirestoreFeatureArea,
  trackFirestoreCacheHit,
  trackFirestoreDedupe,
} from './firestoreUsageTracker';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  estimatedDocs: number;
}

const cacheStore = new Map<string, CacheEntry<unknown>>();
const inFlightStore = new Map<string, Promise<unknown>>();
let currentCacheScopeUid = '';

export const CACHE_TTL = {
  MASTER_CATALOG: 10 * 60 * 1000, // 10 min (majors, subjects, classes, students, merge rules)
  STAFF_ACCOUNTS: 5 * 60 * 1000, // 5 min
  CLASSES_LIST: 5 * 60 * 1000, // 5 min
  SUBJECTS_LIST: 5 * 60 * 1000, // 5 min
  STUDENTS_LIST: 5 * 60 * 1000, // 5 min
  CHAPTERS_ACTIVITIES: 4 * 60 * 1000, // 4 min
  GRADES_ATTENDANCE: 3 * 60 * 1000, // 3 min
  ACTIVITY_DOC: 15 * 60 * 1000, // 15 min (heavy photo/doc payload)
  EXCEL_FORMATS: 15 * 60 * 1000, // 15 min (heavy base64 Excel payload)
  SHARED_LINK: 3 * 60 * 1000, // 3 min (including negative cache for null)
  CREATOR_MAP: 10 * 60 * 1000, // 10 min
  HISTORY_LOGS: 2 * 60 * 1000, // 2 min
  USER_PREF: 10 * 60 * 1000, // 10 min
} as const;

export function syncCacheScopeUid(uid: string | null | undefined): void {
  const nextUid = (uid || '').trim();
  if (nextUid !== currentCacheScopeUid) {
    cacheStore.clear();
    inFlightStore.clear();
    currentCacheScopeUid = nextUid;
  }
}

export function clearAllFirestoreCache(): void {
  cacheStore.clear();
  inFlightStore.clear();
}

export function getCachedValue<T>(key: string): { hit: true; value: T; estimatedDocs: number } | { hit: false } {
  const entry = cacheStore.get(key);
  if (!entry) return { hit: false };
  if (Date.now() > entry.expiresAt) {
    cacheStore.delete(key);
    return { hit: false };
  }
  return { hit: true, value: entry.value as T, estimatedDocs: entry.estimatedDocs };
}

export function setCachedValue<T>(
  key: string,
  value: T,
  ttlMs: number,
  estimatedDocs?: number,
): void {
  const docs =
    estimatedDocs !== undefined
      ? Math.max(1, estimatedDocs)
      : Array.isArray(value)
        ? Math.max(1, value.length)
        : value && typeof value === 'object'
          ? Math.max(1, Object.keys(value as Record<string, unknown>).length)
          : 1;
  cacheStore.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
    estimatedDocs: docs,
  });
}

export function patchCachedValue<T>(
  key: string,
  updater: (prev: T) => T,
  ttlMs?: number,
): boolean {
  const entry = cacheStore.get(key);
  if (!entry) return false;
  if (Date.now() > entry.expiresAt) {
    cacheStore.delete(key);
    return false;
  }
  const nextVal = updater(entry.value as T);
  const nextDocs = Array.isArray(nextVal)
    ? Math.max(1, nextVal.length)
    : nextVal && typeof nextVal === 'object'
      ? Math.max(1, Object.keys(nextVal as Record<string, unknown>).length)
      : 1;
  cacheStore.set(key, {
    value: nextVal,
    expiresAt: ttlMs ? Date.now() + ttlMs : entry.expiresAt,
    estimatedDocs: nextDocs,
  });
  return true;
}

export function patchCachedByPrefix<T>(
  prefix: string,
  updater: (prev: T, key: string) => T,
): void {
  const now = Date.now();
  for (const [key, entry] of cacheStore.entries()) {
    if (!key.startsWith(prefix)) continue;
    if (now > entry.expiresAt) {
      cacheStore.delete(key);
      continue;
    }
    const nextVal = updater(entry.value as T, key);
    const nextDocs = Array.isArray(nextVal) ? Math.max(1, nextVal.length) : entry.estimatedDocs;
    cacheStore.set(key, {
      value: nextVal,
      expiresAt: entry.expiresAt,
      estimatedDocs: nextDocs,
    });
  }
}

export function invalidateCacheKey(key: string): void {
  cacheStore.delete(key);
}

export function invalidateCachePrefix(prefix: string): void {
  for (const key of cacheStore.keys()) {
    if (key.startsWith(prefix)) {
      cacheStore.delete(key);
    }
  }
}

export function getCachedArrayItem<T extends { id: string }>(
  prefix: string,
  itemId: string,
): T | null {
  const now = Date.now();
  for (const [key, entry] of cacheStore.entries()) {
    if (!key.startsWith(prefix)) continue;
    if (now > entry.expiresAt) continue;
    if (Array.isArray(entry.value)) {
      const found = (entry.value as T[]).find((item) => item && item.id === itemId);
      if (found) return found;
    }
  }
  return null;
}

export async function getOrFetchCached<T>(options: {
  key: string;
  ttlMs: number;
  feature: FirestoreFeatureArea;
  operation: string;
  forceRefresh?: boolean;
  estimateDocs?: (val: T) => number;
  fetcher: () => Promise<T>;
  onError?: (
    err: unknown,
  ) =>
    | Promise<{ handled: true; value: T; cacheable?: boolean } | { handled: false }>
    | { handled: true; value: T; cacheable?: boolean }
    | { handled: false };
}): Promise<T> {
  const {
    key,
    ttlMs,
    feature,
    operation,
    forceRefresh = false,
    estimateDocs,
    fetcher,
    onError,
  } = options;

  if (!forceRefresh) {
    const cached = getCachedValue<T>(key);
    if (cached.hit) {
      trackFirestoreCacheHit(feature, operation, cached.estimatedDocs, key);
      return cached.value;
    }
  }

  const existingFlight = inFlightStore.get(key);
  if (existingFlight) {
    trackFirestoreDedupe(feature, operation, key);
    return existingFlight as Promise<T>;
  }

  const promise = (async () => {
    try {
      const value = await fetcher();
      const docs = estimateDocs ? estimateDocs(value) : undefined;
      setCachedValue(key, value, ttlMs, docs);
      return value;
    } catch (err) {
      if (onError) {
        const res = await onError(err);
        if (res.handled) {
          if (res.cacheable) {
            const docs = estimateDocs ? estimateDocs(res.value) : undefined;
            setCachedValue(key, res.value, ttlMs, docs);
          }
          return res.value;
        }
      }
      throw err;
    } finally {
      inFlightStore.delete(key);
    }
  })();

  inFlightStore.set(key, promise);
  return promise;
}

export function areNumberMapsEqual(
  a: Record<string, number | null> | undefined,
  b: Record<string, number | null> | undefined,
): boolean {
  const normA: Record<string, number> = {};
  const normB: Record<string, number> = {};
  if (a) {
    for (const [k, v] of Object.entries(a)) {
      if (typeof v === 'number' && !Number.isNaN(v)) {
        normA[k] = Math.min(100, Math.max(0, v));
      }
    }
  }
  if (b) {
    for (const [k, v] of Object.entries(b)) {
      if (typeof v === 'number' && !Number.isNaN(v)) {
        normB[k] = Math.min(100, Math.max(0, v));
      }
    }
  }
  const keysA = Object.keys(normA);
  const keysB = Object.keys(normB);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (normA[k] !== normB[k]) return false;
  }
  return true;
}

export function getCacheStats(): { entries: number; inFlight: number } {
  return {
    entries: cacheStore.size,
    inFlight: inFlightStore.size,
  };
}
