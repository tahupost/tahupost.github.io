import fs from 'fs';
import path from 'path';
import { BrowserWindow, net, session } from 'electron';
import type {
  DesktopActionResult,
  DesktopConfig,
  DesktopFrontendManifest,
  FrontendLoadMode,
  FrontendStatusSnapshot,
} from '../shared/types';
import {
  AtomicFrontendCache,
  type SnapshotMetadata,
  validateDesktopManifest,
} from './frontendCache';
import { buildDesktopCspHeader } from './security';

interface RemoteProbeResult {
  reachable: boolean;
  remoteUrl: string;
  manifest: DesktopFrontendManifest | null;
  error?: string;
}

export class FrontendManager {
  private readonly config: DesktopConfig;
  private readonly cache: AtomicFrontendCache;
  private readonly offlineHtmlPath: string;
  private readonly onStatusChanged: (snapshot: FrontendStatusSnapshot) => void;

  private mainWindow: BrowserWindow | null = null;
  private mode: FrontendLoadMode = 'remote';
  private activeRemoteUrl: string;
  private activeFallbackSnapshotDir: string | null = null;
  private fallbackProtocolScheme: string | null = null;

  private loadedVersion: string | null = null;
  private latestRemoteVersion: string | null = null;
  private latestBuiltAt: string | null = null;
  private updateAvailable = false;
  private updateCachedLocally = false;
  private lastCheckedAt: string | null = null;
  private lastError: string | null = null;

  private checkInFlight: Promise<FrontendStatusSnapshot> | null = null;
  private syncInFlight: Promise<void> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private isApplyingNavigation = false;

  constructor(options: {
    config: DesktopConfig;
    userDataDir: string;
    offlineHtmlPath: string;
    onStatusChanged: (snapshot: FrontendStatusSnapshot) => void;
  }) {
    this.config = options.config;
    this.cache = new AtomicFrontendCache(path.join(options.userDataDir, 'frontend-cache'));
    this.offlineHtmlPath = options.offlineHtmlPath;
    this.onStatusChanged = options.onStatusChanged;
    this.activeRemoteUrl = options.config.remoteUrl;
  }

  attachWindow(win: BrowserWindow): void {
    this.mainWindow = win;

    // Catch hard load failures (e.g. network drop mid-navigation, DNS failure, TLS/5xx)
    win.webContents.on(
      'did-fail-load',
      (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
        if (!isMainFrame) return;
        // -3 = ERR_ABORTED (normal when superseded by another navigation)
        if (errorCode === -3) return;
        if (this.isApplyingNavigation) return;
        if (validatedURL.startsWith('file://')) return;

        this.lastError = `Gagal memuat server frontend (${errorCode}: ${errorDescription})`;
        void this.activateLocalFallbackOrOffline(this.lastError);
      },
    );

    win.webContents.on('did-finish-load', () => {
      this.emitStatus();
    });
  }

  startPeriodicChecks(): void {
    this.stopPeriodicChecks();
    this.pollTimer = setInterval(() => {
      void this.checkForFrontendUpdate();
    }, this.config.frontendUpdateCheckIntervalMs);
  }

  stopPeriodicChecks(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  dispose(): void {
    this.stopPeriodicChecks();
    this.unregisterFallbackProtocol();
  }

  getStatusSnapshot(): FrontendStatusSnapshot {
    const activeMeta = this.cache.getActiveMetadata();
    let activeOrigin = this.activeRemoteUrl;
    try {
      activeOrigin = new URL(this.activeRemoteUrl).origin;
    } catch {
      // keep raw string
    }

    return {
      mode: this.mode,
      remoteUrl: this.activeRemoteUrl,
      activeOrigin,
      loadedVersion: this.loadedVersion,
      cachedVersion: activeMeta?.version ?? null,
      latestRemoteVersion: this.latestRemoteVersion,
      latestBuiltAt: this.latestBuiltAt,
      updateAvailable: this.updateAvailable,
      updateCachedLocally: this.updateCachedLocally,
      lastCheckedAt: this.lastCheckedAt,
      lastError: this.lastError,
      hasLocalCache: Boolean(activeMeta) || this.cache.hasPreviousRollback(),
      hasPreviousRollback: this.cache.hasPreviousRollback(),
    };
  }

  private emitStatus(): void {
    this.onStatusChanged(this.getStatusSnapshot());
  }

  private async fetchWithTimeout(
    url: string,
    timeoutMs: number,
    method: 'GET' | 'HEAD' = 'GET',
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await net.fetch(url, {
        method,
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
        signal: controller.signal,
        bypassCustomProtocolHandlers: true,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchAssetBytes(url: string, timeoutMs: number): Promise<Buffer> {
    const res = await this.fetchWithTimeout(url, timeoutMs, 'GET');
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} saat mengunduh ${url}`);
    }
    const arrayBuffer = await res.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  private async probeSingleRemote(baseUrl: string): Promise<RemoteProbeResult> {
    const normalizedBase = baseUrl.replace(/\/+$/, '');
    const manifestUrl = `${normalizedBase}${this.config.manifestPath}?t=${Date.now()}`;

    try {
      const res = await this.fetchWithTimeout(
        manifestUrl,
        this.config.remoteProbeTimeoutMs,
        'GET',
      );
      if (res.ok) {
        const rawJson = (await res.json()) as unknown;
        const manifest = validateDesktopManifest(rawJson);
        if (manifest) {
          return { reachable: true, remoteUrl: normalizedBase, manifest };
        }
      }

      // If desktop-manifest.json returns 404 (e.g. older deployment prior to manifest plugin),
      // probe root HTML directly so the remote frontend still loads cleanly.
      if (res.status === 404) {
        const rootRes = await this.fetchWithTimeout(
          `${normalizedBase}/?t=${Date.now()}`,
          this.config.remoteProbeTimeoutMs,
          'HEAD',
        );
        if (rootRes.ok) {
          return { reachable: true, remoteUrl: normalizedBase, manifest: null };
        }
        return {
          reachable: false,
          remoteUrl: normalizedBase,
          manifest: null,
          error: `Server frontend merespons HTTP ${rootRes.status}`,
        };
      }

      return {
        reachable: false,
        remoteUrl: normalizedBase,
        manifest: null,
        error: `Server frontend merespons HTTP ${res.status}`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        reachable: false,
        remoteUrl: normalizedBase,
        manifest: null,
        error: msg,
      };
    }
  }

  private async probeConfiguredRemotes(): Promise<RemoteProbeResult> {
    const candidates = [this.config.remoteUrl, ...this.config.fallbackRemoteUrls];
    let lastResult: RemoteProbeResult = {
      reachable: false,
      remoteUrl: this.config.remoteUrl,
      manifest: null,
      error: 'Server frontend tidak dapat dijangkau.',
    };

    for (const candidate of candidates) {
      const result = await this.probeSingleRemote(candidate);
      if (result.reachable) {
        return result;
      }
      lastResult = result;
    }

    return lastResult;
  }

  private registerFallbackProtocol(remoteBaseUrl: string, snapshotDir: string): void {
    const parsed = new URL(remoteBaseUrl);
    const scheme = parsed.protocol.replace(':', '');
    const targetOrigin = parsed.origin.toLowerCase();
    const cspHeader = buildDesktopCspHeader(this.config);

    // Unregister any prior handler first
    this.unregisterFallbackProtocol();

    this.activeFallbackSnapshotDir = snapshotDir;
    this.fallbackProtocolScheme = scheme;

    session.defaultSession.protocol.handle(scheme, async (request) => {
      try {
        const reqUrl = new URL(request.url);
        if (
          reqUrl.origin.toLowerCase() === targetOrigin &&
          this.activeFallbackSnapshotDir
        ) {
          const acceptHeader = request.headers.get('accept') || '';
          const isNavigation =
            request.mode === 'navigate' ||
            request.destination === 'document' ||
            acceptHeader.includes('text/html');

          const resolved = this.cache.resolveLocalFileForRequest(
            this.activeFallbackSnapshotDir,
            reqUrl.pathname,
            isNavigation,
          );
          if (resolved) {
            const bytes = fs.readFileSync(resolved.filePath);
            const headers: Record<string, string> = {
              'Content-Type': resolved.mimeType,
              'Cache-Control': 'no-store, no-cache, must-revalidate',
              'X-Content-Type-Options': 'nosniff',
              'X-Siakad-Source': 'local-fallback-cache',
            };
            if (resolved.mimeType.startsWith('text/html')) {
              headers['Content-Security-Policy'] = cspHeader;
            }
            return new Response(bytes, { status: 200, headers });
          }

          return new Response('Aset tidak ditemukan di cache lokal.', {
            status: 404,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        }

        // All non-frontend origins (e.g. Firebase/Firestore/Render if connectivity returns)
        // bypass this handler cleanly via Chromium's native network stack.
        return await net.fetch(request, { bypassCustomProtocolHandlers: true });
      } catch (err) {
        return new Response(
          err instanceof Error ? err.message : 'Network error during offline fallback',
          {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          },
        );
      }
    });
  }

  private unregisterFallbackProtocol(): void {
    if (this.fallbackProtocolScheme) {
      try {
        if (session.defaultSession.protocol.isProtocolHandled(this.fallbackProtocolScheme)) {
          session.defaultSession.protocol.unhandle(this.fallbackProtocolScheme);
        }
      } catch {
        // ignore if already unhandled
      }
      this.fallbackProtocolScheme = null;
    }
    this.activeFallbackSnapshotDir = null;
  }

  private scheduleBackgroundCacheSync(
    manifest: DesktopFrontendManifest,
    remoteBaseUrl: string,
    notifyIfDifferentFromLoaded: boolean,
  ): void {
    if (this.syncInFlight) return;
    this.syncInFlight = (async () => {
      try {
        const result = await this.cache.syncFromManifest({
          manifest,
          remoteBaseUrl,
          fetchBytes: (url, timeout) => this.fetchAssetBytes(url, timeout),
          assetTimeoutMs: this.config.assetDownloadTimeoutMs,
        });
        this.updateCachedLocally = true;
        if (
          notifyIfDifferentFromLoaded &&
          this.loadedVersion &&
          this.loadedVersion !== result.metadata.version
        ) {
          this.updateAvailable = true;
        }
        this.emitStatus();
      } catch (err) {
        console.warn('[frontend-cache] Sinkronisasi cache lokal gagal (cache lama dipertahankan):', err);
      } finally {
        this.syncInFlight = null;
      }
    })();
  }

  private async clearHttpCacheSafely(): Promise<void> {
    // Clears ONLY Chromium HTTP disk cache — preserves localStorage, IndexedDB (Firestore), and cookies (Firebase Auth)
    try {
      await session.defaultSession.clearCache();
    } catch {
      // non-fatal
    }
  }

  async loadInitialFrontend(): Promise<void> {
    const win = this.mainWindow;
    if (!win || win.isDestroyed()) return;

    const probe = await this.probeConfiguredRemotes();
    this.lastCheckedAt = new Date().toISOString();

    if (probe.reachable) {
      await this.loadRemoteIntoWindow(probe.remoteUrl, probe.manifest);
      return;
    }

    this.lastError = probe.error || 'Server frontend tidak dapat dijangkau.';
    await this.activateLocalFallbackOrOffline(this.lastError);
  }

  private async loadRemoteIntoWindow(
    remoteUrl: string,
    manifest: DesktopFrontendManifest | null,
  ): Promise<void> {
    const win = this.mainWindow;
    if (!win || win.isDestroyed()) return;

    this.isApplyingNavigation = true;
    try {
      // Always disable fallback protocol when loading live remote so Chromium native stack handles HTTPS
      this.unregisterFallbackProtocol();
      // Clear stale HTTP disk cache before loading so newly deployed frontend is always fresh
      await this.clearHttpCacheSafely();

      this.mode = 'remote';
      this.activeRemoteUrl = remoteUrl;
      this.lastError = null;
      this.updateAvailable = false;

      if (manifest) {
        this.loadedVersion = manifest.version;
        this.latestRemoteVersion = manifest.version;
        this.latestBuiltAt = manifest.builtAt;
        const activeMeta = this.cache.getActiveMetadata();
        this.updateCachedLocally = Boolean(
          activeMeta && activeMeta.version === manifest.version,
        );
      } else {
        this.loadedVersion = null;
      }

      this.emitStatus();
      await win.loadURL(`${remoteUrl.replace(/\/+$/, '')}/`);

      if (manifest) {
        this.scheduleBackgroundCacheSync(manifest, remoteUrl, false);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.lastError = `Gagal membuka URL remote ${remoteUrl}: ${msg}`;
      this.isApplyingNavigation = false;
      await this.activateLocalFallbackOrOffline(this.lastError);
      return;
    } finally {
      this.isApplyingNavigation = false;
    }
  }

  async activateLocalFallbackOrOffline(reason: string): Promise<void> {
    const win = this.mainWindow;
    if (!win || win.isDestroyed()) return;

    this.isApplyingNavigation = true;
    try {
      const verified = this.cache.resolveVerifiedSnapshot();
      if (verified.valid && verified.snapshotDir && verified.metadata) {
        const snapshotMeta: SnapshotMetadata = verified.metadata;
        const fallbackBase = snapshotMeta.remoteOrigin || this.config.remoteUrl;
        this.registerFallbackProtocol(fallbackBase, verified.snapshotDir);

        this.mode = 'local-fallback';
        this.activeRemoteUrl = fallbackBase;
        this.loadedVersion = snapshotMeta.version;
        this.lastError = reason;
        this.emitStatus();

        await win.loadURL(`${fallbackBase.replace(/\/+$/, '')}/`);
        return;
      }

      // Neither remote server nor verified local snapshot is available -> load built-in Offline UI
      this.unregisterFallbackProtocol();
      this.mode = 'offline';
      this.loadedVersion = null;
      this.lastError = reason;
      this.emitStatus();

      await win.loadFile(this.offlineHtmlPath);
    } finally {
      this.isApplyingNavigation = false;
    }
  }

  async checkForFrontendUpdate(): Promise<FrontendStatusSnapshot> {
    if (this.checkInFlight) {
      return this.checkInFlight;
    }

    this.checkInFlight = (async () => {
      try {
        const probe = await this.probeConfiguredRemotes();
        this.lastCheckedAt = new Date().toISOString();

        if (!probe.reachable) {
          this.lastError = probe.error || 'Server frontend belum dapat dijangkau.';
          this.emitStatus();
          return this.getStatusSnapshot();
        }

        this.activeRemoteUrl = probe.remoteUrl;
        this.lastError = null;

        if (probe.manifest) {
          this.latestRemoteVersion = probe.manifest.version;
          this.latestBuiltAt = probe.manifest.builtAt;

          const isDifferentFromLoaded =
            this.mode === 'local-fallback' ||
            this.mode === 'offline' ||
            (this.loadedVersion !== null && this.loadedVersion !== probe.manifest.version);

          if (isDifferentFromLoaded) {
            this.updateAvailable = true;
          }

          // Sync the new version into verified atomic local cache in background
          // WITHOUT force-reloading the active window!
          this.scheduleBackgroundCacheSync(probe.manifest, probe.remoteUrl, true);
        } else if (this.mode === 'local-fallback' || this.mode === 'offline') {
          this.updateAvailable = true;
        }

        this.emitStatus();
        return this.getStatusSnapshot();
      } finally {
        this.checkInFlight = null;
      }
    })();

    return this.checkInFlight;
  }

  async applyFrontendUpdateOrReconnect(): Promise<DesktopActionResult> {
    const probe = await this.probeConfiguredRemotes();
    this.lastCheckedAt = new Date().toISOString();

    if (probe.reachable) {
      await this.loadRemoteIntoWindow(probe.remoteUrl, probe.manifest);
      return {
        ok: true,
        message: probe.manifest
          ? `Frontend berhasil diperbarui ke versi ${probe.manifest.version}.`
          : 'Berhasil terhubung ke server frontend terbaru.',
      };
    }

    // If remote went down again, stay safe on verified local cache (including newly cached update)
    const verified = this.cache.resolveVerifiedSnapshot();
    if (verified.valid && verified.metadata && verified.snapshotDir) {
      if (this.loadedVersion !== verified.metadata.version || this.mode === 'offline') {
        await this.activateLocalFallbackOrOffline(
          probe.error || 'Server tidak terjangkau; memuat versi lokal terverifikasi.',
        );
        return {
          ok: true,
          message: `Server belum terjangkau. Memuat versi lokal terverifikasi (${verified.metadata.version}).`,
        };
      }
    }

    this.lastError = probe.error || 'Server frontend masih belum dapat dijangkau.';
    this.emitStatus();
    return {
      ok: false,
      message: this.lastError,
    };
  }
}
