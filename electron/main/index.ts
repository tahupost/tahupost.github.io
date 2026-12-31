import fs from 'fs';
import path from 'path';
import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  nativeTheme,
  session,
  shell,
} from 'electron';
import {
  IPC_CHANNELS,
  type DesktopWindowState,
  type FrontendStatusSnapshot,
  type RuntimeUpdateStatus,
} from '../shared/types';
import { loadDesktopConfig } from './config';
import { FrontendManager } from './frontendManager';
import { registerDesktopIpcHandlers } from './ipc';
import { DesktopRuntimeUpdater } from './runtimeUpdater';
import {
  configureSessionSecurity,
  hardenWebContentsNavigation,
} from './security';
import {
  loadSavedWindowBounds,
  saveWindowBounds,
  WINDOW_MIN_HEIGHT,
  WINDOW_MIN_WIDTH,
} from './windowState';

const DIST_ROOT = path.resolve(__dirname, '..');
const BUNDLED_CONFIG_PATH = path.join(DIST_ROOT, 'config.json');
const OFFLINE_HTML_PATH = path.join(DIST_ROOT, 'offline', 'offline.html');
const PRELOAD_SCRIPT_PATH = path.join(DIST_ROOT, 'preload', 'index.cjs');

function resolveWindowIconPath(): string | undefined {
  const candidates = [
    path.resolve(DIST_ROOT, '..', 'build-resources', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    path.join(process.resourcesPath, process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

// Enforce single desktop instance on Windows
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let frontendManager: FrontendManager | null = null;
let runtimeUpdater: DesktopRuntimeUpdater | null = null;
let hasUnsavedWork = false;
let isQuittingConfirmed = false;

function broadcastToWindow(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function broadcastWindowState(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  const state: DesktopWindowState = {
    isMaximized: win.isMaximized(),
    isFullScreen: win.isFullScreen(),
  };
  broadcastToWindow(IPC_CHANNELS.EVENT_WINDOW_STATE, state);
}

async function createMainWindow(): Promise<void> {
  const userDataDir = app.getPath('userData');
  const config = loadDesktopConfig({
    bundledConfigPath: BUNDLED_CONFIG_PATH,
    userDataDir,
    isPackaged: app.isPackaged,
  });

  if (process.platform === 'win32') {
    app.setAppUserModelId(config.appId);
  }

  // Remove default Chromium/Electron application menu bar for a clean standalone desktop app
  Menu.setApplicationMenu(null);

  // Apply session-level security (User-Agent sanitization, permission lockdown, CSP enforcement)
  configureSessionSecurity(session.defaultSession, config);

  const savedBounds = loadSavedWindowBounds(userDataDir);
  const iconPath = resolveWindowIconPath();

  const win = new BrowserWindow({
    title: config.appName,
    width: savedBounds.width,
    height: savedBounds.height,
    x: savedBounds.x,
    y: savedBounds.y,
    minWidth: WINDOW_MIN_WIDTH,
    minHeight: WINDOW_MIN_HEIGHT,
    frame: true,
    autoHideMenuBar: true,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#020617' : '#f8fafc',
    icon: iconPath,
    webPreferences: {
      preload: PRELOAD_SCRIPT_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: true,
      devTools: !app.isPackaged || process.env.SIAKAD_DEVTOOLS === '1',
    },
  });

  mainWindow = win;
  win.setMenuBarVisibility(false);

  // Harden navigation, popups (allowing Firebase/Google Auth only), and webview blocking
  hardenWebContentsNavigation(win.webContents, config, OFFLINE_HTML_PATH, (url) => {
    void shell.openExternal(url);
  });

  // Keyboard shortcuts: F11 toggles fullscreen cleanly; block accidental browser navigation shortcuts
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;

    if (input.key === 'F11') {
      event.preventDefault();
      win.setFullScreen(!win.isFullScreen());
      return;
    }

    // Block Alt+Left / Alt+Right browser back/forward navigation inside desktop app
    if (input.alt && (input.key === 'ArrowLeft' || input.key === 'ArrowRight')) {
      event.preventDefault();
      return;
    }

    // Allow DevTools only in development or when explicitly opted in via env var
    if (
      (!app.isPackaged || process.env.SIAKAD_DEVTOOLS === '1') &&
      (input.key === 'F12' ||
        ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i'))
    ) {
      event.preventDefault();
      win.webContents.toggleDevTools();
    }
  });

  // Persist window bounds safely on resize/move/maximize
  let boundsSaveTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleBoundsSave = (): void => {
    if (win.isDestroyed()) return;
    if (boundsSaveTimer) clearTimeout(boundsSaveTimer);
    boundsSaveTimer = setTimeout(() => {
      if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
      const isMaximized = win.isMaximized();
      const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
      saveWindowBounds(userDataDir, {
        width: bounds.width,
        height: bounds.height,
        x: bounds.x,
        y: bounds.y,
        isMaximized,
      });
    }, 300);
  };

  win.on('resize', scheduleBoundsSave);
  win.on('move', scheduleBoundsSave);
  win.on('maximize', () => {
    scheduleBoundsSave();
    broadcastWindowState(win);
  });
  win.on('unmaximize', () => {
    scheduleBoundsSave();
    broadcastWindowState(win);
  });
  win.on('enter-full-screen', () => broadcastWindowState(win));
  win.on('leave-full-screen', () => broadcastWindowState(win));

  // Protect unsaved work / pending Firestore writes on close
  win.on('close', (event) => {
    if (!hasUnsavedWork || isQuittingConfirmed) {
      if (boundsSaveTimer) clearTimeout(boundsSaveTimer);
      if (!win.isDestroyed() && !win.isMinimized() && !win.isFullScreen()) {
        const isMaximized = win.isMaximized();
        const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
        saveWindowBounds(userDataDir, {
          width: bounds.width,
          height: bounds.height,
          x: bounds.x,
          y: bounds.y,
          isMaximized,
        });
      }
      return;
    }

    event.preventDefault();
    void dialog
      .showMessageBox(win, {
        type: 'warning',
        title: config.appName,
        message: 'Masih ada perubahan data yang sedang disinkronkan.',
        detail:
          'Menutup aplikasi sekarang dapat menunda pengiriman data ke server. Apakah Anda yakin ingin keluar?',
        buttons: ['Batal', 'Tetap Keluar'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      })
      .then(({ response }) => {
        if (response === 1) {
          isQuittingConfirmed = true;
          win.close();
        }
      });
  });

  win.once('ready-to-show', () => {
    if (savedBounds.isMaximized) {
      win.maximize();
    }
    win.show();
    win.focus();
  });

  win.on('closed', () => {
    mainWindow = null;
  });

  // Initialize Frontend Manager (remote HTTPS + atomic SHA-256 local fallback + offline UI)
  frontendManager = new FrontendManager({
    config,
    userDataDir,
    offlineHtmlPath: OFFLINE_HTML_PATH,
    onStatusChanged: (snapshot: FrontendStatusSnapshot) => {
      broadcastToWindow(IPC_CHANNELS.EVENT_FRONTEND_STATUS, snapshot);
    },
  });
  frontendManager.attachWindow(win);

  // Initialize Runtime Auto-Updater (strictly separate from frontend deployments)
  runtimeUpdater = new DesktopRuntimeUpdater({
    config,
    onStatusChanged: (status: RuntimeUpdateStatus) => {
      broadcastToWindow(IPC_CHANNELS.EVENT_RUNTIME_UPDATE, status);
    },
  });

  // Register strict, origin-validated IPC handlers
  registerDesktopIpcHandlers({
    config,
    offlineHtmlPath: OFFLINE_HTML_PATH,
    getMainWindow: () => mainWindow,
    frontendManager,
    runtimeUpdater,
    onDirtyStateChanged: (dirty) => {
      hasUnsavedWork = dirty;
    },
  });

  // Check for frontend updates whenever the window regains focus (throttled inside manager)
  let lastFocusCheckMs = 0;
  win.on('focus', () => {
    const now = Date.now();
    if (now - lastFocusCheckMs > 60_000) {
      lastFocusCheckMs = now;
      void frontendManager?.checkForFrontendUpdate();
    }
  });

  await frontendManager.loadInitialFrontend();
  frontendManager.startPeriodicChecks();
  runtimeUpdater.init();
}

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.focus();
});

app.whenReady().then(() => {
  void createMainWindow();
});

app.on('window-all-closed', () => {
  frontendManager?.dispose();
  runtimeUpdater?.dispose();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  frontendManager?.dispose();
  runtimeUpdater?.dispose();
});
