import { FirebaseApp, initializeApp } from 'firebase/app';
import { Auth, getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  Firestore,
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
} from 'firebase/firestore';
import { trackFirestoreRead } from './firestoreUsageTracker';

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

function createFirestoreInstance(app: FirebaseApp, databaseId?: string): Firestore {
  const targetDbId = databaseId || undefined;
  try {
    // Use experimentalForceLongPolling + shorter 20s hanging-GET timeout so proxies,
    // mobile networks, and iframe environments do not fail on the initial WebChannel stream
    // handshake ('Could not reach Cloud Firestore backend [code=unavailable]').
    // Keep memoryLocalCache to avoid IndexedDB primary-lease contention in multi-tab/iframe.
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        experimentalLongPollingOptions: { timeoutSeconds: 20 },
        localCache: memoryLocalCache(),
      },
      targetDbId,
    );
  } catch {
    return targetDbId ? getFirestore(app, targetDbId) : getFirestore(app);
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
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTestedThisSession = false;

export async function testConnection(): Promise<void> {
  if (!dbInstance || connectionTestedThisSession) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  connectionTestedThisSession = true;
  try {
    trackFirestoreRead('Auth & Profil', 'testConnection', 1, 'test/connection');
    await getDocFromServer(doc(dbInstance, 'test', 'connection'));
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      connectionTestedThisSession = false;
      console.warn(
        'Koneksi awal ke Cloud Firestore belum merespons. Aplikasi akan mencoba menghubungkan ulang saat jaringan tersedia.',
      );
    }
  }
}

if (typeof window !== 'undefined' && dbInstance) {
  window.addEventListener('online', () => {
    if (!dbInstance) return;
    void enableNetwork(dbInstance)
      .then(() => testConnection())
      .catch(() => {
        // Ignore transient reconnect error; next operation will retry
      });
  });
}

void testConnection();
