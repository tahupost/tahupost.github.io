import { FirebaseApp, initializeApp } from 'firebase/app';
import { Auth, getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  Firestore,
  clearIndexedDbPersistence,
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
} from 'firebase/firestore';
import { clearAllFirestoreCache } from './firestoreCache';
import { trackFirestoreRead } from './firestoreUsageTracker';
import {
  OFFLINE_DELETED_TOAST_MESSAGE,
  OFFLINE_SAVED_TOAST_MESSAGE,
  clearNetworkFailureSignal,
  emitSyncToast,
  hasAnyPendingWritesRuntime,
  markWriteQueued,
  markWriteSettled,
  recordSuccessfulServerSync,
  reportNetworkFailure,
} from './syncRuntime';

const firebaseConfig = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY || '').trim(),
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim(),
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID || '').trim(),
  storageBucket: (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '').trim(),
  messagingSenderId: (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
  appId: (import.meta.env.VITE_FIREBASE_APP_ID || '').trim(),
  firestoreDatabaseId: (import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || '').trim(),
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId,
);

let appInstance: FirebaseApp | null = null;
let dbInstance: Firestore | null = null;
let authInstance: Auth | null = null;
let providerInstance: GoogleAuthProvider | null = null;
let initError: string | null = null;
let persistentCacheEnabled = false;

function createFirestoreInstance(app: FirebaseApp, databaseId?: string): Firestore {
  const targetDbId = databaseId || undefined;
  try {
    // Multi-tab IndexedDB persistent cache + auto-detect long-polling for proxy/mobile resilience.
    // Auto-detect avoids 10s forced-long-polling stalls on healthy connections while falling back when needed.
    // Never call disableNetwork() automatically — let the Firestore SDK manage auto-reconnect.
    const instance = initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        experimentalLongPollingOptions: { timeoutSeconds: 20 },
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      targetDbId,
    );
    persistentCacheEnabled = true;
    return instance;
  } catch (persistentErr) {
    console.warn(
      'IndexedDB persistent cache tidak tersedia di lingkungan browser ini, beralih ke cache memori:',
      persistentErr,
    );
    persistentCacheEnabled = false;
    try {
      return initializeFirestore(
        app,
        {
          experimentalAutoDetectLongPolling: true,
          experimentalLongPollingOptions: { timeoutSeconds: 20 },
          localCache: memoryLocalCache(),
        },
        targetDbId,
      );
    } catch {
      return targetDbId ? getFirestore(app, targetDbId) : getFirestore(app);
    }
  }
}

if (isFirebaseConfigured) {
  try {
    appInstance = initializeApp(firebaseConfig);
    dbInstance = createFirestoreInstance(appInstance, firebaseConfig.firestoreDatabaseId);
    authInstance = getAuth(appInstance);
    providerInstance = new GoogleAuthProvider();
    providerInstance.setCustomParameters({ prompt: 'select_account' });
  } catch (err) {
    initError =
      err instanceof Error
        ? err.message
        : 'Gagal menginisialisasi konfigurasi Firebase.';
    dbInstance = null;
    authInstance = null;
    providerInstance = null;
  }
}

export const firebaseInitError = initError;
export const isPersistentCacheActive = persistentCacheEnabled;
export const db = dbInstance as Firestore;
export const auth = authInstance as Auth;
export const googleProvider = providerInstance as GoogleAuthProvider;

export const BOOTSTRAPPED_ADMIN_EMAIL = 'astohuwawei@gmail.com';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function isFirestoreOfflineError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  return (
    msg.includes('client is offline') ||
    msg.includes('could not reach cloud firestore backend') ||
    msg.includes('network-request-failed') ||
    code === 'unavailable' ||
    code === 'firestore/unavailable'
  );
}

export function isFirestorePermissionError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  return (
    msg.includes('missing or insufficient permissions') ||
    code === 'permission-denied' ||
    code === 'firestore/permission-denied'
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const currentUser = authInstance?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  if (isFirestoreOfflineError(error)) {
    reportNetworkFailure();
    console.warn('Firestore Offline:', JSON.stringify(errInfo));
  } else {
    console.error('Firestore Error:', JSON.stringify(errInfo));
  }
  throw new Error(JSON.stringify(errInfo));
}

export interface SafeSaveDocOptions {
  timeoutMs?: number;
  silentToast?: boolean;
  operation?: 'save' | 'delete';
  toastMessage?: string;
  onQueuedOffline?: () => void;
}

export interface SafeSaveDocResult<T> {
  queuedOffline: boolean;
  value?: T;
}

/**
 * Anti-hang Firestore write helper for offline & slow networks.
 * When offline or when server confirmation exceeds timeoutMs (default 2.5s),
 * lets the Firestore SDK keep the write queued in IndexedDB in the background,
 * releases UI loading immediately, and shows the offline-queued toast.
 */
export async function safeSaveDoc<T>(
  writeFn: () => Promise<T>,
  options: SafeSaveDocOptions = {},
): Promise<SafeSaveDocResult<T>> {
  const timeoutMs = options.timeoutMs ?? 2500;
  const resolvedToastMessage =
    options.toastMessage ||
    (options.operation === 'delete'
      ? OFFLINE_DELETED_TOAST_MESSAGE
      : OFFLINE_SAVED_TOAST_MESSAGE);
  const writeId = `w_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

  markWriteQueued(writeId);

  const writePromise = Promise.resolve().then(() => writeFn());

  // Always attach settlement tracking so background queued writes resolve cleanly
  const trackedPromise = writePromise.then(
    (val) => {
      markWriteSettled(writeId, true);
      return val;
    },
    (err) => {
      if (isFirestoreOfflineError(err)) {
        reportNetworkFailure();
      }
      markWriteSettled(writeId, false);
      throw err;
    },
  );

  if (isBrowserOffline) {
    // Prevent unhandled rejection when running purely in background queue
    trackedPromise.catch((err) => {
      console.warn('Antrean tulis latar belakang mengalami kendala:', err);
    });
    options.onQueuedOffline?.();
    if (!options.silentToast) {
      emitSyncToast(resolvedToastMessage, 'offline_queued');
    }
    return { queuedOffline: true };
  }

  let timerId: number | null = null;
  const TIMEOUT_SENTINEL = Symbol('SAFE_SAVE_TIMEOUT');

  try {
    const raceResult = await Promise.race([
      trackedPromise,
      new Promise<typeof TIMEOUT_SENTINEL>((resolve) => {
        timerId = window.setTimeout(() => resolve(TIMEOUT_SENTINEL), timeoutMs);
      }),
    ]);

    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }

    if (raceResult === TIMEOUT_SENTINEL) {
      // Keep write running in background (Firestore IndexedDB queue will auto-sync)
      trackedPromise.catch((err) => {
        console.warn('Tulis Firestore yang sempat tertunda selesai dengan error:', err);
      });
      options.onQueuedOffline?.();
      if (!options.silentToast) {
        emitSyncToast(resolvedToastMessage, 'offline_queued');
      }
      return { queuedOffline: true };
    }

    return { queuedOffline: false, value: raceResult };
  } catch (err) {
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
    throw err;
  }
}

/**
 * Safe IndexedDB persistence cleaner.
 * Refuses to clear if there are still pending writes in the local queue.
 */
export async function safeClearIndexedDbPersistence(options?: {
  hasPendingWrites?: boolean;
}): Promise<{ cleared: boolean; reason?: string }> {
  const hasPending =
    options?.hasPendingWrites === true || hasAnyPendingWritesRuntime();
  if (hasPending) {
    return {
      cleared: false,
      reason:
        'Tidak dapat menghapus cache lokal karena masih ada perubahan yang menunggu sinkronisasi ke server.',
    };
  }

  clearAllFirestoreCache();

  if (!dbInstance) {
    return { cleared: true };
  }

  try {
    await terminate(dbInstance);
    await clearIndexedDbPersistence(dbInstance);
    return { cleared: true };
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code === 'failed-precondition') {
      return {
        cleared: false,
        reason:
          'Tutup tab SIAKAD lainnya terlebih dahulu sebelum menghapus cache IndexedDB lokal.',
      };
    }
    return {
      cleared: false,
      reason:
        err instanceof Error
          ? err.message
          : 'Gagal membersihkan cache IndexedDB lokal.',
    };
  }
}

let connectionTestedThisSession = false;

export async function testConnection(): Promise<void> {
  if (!dbInstance || connectionTestedThisSession) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  connectionTestedThisSession = true;
  try {
    trackFirestoreRead('Auth & Profil', 'testConnection', 1, 'test/connection');
    await getDocFromServer(doc(dbInstance, 'test', 'connection'));
    recordSuccessfulServerSync();
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      connectionTestedThisSession = false;
      reportNetworkFailure();
      console.warn(
        'Koneksi awal ke Cloud Firestore belum merespons. Aplikasi akan mencoba menghubungkan ulang saat jaringan tersedia.',
      );
    } else if (isFirestorePermissionError(error)) {
      // Server responded (with expected deny on test/connection), so backend is reachable.
      clearNetworkFailureSignal();
    }
  }
}

if (typeof window !== 'undefined' && dbInstance) {
  window.addEventListener('online', () => {
    // Let the Firestore SDK handle auto-reconnect natively; only run a lightweight check
    void testConnection();
  });
}

void testConnection();
