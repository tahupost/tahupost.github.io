import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  let localFirebaseConfig: Record<string, string> = {};
  const rootDir = import.meta.dirname;
  const firebaseConfigPath = path.resolve(rootDir, 'firebase-applet-config.json');
  if (fs.existsSync(firebaseConfigPath)) {
    try {
      localFirebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8'));
    } catch {
      localFirebaseConfig = {};
    }
  }

  const pickFirebase = (envKey: string, jsonKey: string): string =>
    env[envKey] || process.env[envKey] || localFirebaseConfig[jsonKey] || '';

  const rawBase = (env.VITE_BASE_PATH || process.env.VITE_BASE_PATH || '/').trim() || '/';
  const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  const withBase = (assetPath: string) =>
    `${normalizedBase}${assetPath.replace(/^\/+/, '')}`;

  return {
    base: normalizedBase,
    define: {
      'import.meta.env.VITE_FIREBASE_API_KEY': JSON.stringify(pickFirebase('VITE_FIREBASE_API_KEY', 'apiKey')),
      'import.meta.env.VITE_FIREBASE_AUTH_DOMAIN': JSON.stringify(pickFirebase('VITE_FIREBASE_AUTH_DOMAIN', 'authDomain')),
      'import.meta.env.VITE_FIREBASE_PROJECT_ID': JSON.stringify(pickFirebase('VITE_FIREBASE_PROJECT_ID', 'projectId')),
      'import.meta.env.VITE_FIREBASE_STORAGE_BUCKET': JSON.stringify(pickFirebase('VITE_FIREBASE_STORAGE_BUCKET', 'storageBucket')),
      'import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID': JSON.stringify(pickFirebase('VITE_FIREBASE_MESSAGING_SENDER_ID', 'messagingSenderId')),
      'import.meta.env.VITE_FIREBASE_APP_ID': JSON.stringify(pickFirebase('VITE_FIREBASE_APP_ID', 'appId')),
      'import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID': JSON.stringify(pickFirebase('VITE_FIREBASE_FIRESTORE_DATABASE_ID', 'firestoreDatabaseId')),
      'import.meta.env.VITE_API_BASE_URL': JSON.stringify(env.VITE_API_BASE_URL || process.env.VITE_API_BASE_URL || ''),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets, 404.html, and CNAME into dist/ via writeBundle BEFORE VitePWA
      // generates sw.js so clean CI builds precache everything deterministically.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        writeBundle(): void {
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          const root404 = path.resolve(rootDir, '404.html');
          if (fs.existsSync(distDir) && fs.existsSync(root404)) {
            fs.copyFileSync(root404, path.resolve(distDir, '404.html'));
          }
          const rootCname = path.resolve(rootDir, 'CNAME');
          if (fs.existsSync(distDir) && fs.existsSync(rootCname)) {
            fs.copyFileSync(rootCname, path.resolve(distDir, 'CNAME'));
          }
        },
      },
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [],
        includeManifestIcons: false,
        manifest: {
          id: normalizedBase,
          name: 'SIAKAD Presisi',
          short_name: 'SIAKAD',
          description:
            'SIAKAD Presisi — Sistem informasi akademik sekolah dengan Data Induk terpusat, penilaian per Bab/TP/UTS/UAS, kebijakan kunci nilai, daftar hadir, evaluasi belajar, nilai rapor, serta ekspor file Excel patokan cloud dan preset target sel.',
          lang: 'id',
          dir: 'ltr',
          start_url: normalizedBase,
          scope: normalizedBase,
          display: 'standalone',
          display_override: ['standalone', 'minimal-ui'],
          orientation: 'any',
          background_color: '#f8fafc',
          theme_color: '#ffffff',
          categories: ['education', 'productivity'],
          prefer_related_applications: false,
          launch_handler: {
            client_mode: ['focus-existing', 'auto'],
          },
          handle_links: 'preferred',
          edge_side_panel: {
            preferred_width: 420,
          },
          icons: [
            {
              src: withBase('pwa-192x192.png'),
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: withBase('pwa-512x512.png'),
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: withBase('pwa-maskable-512x512.png'),
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          screenshots: [
            {
              src: withBase('screenshots/wide.jpg'),
              sizes: '1376x768',
              type: 'image/jpeg',
              form_factor: 'wide',
              label: 'Dashboard Nilai Akademik SIAKAD Presisi (Desktop)',
            },
            {
              src: withBase('screenshots/narrow.jpg'),
              sizes: '768x1376',
              type: 'image/jpeg',
              form_factor: 'narrow',
              label: 'Portal Akademik SIAKAD Presisi (Mobile)',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 15 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,jpeg,webp,woff,woff2}'],
          globIgnores: ['assets/aistudio/**'],
          navigateFallback: withBase('index.html'),
          navigateFallbackDenylist: [/^\/api\//, /\/404\.html$/, /\/\.well-known\//],
          runtimeCaching: [
            {
              urlPattern: /\/api\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 12,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
          navigateFallback: 'index.html',
        },
      }),
      // Generates dist/desktop-manifest.json after Vite + VitePWA finish writing
      // so the Electron desktop client can detect new frontend deployments,
      // verify SHA-256 integrity of every asset, and atomically update its local fallback cache.
      {
        name: 'generate-desktop-manifest',
        apply: 'build',
        closeBundle(): void {
          const distDir = path.resolve(rootDir, 'dist');
          if (!fs.existsSync(distDir)) return;

          let packageVersion = '1.0.0';
          try {
            const pkg = JSON.parse(
              fs.readFileSync(path.resolve(rootDir, 'package.json'), 'utf-8'),
            ) as { version?: string };
            if (pkg.version) packageVersion = String(pkg.version).trim();
          } catch {
            packageVersion = '1.0.0';
          }

          const files: Array<{ path: string; sha256: string; size: number }> = [];
          const walk = (dir: string): void => {
            const entries = fs.readdirSync(dir, { withFileTypes: true });
            for (const entry of entries) {
              const fullPath = path.join(dir, entry.name);
              const relPath = path.relative(distDir, fullPath).split(path.sep).join('/');
              if (entry.isDirectory()) {
                if (relPath === 'assets/aistudio' || relPath === '.well-known') continue;
                walk(fullPath);
                continue;
              }
              if (!entry.isFile()) continue;
              if (
                relPath === 'desktop-manifest.json' ||
                relPath === 'sw.js' ||
                relPath === 'registerSW.js' ||
                relPath === '.nojekyll' ||
                relPath === 'CNAME' ||
                relPath === 'robots.txt' ||
                relPath === '404.html' ||
                relPath.endsWith('.map') ||
                /^workbox-[^/]+\.js$/.test(relPath)
              ) {
                continue;
              }
              const buf = fs.readFileSync(fullPath);
              const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
              files.push({ path: relPath, sha256, size: buf.byteLength });
            }
          };

          walk(distDir);
          files.sort((a, b) => a.path.localeCompare(b.path));

          const compositeHash = crypto
            .createHash('sha256')
            .update(files.map((f) => `${f.path}:${f.sha256}:${f.size}`).join('\n'))
            .digest('hex');
          const shortHash = compositeHash.slice(0, 12);
          const totalBytes = files.reduce((sum, f) => sum + f.size, 0);

          const manifest = {
            schemaVersion: 1,
            appId: 'net.tahupost.siakad.presisi',
            appName: 'SIAKAD Presisi',
            packageVersion,
            version: `${packageVersion}-${shortHash}`,
            buildHash: compositeHash,
            builtAt: new Date().toISOString(),
            basePath: normalizedBase,
            entry: 'index.html',
            totalBytes,
            files,
          };

          fs.writeFileSync(
            path.resolve(distDir, 'desktop-manifest.json'),
            `${JSON.stringify(manifest, null, 2)}\n`,
            'utf-8',
          );
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(rootDir, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
