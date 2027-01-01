import { auth } from './firebase';
import {
  buildApiUrl,
  getEffectiveApiOrigin,
  isUsingExternalApiServer,
} from './apiBase';

export interface CloudinaryUploadResult {
  storageProvider: 'cloudinary';
  publicId: string;
  version: number;
  format: string;
  bytes: number;
  mimeType: string;
}

export type CloudinaryUploadAttempt =
  | { ok: true; result: CloudinaryUploadResult }
  | { ok: false; notConfigured: boolean; error: string };

export interface CloudinaryProfilePhotoUploadResult {
  storageProvider: 'cloudinary';
  publicId: string;
  version: number;
  format: string;
  bytes: number;
  url: string;
}

export type CloudinaryProfilePhotoUploadAttempt =
  | { ok: true; result: CloudinaryProfilePhotoUploadResult }
  | { ok: false; notConfigured: boolean; error: string };

export interface FetchedAssetResult {
  blob: Blob;
  contentType: string;
  decompressedFromGzip: boolean;
}

interface SignedCdnAssetDescriptor {
  url: string;
  publicId: string;
  version: number;
  format: string;
  mimeType: string;
  encoding: string;
  fileName: string;
}

let statusCache: { configured: boolean; fetchedAt: number } | null = null;
const STATUS_CACHE_TTL_MS = 60_000;

// ==================== 2-TIER CLIENT ASSET CACHE (RAM LRU + PERSISTENT CACHE STORAGE) ====================

const ASSET_CACHE_STORAGE_NAME = 'siakad-cloudinary-assets-v1';
const MEMORY_CACHE_MAX_ITEMS = 32;
const MEMORY_CACHE_MAX_BYTES = 24 * 1024 * 1024; // 24 MB
const MEMORY_CACHE_MAX_SINGLE_ITEM_BYTES = 6 * 1024 * 1024; // 6 MB

interface MemoryCachedAsset {
  blob: Blob;
  contentType: string;
  decompressedFromGzip: boolean;
  bytes: number;
}

const memoryAssetCache = new Map<string, MemoryCachedAsset>();
let memoryAssetCacheBytes = 0;
const inFlightAssetFetches = new Map<string, Promise<FetchedAssetResult>>();

// Tracks whether the backend supports the fast direct-CDN signed URL routes
// (automatically degrades gracefully to proxy if Render hasn't been redeployed yet)
let directCdnEndpointSupported: boolean | null = null;

function buildAssetCacheKey(params: {
  scope: 'private' | 'shared';
  publicId?: string;
  version?: number;
  fallbackId: string;
  kind: 'photo' | 'document';
}): string {
  const cleanPublicId = (params.publicId || '').trim();
  if (cleanPublicId) {
    return `${params.scope}:${params.kind}:pid:${cleanPublicId}:v${params.version || 0}`;
  }
  return `${params.scope}:${params.kind}:ref:${params.fallbackId}`;
}

function buildCacheStorageRequestUrl(cacheKey: string): string {
  return `https://siakad-asset-cache.local/${encodeURIComponent(cacheKey)}`;
}

function getFromMemoryCache(cacheKey: string): FetchedAssetResult | null {
  const hit = memoryAssetCache.get(cacheKey);
  if (!hit) return null;
  // Refresh LRU order
  memoryAssetCache.delete(cacheKey);
  memoryAssetCache.set(cacheKey, hit);
  return {
    blob: hit.blob,
    contentType: hit.contentType,
    decompressedFromGzip: hit.decompressedFromGzip,
  };
}

function putInMemoryCache(cacheKey: string, value: FetchedAssetResult): void {
  const bytes = value.blob.size;
  if (bytes <= 0 || bytes > MEMORY_CACHE_MAX_SINGLE_ITEM_BYTES) return;

  const existing = memoryAssetCache.get(cacheKey);
  if (existing) {
    memoryAssetCacheBytes = Math.max(0, memoryAssetCacheBytes - existing.bytes);
    memoryAssetCache.delete(cacheKey);
  }

  while (
    (memoryAssetCache.size >= MEMORY_CACHE_MAX_ITEMS ||
      memoryAssetCacheBytes + bytes > MEMORY_CACHE_MAX_BYTES) &&
    memoryAssetCache.size > 0
  ) {
    const oldestKey = memoryAssetCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = memoryAssetCache.get(oldestKey);
    memoryAssetCache.delete(oldestKey);
    if (oldest) {
      memoryAssetCacheBytes = Math.max(0, memoryAssetCacheBytes - oldest.bytes);
    }
  }

  memoryAssetCache.set(cacheKey, {
    blob: value.blob,
    contentType: value.contentType,
    decompressedFromGzip: value.decompressedFromGzip,
    bytes,
  });
  memoryAssetCacheBytes += bytes;
}

async function getFromPersistentCache(cacheKey: string): Promise<FetchedAssetResult | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  try {
    const cache = await window.caches.open(ASSET_CACHE_STORAGE_NAME);
    const matched = await cache.match(buildCacheStorageRequestUrl(cacheKey));
    if (!matched) return null;
    const contentType = matched.headers.get('content-type') || 'application/octet-stream';
    const decompressedFromGzip = matched.headers.get('x-siakad-decompressed') === 'true';
    const blob = await matched.blob();
    if (blob.size <= 0) return null;
    const result: FetchedAssetResult = { blob, contentType, decompressedFromGzip };
    putInMemoryCache(cacheKey, result);
    return result;
  } catch {
    return null;
  }
}

async function putInPersistentCache(cacheKey: string, value: FetchedAssetResult): Promise<void> {
  if (
    typeof window === 'undefined' ||
    !('caches' in window) ||
    value.blob.size <= 0 ||
    value.blob.size > MEMORY_CACHE_MAX_SINGLE_ITEM_BYTES
  ) {
    return;
  }
  try {
    const cache = await window.caches.open(ASSET_CACHE_STORAGE_NAME);
    const response = new Response(value.blob, {
      headers: {
        'Content-Type': value.contentType || 'application/octet-stream',
        'X-Siakad-Decompressed': value.decompressedFromGzip ? 'true' : 'false',
        'Cache-Control': 'public, max-age=2592000, immutable',
      },
    });
    await cache.put(buildCacheStorageRequestUrl(cacheKey), response);
  } catch {
    // Non-fatal (e.g. private browsing quota exceeded)
  }
}

export function warmActivityAssetCache(params: {
  scope?: 'private' | 'shared';
  publicId: string;
  version?: number;
  kind: 'photo' | 'document';
  blob: Blob;
  contentType?: string;
  decompressedFromGzip?: boolean;
}): void {
  if (!params.publicId || !params.blob || params.blob.size <= 0) return;
  const cacheKey = buildAssetCacheKey({
    scope: params.scope || 'private',
    publicId: params.publicId,
    version: params.version,
    fallbackId: params.publicId,
    kind: params.kind,
  });
  const entry: FetchedAssetResult = {
    blob: params.blob,
    contentType: params.contentType || params.blob.type || 'application/octet-stream',
    decompressedFromGzip: Boolean(params.decompressedFromGzip),
  };
  putInMemoryCache(cacheKey, entry);
  void putInPersistentCache(cacheKey, entry);
}

export function invalidateActivityAssetCache(publicId?: string): void {
  const cleanId = (publicId || '').trim();
  if (!cleanId) return;
  for (const [key, entry] of memoryAssetCache.entries()) {
    if (key.includes(cleanId)) {
      memoryAssetCache.delete(key);
      memoryAssetCacheBytes = Math.max(0, memoryAssetCacheBytes - entry.bytes);
    }
  }
  if (typeof window !== 'undefined' && 'caches' in window) {
    void window.caches
      .open(ASSET_CACHE_STORAGE_NAME)
      .then(async (cache) => {
        const keys = await cache.keys();
        const encoded = encodeURIComponent(cleanId);
        await Promise.all(
          keys
            .filter((req) => req.url.includes(encoded))
            .map((req) => cache.delete(req)),
        );
      })
      .catch(() => {});
  }
}

// ==================== CLIENT-SIDE GZIP DECOMPRESSION ====================

function supportsBrowserGunzip(): boolean {
  return typeof DecompressionStream !== 'undefined';
}

async function maybeDecompressBrowserBlob(
  rawBlob: Blob,
  encodingHint: string,
  targetMimeType: string,
): Promise<{ blob: Blob; decompressedFromGzip: boolean }> {
  const head = new Uint8Array(await rawBlob.slice(0, 2).arrayBuffer());
  const hasGzipMagic = head.length >= 2 && head[0] === 0x1f && head[1] === 0x8b;
  if (encodingHint !== 'gzip' && !hasGzipMagic) {
    const typedBlob =
      rawBlob.type === targetMimeType
        ? rawBlob
        : new Blob([rawBlob], { type: targetMimeType || 'application/octet-stream' });
    return { blob: typedBlob, decompressedFromGzip: false };
  }
  if (!supportsBrowserGunzip()) {
    throw new Error('DECOMPRESSION_STREAM_UNSUPPORTED');
  }
  const ds = new DecompressionStream('gzip');
  const decompressedStream = rawBlob.stream().pipeThrough(ds);
  const decompressedBlob = await new Response(decompressedStream, {
    headers: { 'Content-Type': targetMimeType || 'application/octet-stream' },
  }).blob();
  return {
    blob:
      decompressedBlob.type === targetMimeType
        ? decompressedBlob
        : new Blob([decompressedBlob], { type: targetMimeType || 'application/octet-stream' }),
    decompressedFromGzip: true,
  };
}

function isTrustedCloudinaryCdnUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    return parsed.protocol === 'https:' && parsed.hostname === 'res.cloudinary.com';
  } catch {
    return false;
  }
}

// ==================== OPTIMIZED AVATAR CDN URL BUILDER ====================

/**
 * Ensures any Cloudinary avatar URL uses fast, lightweight responsive edge transforms
 * (auto WebP/AVIF, auto quality, face-centered crop, DPR-aware exact size).
 * Safe no-op for Google photo URLs or legacy data URLs.
 */
export function buildOptimizedAvatarUrl(rawUrl?: string | null, sizePx = 96): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:image/')) return trimmed;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    if (parsed.hostname !== 'res.cloudinary.com') {
      return trimmed;
    }

    const safeSize = Math.max(48, Math.min(512, Math.round(sizePx)));
    const transform = `c_fill,g_face,w_${safeSize},h_${safeSize},dpr_auto,f_auto,q_auto:good`;
    const marker = '/image/upload/';
    const idx = parsed.pathname.indexOf(marker);
    if (idx === -1) return trimmed;

    const prefix = parsed.pathname.slice(0, idx + marker.length);
    const rest = parsed.pathname.slice(idx + marker.length);
    // Strip any existing transformation segment before /v<digits>/ or siakad-avatars/
    const versionMatch = /^(?:[^/]+\/)?(v\d+\/.+)$/.exec(rest);
    const tail = versionMatch ? versionMatch[1] : rest.replace(/^(?:[a-z]{1,3}_[^/]+\/)+/, '');
    parsed.pathname = `${prefix}${transform}/${tail}`;
    return parsed.toString();
  } catch {
    return '';
  }
}

// ==================== AUTH HELPER ====================

async function getBearerToken(): Promise<string> {
  const user = auth?.currentUser;
  if (!user) {
    throw new Error('Sesi login Firebase tidak ditemukan. Silakan masuk ulang.');
  }
  return user.getIdToken();
}

export async function checkCloudinaryConfigured(force = false): Promise<boolean> {
  const now = Date.now();
  if (!force && statusCache && now - statusCache.fetchedAt < STATUS_CACHE_TTL_MS) {
    return statusCache.configured;
  }
  try {
    const token = await getBearerToken();
    const res = await fetch(buildApiUrl('/api/cloudinary/status'), {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { configured?: boolean };
    const configured = Boolean(data.configured);
    statusCache = { configured, fetchedAt: now };
    return configured;
  } catch {
    return false;
  }
}

// ==================== PROFILE PHOTO UPLOAD / DELETE (CLOUDINARY EDGE CDN) ====================

export async function uploadProfilePhotoToCloudinary(params: {
  dataBase64: string;
  mimeType: string;
  previousPublicId?: string;
}): Promise<CloudinaryProfilePhotoUploadAttempt> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 30_000);
  try {
    const token = await getBearerToken();
    const res = await fetch(buildApiUrl('/api/cloudinary/profile-photo'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      body: JSON.stringify({
        dataBase64: params.dataBase64,
        mimeType: params.mimeType,
        previousPublicId: params.previousPublicId || '',
      }),
      signal: controller.signal,
    });

    const data = (await res.json().catch(() => null)) as
      | CloudinaryProfilePhotoUploadResult
      | { error?: string; code?: string }
      | null;

    if (!res.ok) {
      const code = data && 'code' in data ? data.code : undefined;
      const errMsg =
        (data && 'error' in data && data.error) ||
        (res.status === 404
          ? 'Endpoint unggah foto profil Cloudinary belum aktif di server backend. Pastikan server Render sudah dideploy ulang.'
          : `Gagal mengunggah foto profil ke Cloudinary (HTTP ${res.status}).`);
      const isNotConfigured = res.status === 503 || code === 'CLOUDINARY_NOT_CONFIGURED';
      return { ok: false, notConfigured: isNotConfigured, error: errMsg };
    }

    if (!data || !('url' in data) || !isTrustedCloudinaryCdnUrl(data.url)) {
      return {
        ok: false,
        notConfigured: false,
        error: 'Respons URL foto profil Cloudinary tidak valid.',
      };
    }

    statusCache = { configured: true, fetchedAt: Date.now() };
    return { ok: true, result: data };
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      ok: false,
      notConfigured: false,
      error: isAbort
        ? 'Waktu unggah foto profil ke Cloudinary habis. Silakan coba lagi.'
        : err instanceof Error
          ? err.message
          : 'Gagal menghubungi server Cloudinary.',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function deleteProfilePhotoFromCloudinary(publicId?: string): Promise<void> {
  const cleanId = (publicId || '').trim();
  if (!cleanId) return;
  try {
    const token = await getBearerToken();
    await fetch(buildApiUrl('/api/cloudinary/profile-photo/delete'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      body: JSON.stringify({ publicId: cleanId }),
    });
  } catch {
    // Non-fatal cleanup
  }
}

// ==================== ACTIVITY ATTACHMENT UPLOAD / DELETE ====================

export async function uploadPrivateFileToCloudinary(params: {
  classId: string;
  subjectId: string;
  activityId: string;
  kind: 'photo' | 'document';
  fileName: string;
  mimeType: string;
  encoding: 'none' | 'gzip';
  dataBase64: string;
  originalBytes: number;
}): Promise<CloudinaryUploadAttempt> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 45_000);
  try {
    const token = await getBearerToken();
    const res = await fetch(buildApiUrl('/api/cloudinary/upload'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      body: JSON.stringify(params),
      signal: controller.signal,
    });

    const data = (await res.json().catch(() => null)) as
      | CloudinaryUploadResult
      | { error?: string; code?: string }
      | null;

    if (!res.ok) {
      const code = data && 'code' in data ? data.code : undefined;
      const errMsg =
        (data && 'error' in data && data.error) ||
        `Gagal mengunggah ke Cloudinary (HTTP ${res.status}).`;
      const isStaticHostMissingApi = (res.status === 404 || res.status === 405) && !data;
      if (res.status === 503 || code === 'CLOUDINARY_NOT_CONFIGURED' || isStaticHostMissingApi) {
        statusCache = { configured: false, fetchedAt: Date.now() };
        return { ok: false, notConfigured: true, error: errMsg };
      }
      return { ok: false, notConfigured: false, error: errMsg };
    }

    if (!data || !('publicId' in data)) {
      return { ok: false, notConfigured: false, error: 'Respons unggah Cloudinary tidak valid.' };
    }

    statusCache = { configured: true, fetchedAt: Date.now() };
    return { ok: true, result: data };
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      ok: false,
      notConfigured: false,
      error: isAbort
        ? 'Waktu unggah ke Cloudinary habis (lebih dari 45 detik). Silakan coba lagi.'
        : err instanceof Error
          ? err.message
          : 'Gagal menghubungi server Cloudinary.',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function deletePrivateFileFromCloudinary(params: {
  classId: string;
  subjectId: string;
  publicId: string;
  kind: 'photo' | 'document';
  storedBytes?: number;
}): Promise<void> {
  if (!params.publicId) return;
  invalidateActivityAssetCache(params.publicId);
  try {
    const token = await getBearerToken();
    await fetch(buildApiUrl('/api/cloudinary/delete'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      body: JSON.stringify(params),
    });
  } catch {
    // Non-fatal cleanup
  }
}

// ==================== ULTRA-FAST DIRECT-CDN + 2-TIER CACHED ASSET FETCHING ====================

async function fetchDirectFromSignedCdn(
  descriptor: SignedCdnAssetDescriptor,
): Promise<FetchedAssetResult | null> {
  if (!descriptor.url || !isTrustedCloudinaryCdnUrl(descriptor.url)) {
    return null;
  }
  if (descriptor.encoding === 'gzip' && !supportsBrowserGunzip()) {
    return null;
  }
  try {
    const cdnRes = await fetch(descriptor.url, { mode: 'cors', cache: 'force-cache' });
    if (!cdnRes.ok) {
      return null;
    }
    const rawBlob = await cdnRes.blob();
    if (rawBlob.size <= 0) {
      return null;
    }
    const targetMime =
      descriptor.mimeType || cdnRes.headers.get('content-type') || 'application/octet-stream';
    const { blob, decompressedFromGzip } = await maybeDecompressBrowserBlob(
      rawBlob,
      descriptor.encoding || 'none',
      targetMime,
    );
    return {
      blob,
      contentType: targetMime,
      decompressedFromGzip,
    };
  } catch {
    return null;
  }
}

async function fetchPrivateViaProxyFallback(
  params: {
    classId: string;
    subjectId: string;
    activityId: string;
    kind: 'photo' | 'document';
    disposition?: 'inline' | 'attachment';
  },
  token: string,
): Promise<FetchedAssetResult> {
  const qs = new URLSearchParams({
    classId: params.classId,
    subjectId: params.subjectId,
    activityId: params.activityId,
    kind: params.kind,
    disposition: params.disposition || 'attachment',
  });
  const targetUrl = buildApiUrl(`/api/cloudinary/asset?${qs.toString()}`);
  const targetOrigin = getEffectiveApiOrigin();
  let res: Response;
  try {
    res = await fetch(targetUrl, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  } catch {
    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    throw new Error(
      `Tidak dapat terhubung ke server backend (${targetOrigin || currentOrigin}). Pastikan layanan Render aktif dan domain ${currentOrigin} diizinkan pada ALLOWED_ORIGINS Render.`,
    );
  }
  if (!res.ok) {
    const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
    if ((res.status === 404 || res.status === 405) && !errJson) {
      if (!isUsingExternalApiServer()) {
        const currentOrigin = typeof window !== 'undefined' ? window.location.origin : targetOrigin;
        throw new Error(
          `Permintaan file masih mengarah ke domain statis (${currentOrigin}) sehingga mendapat HTTP ${res.status}. Pastikan VITE_API_BASE_URL di GitHub Actions berisi URL Render (https://...onrender.com) lalu jalankan ulang deploy GitHub Pages.`,
        );
      }
      throw new Error(
        `Server backend (${targetOrigin}) mengembalikan HTTP ${res.status} tanpa respons API. Periksa kembali apakah VITE_API_BASE_URL sudah persis sama dengan URL Web Service Render Anda.`,
      );
    }
    throw new Error(
      errJson?.error || `Gagal mengambil file privat dari Cloudinary (HTTP ${res.status}).`,
    );
  }
  const contentType = res.headers.get('content-type') || 'application/octet-stream';
  const decompressedFromGzip = res.headers.get('x-decompressed-from-gzip') === 'true';
  const blob = await res.blob();
  return { blob, contentType, decompressedFromGzip };
}

async function fetchSharedViaProxyFallback(params: {
  shortId: string;
  activityId: string;
  kind: 'photo' | 'document';
  disposition?: 'inline' | 'attachment';
}): Promise<FetchedAssetResult> {
  const qs = new URLSearchParams({
    shortId: params.shortId,
    activityId: params.activityId,
    kind: params.kind,
    disposition: params.disposition || 'attachment',
  });
  const targetUrl = buildApiUrl(`/api/cloudinary/shared-asset?${qs.toString()}`);
  const targetOrigin = getEffectiveApiOrigin();
  let res: Response;
  try {
    res = await fetch(targetUrl);
  } catch {
    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    throw new Error(
      `Tidak dapat terhubung ke server backend (${targetOrigin || currentOrigin}). Pastikan layanan Render aktif dan domain ${currentOrigin} diizinkan pada ALLOWED_ORIGINS Render.`,
    );
  }
  if (!res.ok) {
    const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
    if ((res.status === 404 || res.status === 405) && !errJson) {
      if (!isUsingExternalApiServer()) {
        const currentOrigin = typeof window !== 'undefined' ? window.location.origin : targetOrigin;
        throw new Error(
          `Permintaan lampiran masih mengarah ke domain statis (${currentOrigin}) sehingga mendapat HTTP ${res.status}. Pastikan VITE_API_BASE_URL di GitHub Actions berisi URL Render (https://...onrender.com) lalu deploy ulang GitHub Pages.`,
        );
      }
      throw new Error(
        `Server backend (${targetOrigin}) mengembalikan HTTP ${res.status} tanpa respons API. Periksa kembali URL VITE_API_BASE_URL.`,
      );
    }
    throw new Error(errJson?.error || `Gagal memuat lampiran aktivitas (HTTP ${res.status}).`);
  }
  const contentType = res.headers.get('content-type') || 'application/octet-stream';
  const decompressedFromGzip = res.headers.get('x-decompressed-from-gzip') === 'true';
  const blob = await res.blob();
  return { blob, contentType, decompressedFromGzip };
}

export async function fetchPrivateActivityAssetBlob(params: {
  classId: string;
  subjectId: string;
  activityId: string;
  kind: 'photo' | 'document';
  disposition?: 'inline' | 'attachment';
  publicId?: string;
  version?: number;
}): Promise<FetchedAssetResult> {
  const cacheKey = buildAssetCacheKey({
    scope: 'private',
    publicId: params.publicId,
    version: params.version,
    fallbackId: `${params.classId}/${params.subjectId}/${params.activityId}`,
    kind: params.kind,
  });

  // Tier 1: Instant 0ms RAM LRU hit
  const memHit = getFromMemoryCache(cacheKey);
  if (memHit) return memHit;

  // Deduplicate concurrent identical fetches (e.g. prefetch + immediate click)
  const existingFlight = inFlightAssetFetches.get(cacheKey);
  if (existingFlight) return existingFlight;

  const promise = (async (): Promise<FetchedAssetResult> => {
    // Tier 2: Persistent browser CacheStorage hit (~2-5ms, 0 network calls!)
    if (params.publicId) {
      const diskHit = await getFromPersistentCache(cacheKey);
      if (diskHit) return diskHit;
    }

    const token = await getBearerToken();

    // Fast Path: Get lightweight signed res.cloudinary.com CDN URL & download straight from Edge CDN
    if (directCdnEndpointSupported !== false) {
      try {
        const qs = new URLSearchParams({
          classId: params.classId,
          subjectId: params.subjectId,
          activityId: params.activityId,
          kind: params.kind,
        });
        const urlRes = await fetch(buildApiUrl(`/api/cloudinary/asset-url?${qs.toString()}`), {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
        });

        if (urlRes.ok) {
          directCdnEndpointSupported = true;
          const desc = (await urlRes.json()) as SignedCdnAssetDescriptor;
          const resolvedKey = desc.publicId
            ? buildAssetCacheKey({
                scope: 'private',
                publicId: desc.publicId,
                version: desc.version,
                fallbackId: `${params.classId}/${params.subjectId}/${params.activityId}`,
                kind: params.kind,
              })
            : cacheKey;

          // Check persistent cache again with canonical publicId if caller didn't pass it
          if (resolvedKey !== cacheKey) {
            const diskHitByPid = await getFromPersistentCache(resolvedKey);
            if (diskHitByPid) {
              putInMemoryCache(cacheKey, diskHitByPid);
              return diskHitByPid;
            }
          }

          const directResult = await fetchDirectFromSignedCdn(desc);
          if (directResult) {
            putInMemoryCache(cacheKey, directResult);
            if (resolvedKey !== cacheKey) putInMemoryCache(resolvedKey, directResult);
            void putInPersistentCache(resolvedKey, directResult);
            return directResult;
          }
        } else if (urlRes.status === 404) {
          // Only disable direct-CDN probing if route itself is missing (non-JSON 404 from older Render build)
          const errBody = await urlRes.json().catch(() => null);
          if (!errBody) {
            directCdnEndpointSupported = false;
          }
        }
      } catch {
        // Fall through seamlessly to proxy fallback
      }
    }

    // Fallback: Server-cached proxy route (/api/cloudinary/asset)
    const fallbackResult = await fetchPrivateViaProxyFallback(params, token);
    putInMemoryCache(cacheKey, fallbackResult);
    if (params.publicId) {
      void putInPersistentCache(cacheKey, fallbackResult);
    }
    return fallbackResult;
  })();

  inFlightAssetFetches.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    inFlightAssetFetches.delete(cacheKey);
  }
}

export async function fetchSharedActivityAssetBlob(params: {
  shortId: string;
  activityId: string;
  kind: 'photo' | 'document';
  disposition?: 'inline' | 'attachment';
  publicId?: string;
  version?: number;
}): Promise<FetchedAssetResult> {
  const cacheKey = buildAssetCacheKey({
    scope: 'shared',
    publicId: params.publicId,
    version: params.version,
    fallbackId: `${params.shortId}/${params.activityId}`,
    kind: params.kind,
  });

  // Tier 1: Instant 0ms RAM LRU hit
  const memHit = getFromMemoryCache(cacheKey);
  if (memHit) return memHit;

  // Deduplicate concurrent identical fetches
  const existingFlight = inFlightAssetFetches.get(cacheKey);
  if (existingFlight) return existingFlight;

  const promise = (async (): Promise<FetchedAssetResult> => {
    // Tier 2: Persistent browser CacheStorage hit (~2-5ms, 0 network calls!)
    if (params.publicId) {
      const diskHit = await getFromPersistentCache(cacheKey);
      if (diskHit) return diskHit;
    }

    // Fast Path: Get lightweight signed res.cloudinary.com CDN URL & download straight from Edge CDN
    if (directCdnEndpointSupported !== false) {
      try {
        const qs = new URLSearchParams({
          shortId: params.shortId,
          activityId: params.activityId,
          kind: params.kind,
        });
        const urlRes = await fetch(buildApiUrl(`/api/cloudinary/shared-asset-url?${qs.toString()}`), {
          headers: { Accept: 'application/json' },
        });

        if (urlRes.ok) {
          directCdnEndpointSupported = true;
          const desc = (await urlRes.json()) as SignedCdnAssetDescriptor;
          const resolvedKey = desc.publicId
            ? buildAssetCacheKey({
                scope: 'shared',
                publicId: desc.publicId,
                version: desc.version,
                fallbackId: `${params.shortId}/${params.activityId}`,
                kind: params.kind,
              })
            : cacheKey;

          if (resolvedKey !== cacheKey) {
            const diskHitByPid = await getFromPersistentCache(resolvedKey);
            if (diskHitByPid) {
              putInMemoryCache(cacheKey, diskHitByPid);
              return diskHitByPid;
            }
          }

          const directResult = await fetchDirectFromSignedCdn(desc);
          if (directResult) {
            putInMemoryCache(cacheKey, directResult);
            if (resolvedKey !== cacheKey) putInMemoryCache(resolvedKey, directResult);
            void putInPersistentCache(resolvedKey, directResult);
            return directResult;
          }
        } else if (urlRes.status === 404) {
          const errBody = await urlRes.json().catch(() => null);
          if (!errBody) {
            directCdnEndpointSupported = false;
          }
        }
      } catch {
        // Fall through seamlessly to proxy fallback
      }
    }

    // Fallback: Server-cached proxy route (/api/cloudinary/shared-asset)
    const fallbackResult = await fetchSharedViaProxyFallback(params);
    putInMemoryCache(cacheKey, fallbackResult);
    if (params.publicId) {
      void putInPersistentCache(cacheKey, fallbackResult);
    }
    return fallbackResult;
  })();

  inFlightAssetFetches.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    inFlightAssetFetches.delete(cacheKey);
  }
}

export function prefetchPrivateActivityAsset(params: {
  classId: string;
  subjectId: string;
  activityId: string;
  kind: 'photo' | 'document';
  publicId?: string;
  version?: number;
}): void {
  if (typeof window === 'undefined' || !navigator.onLine) return;
  void fetchPrivateActivityAssetBlob({
    ...params,
    disposition: 'inline',
  }).catch(() => {
    // Silent background prefetch
  });
}

export function prefetchSharedActivityAsset(params: {
  shortId: string;
  activityId: string;
  kind: 'photo' | 'document';
  publicId?: string;
  version?: number;
}): void {
  if (typeof window === 'undefined' || !navigator.onLine) return;
  void fetchSharedActivityAssetBlob({
    ...params,
    disposition: 'inline',
  }).catch(() => {
    // Silent background prefetch
  });
}

// ==================== EXCEL PATOKAN TEMPLATE STORAGE (CLOUDINARY) ====================

const XLSX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function warmExcelTemplateCache(params: {
  publicId: string;
  version?: number;
  buffer: ArrayBuffer;
}): void {
  const cleanPublicId = (params.publicId || '').trim();
  if (!cleanPublicId || !params.buffer || params.buffer.byteLength <= 0) return;
  const blob = new Blob([params.buffer], { type: XLSX_MIME_TYPE });
  const cacheKey = buildAssetCacheKey({
    scope: 'private',
    publicId: cleanPublicId,
    version: params.version,
    fallbackId: cleanPublicId,
    kind: 'document',
  });
  const entry: FetchedAssetResult = {
    blob,
    contentType: XLSX_MIME_TYPE,
    decompressedFromGzip: false,
  };
  putInMemoryCache(cacheKey, entry);
  void putInPersistentCache(cacheKey, entry);
}

export async function uploadExcelTemplateToCloudinary(params: {
  fileName: string;
  dataBase64: string;
}): Promise<CloudinaryUploadAttempt> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 45_000);
  try {
    const token = await getBearerToken();
    const res = await fetch(buildApiUrl('/api/cloudinary/excel-template/upload'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      body: JSON.stringify({
        fileName: params.fileName,
        dataBase64: params.dataBase64,
      }),
      signal: controller.signal,
    });

    const data = (await res.json().catch(() => null)) as
      | CloudinaryUploadResult
      | { error?: string; code?: string }
      | null;

    if (!res.ok) {
      const code = data && 'code' in data ? data.code : undefined;
      const errMsg =
        (data && 'error' in data && data.error) ||
        (res.status === 404
          ? 'Endpoint unggah file Excel Cloudinary belum aktif di server backend. Pastikan server Render sudah dideploy ulang.'
          : `Gagal mengunggah file Excel ke Cloudinary (HTTP ${res.status}).`);
      const isNotConfigured = res.status === 503 || code === 'CLOUDINARY_NOT_CONFIGURED';
      if (isNotConfigured) {
        statusCache = { configured: false, fetchedAt: Date.now() };
      }
      return { ok: false, notConfigured: isNotConfigured, error: errMsg };
    }

    if (!data || !('publicId' in data)) {
      return {
        ok: false,
        notConfigured: false,
        error: 'Respons unggah file Excel Cloudinary tidak valid.',
      };
    }

    statusCache = { configured: true, fetchedAt: Date.now() };
    return { ok: true, result: data };
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      ok: false,
      notConfigured: false,
      error: isAbort
        ? 'Waktu unggah file Excel ke Cloudinary habis (lebih dari 45 detik). Silakan coba lagi.'
        : err instanceof Error
          ? err.message
          : 'Gagal menghubungi server Cloudinary.',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function deleteExcelTemplateFromCloudinary(params: {
  publicId: string;
  storedBytes?: number;
}): Promise<void> {
  const cleanId = (params.publicId || '').trim();
  if (!cleanId) return;
  invalidateActivityAssetCache(cleanId);
  try {
    const token = await getBearerToken();
    await fetch(buildApiUrl('/api/cloudinary/excel-template/delete'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      body: JSON.stringify({
        publicId: cleanId,
        storedBytes: params.storedBytes || 0,
      }),
    });
  } catch {
    // Non-fatal cleanup
  }
}

export async function fetchExcelTemplateBlob(params: {
  templateFileId?: string;
  formatId?: string;
  publicId?: string;
  version?: number;
  publicAccess?: boolean;
}): Promise<FetchedAssetResult> {
  const scope = params.publicAccess ? 'shared' : 'private';
  const fallbackRef = params.templateFileId
    ? `xlstpl:${params.templateFileId}`
    : `schfmt:${params.formatId || 'unknown'}`;
  const cacheKey = buildAssetCacheKey({
    scope,
    publicId: params.publicId,
    version: params.version,
    fallbackId: fallbackRef,
    kind: 'document',
  });

  // Also check cross-scope RAM cache by canonical publicId when available
  const altKey = params.publicId
    ? buildAssetCacheKey({
        scope: scope === 'private' ? 'shared' : 'private',
        publicId: params.publicId,
        version: params.version,
        fallbackId: fallbackRef,
        kind: 'document',
      })
    : null;

  const memHit = getFromMemoryCache(cacheKey) || (altKey ? getFromMemoryCache(altKey) : null);
  if (memHit) return memHit;

  const existingFlight = inFlightAssetFetches.get(cacheKey);
  if (existingFlight) return existingFlight;

  const promise = (async (): Promise<FetchedAssetResult> => {
    if (params.publicId) {
      const diskHit =
        (await getFromPersistentCache(cacheKey)) ||
        (altKey ? await getFromPersistentCache(altKey) : null);
      if (diskHit) return diskHit;
    }

    const qs = new URLSearchParams();
    if (params.templateFileId) qs.set('templateFileId', params.templateFileId);
    if (params.formatId) qs.set('formatId', params.formatId);

    const headers: Record<string, string> = { Accept: 'application/json' };
    let token: string | null = null;
    if (!params.publicAccess) {
      token = await getBearerToken();
      headers.Authorization = `Bearer ${token}`;
    } else if (auth?.currentUser) {
      try {
        token = await auth.currentUser.getIdToken();
        headers.Authorization = `Bearer ${token}`;
      } catch {
        token = null;
      }
    }

    // Fast Path: Signed direct res.cloudinary.com Edge CDN fetch
    if (directCdnEndpointSupported !== false) {
      try {
        const urlRes = await fetch(
          buildApiUrl(`/api/cloudinary/excel-template/asset-url?${qs.toString()}`),
          { headers },
        );
        if (urlRes.ok) {
          directCdnEndpointSupported = true;
          const desc = (await urlRes.json()) as SignedCdnAssetDescriptor;
          const resolvedKey = desc.publicId
            ? buildAssetCacheKey({
                scope,
                publicId: desc.publicId,
                version: desc.version,
                fallbackId: fallbackRef,
                kind: 'document',
              })
            : cacheKey;

          if (resolvedKey !== cacheKey) {
            const diskHitByPid = await getFromPersistentCache(resolvedKey);
            if (diskHitByPid) {
              putInMemoryCache(cacheKey, diskHitByPid);
              return diskHitByPid;
            }
          }

          const directResult = await fetchDirectFromSignedCdn(desc);
          if (directResult) {
            putInMemoryCache(cacheKey, directResult);
            if (resolvedKey !== cacheKey) putInMemoryCache(resolvedKey, directResult);
            void putInPersistentCache(resolvedKey, directResult);
            return directResult;
          }
        } else if (urlRes.status === 404) {
          const errBody = await urlRes.json().catch(() => null);
          if (!errBody) {
            directCdnEndpointSupported = false;
          }
        }
      } catch {
        // Fall through to proxy fallback
      }
    }

    // Fallback: Server-cached proxy route (/api/cloudinary/excel-template/asset)
    const proxyHeaders: Record<string, string> = {};
    if (token) proxyHeaders.Authorization = `Bearer ${token}`;
    const res = await fetch(
      buildApiUrl(`/api/cloudinary/excel-template/asset?${qs.toString()}`),
      { headers: proxyHeaders },
    );
    if (!res.ok) {
      const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(
        errJson?.error || `Gagal mengambil file Excel patokan dari Cloudinary (HTTP ${res.status}).`,
      );
    }
    const contentType = res.headers.get('content-type') || XLSX_MIME_TYPE;
    const blob = await res.blob();
    const fallbackResult: FetchedAssetResult = {
      blob,
      contentType,
      decompressedFromGzip: false,
    };
    putInMemoryCache(cacheKey, fallbackResult);
    if (params.publicId) {
      void putInPersistentCache(cacheKey, fallbackResult);
    }
    return fallbackResult;
  })();

  inFlightAssetFetches.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    inFlightAssetFetches.delete(cacheKey);
  }
}

export function isPdfDocument(mimeType?: string, fileName?: string): boolean {
  const m = (mimeType || '').toLowerCase();
  const n = (fileName || '').toLowerCase();
  return m.includes('pdf') || n.endsWith('.pdf');
}

export function isPlainTextDocument(mimeType?: string, fileName?: string): boolean {
  const m = (mimeType || '').toLowerCase();
  const n = (fileName || '').toLowerCase();
  return (
    m.startsWith('text/plain') ||
    m.startsWith('text/csv') ||
    n.endsWith('.txt') ||
    n.endsWith('.csv')
  );
}
