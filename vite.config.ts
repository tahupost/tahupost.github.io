import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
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
            'SIAKAD Presisi — Sistem informasi akademik sekolah untuk kelola data induk, asesmen, daftar hadir, evaluasi belajar, nilai rapor, dan ekspor Excel.',
          lang: 'id',
          dir: 'ltr',
          start_url: normalizedBase,
          scope: normalizedBase,
          display: 'standalone',
          display_override: ['window-controls-overlay', 'standalone', 'minimal-ui'],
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
