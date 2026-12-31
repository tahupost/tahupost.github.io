import esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const electronRoot = path.resolve(__dirname, '..');
const distDir = path.join(electronRoot, 'dist');

async function buildElectron() {
  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(distDir, 'main'), { recursive: true });
  fs.mkdirSync(path.join(distDir, 'preload'), { recursive: true });

  await Promise.all([
    esbuild.build({
      entryPoints: [path.join(electronRoot, 'main', 'index.ts')],
      outfile: path.join(distDir, 'main', 'index.cjs'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node20',
      sourcemap: false,
      external: ['electron', 'electron-updater'],
      logLevel: 'info',
    }),
    esbuild.build({
      entryPoints: [path.join(electronRoot, 'preload', 'index.ts')],
      outfile: path.join(distDir, 'preload', 'index.cjs'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node20',
      sourcemap: false,
      external: ['electron'],
      logLevel: 'info',
    }),
    // Also build pure testable modules so Node unit tests can import them directly
    esbuild.build({
      entryPoints: [
        path.join(electronRoot, 'main', 'config.ts'),
        path.join(electronRoot, 'main', 'frontendCache.ts'),
        path.join(electronRoot, 'main', 'security.ts'),
      ],
      outdir: path.join(distDir, 'lib'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node20',
      external: ['electron'],
      logLevel: 'silent',
    }),
  ]);

  // Copy centralized config and standalone offline UI into dist/
  fs.copyFileSync(
    path.join(electronRoot, 'config.json'),
    path.join(distDir, 'config.json'),
  );
  fs.cpSync(
    path.join(electronRoot, 'offline'),
    path.join(distDir, 'offline'),
    { recursive: true, force: true },
  );

  console.log('Electron build completed cleanly -> electron/dist');
}

buildElectron().catch((err) => {
  console.error('Electron build failed:', err);
  process.exit(1);
});
