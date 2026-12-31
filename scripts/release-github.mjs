#!/usr/bin/env node
/**
 * GitHub Releases Publication Script (`npm run release:github`)
 *
 * Publishes already-built Windows desktop artifacts from `release/` to GitHub Releases
 * using authenticated GitHub CLI (`gh`) — zero hardcoded tokens in source code.
 *
 * Security & Safety Guarantees:
 * - Never embeds or prints GitHub tokens.
 * - Verifies `gh` authentication and repository push/release permissions before publishing.
 * - Verifies `release/` is gitignored and no `.exe` files are tracked in Git.
 * - Never deletes or overwrites an existing GitHub Release.
 * - Refuses to reuse an existing Git tag unless explicitly approved (`--allow-existing-tag`).
 * - Verifies build artifacts and SHA-256 integrity before upload.
 * - Requires explicit interactive confirmation before publishing (or `--dry-run` for inspection).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const releaseDir = path.join(repoRoot, 'release');

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

function parseArgs(argv) {
  const args = {
    dryRun: false,
    draft: false,
    prerelease: false,
    yes: false,
    allowExistingTag: false,
    tagPrefix: 'v',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--dry-run') args.dryRun = true;
    else if (token === '--draft') args.draft = true;
    else if (token === '--prerelease') args.prerelease = true;
    else if (token === '--yes' || token === '-y') args.yes = true;
    else if (token === '--allow-existing-tag') args.allowExistingTag = true;
    else if (token === '--tag-prefix' && argv[i + 1]) {
      args.tagPrefix = String(argv[i + 1]).trim();
      i += 1;
    } else if (token === '--help' || token === '-h') {
      console.log(`Penggunaan: npm run release:github -- [opsi]

Opsi:
  --dry-run             Jalankan seluruh pemeriksaan keamanan, izin, dan aset tanpa mempublikasikan
  --draft               Buat GitHub Release berstatus Draft
  --prerelease          Tandai Release sebagai Pre-release
  --allow-existing-tag  Izinkan penggunaan tag yang sudah ada (tetap menolak jika Release sudah ada)
  --yes, -y             Lewati prompt konfirmasi interaktif (gunakan hanya setelah persetujuan eksplisit)
  --tag-prefix <prefix> Awalan tag versi (default: "v")
`);
      process.exit(0);
    }
  }
  return args;
}

function execCapture(cmd, args, options = {}) {
  return execFileSync(cmd, args, {
    cwd: repoRoot,
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  }).trim();
}

function execStatus(cmd, args) {
  try {
    execCapture(cmd, args);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      stderr: err?.stderr ? String(err.stderr).trim() : String(err?.message || ''),
    };
  }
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
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function resolveGithubRepoFromOrigin() {
  const remoteUrl = execCapture('git', ['remote', 'get-url', 'origin']);
  // Supports https://github.com/owner/repo(.git) and git@github.com:owner/repo(.git)
  const httpsMatch = remoteUrl.match(/^https:\/\/github\.com\/([^/\s]+)\/([^/\s]+?)(?:\.git)?$/i);
  if (httpsMatch) {
    return `${httpsMatch[1]}/${httpsMatch[2]}`;
  }
  const sshMatch = remoteUrl.match(/^git@github\.com:([^/\s]+)\/([^/\s]+?)(?:\.git)?$/i);
  if (sshMatch) {
    return `${sshMatch[1]}/${sshMatch[2]}`;
  }
  throw new Error(
    `Remote origin bukan repository GitHub yang dikenali: "${remoteUrl}"`,
  );
}

function verifyGitignoreAndNoTrackedExe() {
  const ignoredCheck = execStatus('git', ['check-ignore', '-q', 'release/probe.exe']);
  if (!ignoredCheck.ok) {
    throw new Error(
      'Keamanan gagal: direktori `release/` tidak ada di `.gitignore`. Publikasi dibatalkan.',
    );
  }

  const trackedReleaseFiles = execCapture('git', ['ls-files', 'release']);
  if (trackedReleaseFiles) {
    throw new Error(
      `Keamanan gagal: terdapat file di folder release/ yang ter-track di Git:\n${trackedReleaseFiles}`,
    );
  }

  const trackedExes = execCapture('git', ['ls-files', '*.exe', '**/*.exe']);
  if (trackedExes) {
    throw new Error(
      `Keamanan gagal: terdapat file .exe yang ter-track di repository Git:\n${trackedExes}`,
    );
  }
}

function verifyGithubAuthAndPermissions(repoFullName) {
  const ghInstalled = execStatus('gh', ['--version']);
  if (!ghInstalled.ok) {
    throw new Error(
      'GitHub CLI (`gh`) tidak ditemukan. Pasang GitHub CLI (https://cli.github.com/) dan autentikasi melalui `gh auth login` atau variabel GH_TOKEN.',
    );
  }

  const authCheck = execStatus('gh', ['auth', 'status']);
  if (!authCheck.ok) {
    throw new Error(
      'Autentikasi GitHub CLI belum aktif atau kedaluwarsa. Jalankan `gh auth login` (atau sambungkan plugin GitHub) terlebih dahulu.',
    );
  }

  let repoInfo;
  try {
    const raw = execCapture('gh', [
      'api',
      `repos/${repoFullName}`,
      '--jq',
      '{full_name, default_branch, permissions}',
    ]);
    repoInfo = JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `Gagal memeriksa izin akses repository ${repoFullName}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const perms = repoInfo.permissions;
  // In GitHub Actions, GET /repos returns user-level flags (push: false) for installation GITHUB_TOKEN
  // even when the workflow explicitly grants `permissions: contents: write`.
  const isGithubActionsToken = process.env.GITHUB_ACTIONS === 'true';
  const canPublish =
    isGithubActionsToken || Boolean(perms?.push || perms?.maintain || perms?.admin);
  if (!canPublish) {
    throw new Error(
      `Akun GitHub saat ini tidak memiliki izin write/push ke ${repoFullName} untuk membuat GitHub Release.`,
    );
  }

  return repoInfo;
}

function verifyExistingReleaseAndTag(repoFullName, tag, allowExistingTag) {
  // 1. NEVER delete or overwrite an existing GitHub Release
  const existingRelease = execStatus('gh', ['release', 'view', tag, '-R', repoFullName]);
  if (existingRelease.ok) {
    throw new Error(
      `GitHub Release untuk tag "${tag}" sudah ada pada ${repoFullName}. Naikkan versi di package.json terlebih dahulu agar tidak menimpa rilis sebelumnya.`,
    );
  }

  // 2. Check existing local & remote Git tags
  const localTagExists = execStatus('git', ['rev-parse', '-q', '--verify', `refs/tags/${tag}`]).ok;
  let remoteTagExists = false;
  try {
    const remoteOut = execCapture('git', ['ls-remote', '--tags', 'origin', `refs/tags/${tag}`]);
    remoteTagExists = Boolean(remoteOut.trim());
  } catch {
    remoteTagExists = false;
  }

  if ((localTagExists || remoteTagExists) && !allowExistingTag) {
    throw new Error(
      `Tag versi "${tag}" sudah ada (${[
        localTagExists ? 'lokal' : '',
        remoteTagExists ? 'remote' : '',
      ]
        .filter(Boolean)
        .join(' & ')}). Naikkan versi di package.json atau setujui secara eksplisit dengan --allow-existing-tag.`,
    );
  }

  return { localTagExists, remoteTagExists };
}

function verifyHeadCommitPushed() {
  const headSha = execCapture('git', ['rev-parse', 'HEAD']);
  const branch = execCapture('git', ['branch', '--show-current']) || 'detached-HEAD';
  const hasUpstream = execStatus('git', ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']).ok;
  if (hasUpstream) {
    const unpushed = execCapture('git', ['rev-list', '@{u}..HEAD']);
    if (unpushed) {
      throw new Error(
        `Masih ada commit lokal yang belum di-push pada branch "${branch}". Push commit terlebih dahulu sebelum menerbitkan GitHub Release agar tag menunjuk ke commit remote yang valid.`,
      );
    }
  }
  return { headSha, branch };
}

function collectAndVerifyReleaseAssets(version) {
  if (!fs.existsSync(releaseDir)) {
    throw new Error(
      'Folder `release/` belum ada. Jalankan `npm run build:win` terlebih dahulu.',
    );
  }

  const nsisName = `SIAKAD-Presisi-Setup-${version}-x64.exe`;
  const portableName = `SIAKAD-Presisi-Portable-${version}-x64.exe`;
  const blockmapName = `${nsisName}.blockmap`;
  const latestYmlName = 'latest.yml';
  const checksumName = `SHA256SUMS-${version}.txt`;

  const nsisPath = path.join(releaseDir, nsisName);
  if (!fs.existsSync(nsisPath) || fs.statSync(nsisPath).size === 0) {
    throw new Error(
      `Installer NSIS untuk versi v${version} tidak ditemukan di release/${nsisName}. Jalankan \`npm run build:win\` terlebih dahulu.`,
    );
  }

  // Load build metadata if generated by build:win to double-check file hashes
  const metadataPath = path.join(releaseDir, `build-metadata-${version}.json`);
  const expectedHashes = new Map();
  if (fs.existsSync(metadataPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(metadataPath, 'utf-8'));
      if (meta.version !== version) {
        throw new Error(
          `Versi metadata build (${meta.version}) tidak cocok dengan package.json (${version}). Jalankan ulang \`npm run build:win\`.`,
        );
      }
      for (const item of meta.assets || []) {
        if (item?.file && item?.sha256) {
          expectedHashes.set(item.file, item.sha256);
        }
      }
    } catch (err) {
      throw new Error(
        `Metadata build tidak valid: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  const candidates = [
    { file: nsisName, label: 'Windows NSIS Installer (x64)', required: true },
    { file: portableName, label: 'Windows Portable Executable (x64)', required: false },
    { file: blockmapName, label: 'Auto-Updater Blockmap', required: false },
    { file: latestYmlName, label: 'Auto-Updater Metadata (`latest.yml`)', required: false },
    { file: checksumName, label: 'SHA-256 Checksums', required: false },
  ];

  const assets = [];
  for (const item of candidates) {
    const fullPath = path.join(releaseDir, item.file);
    if (!fs.existsSync(fullPath)) {
      if (item.required) {
        throw new Error(`Aset rilis wajib tidak ditemukan: release/${item.file}`);
      }
      continue;
    }
    const stat = fs.statSync(fullPath);
    if (!stat.isFile() || stat.size === 0) {
      throw new Error(`Aset rilis kosong atau tidak valid: release/${item.file}`);
    }
    const actualSha256 = sha256File(fullPath);
    const recordedSha256 = expectedHashes.get(item.file);
    if (recordedSha256 && recordedSha256 !== actualSha256) {
      throw new Error(
        `Checksum SHA-256 aset release/${item.file} berubah sejak build terakhir. Jalankan ulang \`npm run build:win\`.`,
      );
    }
    assets.push({
      file: item.file,
      fullPath,
      label: item.label,
      size: stat.size,
      sha256: actualSha256,
    });
  }

  // Verify latest.yml references the exact current version if present
  const latestYmlPath = path.join(releaseDir, latestYmlName);
  if (fs.existsSync(latestYmlPath)) {
    const latestContent = fs.readFileSync(latestYmlPath, 'utf-8');
    if (!latestContent.includes(`version: ${version}`)) {
      throw new Error(
        `File release/latest.yml tidak cocok dengan versi ${version}. Jalankan ulang \`npm run build:win\`.`,
      );
    }
  }

  return assets;
}

function buildReleaseNotes({ appName, version, tag, remoteUrl, assets }) {
  const rows = assets
    .filter((a) => a.file.endsWith('.exe') || a.file.endsWith('.txt'))
    .map(
      (a) =>
        `| \`${a.file}\` | ${a.label} | ${formatMiB(a.size)} | \`${a.sha256.slice(0, 16)}…\` |`,
    )
    .join('\n');

  let recentCommitsSection = '';
  try {
    const prevTag = execCapture('git', ['describe', '--tags', '--abbrev=0']);
    if (prevTag && prevTag !== tag) {
      const log = execCapture('git', [
        'log',
        `${prevTag}..HEAD`,
        '--pretty=format:- %s (`%h`)',
        '-n',
        '20',
      ]);
      if (log) {
        recentCommitsSection = `\n### Perubahan Sejak \`${prevTag}\`\n\n${log}\n`;
      }
    }
  } catch {
    // First release — no previous tag
  }

  return `## ${appName} Desktop ${tag} (Windows x64)

Rilis aplikasi desktop Windows resmi untuk **${appName}** berbasis Electron.

### Fitur Utama Rilis Desktop
- **Remote Frontend Terpusat**: Memuat versi frontend terbaru dari \`${remoteUrl}\` sehingga pembaruan antarmuka web otomatis tersedia tanpa perlu menginstal ulang file \`.exe\`.
- **Cache Lokal Terverifikasi SHA-256 & Fallback Offline**: Menyimpan snapshot frontend lokal terverifikasi dengan mekanisme rollback otomatis serta menjaga sesi Firebase Auth & cache offline Firestore tetap aktif saat server tidak terjangkau.
- **Pembaruan Terpisah**: Pembaruan frontend berjalan independen dengan notifikasi aman (tanpa reload mendadak saat mengisi data), sementara pembaruan runtime desktop ditangani oleh \`electron-updater\`.
- **Keamanan Electron Ketat**: \`contextIsolation: true\`, \`nodeIntegration: false\`, \`sandbox: true\`, pembatasan domain navigasi & popup Firebase OAuth, serta Content Security Policy (CSP).

### Unduhan & Integritas File

| Nama File | Tipe | Ukuran | SHA-256 (Prefix) |
| --- | --- | --- | --- |
${rows}

> Checksum SHA-256 lengkap tersedia pada berkas \`SHA256SUMS-${version}.txt\`.

### Panduan Instalasi Singkat
1. **Installer (Disarankan)**: Unduh \`SIAKAD-Presisi-Setup-${version}-x64.exe\`, jalankan wizard instalasi (mendukung shortcut Desktop, Start Menu, dan auto-update runtime).
2. **Portable**: Unduh \`SIAKAD-Presisi-Portable-${version}-x64.exe\` dan jalankan langsung tanpa proses instalasi.
${recentCommitsSection}`;
}

async function askConfirmation(promptText) {
  if (!process.stdin.isTTY) {
    return false;
  }
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    rl.question(promptText, (answer) => {
      rl.close();
      const norm = answer.trim().toLowerCase();
      resolve(norm === 'y' || norm === 'yes' || norm === 'ya');
    });
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  const rootPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf-8'));
  const electronPkg = JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'electron', 'package.json'), 'utf-8'),
  );
  const desktopConfig = JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'electron', 'config.json'), 'utf-8'),
  );

  const version = String(rootPkg.version || '').trim();
  if (!SEMVER_RE.test(version)) {
    throw new Error(`Versi pada package.json tidak valid: "${version}"`);
  }
  if (electronPkg.version !== version) {
    throw new Error(
      `Versi package.json (${version}) berbeda dari electron/package.json (${electronPkg.version}). Jalankan \`npm run build:win\` terlebih dahulu untuk menyelaraskan versi dan membangun ulang.`,
    );
  }

  const tag = `${args.tagPrefix}${version}`;
  const appName = electronPkg.productName || desktopConfig.appName || 'SIAKAD Presisi';
  const title = `${appName} Desktop ${tag}`;

  console.log('[release:github] 1/5 Memeriksa keamanan .gitignore & kebersihan Git...');
  verifyGitignoreAndNoTrackedExe();

  console.log('[release:github] 2/5 Memverifikasi artefak build Windows di release/...');
  const assets = collectAndVerifyReleaseAssets(version);

  console.log('[release:github] 3/5 Mendeteksi repository GitHub & memeriksa izin akses...');
  const repoFullName = resolveGithubRepoFromOrigin();
  const repoInfo = verifyGithubAuthAndPermissions(repoFullName);

  console.log('[release:github] 4/5 Memeriksa status commit remote, tag, dan release...');
  const { headSha, branch } = verifyHeadCommitPushed();
  verifyExistingReleaseAndTag(repoFullName, tag, args.allowExistingTag);

  const notes = buildReleaseNotes({
    appName,
    version,
    tag,
    remoteUrl: desktopConfig.remoteUrl || 'https://guru.tahupost.net',
    assets,
  });

  console.log('\n=== Ringkasan Pra-Publikasi GitHub Release ===');
  console.log(`Repository  : ${repoInfo.full_name} (default: ${repoInfo.default_branch})`);
  console.log(`Branch/HEAD : ${branch} @ ${headSha.slice(0, 10)}`);
  console.log(`Tag Versi   : ${tag}`);
  console.log(`Judul Rilis : ${title}`);
  console.log(`Mode Rilis  : ${args.draft ? 'Draft' : args.prerelease ? 'Pre-release' : 'Published Release'}`);
  console.log(`Aset (${assets.length})   :`);
  for (const asset of assets) {
    console.log(`  - ${asset.file} (${formatMiB(asset.size)})`);
  }

  if (args.dryRun) {
    console.log('\n[release:github] DRY-RUN BERHASIL: Seluruh pemeriksaan lulus. Tidak ada tag atau release yang dibuat.');
    return;
  }

  if (!args.yes) {
    const confirmed = await askConfirmation(
      `\nLanjutkan publikasi GitHub Release "${tag}" ke ${repoFullName}? [y/N]: `,
    );
    if (!confirmed) {
      console.log('[release:github] Publikasi dibatalkan oleh pengguna.');
      process.exit(0);
    }
  }

  console.log(`[release:github] 5/5 Membuat GitHub Release ${tag} dan mengunggah ${assets.length} aset...`);
  const tmpNotesFile = path.join(os.tmpdir(), `siakad-release-notes-${version}-${Date.now()}.md`);
  fs.writeFileSync(tmpNotesFile, notes, 'utf-8');

  try {
    const ghArgs = [
      'release',
      'create',
      tag,
      ...assets.map((a) => a.fullPath),
      '-R',
      repoFullName,
      '--target',
      headSha,
      '--title',
      title,
      '--notes-file',
      tmpNotesFile,
    ];
    if (args.draft) ghArgs.push('--draft');
    if (args.prerelease) ghArgs.push('--prerelease');

    const releaseUrl = execCapture('gh', ghArgs);
    const verifiedRaw = execCapture('gh', [
      'release',
      'view',
      tag,
      '-R',
      repoFullName,
      '--json',
      'tagName,name,url,isDraft,assets',
    ]);
    const verified = JSON.parse(verifiedRaw);

    console.log('\n=== Publikasi GitHub Release Berhasil ===');
    console.log(`URL   : ${verified.url || releaseUrl}`);
    console.log(`Tag   : ${verified.tagName}`);
    console.log(`Aset  : ${(verified.assets || []).length} file terunggah`);
    for (const a of verified.assets || []) {
      console.log(`  - ${a.name} (${formatMiB(a.size || 0)})`);
    }
  } finally {
    fs.rmSync(tmpNotesFile, { force: true });
  }
}

main().catch((err) => {
  console.error(`\n[release:github] ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
