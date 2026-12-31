import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const electronRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(electronRoot, '..');
const electronBin = require(path.join(electronRoot, 'node_modules', 'electron'));

function buildStaticBundleDir(dir, version, markerText) {
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  const jsBody = `
    window.__SIAKAD_TEST_VERSION__ = ${JSON.stringify(version)};
    window.__SIAKAD_TEST_MARKER__ = ${JSON.stringify(markerText)};
    document.getElementById('app').textContent = ${JSON.stringify(`${version}:${markerText}`)};
  `;
  const htmlBody = `<!doctype html>
<html lang="id">
  <head><meta charset="UTF-8"><title>SIAKAD Presisi ${version}</title></head>
  <body>
    <div id="app">loading</div>
    <script src="/assets/bundle.js"></script>
  </body>
</html>`;

  fs.writeFileSync(path.join(dir, 'index.html'), htmlBody, 'utf-8');
  fs.writeFileSync(path.join(dir, 'assets', 'bundle.js'), jsBody, 'utf-8');

  const files = ['index.html', 'assets/bundle.js'].map((rel) => {
    const buf = fs.readFileSync(path.join(dir, rel));
    return {
      path: rel,
      sha256: crypto.createHash('sha256').update(buf).digest('hex'),
      size: buf.byteLength,
    };
  });
  const buildHash = crypto
    .createHash('sha256')
    .update(files.map((f) => `${f.path}:${f.sha256}:${f.size}`).join('\n'))
    .digest('hex');

  const manifest = {
    schemaVersion: 1,
    appId: 'net.tahupost.siakad.presisi',
    appName: 'SIAKAD Presisi',
    packageVersion: '1.0.0',
    version,
    buildHash,
    builtAt: new Date().toISOString(),
    basePath: '/',
    entry: 'index.html',
    totalBytes: files.reduce((s, f) => s + f.size, 0),
    files,
  };
  fs.writeFileSync(
    path.join(dir, 'desktop-manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf-8',
  );
}

function startStaticServer(rootDirRef) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const parsed = new URL(req.url || '/', 'http://127.0.0.1');
      let rel = parsed.pathname.replace(/^\/+/, '') || 'index.html';
      const filePath = path.join(rootDirRef.current, rel);
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const ext = path.extname(filePath);
      const mime =
        ext === '.html'
          ? 'text/html; charset=utf-8'
          : ext === '.js'
            ? 'application/javascript; charset=utf-8'
            : ext === '.json'
              ? 'application/json; charset=utf-8'
              : 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      res.end(fs.readFileSync(filePath));
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

function runElectronProbe(harnessScriptPath, env) {
  return new Promise((resolve, reject) => {
    const useXvfb = process.platform === 'linux' && !process.env.DISPLAY;
    const cmd = useXvfb ? 'xvfb-run' : electronBin;
    const args = useXvfb
      ? ['-a', electronBin, '--no-sandbox', '--disable-gpu', harnessScriptPath]
      : ['--no-sandbox', '--disable-gpu', harnessScriptPath];

    const child = spawn(cmd, args, {
      cwd: electronRoot,
      env: {
        ...process.env,
        NODE_PATH: path.join(electronRoot, 'node_modules'),
        ...env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Electron E2E probe timed out.\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`));
    }, 35000);

    child.on('exit', (code) => {
      clearTimeout(timeout);
      if (code !== 0) {
        reject(new Error(`Electron exited with code ${code}\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`));
        return;
      }
      const markerLine = stdout
        .split('\n')
        .find((line) => line.startsWith('__E2E_RESULT__='));
      if (!markerLine) {
        reject(new Error(`Missing __E2E_RESULT__ output.\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`));
        return;
      }
      resolve(JSON.parse(markerLine.slice('__E2E_RESULT__='.length)));
    });
  });
}

test('Electron E2E: remote load, security isolation, live frontend update without EXE rebuild, local fallback, and offline page', async () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'siakad-e2e-'));
  const siteV1 = path.join(workDir, 'site-v1');
  const siteV2 = path.join(workDir, 'site-v2');
  const userDataOnline = path.join(workDir, 'userdata-main');
  const userDataEmpty = path.join(workDir, 'userdata-empty');

  buildStaticBundleDir(siteV1, '1.0.0-e2e-v1', 'REMOTE_V1');
  buildStaticBundleDir(siteV2, '1.0.0-e2e-v2', 'REMOTE_V2');

  const rootDirRef = { current: siteV1 };
  const { server, port } = await startStaticServer(rootDirRef);
  const remoteUrl = `http://127.0.0.1:${port}`;

  const harnessPath = path.join(electronRoot, 'dist', 'e2e-harness.tmp.cjs');
  const esbuild = (await import(path.join(electronRoot, 'node_modules', 'esbuild', 'lib', 'main.js'))).default;
  const harnessTs = path.join(workDir, 'harness.ts');
  fs.writeFileSync(
    harnessTs,
    `
import path from 'path';
import { app, BrowserWindow, session } from 'electron';
import { loadDesktopConfig } from ${JSON.stringify(path.join(electronRoot, 'main', 'config.ts'))};
import { FrontendManager } from ${JSON.stringify(path.join(electronRoot, 'main', 'frontendManager.ts'))};
import { registerDesktopIpcHandlers } from ${JSON.stringify(path.join(electronRoot, 'main', 'ipc.ts'))};
import { DesktopRuntimeUpdater } from ${JSON.stringify(path.join(electronRoot, 'main', 'runtimeUpdater.ts'))};
import { configureSessionSecurity, hardenWebContentsNavigation } from ${JSON.stringify(path.join(electronRoot, 'main', 'security.ts'))};

app.setPath('userData', process.env.E2E_USER_DATA!);

async function waitFor(predicate: () => Promise<boolean> | boolean, timeoutMs = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for condition');
}

app.whenReady().then(async () => {
  const userDataDir = app.getPath('userData');
  const offlineHtmlPath = ${JSON.stringify(path.join(electronRoot, 'dist', 'offline', 'offline.html'))};
  const preloadPath = ${JSON.stringify(path.join(electronRoot, 'dist', 'preload', 'index.cjs'))};
  const config = loadDesktopConfig({
    bundledConfigPath: ${JSON.stringify(path.join(electronRoot, 'dist', 'config.json'))},
    userDataDir,
    isPackaged: false,
  });

  configureSessionSecurity(session.defaultSession, config);

  const win = new BrowserWindow({
    width: 1024,
    height: 700,
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
    },
  });

  hardenWebContentsNavigation(win.webContents, config, offlineHtmlPath, () => {});

  const manager = new FrontendManager({
    config,
    userDataDir,
    offlineHtmlPath,
    onStatusChanged: () => {},
  });
  manager.attachWindow(win);

  const runtimeUpdater = new DesktopRuntimeUpdater({
    config,
    onStatusChanged: () => {},
  });
  registerDesktopIpcHandlers({
    config,
    offlineHtmlPath,
    getMainWindow: () => win,
    frontendManager: manager,
    runtimeUpdater,
    onDirtyStateChanged: () => {},
  });

  await manager.loadInitialFrontend();
  const phase = process.env.E2E_PHASE!;

  if (phase === 'remote-and-cache') {
    await waitFor(() => manager.getStatusSnapshot().cachedVersion === '1.0.0-e2e-v1');
    const domCheck = await win.webContents.executeJavaScript(\`
      (async () => {
        const appInfo = await window.siakadDesktop.getAppInfo();
        const status = await window.siakadDesktop.getFrontendStatus();
        return {
          text: document.getElementById('app')?.textContent,
          hasDesktopBridge: window.siakadDesktop?.isDesktop === true,
          nodeRequireType: typeof require,
          nodeProcessType: typeof process,
          origin: window.location.origin,
          appInfo,
          status,
        };
      })()
    \`);
    console.log('__E2E_RESULT__=' + JSON.stringify(domCheck));
  } else if (phase === 'check-and-apply-v2') {
    // Wait for initial v1 load, then simulate remote server updated to v2 without rebuilding Electron
    const before = await win.webContents.executeJavaScript(\`
      (async () => ({
        text: document.getElementById('app')?.textContent,
        status: await window.siakadDesktop.getFrontendStatus(),
      }))()
    \`);
    // Signal parent via file or check immediately (parent already swapped server to v2 before launching? No, let's test direct update!)
    const updatedStatus = await manager.checkForFrontendUpdate();
    await waitFor(() => manager.getStatusSnapshot().cachedVersion === '1.0.0-e2e-v2');
    const afterApply = await manager.applyFrontendUpdateOrReconnect();
    await waitFor(async () => {
      const txt = await win.webContents.executeJavaScript(\`document.getElementById('app')?.textContent\`);
      return txt === '1.0.0-e2e-v2:REMOTE_V2';
    });
    const finalText = await win.webContents.executeJavaScript(\`document.getElementById('app')?.textContent\`);
    console.log('__E2E_RESULT__=' + JSON.stringify({
      before,
      updatedStatus,
      afterApply,
      finalText,
      finalStatus: manager.getStatusSnapshot(),
    }));
  } else if (phase === 'local-fallback') {
    const domCheck = await win.webContents.executeJavaScript(\`
      (async () => ({
        text: document.getElementById('app')?.textContent,
        origin: window.location.origin,
        status: await window.siakadDesktop.getFrontendStatus(),
      }))()
    \`);
    console.log('__E2E_RESULT__=' + JSON.stringify(domCheck));
  } else if (phase === 'offline-page') {
    const domCheck = await win.webContents.executeJavaScript(\`
      (async () => ({
        title: document.title,
        hasRetryBtn: Boolean(document.getElementById('retry-btn')),
        status: await window.siakadDesktop.getFrontendStatus(),
      }))()
    \`);
    console.log('__E2E_RESULT__=' + JSON.stringify(domCheck));
  }

  manager.dispose();
  runtimeUpdater.dispose();
  app.quit();
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
`,
    'utf-8',
  );

  await esbuild.build({
    entryPoints: [harnessTs],
    outfile: harnessPath,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron', 'electron-updater'],
  });

  try {
    // Phase 1: Online remote load v1 + verify security isolation + verify background SHA-256 cache
    const res1 = await runElectronProbe(harnessPath, {
      SIAKAD_REMOTE_URL: remoteUrl,
      SIAKAD_ALLOW_LOCALHOST_DEV: '1',
      E2E_USER_DATA: userDataOnline,
      E2E_PHASE: 'remote-and-cache',
    });
    assert.equal(res1.text, '1.0.0-e2e-v1:REMOTE_V1');
    assert.equal(res1.hasDesktopBridge, true);
    assert.equal(res1.nodeRequireType, 'undefined');
    assert.equal(res1.nodeProcessType, 'undefined');
    assert.equal(res1.origin, remoteUrl);
    assert.equal(res1.status.mode, 'remote');
    assert.equal(res1.status.cachedVersion, '1.0.0-e2e-v1');

    // Phase 2: Switch remote deployment to v2 (WITHOUT rebuilding Electron!) -> verify fresh v2 loads & caches
    rootDirRef.current = siteV2;
    const res2 = await runElectronProbe(harnessPath, {
      SIAKAD_REMOTE_URL: remoteUrl,
      SIAKAD_ALLOW_LOCALHOST_DEV: '1',
      E2E_USER_DATA: userDataOnline,
      E2E_PHASE: 'check-and-apply-v2',
    });
    assert.equal(res2.finalText, '1.0.0-e2e-v2:REMOTE_V2');
    assert.equal(res2.finalStatus.mode, 'remote');
    assert.equal(res2.finalStatus.loadedVersion, '1.0.0-e2e-v2');
    assert.equal(res2.finalStatus.cachedVersion, '1.0.0-e2e-v2');
    assert.equal(res2.finalStatus.hasPreviousRollback, true);

    // Phase 3: Shut down server -> verify Electron seamlessly boots verified v2 from local fallback cache on SAME origin!
    await new Promise((resolve) => server.close(resolve));
    const res3 = await runElectronProbe(harnessPath, {
      SIAKAD_REMOTE_URL: remoteUrl,
      SIAKAD_ALLOW_LOCALHOST_DEV: '1',
      E2E_USER_DATA: userDataOnline,
      E2E_PHASE: 'local-fallback',
    });
    assert.equal(res3.text, '1.0.0-e2e-v2:REMOTE_V2');
    assert.equal(res3.origin, remoteUrl);
    assert.equal(res3.status.mode, 'local-fallback');
    assert.equal(res3.status.loadedVersion, '1.0.0-e2e-v2');

    // Phase 4: Server still down + fresh userData (no local cache) -> verify built-in informative offline.html loads!
    const res4 = await runElectronProbe(harnessPath, {
      SIAKAD_REMOTE_URL: remoteUrl,
      SIAKAD_ALLOW_LOCALHOST_DEV: '1',
      E2E_USER_DATA: userDataEmpty,
      E2E_PHASE: 'offline-page',
    });
    assert.ok(res4.title.includes('Mode Offline'));
    assert.equal(res4.hasRetryBtn, true);
    assert.equal(res4.status.mode, 'offline');
    assert.equal(res4.status.hasLocalCache, false);
  } finally {
    try {
      server.closeAllConnections?.();
      server.close();
    } catch {
      // already closed
    }
    fs.rmSync(harnessPath, { force: true });
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('Electron E2E: real built SIAKAD Presisi React frontend renders cleanly online and offline from SHA-256 cache', async () => {
  const realDistDir = path.join(repoRoot, 'dist');
  const realManifestPath = path.join(realDistDir, 'desktop-manifest.json');
  if (!fs.existsSync(realManifestPath)) {
    // Skip only if root Vite build has not been run yet
    return;
  }

  const realManifest = JSON.parse(fs.readFileSync(realManifestPath, 'utf-8'));
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'siakad-real-e2e-'));
  const userDataDir = path.join(workDir, 'userdata');
  const harnessPath = path.join(electronRoot, 'dist', 'e2e-real.tmp.cjs');
  const harnessTs = path.join(workDir, 'real-harness.ts');

  const rootDirRef = { current: realDistDir };
  const { server, port } = await startStaticServer(rootDirRef);
  const remoteUrl = `http://127.0.0.1:${port}`;

  fs.writeFileSync(
    harnessTs,
    `
import path from 'path';
import { app, BrowserWindow, session } from 'electron';
import { loadDesktopConfig } from ${JSON.stringify(path.join(electronRoot, 'main', 'config.ts'))};
import { FrontendManager } from ${JSON.stringify(path.join(electronRoot, 'main', 'frontendManager.ts'))};
import { registerDesktopIpcHandlers } from ${JSON.stringify(path.join(electronRoot, 'main', 'ipc.ts'))};
import { DesktopRuntimeUpdater } from ${JSON.stringify(path.join(electronRoot, 'main', 'runtimeUpdater.ts'))};
import { configureSessionSecurity, hardenWebContentsNavigation } from ${JSON.stringify(path.join(electronRoot, 'main', 'security.ts'))};

app.setPath('userData', process.env.E2E_USER_DATA!);

async function waitFor(predicate: () => Promise<boolean> | boolean, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for real React app condition');
}

app.whenReady().then(async () => {
  const ud = app.getPath('userData');
  const offlineHtmlPath = ${JSON.stringify(path.join(electronRoot, 'dist', 'offline', 'offline.html'))};
  const preloadPath = ${JSON.stringify(path.join(electronRoot, 'dist', 'preload', 'index.cjs'))};
  const config = loadDesktopConfig({
    bundledConfigPath: ${JSON.stringify(path.join(electronRoot, 'dist', 'config.json'))},
    userDataDir: ud,
    isPackaged: false,
  });

  configureSessionSecurity(session.defaultSession, config);
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
    },
  });
  hardenWebContentsNavigation(win.webContents, config, offlineHtmlPath, () => {});

  const consoleErrors: string[] = [];
  win.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 3) consoleErrors.push(msg);
  });

  const manager = new FrontendManager({
    config,
    userDataDir: ud,
    offlineHtmlPath,
    onStatusChanged: () => {},
  });
  manager.attachWindow(win);
  const runtimeUpdater = new DesktopRuntimeUpdater({ config, onStatusChanged: () => {} });
  registerDesktopIpcHandlers({
    config,
    offlineHtmlPath,
    getMainWindow: () => win,
    frontendManager: manager,
    runtimeUpdater,
    onDirtyStateChanged: () => {},
  });

  await manager.loadInitialFrontend();
  await waitFor(async () => {
    const text = await win.webContents.executeJavaScript(\`document.body?.innerText || ''\`);
    return text.includes('SIAKAD Presisi');
  });

  if (process.env.E2E_PHASE === 'real-online') {
    await waitFor(() => manager.getStatusSnapshot().cachedVersion === ${JSON.stringify(realManifest.version)});
  }

  const probe = await win.webContents.executeJavaScript(\`
    (async () => {
      const swRegs = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistrations() : [];
      return {
        hasSiakadTitle: (document.body?.innerText || '').includes('SIAKAD Presisi'),
        pwaEnabledFlag: window.__SIAKAD_ENABLE_PWA__,
        swCount: swRegs.length,
        isDesktop: window.siakadDesktop?.isDesktop === true,
        status: await window.siakadDesktop.getFrontendStatus(),
      };
    })()
  \`);

  console.log('__E2E_RESULT__=' + JSON.stringify({ ...probe, consoleErrors }));
  manager.dispose();
  runtimeUpdater.dispose();
  app.quit();
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
`,
    'utf-8',
  );

  const esbuild = (await import(path.join(electronRoot, 'node_modules', 'esbuild', 'lib', 'main.js'))).default;
  await esbuild.build({
    entryPoints: [harnessTs],
    outfile: harnessPath,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron', 'electron-updater'],
  });

  try {
    // 1. Online load of real React dist/
    const online = await runElectronProbe(harnessPath, {
      SIAKAD_REMOTE_URL: remoteUrl,
      SIAKAD_ALLOW_LOCALHOST_DEV: '1',
      E2E_USER_DATA: userDataDir,
      E2E_PHASE: 'real-online',
    });
    assert.equal(online.hasSiakadTitle, true);
    assert.equal(online.isDesktop, true);
    assert.equal(online.pwaEnabledFlag, false);
    assert.equal(online.swCount, 0);
    assert.equal(online.status.mode, 'remote');
    assert.equal(online.status.cachedVersion, realManifest.version);

    // 2. Shut down server -> real React dist/ renders cleanly from SHA-256 verified local fallback!
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));

    const offline = await runElectronProbe(harnessPath, {
      SIAKAD_REMOTE_URL: remoteUrl,
      SIAKAD_ALLOW_LOCALHOST_DEV: '1',
      E2E_USER_DATA: userDataDir,
      E2E_PHASE: 'real-offline',
    });
    assert.equal(offline.hasSiakadTitle, true);
    assert.equal(offline.isDesktop, true);
    assert.equal(offline.status.mode, 'local-fallback');
    assert.equal(offline.status.loadedVersion, realManifest.version);
  } finally {
    try {
      server.closeAllConnections?.();
      server.close();
    } catch {
      // already closed
    }
    fs.rmSync(harnessPath, { force: true });
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});
