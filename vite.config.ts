import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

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

  return {
    base: '/',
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
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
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
