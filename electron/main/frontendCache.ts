import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { DesktopFrontendManifest, DesktopManifestFileEntry } from '../shared/types';

export interface SnapshotMetadata {
  schemaVersion: 1;
  version: string;
  buildHash: string;
  builtAt: string;
  entry: string;
  remoteOrigin: string;
  verifiedAt: string;
  manifestSha256: string;
  files: DesktopManifestFileEntry[];
}

export interface VerifySnapshotResult {
  valid: boolean;
  reason?: string;
  metadata?: SnapshotMetadata;
  snapshotDir?: string;
}

export type FetchBytesFn = (url: string, timeoutMs: number) => Promise<Buffer>;

const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;
const SAFE_VERSION_RE = /^[a-zA-Z0-9._-]{1,80}$/;

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.pdf': 'application/pdf',
};

export function getMimeTypeForPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] ?? 'application/octet-stream';
}

export function isSafeRelativeAssetPath(relPath: string): boolean {
  if (!relPath || typeof relPath !== 'string') return false;
  if (relPath.startsWith('/') || relPath.startsWith('\\') || relPath.includes('\0')) {
    return false;
  }
  if (/^[a-zA-Z]:/.test(relPath)) return false;
  const normalized = path.posix.normalize(relPath.replace(/\\/g, '/'));
  if (
    normalized === '.' ||
    normalized === '..' ||
    normalized.startsWith('../') ||
    normalized.includes('/../')
  ) {
    return false;
  }
  return true;
}

export function resolveSafeAssetPath(rootDir: string, requestPath: string): string | null {
  const decoded = (() => {
    try {
      return decodeURIComponent(requestPath);
    } catch {
      return requestPath;
    }
  })();
  const stripped = decoded.replace(/^\/+/, '');
  const candidateRel = stripped === '' ? 'index.html' : stripped;
  if (!isSafeRelativeAssetPath(candidateRel)) {
    return null;
  }
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(resolvedRoot, candidateRel);
  if (
    resolvedTarget !== resolvedRoot &&
    !resolvedTarget.startsWith(`${resolvedRoot}${path.sep}`)
  ) {
    return null;
  }
  return resolvedTarget;
}

export function validateDesktopManifest(raw: unknown): DesktopFrontendManifest | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== 1) return null;
  if (typeof obj.version !== 'string' || !SAFE_VERSION_RE.test(obj.version.trim())) {
    return null;
  }
  if (typeof obj.buildHash !== 'string' || !SHA256_HEX_RE.test(obj.buildHash.trim())) {
    return null;
  }
  if (typeof obj.entry !== 'string' || !isSafeRelativeAssetPath(obj.entry.trim())) {
    return null;
  }
  if (!Array.isArray(obj.files) || obj.files.length === 0) {
    return null;
  }

  const seenPaths = new Set<string>();
  const normalizedFiles: DesktopManifestFileEntry[] = [];
  for (const item of obj.files) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const rec = item as Record<string, unknown>;
    if (typeof rec.path !== 'string' || !isSafeRelativeAssetPath(rec.path)) return null;
    if (typeof rec.sha256 !== 'string' || !SHA256_HEX_RE.test(rec.sha256)) return null;
    if (typeof rec.size !== 'number' || !Number.isInteger(rec.size) || rec.size < 0) {
      return null;
    }
    const cleanPath = rec.path.replace(/\\/g, '/');
    if (seenPaths.has(cleanPath)) return null;
    seenPaths.add(cleanPath);
    normalizedFiles.push({
      path: cleanPath,
      sha256: rec.sha256.toLowerCase(),
      size: rec.size,
    });
  }

  const entryPath = obj.entry.trim().replace(/\\/g, '/');
  if (!seenPaths.has(entryPath)) {
    return null;
  }

  return {
    schemaVersion: 1,
    appId: typeof obj.appId === 'string' ? obj.appId : 'net.tahupost.siakad.presisi',
    appName: typeof obj.appName === 'string' ? obj.appName : 'SIAKAD Presisi',
    packageVersion: typeof obj.packageVersion === 'string' ? obj.packageVersion : '1.0.0',
    version: obj.version.trim(),
    buildHash: obj.buildHash.trim().toLowerCase(),
    builtAt: typeof obj.builtAt === 'string' ? obj.builtAt : new Date().toISOString(),
    basePath: typeof obj.basePath === 'string' ? obj.basePath : '/',
    entry: entryPath,
    totalBytes:
      typeof obj.totalBytes === 'number' && Number.isFinite(obj.totalBytes)
        ? obj.totalBytes
        : normalizedFiles.reduce((acc, f) => acc + f.size, 0),
    files: normalizedFiles,
  };
}

export function computeSha256(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export class AtomicFrontendCache {
  readonly cacheRootDir: string;
  readonly activeDir: string;
  readonly previousDir: string;
  readonly stagingDir: string;

  constructor(cacheRootDir: string) {
    this.cacheRootDir = path.resolve(cacheRootDir);
    this.activeDir = path.join(this.cacheRootDir, 'active');
    this.previousDir = path.join(this.cacheRootDir, 'previous');
    this.stagingDir = path.join(this.cacheRootDir, 'staging');
  }

  private ensureBaseDirs(): void {
    fs.mkdirSync(this.cacheRootDir, { recursive: true });
    fs.mkdirSync(this.stagingDir, { recursive: true });
  }

  readSnapshotMetadata(snapshotDir: string): SnapshotMetadata | null {
    const metaPath = path.join(snapshotDir, 'snapshot-meta.json');
    try {
      if (!fs.existsSync(metaPath)) return null;
      const raw = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as unknown;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
      const rec = raw as Record<string, unknown>;
      if (rec.schemaVersion !== 1 || typeof rec.version !== 'string') return null;
      if (!Array.isArray(rec.files) || rec.files.length === 0) return null;
      return raw as SnapshotMetadata;
    } catch {
      return null;
    }
  }

  getActiveMetadata(): SnapshotMetadata | null {
    return this.readSnapshotMetadata(this.activeDir);
  }

  hasPreviousRollback(): boolean {
    return this.readSnapshotMetadata(this.previousDir) !== null;
  }

  verifySnapshotIntegrity(snapshotDir: string): VerifySnapshotResult {
    const metadata = this.readSnapshotMetadata(snapshotDir);
    if (!metadata) {
      return { valid: false, reason: 'Metadata snapshot lokal tidak ditemukan atau rusak.' };
    }

    const filesDir = path.join(snapshotDir, 'files');
    if (!fs.existsSync(filesDir)) {
      return { valid: false, reason: 'Direktori berkas snapshot lokal tidak ditemukan.' };
    }

    for (const fileEntry of metadata.files) {
      const target = resolveSafeAssetPath(filesDir, fileEntry.path);
      if (!target || !fs.existsSync(target)) {
        return {
          valid: false,
          reason: `Berkas aset lokal hilang: ${fileEntry.path}`,
        };
      }
      const stat = fs.statSync(target);
      if (!stat.isFile() || stat.size !== fileEntry.size) {
        return {
          valid: false,
          reason: `Ukuran berkas aset lokal tidak sesuai: ${fileEntry.path}`,
        };
      }
      const actualHash = computeSha256(fs.readFileSync(target));
      if (actualHash !== fileEntry.sha256.toLowerCase()) {
        return {
          valid: false,
          reason: `Checksum SHA-256 tidak cocok untuk ${fileEntry.path}`,
        };
      }
    }

    const entryFile = resolveSafeAssetPath(filesDir, metadata.entry);
    if (!entryFile || !fs.existsSync(entryFile)) {
      return { valid: false, reason: 'Entry HTML snapshot lokal tidak ditemukan.' };
    }

    return {
      valid: true,
      metadata,
      snapshotDir,
    };
  }

  /**
   * Resolves the best verified local snapshot, preferring `active` and
   * automatically rolling back to `previous` if `active` fails integrity verification.
   */
  resolveVerifiedSnapshot(): VerifySnapshotResult {
    const activeCheck = this.verifySnapshotIntegrity(this.activeDir);
    if (activeCheck.valid) {
      return activeCheck;
    }

    const previousCheck = this.verifySnapshotIntegrity(this.previousDir);
    if (previousCheck.valid) {
      return previousCheck;
    }

    return {
      valid: false,
      reason: activeCheck.reason || 'Belum ada snapshot frontend lokal yang terverifikasi.',
    };
  }

  /**
   * Downloads every file listed in `manifest` into a fresh staging directory,
   * verifies exact byte size and SHA-256 hash of every file, and ONLY after
   * 100% validation succeeds atomically promotes staging -> active while
   * preserving the prior active snapshot in `previous`.
   */
  async syncFromManifest(options: {
    manifest: DesktopFrontendManifest;
    remoteBaseUrl: string;
    fetchBytes: FetchBytesFn;
    assetTimeoutMs: number;
    concurrency?: number;
  }): Promise<{ updated: boolean; metadata: SnapshotMetadata }> {
    const { manifest, remoteBaseUrl, fetchBytes, assetTimeoutMs } = options;
    const concurrency = Math.max(1, Math.min(8, options.concurrency ?? 6));
    this.ensureBaseDirs();

    // Check if active already matches and passes integrity verification
    const currentActive = this.verifySnapshotIntegrity(this.activeDir);
    if (
      currentActive.valid &&
      currentActive.metadata &&
      currentActive.metadata.version === manifest.version &&
      currentActive.metadata.buildHash === manifest.buildHash
    ) {
      return { updated: false, metadata: currentActive.metadata };
    }

    const stageId = `${manifest.version.replace(/[^a-zA-Z0-9._-]/g, '_')}_${Date.now()}`;
    const stageRoot = path.join(this.stagingDir, stageId);
    const stageFilesDir = path.join(stageRoot, 'files');
    fs.mkdirSync(stageFilesDir, { recursive: true });

    const remoteBaseNormalized = remoteBaseUrl.replace(/\/+$/, '');
    const remoteOrigin = new URL(remoteBaseNormalized).origin;

    try {
      // Reuse identical SHA-256 files already verified in current active cache to speed up updates
      const existingActiveFilesDir = path.join(this.activeDir, 'files');
      const queue = [...manifest.files];
      let firstError: Error | null = null;

      const worker = async (): Promise<void> => {
        while (queue.length > 0 && !firstError) {
          const entry = queue.shift();
          if (!entry) break;

          const destPath = resolveSafeAssetPath(stageFilesDir, entry.path);
          if (!destPath) {
            firstError = new Error(`Unsafe asset path in manifest: ${entry.path}`);
            return;
          }
          fs.mkdirSync(path.dirname(destPath), { recursive: true });

          // Try local reuse if active cache already has exact matching file hash
          let reused = false;
          const existingCandidate = resolveSafeAssetPath(existingActiveFilesDir, entry.path);
          if (existingCandidate && fs.existsSync(existingCandidate)) {
            try {
              const existingBuf = fs.readFileSync(existingCandidate);
              if (
                existingBuf.byteLength === entry.size &&
                computeSha256(existingBuf) === entry.sha256
              ) {
                fs.writeFileSync(destPath, existingBuf);
                reused = true;
              }
            } catch {
              reused = false;
            }
          }

          if (reused) continue;

          const encodedRelPath = entry.path
            .split('/')
            .map((segment) => encodeURIComponent(segment))
            .join('/');
          const assetUrl = `${remoteBaseNormalized}/${encodedRelPath}`;

          let downloaded: Buffer | null = null;
          let lastErr: unknown = null;
          for (let attempt = 0; attempt < 2; attempt += 1) {
            try {
              const buf = await fetchBytes(assetUrl, assetTimeoutMs);
              if (buf.byteLength !== entry.size) {
                throw new Error(
                  `Size mismatch for ${entry.path}: expected ${entry.size}, got ${buf.byteLength}`,
                );
              }
              const actualHash = computeSha256(buf);
              if (actualHash !== entry.sha256) {
                throw new Error(
                  `SHA-256 mismatch for ${entry.path}: expected ${entry.sha256}, got ${actualHash}`,
                );
              }
              downloaded = buf;
              break;
            } catch (err) {
              lastErr = err;
            }
          }

          if (!downloaded) {
            firstError =
              lastErr instanceof Error
                ? lastErr
                : new Error(`Failed downloading asset ${entry.path}`);
            return;
          }

          fs.writeFileSync(destPath, downloaded);
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => worker()));
      if (firstError) {
        throw firstError;
      }

      const metadata: SnapshotMetadata = {
        schemaVersion: 1,
        version: manifest.version,
        buildHash: manifest.buildHash,
        builtAt: manifest.builtAt,
        entry: manifest.entry,
        remoteOrigin,
        verifiedAt: new Date().toISOString(),
        manifestSha256: computeSha256(Buffer.from(JSON.stringify(manifest), 'utf-8')),
        files: manifest.files,
      };
      fs.writeFileSync(
        path.join(stageRoot, 'snapshot-meta.json'),
        `${JSON.stringify(metadata, null, 2)}\n`,
        'utf-8',
      );

      // Re-verify the complete staged snapshot on disk BEFORE touching active/previous
      const stageCheck = this.verifySnapshotIntegrity(stageRoot);
      if (!stageCheck.valid) {
        throw new Error(`Staged snapshot integrity check failed: ${stageCheck.reason}`);
      }

      // Atomic promotion: keep old active as previous; never delete old active before swap succeeds
      const prevBackupDir = path.join(this.cacheRootDir, `previous-old-${Date.now()}`);
      const hadActive = fs.existsSync(this.activeDir);
      const hadPrevious = fs.existsSync(this.previousDir);

      try {
        if (hadPrevious) {
          fs.renameSync(this.previousDir, prevBackupDir);
        }
        if (hadActive) {
          fs.renameSync(this.activeDir, this.previousDir);
        }
        fs.renameSync(stageRoot, this.activeDir);
      } catch (swapErr) {
        // Attempt rollback if rename failed midway
        if (!fs.existsSync(this.activeDir) && hadActive && fs.existsSync(this.previousDir)) {
          try {
            fs.renameSync(this.previousDir, this.activeDir);
          } catch {
            // ignore secondary error
          }
        }
        if (!fs.existsSync(this.previousDir) && hadPrevious && fs.existsSync(prevBackupDir)) {
          try {
            fs.renameSync(prevBackupDir, this.previousDir);
          } catch {
            // ignore secondary error
          }
        }
        throw swapErr;
      }

      // Cleanup old backup only AFTER new active is safely in place
      if (fs.existsSync(prevBackupDir)) {
        fs.rmSync(prevBackupDir, { recursive: true, force: true });
      }
      this.cleanupStaleStaging();

      return { updated: true, metadata };
    } catch (err) {
      // Never touch existing active/previous on failure; remove failed staging dir
      if (fs.existsSync(stageRoot)) {
        fs.rmSync(stageRoot, { recursive: true, force: true });
      }
      throw err;
    }
  }

  cleanupStaleStaging(): void {
    try {
      if (!fs.existsSync(this.stagingDir)) return;
      for (const entry of fs.readdirSync(this.stagingDir)) {
        fs.rmSync(path.join(this.stagingDir, entry), { recursive: true, force: true });
      }
    } catch {
      // non-fatal
    }
  }

  /**
   * Resolves a local file for an incoming URL pathname from a verified snapshot directory,
   * with SPA navigation fallback to `index.html` when `isNavigation` is true.
   */
  resolveLocalFileForRequest(
    snapshotDir: string,
    pathname: string,
    isNavigation: boolean,
  ): { filePath: string; mimeType: string; isFallbackIndex: boolean } | null {
    const filesDir = path.join(snapshotDir, 'files');
    const exactPath = resolveSafeAssetPath(filesDir, pathname);
    if (exactPath && fs.existsSync(exactPath) && fs.statSync(exactPath).isFile()) {
      return {
        filePath: exactPath,
        mimeType: getMimeTypeForPath(exactPath),
        isFallbackIndex: false,
      };
    }

    if (isNavigation) {
      const indexPath = resolveSafeAssetPath(filesDir, 'index.html');
      if (indexPath && fs.existsSync(indexPath) && fs.statSync(indexPath).isFile()) {
        return {
          filePath: indexPath,
          mimeType: 'text/html; charset=utf-8',
          isFallbackIndex: true,
        };
      }
    }

    return null;
  }
}
