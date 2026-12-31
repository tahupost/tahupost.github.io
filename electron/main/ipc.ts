import { app, BrowserWindow, ipcMain, shell } from 'electron';
import {
  IPC_CHANNELS,
  type DesktopActionResult,
  type DesktopAppInfo,
  type DesktopConfig,
  type DesktopWindowState,
} from '../shared/types';
import type { FrontendManager } from './frontendManager';
import type { DesktopRuntimeUpdater } from './runtimeUpdater';
import { assertTrustedIpcSender, isSafeExternalUrl } from './security';

export interface IpcContext {
  config: DesktopConfig;
  offlineHtmlPath: string;
  getMainWindow: () => BrowserWindow | null;
  frontendManager: FrontendManager;
  runtimeUpdater: DesktopRuntimeUpdater;
  onDirtyStateChanged: (hasUnsavedWork: boolean) => void;
}

export function registerDesktopIpcHandlers(ctx: IpcContext): void {
  const {
    config,
    offlineHtmlPath,
    getMainWindow,
    frontendManager,
    runtimeUpdater,
    onDirtyStateChanged,
  } = ctx;

  ipcMain.handle(IPC_CHANNELS.GET_APP_INFO, (event): DesktopAppInfo => {
    assertTrustedIpcSender(event, config, offlineHtmlPath);
    return {
      isDesktop: true,
      platform: process.platform,
      arch: process.arch,
      appName: config.appName,
      appVersion: app.getVersion(),
      electronVersion: process.versions.electron || '',
      chromiumVersion: process.versions.chrome || '',
      isPackaged: app.isPackaged,
      remoteUrl: config.remoteUrl,
    };
  });

  ipcMain.handle(IPC_CHANNELS.GET_FRONTEND_STATUS, (event) => {
    assertTrustedIpcSender(event, config, offlineHtmlPath);
    return frontendManager.getStatusSnapshot();
  });

  ipcMain.handle(IPC_CHANNELS.CHECK_FRONTEND_UPDATE, async (event) => {
    assertTrustedIpcSender(event, config, offlineHtmlPath);
    return frontendManager.checkForFrontendUpdate();
  });

  ipcMain.handle(
    IPC_CHANNELS.APPLY_FRONTEND_UPDATE,
    async (event): Promise<DesktopActionResult> => {
      assertTrustedIpcSender(event, config, offlineHtmlPath);
      return frontendManager.applyFrontendUpdateOrReconnect();
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.RETRY_REMOTE_CONNECTION,
    async (event): Promise<DesktopActionResult> => {
      assertTrustedIpcSender(event, config, offlineHtmlPath);
      return frontendManager.applyFrontendUpdateOrReconnect();
    },
  );

  ipcMain.handle(IPC_CHANNELS.GET_RUNTIME_UPDATE_STATUS, (event) => {
    assertTrustedIpcSender(event, config, offlineHtmlPath);
    return runtimeUpdater.getStatus();
  });

  ipcMain.handle(IPC_CHANNELS.CHECK_RUNTIME_UPDATE, async (event) => {
    assertTrustedIpcSender(event, config, offlineHtmlPath);
    return runtimeUpdater.checkForRuntimeUpdate();
  });

  ipcMain.handle(IPC_CHANNELS.DOWNLOAD_RUNTIME_UPDATE, async (event) => {
    assertTrustedIpcSender(event, config, offlineHtmlPath);
    return runtimeUpdater.downloadRuntimeUpdate();
  });

  ipcMain.handle(IPC_CHANNELS.INSTALL_RUNTIME_UPDATE, (event) => {
    assertTrustedIpcSender(event, config, offlineHtmlPath);
    return runtimeUpdater.installDownloadedRuntimeUpdate();
  });

  ipcMain.handle(IPC_CHANNELS.GET_WINDOW_STATE, (event): DesktopWindowState => {
    assertTrustedIpcSender(event, config, offlineHtmlPath);
    const win = getMainWindow();
    return {
      isMaximized: Boolean(win && !win.isDestroyed() && win.isMaximized()),
      isFullScreen: Boolean(win && !win.isDestroyed() && win.isFullScreen()),
    };
  });

  ipcMain.handle(IPC_CHANNELS.TOGGLE_FULLSCREEN, (event): DesktopWindowState => {
    assertTrustedIpcSender(event, config, offlineHtmlPath);
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.setFullScreen(!win.isFullScreen());
      return {
        isMaximized: win.isMaximized(),
        isFullScreen: win.isFullScreen(),
      };
    }
    return { isMaximized: false, isFullScreen: false };
  });

  ipcMain.handle(
    IPC_CHANNELS.SET_DIRTY_STATE,
    (event, rawHasUnsavedWork: unknown): DesktopActionResult => {
      assertTrustedIpcSender(event, config, offlineHtmlPath);
      if (typeof rawHasUnsavedWork !== 'boolean') {
        throw new Error('Invalid payload for SET_DIRTY_STATE: boolean expected.');
      }
      onDirtyStateChanged(rawHasUnsavedWork);
      return { ok: true };
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.OPEN_EXTERNAL,
    async (event, rawUrl: unknown): Promise<DesktopActionResult> => {
      assertTrustedIpcSender(event, config, offlineHtmlPath);
      if (typeof rawUrl !== 'string' || !isSafeExternalUrl(rawUrl)) {
        return { ok: false, message: 'URL eksternal tidak diizinkan.' };
      }
      await shell.openExternal(rawUrl);
      return { ok: true };
    },
  );
}
