import { app } from 'electron';
import { autoUpdater } from 'electron-updater';
import type {
  DesktopActionResult,
  DesktopConfig,
  RuntimeUpdateStatus,
} from '../shared/types';

/**
 * Dedicated Desktop Runtime Auto-Updater (Electron + Native Modules + Installer).
 * Strictly separated from Remote Frontend deployments so frontend updates
 * never require rebuilding or reinstalling the Windows EXE.
 */
export class DesktopRuntimeUpdater {
  private readonly config: DesktopConfig;
  private readonly onStatusChanged: (status: RuntimeUpdateStatus) => void;
  private status: RuntimeUpdateStatus;
  private startupTimer: ReturnType<typeof setTimeout> | null = null;
  private initialized = false;

  constructor(options: {
    config: DesktopConfig;
    onStatusChanged: (status: RuntimeUpdateStatus) => void;
  }) {
    this.config = options.config;
    this.onStatusChanged = options.onStatusChanged;
    this.status = {
      stage:
        app.isPackaged && options.config.runtimeAutoUpdate.enabled ? 'idle' : 'disabled',
      currentVersion: app.getVersion(),
      availableVersion: null,
      releaseNotes: null,
      downloadPercent: 0,
      errorMessage: null,
      lastCheckedAt: null,
    };
  }

  getStatus(): RuntimeUpdateStatus {
    return { ...this.status };
  }

  private updateStatus(patch: Partial<RuntimeUpdateStatus>): void {
    this.status = { ...this.status, ...patch };
    this.onStatusChanged(this.getStatus());
  }

  init(): void {
    if (this.initialized) return;
    this.initialized = true;

    if (!app.isPackaged || !this.config.runtimeAutoUpdate.enabled) {
      this.updateStatus({ stage: 'disabled' });
      return;
    }

    autoUpdater.autoDownload = this.config.runtimeAutoUpdate.autoDownload;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = false;

    autoUpdater.on('checking-for-update', () => {
      this.updateStatus({
        stage: 'checking',
        errorMessage: null,
        lastCheckedAt: new Date().toISOString(),
      });
    });

    autoUpdater.on('update-available', (info) => {
      const notes =
        typeof info.releaseNotes === 'string'
          ? info.releaseNotes
          : Array.isArray(info.releaseNotes)
            ? info.releaseNotes
                .map((n) => (typeof n === 'string' ? n : n?.note || ''))
                .filter(Boolean)
                .join('\n')
            : null;
      this.updateStatus({
        stage: 'available',
        availableVersion: info.version || null,
        releaseNotes: notes,
        downloadPercent: 0,
        errorMessage: null,
      });
    });

    autoUpdater.on('update-not-available', () => {
      this.updateStatus({
        stage: 'not-available',
        availableVersion: null,
        errorMessage: null,
        lastCheckedAt: new Date().toISOString(),
      });
    });

    autoUpdater.on('download-progress', (progress) => {
      this.updateStatus({
        stage: 'downloading',
        downloadPercent: Math.round(progress.percent || 0),
        errorMessage: null,
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      this.updateStatus({
        stage: 'downloaded',
        availableVersion: info.version || this.status.availableVersion,
        downloadPercent: 100,
        errorMessage: null,
      });
    });

    autoUpdater.on('error', (err) => {
      this.updateStatus({
        stage: 'error',
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    });

    // Delay initial runtime check so startup stays snappy and never competes with frontend load
    this.startupTimer = setTimeout(() => {
      void this.checkForRuntimeUpdate();
    }, this.config.runtimeAutoUpdate.checkOnStartupDelayMs);
  }

  dispose(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
  }

  async checkForRuntimeUpdate(): Promise<RuntimeUpdateStatus> {
    if (!app.isPackaged || !this.config.runtimeAutoUpdate.enabled) {
      return this.getStatus();
    }
    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      this.updateStatus({
        stage: 'error',
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
    return this.getStatus();
  }

  async downloadRuntimeUpdate(): Promise<DesktopActionResult> {
    if (!app.isPackaged || !this.config.runtimeAutoUpdate.enabled) {
      return { ok: false, message: 'Pembaruan runtime hanya aktif pada paket rilis.' };
    }
    if (this.status.stage !== 'available' && this.status.stage !== 'error') {
      return { ok: false, message: 'Tidak ada pembaruan runtime yang siap diunduh.' };
    }
    try {
      this.updateStatus({ stage: 'downloading', downloadPercent: 0, errorMessage: null });
      await autoUpdater.downloadUpdate();
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.updateStatus({ stage: 'error', errorMessage: msg });
      return { ok: false, message: msg };
    }
  }

  installDownloadedRuntimeUpdate(): DesktopActionResult {
    if (this.status.stage !== 'downloaded') {
      return { ok: false, message: 'Pembaruan runtime belum selesai diunduh.' };
    }
    // Quit and install cleanly via NSIS updater
    setImmediate(() => {
      autoUpdater.quitAndInstall(false, true);
    });
    return { ok: true };
  }
}
