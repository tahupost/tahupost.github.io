/**
 * Resolves the backend API base URL for hybrid deployments
 * (e.g., static frontend on GitHub Pages + Express/Cloudinary API server on Render).
 *
 * When VITE_API_BASE_URL is unset or matches the current page origin,
 * relative `/api/...` paths are used automatically.
 */

const BARE_HOST_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+(?::\d{1,5})?(?:\/.*)?$/i;

function normalizeApiBaseUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let trimmed = raw
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim()
    .replace(/\/+$/, '');
  if (!trimmed) return '';

  // Tolerate bare hostnames like "siakad-presisi.onrender.com" by defaulting to HTTPS
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) && BARE_HOST_RE.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }

  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalHttp) {
      return '';
    }
    return parsed.origin;
  } catch {
    return '';
  }
}

const CONFIGURED_API_ORIGIN = normalizeApiBaseUrl(import.meta.env.VITE_API_BASE_URL);

export function getConfiguredApiOrigin(): string {
  return CONFIGURED_API_ORIGIN;
}

export function getEffectiveApiOrigin(): string {
  if (CONFIGURED_API_ORIGIN) return CONFIGURED_API_ORIGIN;
  if (typeof window !== 'undefined') return window.location.origin;
  return '';
}

export function isUsingExternalApiServer(): boolean {
  if (!CONFIGURED_API_ORIGIN) return false;
  if (typeof window === 'undefined') return true;
  return CONFIGURED_API_ORIGIN !== window.location.origin;
}

export function buildApiUrl(apiPath: string): string {
  const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  if (!CONFIGURED_API_ORIGIN) {
    return normalizedPath;
  }
  if (typeof window !== 'undefined' && CONFIGURED_API_ORIGIN === window.location.origin) {
    return normalizedPath;
  }
  return `${CONFIGURED_API_ORIGIN}${normalizedPath}`;
}
