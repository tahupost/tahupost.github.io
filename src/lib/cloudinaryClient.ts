import { auth } from './firebase';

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

let statusCache: { configured: boolean; fetchedAt: number } | null = null;
const STATUS_CACHE_TTL_MS = 60_000;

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
    const res = await fetch('/api/cloudinary/status', {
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
  const timeoutId = setTimeout(() => controller.abort(), 30_000);
  try {
    const token = await getBearerToken();
    const res = await fetch('/api/cloudinary/upload', {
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
        ? 'Waktu unggah ke Cloudinary habis (lebih dari 30 detik). Silakan coba lagi.'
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
  try {
    const token = await getBearerToken();
    await fetch('/api/cloudinary/delete', {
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

export async function fetchPrivateActivityAssetBlob(params: {
  classId: string;
  subjectId: string;
  activityId: string;
  kind: 'photo' | 'document';
  disposition?: 'inline' | 'attachment';
}): Promise<{ blob: Blob; contentType: string; decompressedFromGzip: boolean }> {
  const token = await getBearerToken();
  const qs = new URLSearchParams({
    classId: params.classId,
    subjectId: params.subjectId,
    activityId: params.activityId,
    kind: params.kind,
    disposition: params.disposition || 'attachment',
  });
  const res = await fetch(`/api/cloudinary/asset?${qs.toString()}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(
      errJson?.error || `Gagal mengambil file privat dari Cloudinary (HTTP ${res.status}).`,
    );
  }
  const contentType = res.headers.get('content-type') || 'application/octet-stream';
  const decompressedFromGzip = res.headers.get('x-decompressed-from-gzip') === 'true';
  const blob = await res.blob();
  return { blob, contentType, decompressedFromGzip };
}

export async function fetchSharedActivityAssetBlob(params: {
  shortId: string;
  activityId: string;
  kind: 'photo' | 'document';
  disposition?: 'inline' | 'attachment';
}): Promise<{ blob: Blob; contentType: string; decompressedFromGzip: boolean }> {
  const qs = new URLSearchParams({
    shortId: params.shortId,
    activityId: params.activityId,
    kind: params.kind,
    disposition: params.disposition || 'attachment',
  });
  const res = await fetch(`/api/cloudinary/shared-asset?${qs.toString()}`);
  if (!res.ok) {
    const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(errJson?.error || `Gagal memuat lampiran aktivitas (HTTP ${res.status}).`);
  }
  const contentType = res.headers.get('content-type') || 'application/octet-stream';
  const decompressedFromGzip = res.headers.get('x-decompressed-from-gzip') === 'true';
  const blob = await res.blob();
  return { blob, contentType, decompressedFromGzip };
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
