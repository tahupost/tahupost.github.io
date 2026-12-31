export type DesktopFrontendLoadMode = 'remote' | 'local-fallback' | 'offline';

export interface DesktopFrontendStatusSnapshot {
  mode: DesktopFrontendLoadMode;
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

export type DesktopRuntimeUpdateStage =
  | 'idle'
  | 'disabled'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface DesktopRuntimeUpdateStatus {
  stage: DesktopRuntimeUpdateStage;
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

export interface DesktopActionResult {
  ok: boolean;
  message?: string;
}

export interface SiakadDesktopBridge {
  readonly isDesktop: true;
  readonly platform: string;
  getAppInfo: () => Promise<DesktopAppInfo>;
  getFrontendStatus: () => Promise<DesktopFrontendStatusSnapshot>;
  checkFrontendUpdate: () => Promise<DesktopFrontendStatusSnapshot>;
  applyFrontendUpdate: () => Promise<DesktopActionResult>;
  retryRemoteConnection: () => Promise<DesktopActionResult>;
  getRuntimeUpdateStatus: () => Promise<DesktopRuntimeUpdateStatus>;
  checkRuntimeUpdate: () => Promise<DesktopRuntimeUpdateStatus>;
  downloadRuntimeUpdate: () => Promise<DesktopActionResult>;
  installRuntimeUpdate: () => Promise<DesktopActionResult>;
  getWindowState: () => Promise<DesktopWindowState>;
  toggleFullscreen: () => Promise<DesktopWindowState>;
  setDirtyState: (hasUnsavedWork: boolean) => Promise<DesktopActionResult>;
  openExternal: (url: string) => Promise<DesktopActionResult>;
  onFrontendStatusChanged: (
    cb: (status: DesktopFrontendStatusSnapshot) => void,
  ) => () => void;
  onRuntimeUpdateChanged: (
    cb: (status: DesktopRuntimeUpdateStatus) => void,
  ) => () => void;
  onWindowStateChanged: (cb: (state: DesktopWindowState) => void) => () => void;
}

declare global {
  interface Window {
    siakadDesktop?: SiakadDesktopBridge;
  }
}
