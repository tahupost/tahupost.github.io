import { auth } from './firebase';
import { buildApiUrl } from './apiBase';

export interface ActivityLinkPreview {
  url: string;
  title: string;
  description: string;
  image: string;
  siteName: string;
  fallback?: boolean;
}

const MAX_URL_LENGTH = 1000;

/**
 * Validates that a string is strictly an http:// or https:// URL.
 * Blocks javascript:, data:, vbscript:, file:, and malformed URLs.
 */
export function isSafeHttpUrl(raw?: string | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    if (!parsed.hostname || parsed.username || parsed.password) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Normalizes a teacher-pasted URL into a safe http(s) URL.
 * Auto-prepends https:// when the user pastes a bare domain like "youtube.com/watch?v=...".
 * Returns null for invalid or non-http(s) protocols.
 */
export function normalizeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Explicitly reject any non-http scheme (e.g. javascript:, data:, mailto:, file:)
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(trimmed);
  let candidate = trimmed;
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') {
      return null;
    }
  } else {
    // Must look like a domain (contains a dot and no spaces)
    if (!trimmed.includes('.') || /\s/.test(trimmed)) {
      return null;
    }
    candidate = `https://${trimmed}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    if (parsed.username || parsed.password) return null;
    const normalized = parsed.toString();
    if (normalized.length > MAX_URL_LENGTH) return null;
    return normalized;
  } catch {
    return null;
  }
}

export function extractHostLabel(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.replace(/^www\./i, '');
  } catch {
    return rawUrl;
  }
}

export function buildFallbackLinkPreview(normalizedUrl: string): ActivityLinkPreview {
  const host = extractHostLabel(normalizedUrl);
  return {
    url: normalizedUrl.slice(0, MAX_URL_LENGTH),
    title: host.slice(0, 200),
    description: '',
    image: '',
    siteName: host.slice(0, 100),
    fallback: true,
  };
}

/**
 * Requests OpenGraph / link-card metadata from the backend /api/link-preview endpoint.
 * Gracefully falls back to domain metadata if the remote site or preview API is unavailable.
 */
export async function fetchLinkPreview(rawUrl: string): Promise<ActivityLinkPreview> {
  const normalizedUrl = normalizeHttpUrl(rawUrl);
  if (!normalizedUrl) {
    throw new Error('URL tidak valid. Masukkan alamat web lengkap (http:// atau https://).');
  }

  const user = auth.currentUser;
  if (!user) {
    return buildFallbackLinkPreview(normalizedUrl);
  }

  try {
    const token = await user.getIdToken();
    const res = await fetch(buildApiUrl('/api/link-preview'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ url: normalizedUrl }),
    });

    const data = (await res.json().catch(() => null)) as
      | (Partial<ActivityLinkPreview> & { error?: string })
      | null;

    if (!res.ok) {
      if (res.status === 400 && data?.error) {
        throw new Error(data.error);
      }
      return buildFallbackLinkPreview(normalizedUrl);
    }

    const finalUrl =
      typeof data?.url === 'string' && isSafeHttpUrl(data.url)
        ? data.url.slice(0, MAX_URL_LENGTH)
        : normalizedUrl;
    const host = extractHostLabel(finalUrl);
    const safeImage =
      typeof data?.image === 'string' && isSafeHttpUrl(data.image)
        ? data.image.slice(0, MAX_URL_LENGTH)
        : '';

    return {
      url: finalUrl,
      title:
        typeof data?.title === 'string' && data.title.trim()
          ? data.title.trim().slice(0, 200)
          : host.slice(0, 200),
      description:
        typeof data?.description === 'string'
          ? data.description.trim().slice(0, 400)
          : '',
      image: safeImage,
      siteName:
        typeof data?.siteName === 'string' && data.siteName.trim()
          ? data.siteName.trim().slice(0, 100)
          : host.slice(0, 100),
      fallback: Boolean(data?.fallback),
    };
  } catch (err) {
    if (err instanceof Error && /tidak valid|tidak diizinkan|alamat lokal|internal/i.test(err.message)) {
      throw err;
    }
    return buildFallbackLinkPreview(normalizedUrl);
  }
}
