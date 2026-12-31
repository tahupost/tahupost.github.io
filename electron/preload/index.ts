import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import {
  IPC_CHANNELS,
  type DesktopActionResult,
  type DesktopAppInfo,
  type DesktopWindowState,
  type FrontendStatusSnapshot,
  type RuntimeUpdateStatus,
} from '../shared/types';

export interface SiakadDesktopBridge {
  readonly isDesktop: true;
  readonly platform: string;
  getAppInfo: () => Promise<DesktopAppInfo>;
  getFrontendStatus: () => Promise<FrontendStatusSnapshot>;
  checkFrontendUpdate: () => Promise<FrontendStatusSnapshot>;
  applyFrontendUpdate: () => Promise<DesktopActionResult>;
  retryRemoteConnection: () => Promise<DesktopActionResult>;
  getRuntimeUpdateStatus: () => Promise<RuntimeUpdateStatus>;
  checkRuntimeUpdate: () => Promise<RuntimeUpdateStatus>;
  downloadRuntimeUpdate: () => Promise<DesktopActionResult>;
  installRuntimeUpdate: () => Promise<DesktopActionResult>;
  getWindowState: () => Promise<DesktopWindowState>;
  toggleFullscreen: () => Promise<DesktopWindowState>;
  setDirtyState: (hasUnsavedWork: boolean) => Promise<DesktopActionResult>;
  openExternal: (url: string) => Promise<DesktopActionResult>;
  onFrontendStatusChanged: (cb: (status: FrontendStatusSnapshot) => void) => () => void;
  onRuntimeUpdateChanged: (cb: (status: RuntimeUpdateStatus) => void) => () => void;
  onWindowStateChanged: (cb: (state: DesktopWindowState) => void) => () => void;
}

const desktopBridge: SiakadDesktopBridge = {
  isDesktop: true,
  platform: process.platform,

  getAppInfo: () => ipcRenderer.invoke(IPC_CHANNELS.GET_APP_INFO),
  getFrontendStatus: () => ipcRenderer.invoke(IPC_CHANNELS.GET_FRONTEND_STATUS),
  checkFrontendUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.CHECK_FRONTEND_UPDATE),
  applyFrontendUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.APPLY_FRONTEND_UPDATE),
  retryRemoteConnection: () => ipcRenderer.invoke(IPC_CHANNELS.RETRY_REMOTE_CONNECTION),
  getRuntimeUpdateStatus: () => ipcRenderer.invoke(IPC_CHANNELS.GET_RUNTIME_UPDATE_STATUS),
  checkRuntimeUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.CHECK_RUNTIME_UPDATE),
  downloadRuntimeUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.DOWNLOAD_RUNTIME_UPDATE),
  installRuntimeUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.INSTALL_RUNTIME_UPDATE),
  getWindowState: () => ipcRenderer.invoke(IPC_CHANNELS.GET_WINDOW_STATE),
  toggleFullscreen: () => ipcRenderer.invoke(IPC_CHANNELS.TOGGLE_FULLSCREEN),
  setDirtyState: (hasUnsavedWork: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_DIRTY_STATE, Boolean(hasUnsavedWork)),
  openExternal: (url: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.OPEN_EXTERNAL, String(url || '')),

  onFrontendStatusChanged: (cb) => {
    const listener = (_event: IpcRendererEvent, payload: FrontendStatusSnapshot) => {
      cb(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.EVENT_FRONTEND_STATUS, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.EVENT_FRONTEND_STATUS, listener);
    };
  },

  onRuntimeUpdateChanged: (cb) => {
    const listener = (_event: IpcRendererEvent, payload: RuntimeUpdateStatus) => {
      cb(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.EVENT_RUNTIME_UPDATE, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.EVENT_RUNTIME_UPDATE, listener);
    };
  },

  onWindowStateChanged: (cb) => {
    const listener = (_event: IpcRendererEvent, payload: DesktopWindowState) => {
      cb(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.EVENT_WINDOW_STATE, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.EVENT_WINDOW_STATE, listener);
    };
  },
};

contextBridge.exposeInMainWorld('siakadDesktop', Object.freeze(desktopBridge));
