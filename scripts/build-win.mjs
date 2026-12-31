#!/usr/bin/env node
/**
 * Windows Desktop Build Script (`npm run build:win`)
 *
 * Responsibilities:
 * 1. Synchronizes version from root `package.json` to `electron/package.json` so
 *    artifact filenames, `latest.yml`, and GitHub Release tags always match.
 * 2. Verifies `release/` is gitignored so large `.exe` binaries are never committed.
 * 3. Runs Electron TypeScript check, compiles Main/Preload bundles, and builds
 *    Windows x64 NSIS Installer (.exe) + Portable Executable (.exe) into `release/`.
 * 4. Verifies produced `.exe` outputs and generates SHA-256 checksums + metadata.
 *
 * Does NOT publish anything to GitHub Releases. Run `npm run release:github`
 * separately after inspecting the built artifacts.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const electronDir = path.join(repoRoot, 'electron');
const releaseDir = path.join(repoRoot, 'release');

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function formatMiB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function runCommand(cmd, args, cwd) {
  const res = spawnSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (res.error) {
    throw res.error;
  }
  if (res.status !== 0) {
    throw new Error(`Perintah gagal (${cmd} ${args.join(' ')}) dengan kode keluar ${res.status}`);
  }
}

function ensureReleaseIgnored() {
  try {
    execFileSync('git', ['check-ignore', '-q', 'release/probe.exe'], { cwd: repoRoot });
  } catch {
    throw new Error(
      'Keamanan build gagal: direktori `release/` belum masuk `.gitignore`. Tambahkan `release/` ke `.gitignore` agar file .exe tidak ikut ter-commit.',
    );
  }
}

function main() {
  const rootPkgPath = path.join(repoRoot, 'package.json');
  const electronPkgPath = path.join(electronDir, 'package.json');

  const rootPkg = readJson(rootPkgPath);
  const electronPkg = readJson(electronPkgPath);

  const version = String(rootPkg.version || '').trim();
  if (!SEMVER_RE.test(version)) {
    throw new Error(`Versi pada package.json tidak valid (SemVer): "${version}"`);
  }

  ensureReleaseIgnored();

  if (electronPkg.version !== version) {
    console.log(
      `[build:win] Menyelaraskan versi electron/package.json (${electronPkg.version} -> ${version})`,
    );
    electronPkg.version = version;
    fs.writeFileSync(electronPkgPath, `${JSON.stringify(electronPkg, null, 2)}\n`, 'utf-8');
  }

  if (!fs.existsSync(path.join(electronDir, 'node_modules'))) {
    console.log('[build:win] Menginstal dependensi Electron di folder electron/...');
    runCommand('npm', ['install'], electronDir);
  }

  console.log(`[build:win] Memeriksa tipe TypeScript Electron (v${version})...`);
  runCommand('npm', ['run', 'lint'], electronDir);

  console.log(`[build:win] Membangun Windows NSIS Installer & Portable EXE v${version}...`);
  runCommand('npm', ['run', 'dist:win'], electronDir);

  const expectedNsis = `SIAKAD-Presisi-Setup-${version}-x64.exe`;
  const expectedPortable = `SIAKAD-Presisi-Portable-${version}-x64.exe`;
  const expectedBlockmap = `${expectedNsis}.blockmap`;
  const expectedLatestYml = 'latest.yml';

  const nsisPath = path.join(releaseDir, expectedNsis);
  if (!fs.existsSync(nsisPath) || fs.statSync(nsisPath).size === 0) {
    throw new Error(`File Windows NSIS Installer tidak ditemukan di release/${expectedNsis}`);
  }

  const candidateAssets = [
    { file: expectedNsis, role: 'nsis-installer', required: true },
    { file: expectedPortable, role: 'portable-exe', required: false },
    { file: expectedBlockmap, role: 'updater-blockmap', required: false },
    { file: expectedLatestYml, role: 'updater-metadata', required: false },
  ];

  const verifiedAssets = [];
  const checksumLines = [];

  for (const item of candidateAssets) {
    const fullPath = path.join(releaseDir, item.file);
    if (!fs.existsSync(fullPath)) {
      if (item.required) {
        throw new Error(`Artefak wajib tidak ditemukan: release/${item.file}`);
      }
      continue;
    }
    const stat = fs.statSync(fullPath);
    if (!stat.isFile() || stat.size === 0) {
      throw new Error(`Artefak tidak valid atau kosong: release/${item.file}`);
    }
    const sha256 = sha256File(fullPath);
    verifiedAssets.push({
      file: item.file,
      role: item.role,
      size: stat.size,
      sha256,
    });
    if (item.file.endsWith('.exe')) {
      checksumLines.push(`${sha256}  ${item.file}`);
    }
  }

  const checksumFilename = `SHA256SUMS-${version}.txt`;
  const checksumPath = path.join(releaseDir, checksumFilename);
  fs.writeFileSync(checksumPath, `${checksumLines.join('\n')}\n`, 'utf-8');
  verifiedAssets.push({
    file: checksumFilename,
    role: 'checksums',
    size: fs.statSync(checksumPath).size,
    sha256: sha256File(checksumPath),
  });

  const metadataPath = path.join(releaseDir, `build-metadata-${version}.json`);
  const metadata = {
    appName: electronPkg.productName || 'SIAKAD Presisi',
    packageName: rootPkg.name || 'siakad-presisi',
    version,
    tag: `v${version}`,
    builtAt: new Date().toISOString(),
    platform: 'win32',
    arch: 'x64',
    assets: verifiedAssets,
  };
  fs.writeFileSync(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`, 'utf-8');

  console.log('\n=== Build Windows Selesai ===');
  console.log(`Versi  : v${version}`);
  console.log(`Output : ${releaseDir}`);
  for (const asset of verifiedAssets) {
    console.log(
      `  - ${asset.file} (${formatMiB(asset.size)}) [sha256: ${asset.sha256.slice(0, 16)}...]`,
    );
  }
  console.log('\nLangkah berikutnya (setelah verifikasi & persetujuan):');
  console.log('  - Uji pra-publikasi (dry-run): npm run release:github -- --dry-run');
  console.log('  - Publikasi ke GitHub Releases: npm run release:github');
}

try {
  main();
} catch (err) {
  console.error(`\n[build:win] ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
