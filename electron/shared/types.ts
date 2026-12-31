export type FrontendLoadMode = 'remote' | 'local-fallback' | 'offline';

export interface DesktopManifestFileEntry {
  path: string;
  sha256: string;
  size: number;
}

export interface DesktopFrontendManifest {
  schemaVersion: 1;
  appId: string;
  appName: string;
  packageVersion: string;
  version: string;
  buildHash: string;
  builtAt: string;
  basePath: string;
  entry: string;
  totalBytes: number;
  files: DesktopManifestFileEntry[];
}

export interface FrontendStatusSnapshot {
  mode: FrontendLoadMode;
  remoteUrl: string;
  activeOrigin: string;
  loadedVersion: string | null;
  cachedVersion: string | null;
  latestRemoteVersion: string | null;
  latestBuiltAt: string | null;
  updateAvailable: boolean;
  updateCachedLocally: boolean;
  lastCheckedAt: string | null;
  lastError: string | null;
  hasLocalCache: boolean;
  hasPreviousRollback: boolean;
}

export type RuntimeUpdateStage =
  | 'idle'
  | 'disabled'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface RuntimeUpdateStatus {
  stage: RuntimeUpdateStage;
  currentVersion: string;
  availableVersion: string | null;
  releaseNotes: string | null;
  downloadPercent: number;
  errorMessage: string | null;
  lastCheckedAt: string | null;
}

export interface DesktopAppInfo {
  isDesktop: true;
  platform: string;
  arch: string;
  appName: string;
  appVersion: string;
  electronVersion: string;
  chromiumVersion: string;
  isPackaged: boolean;
  remoteUrl: string;
}

export interface DesktopWindowState {
  isMaximized: boolean;
  isFullScreen: boolean;
}

export interface DesktopConfig {
  appId: string;
  appName: string;
  publisher: string;
  remoteUrl: string;
  fallbackRemoteUrls: string[];
  manifestPath: string;
  allowedNavigationOrigins: string[];
  allowedAuthHosts: string[];
  allowedConnectHosts: string[];
  remoteProbeTimeoutMs: number;
  assetDownloadTimeoutMs: number;
  frontendUpdateCheckIntervalMs: number;
  runtimeAutoUpdate: {
    enabled: boolean;
    checkOnStartupDelayMs: number;
    autoDownload: boolean;
  };
  allowInsecureLocalhostDev: boolean;
}

export interface DesktopActionResult {
  ok: boolean;
  message?: string;
}

export const IPC_CHANNELS = {
  GET_APP_INFO: 'desktop:get-app-info',
  GET_FRONTEND_STATUS: 'desktop:get-frontend-status',
  CHECK_FRONTEND_UPDATE: 'desktop:check-frontend-update',
  APPLY_FRONTEND_UPDATE: 'desktop:apply-frontend-update',
  RETRY_REMOTE_CONNECTION: 'desktop:retry-remote-connection',
  GET_RUNTIME_UPDATE_STATUS: 'desktop:get-runtime-update-status',
  CHECK_RUNTIME_UPDATE: 'desktop:check-runtime-update',
  DOWNLOAD_RUNTIME_UPDATE: 'desktop:download-runtime-update',
  INSTALL_RUNTIME_UPDATE: 'desktop:install-runtime-update',
  GET_WINDOW_STATE: 'desktop:get-window-state',
  TOGGLE_FULLSCREEN: 'desktop:toggle-fullscreen',
  SET_DIRTY_STATE: 'desktop:set-dirty-state',
  OPEN_EXTERNAL: 'desktop:open-external',
  // Main -> Renderer push events
  EVENT_FRONTEND_STATUS: 'desktop:event-frontend-status',
  EVENT_RUNTIME_UPDATE: 'desktop:event-runtime-update',
  EVENT_WINDOW_STATE: 'desktop:event-window-state',
} as const;
