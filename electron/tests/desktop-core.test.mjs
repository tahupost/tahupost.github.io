import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const electronRoot = path.resolve(__dirname, '..');

const { loadDesktopConfig, normalizeSafeRemoteUrl } = require(
  path.join(electronRoot, 'dist', 'lib', 'config.js'),
);
const {
  AtomicFrontendCache,
  computeSha256,
  resolveSafeAssetPath,
  validateDesktopManifest,
} = require(path.join(electronRoot, 'dist', 'lib', 'frontendCache.js'));
const {
  buildCompatibleUserAgent,
  buildDesktopCspHeader,
  isSafeExternalUrl,
  isTrustedAuthPopupUrl,
  isTrustedNavigationUrl,
} = require(path.join(electronRoot, 'dist', 'lib', 'security.js'));

function makeManifestForFiles(version, filesMap) {
  const entries = Object.entries(filesMap)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([relPath, content]) => {
      const buf = Buffer.from(content, 'utf-8');
      return {
        path: relPath,
        sha256: crypto.createHash('sha256').update(buf).digest('hex'),
        size: buf.byteLength,
      };
    });

  const buildHash = crypto
    .createHash('sha256')
    .update(entries.map((e) => `${e.path}:${e.sha256}:${e.size}`).join('\n'))
    .digest('hex');

  return {
    schemaVersion: 1,
    appId: 'net.tahupost.siakad.presisi',
    appName: 'SIAKAD Presisi',
    packageVersion: '1.0.0',
    version,
    buildHash,
    builtAt: new Date().toISOString(),
    basePath: '/',
    entry: 'index.html',
    totalBytes: entries.reduce((sum, e) => sum + e.size, 0),
    files: entries,
  };
}

test('Centralized config loads https://guru.tahupost.net and rejects unsafe URLs in production', () => {
  const cfg = loadDesktopConfig({
    bundledConfigPath: path.join(electronRoot, 'config.json'),
    isPackaged: true,
    env: {},
  });
  assert.equal(cfg.remoteUrl, 'https://guru.tahupost.net');
  assert.ok(cfg.allowedNavigationOrigins.includes('https://guru.tahupost.net'));

  assert.equal(normalizeSafeRemoteUrl('http://guru.tahupost.net', false), null);
  assert.equal(normalizeSafeRemoteUrl('file:///etc/passwd', false), null);
  assert.equal(normalizeSafeRemoteUrl('javascript:alert(1)', false), null);
  assert.equal(normalizeSafeRemoteUrl('http://127.0.0.1:4173', false), null);
  assert.equal(
    normalizeSafeRemoteUrl('http://127.0.0.1:4173/', true),
    'http://127.0.0.1:4173',
  );
  assert.equal(
    normalizeSafeRemoteUrl('https://siakad.pages.dev/', false),
    'https://siakad.pages.dev',
  );
});

test('Security policy enforces trusted navigation, Firebase OAuth popups, UA hygiene, and CSP', () => {
  const cfg = loadDesktopConfig({
    bundledConfigPath: path.join(electronRoot, 'config.json'),
    isPackaged: true,
    env: {},
  });

  assert.equal(isTrustedNavigationUrl('https://guru.tahupost.net/', cfg), true);
  assert.equal(isTrustedNavigationUrl('https://tahupost.github.io/app', cfg), true);
  assert.equal(isTrustedNavigationUrl('https://evil.example.com/', cfg), false);
  assert.equal(isTrustedNavigationUrl('file:///C:/Windows/win.ini', cfg), false);

  assert.equal(
    isTrustedAuthPopupUrl('https://accounts.google.com/o/oauth2/auth', cfg),
    true,
  );
  assert.equal(
    isTrustedAuthPopupUrl('https://siakad-presisi.firebaseapp.com/__/auth/handler', cfg),
    true,
  );
  assert.equal(isTrustedAuthPopupUrl('https://phishing.example.com/login', cfg), false);

  assert.equal(isSafeExternalUrl('https://example.com'), true);
  assert.equal(isSafeExternalUrl('mailto:admin@tahupost.net'), true);
  assert.equal(isSafeExternalUrl('javascript:alert(1)'), false);
  assert.equal(isSafeExternalUrl('file:///etc/passwd'), false);

  const sanitizedUa = buildCompatibleUserAgent(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) siakad-presisi-desktop/1.0.0 Chrome/134.0.0.0 Electron/35.2.0 Safari/537.36',
  );
  assert.ok(!sanitizedUa.includes('Electron/'));
  assert.ok(!sanitizedUa.includes('siakad-presisi-desktop/'));
  assert.ok(sanitizedUa.includes('Chrome/134.0.0.0'));

  const csp = buildDesktopCspHeader(cfg);
  assert.ok(csp.includes("object-src 'none'"));
  assert.ok(csp.includes("frame-ancestors 'none'"));
  assert.ok(csp.includes("base-uri 'self'"));
  assert.ok(csp.includes('https://accounts.google.com'));
  assert.ok(csp.includes('https://*.googleapis.com'));
});

test('AtomicFrontendCache verifies SHA-256, updates atomically, preserves previous, and rolls back on corruption', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'siakad-cache-test-'));
  try {
    const cache = new AtomicFrontendCache(path.join(tempRoot, 'frontend-cache'));

    // 1. Sync v1
    const v1Files = {
      'index.html': '<!doctype html><html><body>v1</body></html>',
      'assets/app.js': 'console.log("v1");',
    };
    const v1Manifest = makeManifestForFiles('1.0.0-v1', v1Files);
    assert.ok(validateDesktopManifest(v1Manifest));

    const fetchFromMap = (filesMap) => async (url) => {
      const rel = new URL(url).pathname.replace(/^\/+/, '');
      if (!(rel in filesMap)) throw new Error(`404 ${rel}`);
      return Buffer.from(filesMap[rel], 'utf-8');
    };

    const res1 = await cache.syncFromManifest({
      manifest: v1Manifest,
      remoteBaseUrl: 'https://guru.tahupost.net',
      fetchBytes: fetchFromMap(v1Files),
      assetTimeoutMs: 5000,
    });
    assert.equal(res1.updated, true);
    assert.equal(cache.getActiveMetadata()?.version, '1.0.0-v1');
    assert.equal(cache.resolveVerifiedSnapshot().valid, true);

    // 2. Sync v2 -> promotes v2 to active and moves v1 to previous
    const v2Files = {
      'index.html': '<!doctype html><html><body>v2</body></html>',
      'assets/app.js': 'console.log("v2");',
    };
    const v2Manifest = makeManifestForFiles('1.0.0-v2', v2Files);
    const res2 = await cache.syncFromManifest({
      manifest: v2Manifest,
      remoteBaseUrl: 'https://guru.tahupost.net',
      fetchBytes: fetchFromMap(v2Files),
      assetTimeoutMs: 5000,
    });
    assert.equal(res2.updated, true);
    assert.equal(cache.getActiveMetadata()?.version, '1.0.0-v2');
    assert.equal(cache.hasPreviousRollback(), true);

    // 3. Corrupted v3 (bad hash from server) MUST NOT overwrite or delete active v2
    const v3Files = {
      'index.html': '<!doctype html><html><body>v3</body></html>',
      'assets/app.js': 'console.log("v3");',
    };
    const v3Manifest = makeManifestForFiles('1.0.0-v3', v3Files);
    const tamperedV3Files = {
      ...v3Files,
      'assets/app.js': 'console.log("TAMPERED");',
    };
    await assert.rejects(
      () =>
        cache.syncFromManifest({
          manifest: v3Manifest,
          remoteBaseUrl: 'https://guru.tahupost.net',
          fetchBytes: fetchFromMap(tamperedV3Files),
          assetTimeoutMs: 5000,
        }),
      /SHA-256 mismatch|Size mismatch/,
    );
    assert.equal(cache.getActiveMetadata()?.version, '1.0.0-v2');
    assert.equal(cache.resolveVerifiedSnapshot().metadata?.version, '1.0.0-v2');

    // 4. Corrupt active v2 on disk -> resolveVerifiedSnapshot rolls back cleanly to previous v1
    fs.writeFileSync(
      path.join(cache.activeDir, 'files', 'assets', 'app.js'),
      'corrupted-bytes-on-disk',
      'utf-8',
    );
    const rollbackCheck = cache.resolveVerifiedSnapshot();
    assert.equal(rollbackCheck.valid, true);
    assert.equal(rollbackCheck.metadata?.version, '1.0.0-v1');

    // 5. Path traversal protection & SPA fallback
    assert.equal(resolveSafeAssetPath(cache.previousDir, '../../etc/passwd'), null);
    assert.equal(resolveSafeAssetPath(cache.previousDir, '%2e%2e/secret.txt'), null);
    const navResolved = cache.resolveLocalFileForRequest(
      rollbackCheck.snapshotDir,
      '/kelas/10-ipa',
      true,
    );
    assert.ok(navResolved);
    assert.equal(navResolved.isFallbackIndex, true);
    assert.equal(
      cache.resolveLocalFileForRequest(rollbackCheck.snapshotDir, '/assets/missing.js', false),
      null,
    );
    assert.equal(
      computeSha256(fs.readFileSync(navResolved.filePath)),
      v1Manifest.files.find((f) => f.path === 'index.html').sha256,
    );
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
