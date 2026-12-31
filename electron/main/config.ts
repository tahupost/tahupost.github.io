import fs from 'fs';
import path from 'path';
import type { DesktopConfig } from '../shared/types';

interface RawConfigFile {
  appId?: string;
  appName?: string;
  publisher?: string;
  remoteUrl?: string;
  fallbackRemoteUrls?: string[];
  manifestPath?: string;
  allowedNavigationOrigins?: string[];
  allowedAuthHosts?: string[];
  allowedConnectHosts?: string[];
  remoteProbeTimeoutMs?: number;
  assetDownloadTimeoutMs?: number;
  frontendUpdateCheckIntervalMs?: number;
  runtimeAutoUpdate?: {
    enabled?: boolean;
    checkOnStartupDelayMs?: number;
    autoDownload?: boolean;
  };
}

const DEFAULT_CONFIG: DesktopConfig = {
  appId: 'net.tahupost.siakad.presisi',
  appName: 'SIAKAD Presisi',
  publisher: 'TahuPost',
  remoteUrl: 'https://guru.tahupost.net',
  fallbackRemoteUrls: ['https://tahupost.github.io'],
  manifestPath: '/desktop-manifest.json',
  allowedNavigationOrigins: ['https://guru.tahupost.net', 'https://tahupost.github.io'],
  allowedAuthHosts: [
    'accounts.google.com',
    'accounts.youtube.com',
    'apis.google.com',
    '*.firebaseapp.com',
    '*.web.app',
    '*.google.com',
    '*.googleusercontent.com',
    '*.gstatic.com',
  ],
  allowedConnectHosts: [
    'guru.tahupost.net',
    'tahupost.github.io',
    '*.onrender.com',
    '*.googleapis.com',
    '*.firebaseio.com',
    '*.firebaseapp.com',
    '*.web.app',
    '*.google.com',
    '*.gstatic.com',
    '*.googleusercontent.com',
    'res.cloudinary.com',
    'api.cloudinary.com',
    'fonts.googleapis.com',
    'fonts.gstatic.com',
  ],
  remoteProbeTimeoutMs: 7000,
  assetDownloadTimeoutMs: 15000,
  frontendUpdateCheckIntervalMs: 300000,
  runtimeAutoUpdate: {
    enabled: true,
    checkOnStartupDelayMs: 12000,
    autoDownload: false,
  },
  allowInsecureLocalhostDev: false,
};

export function normalizeSafeRemoteUrl(
  raw: string | undefined,
  allowLocalhost: boolean,
): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isLocalhostHttp =
      allowLocalhost &&
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalhostHttp) {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    const cleanPath = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return null;
  }
}

function readJsonFileSafe(filePath: string): RawConfigFile | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as RawConfigFile;
    }
  } catch (err) {
    console.warn(`[config] Gagal membaca konfigurasi dari ${filePath}:`, err);
  }
  return null;
}

function sanitizeStringArray(input: unknown, fallback: string[]): string[] {
  if (!Array.isArray(input)) return [...fallback];
  const valid = input
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);
  return valid.length > 0 ? valid : [...fallback];
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function loadDesktopConfig(options: {
  bundledConfigPath: string;
  userDataDir?: string;
  isPackaged: boolean;
  env?: NodeJS.ProcessEnv;
}): DesktopConfig {
  const env = options.env ?? process.env;
  const allowInsecureLocalhostDev =
    !options.isPackaged || env.SIAKAD_ALLOW_LOCALHOST_DEV === '1';

  const bundled = readJsonFileSafe(options.bundledConfigPath) ?? {};
  const userOverridePath = options.userDataDir
    ? path.join(options.userDataDir, 'desktop-config.json')
    : null;
  const userOverride = userOverridePath ? readJsonFileSafe(userOverridePath) ?? {} : {};

  const merged: RawConfigFile = {
    ...bundled,
    ...userOverride,
    runtimeAutoUpdate: {
      ...(bundled.runtimeAutoUpdate ?? {}),
      ...(userOverride.runtimeAutoUpdate ?? {}),
    },
  };

  const envRemote = normalizeSafeRemoteUrl(env.SIAKAD_REMOTE_URL, allowInsecureLocalhostDev);
  const overrideRemote = normalizeSafeRemoteUrl(
    userOverride.remoteUrl,
    allowInsecureLocalhostDev,
  );
  const bundledRemote = normalizeSafeRemoteUrl(bundled.remoteUrl, allowInsecureLocalhostDev);
  const remoteUrl = envRemote ?? overrideRemote ?? bundledRemote ?? DEFAULT_CONFIG.remoteUrl;

  const rawFallbacks = envRemote
    ? (env.SIAKAD_FALLBACK_URLS || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : Array.isArray(userOverride.fallbackRemoteUrls)
      ? userOverride.fallbackRemoteUrls
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter(Boolean)
      : sanitizeStringArray(merged.fallbackRemoteUrls, DEFAULT_CONFIG.fallbackRemoteUrls);
  const fallbackRemoteUrls = rawFallbacks
    .map((url) => normalizeSafeRemoteUrl(url, allowInsecureLocalhostDev))
    .filter((url): url is string => Boolean(url && url !== remoteUrl));

  const allowedNavSet = new Set<string>();
  for (const originCandidate of [
    ...sanitizeStringArray(
      merged.allowedNavigationOrigins,
      DEFAULT_CONFIG.allowedNavigationOrigins,
    ),
    remoteUrl,
    ...fallbackRemoteUrls,
  ]) {
    const normalized = normalizeSafeRemoteUrl(originCandidate, allowInsecureLocalhostDev);
    if (normalized) {
      allowedNavSet.add(new URL(normalized).origin.toLowerCase());
    }
  }

  const manifestPathRaw =
    typeof merged.manifestPath === 'string' && merged.manifestPath.trim()
      ? merged.manifestPath.trim()
      : DEFAULT_CONFIG.manifestPath;
  const manifestPath = manifestPathRaw.startsWith('/')
    ? manifestPathRaw
    : `/${manifestPathRaw}`;

  const allowedConnectSet = new Set(
    sanitizeStringArray(merged.allowedConnectHosts, DEFAULT_CONFIG.allowedConnectHosts),
  );
  try {
    allowedConnectSet.add(new URL(remoteUrl).host.toLowerCase());
    for (const fb of fallbackRemoteUrls) {
      allowedConnectSet.add(new URL(fb).host.toLowerCase());
    }
  } catch {
    // ignore
  }

  return {
    appId: (merged.appId || DEFAULT_CONFIG.appId).trim(),
    appName: (merged.appName || DEFAULT_CONFIG.appName).trim(),
    publisher: (merged.publisher || DEFAULT_CONFIG.publisher).trim(),
    remoteUrl,
    fallbackRemoteUrls,
    manifestPath,
    allowedNavigationOrigins: Array.from(allowedNavSet),
    allowedAuthHosts: sanitizeStringArray(
      merged.allowedAuthHosts,
      DEFAULT_CONFIG.allowedAuthHosts,
    ),
    allowedConnectHosts: Array.from(allowedConnectSet),
    remoteProbeTimeoutMs: clampInt(
      merged.remoteProbeTimeoutMs,
      DEFAULT_CONFIG.remoteProbeTimeoutMs,
      1500,
      30000,
    ),
    assetDownloadTimeoutMs: clampInt(
      merged.assetDownloadTimeoutMs,
      DEFAULT_CONFIG.assetDownloadTimeoutMs,
      3000,
      60000,
    ),
    frontendUpdateCheckIntervalMs: clampInt(
      merged.frontendUpdateCheckIntervalMs,
      DEFAULT_CONFIG.frontendUpdateCheckIntervalMs,
      30000,
      3600000,
    ),
    runtimeAutoUpdate: {
      enabled:
        typeof merged.runtimeAutoUpdate?.enabled === 'boolean'
          ? merged.runtimeAutoUpdate.enabled
          : DEFAULT_CONFIG.runtimeAutoUpdate.enabled,
      checkOnStartupDelayMs: clampInt(
        merged.runtimeAutoUpdate?.checkOnStartupDelayMs,
        DEFAULT_CONFIG.runtimeAutoUpdate.checkOnStartupDelayMs,
        2000,
        120000,
      ),
      autoDownload:
        typeof merged.runtimeAutoUpdate?.autoDownload === 'boolean'
          ? merged.runtimeAutoUpdate.autoDownload
          : DEFAULT_CONFIG.runtimeAutoUpdate.autoDownload,
    },
    allowInsecureLocalhostDev,
  };
}
