import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromCache,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  auth,
  db,
  firebaseInitError,
  googleProvider,
  isFirebaseConfigured,
  isFirestoreOfflineError,
  isFirestorePermissionError,
} from '../lib/firebase';
import { clearAllFirestoreCache, syncCacheScopeUid } from '../lib/firestoreCache';
import {
  flushPendingTelemetryNow,
  setTelemetryAuthUser,
  trackFirestoreRead,
  trackFirestoreWrite,
} from '../lib/firestoreUsageTracker';
import { recordUserLogin, setAuditActorContext } from '../services/academicService';
import {
  OperatorFeatureKey,
  StaffAccount,
  resolveOperatorFeatures,
} from '../types/academic';

export type AuthStatus =
  | 'loading'
  | 'unauthenticated'
  | 'unauthorized'
  | 'connection_error'
  | 'authorized';
export type AdminViewMode = 'admin' | 'guru';
export type OperatorViewMode = 'operator' | 'guru';

interface AuthContextValue {
  authReady: boolean;
  authStatus: AuthStatus;
  firebaseUser: User | null;
  staffProfile: StaffAccount | null;
  isAdmin: boolean;
  isActualAdmin: boolean;
  isOperator: boolean;
  isActualOperator: boolean;
  operatorFeatures: OperatorFeatureKey[];
  canManageMasterData: boolean;
  canViewTeacherClasses: boolean;
  canManageReportCardFormats: boolean;
  canManageExcelFormats: boolean;
  canManageExamSchedules: boolean;
  canManageGradingPolicy: boolean;
  canManageGradingLockOverrides: boolean;
  canViewGlobalHistory: boolean;
  canManageAccounts: boolean;
  canViewDbMonitor: boolean;
  canSendNotifications: boolean;
  canUseTeachingWorkspace: boolean;
  canUseTeachingClasses: boolean;
  canUseTeachingGrades: boolean;
  canUseTeachingAttendance: boolean;
  canUseTeachingCombined: boolean;
  canUseTeachingReportCard: boolean;
  canUseTeachingExcel: boolean;
  canUseTeachingShare: boolean;
  adminViewMode: AdminViewMode;
  setAdminViewMode: (mode: AdminViewMode) => void;
  operatorViewMode: OperatorViewMode;
  setOperatorViewMode: (mode: OperatorViewMode) => void;
  isConfigured: boolean;
  configError: string | null;
  loginError: string | null;
  connectionError: string | null;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  profileRefreshing: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function getAdminViewModeStorageKey(email?: string | null): string {
  const norm = (email || 'default').trim().toLowerCase();
  return `siakad_admin_view_mode_${norm}`;
}

function getOperatorViewModeStorageKey(email?: string | null): string {
  const norm = (email || 'default').trim().toLowerCase();
  return `siakad_operator_view_mode_${norm}`;
}

async function fetchStaffDocResilient(emailLower: string) {
  const staffRef = doc(db, 'staffAccounts', emailLower);

  // When offline at startup, read immediately from persistent IndexedDB cache
  // so teachers can open the workspace without waiting for a network timeout.
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    try {
      const cachedSnap = await getDocFromCache(staffRef);
      if (cachedSnap.exists()) {
        return cachedSnap;
      }
    } catch {
      // Fall through to standard getDoc attempt
    }
  }

  const retryDelaysMs = [700, 1600];
  let lastErr: unknown;

  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
    try {
      if (attempt > 0) {
        await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt - 1]));
      }
      trackFirestoreRead(
        'Auth & Profil',
        attempt === 0 ? 'fetchStaffProfile' : 'fetchStaffProfileRetry',
        1,
        `staffAccounts/${emailLower}`,
      );
      return await getDoc(staffRef);
    } catch (err) {
      lastErr = err;
      if (!isFirestoreOfflineError(err)) {
        throw err;
      }
      // On offline error, check IndexedDB cache immediately before retrying
      try {
        const cachedSnap = await getDocFromCache(staffRef);
        if (cachedSnap.exists()) {
          return cachedSnap;
        }
      } catch {
        // Cache miss
      }
    }
  }

  throw lastErr;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [staffProfile, setStaffProfile] = useState<StaffAccount | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>('loading');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [adminViewMode, setAdminViewModeState] = useState<AdminViewMode>('admin');
  const [operatorViewMode, setOperatorViewModeState] = useState<OperatorViewMode>('operator');
  const [profileRefreshing, setProfileRefreshing] = useState(false);

  const isConfigured = isFirebaseConfigured && !firebaseInitError && Boolean(auth && db);

  const resolveStaffProfile = useCallback(async (user: User | null) => {
    syncCacheScopeUid(user?.uid);
    if (!user || !user.email || !db) {
      setStaffProfile(null);
      setConnectionError(null);
      setAuthStatus('unauthenticated');
      setAuthReady(true);
      return;
    }

    const emailLower = user.email.trim().toLowerCase();
    const isRootAdmin = emailLower === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

    try {
      const savedMode = localStorage.getItem(getAdminViewModeStorageKey(emailLower));
      setAdminViewModeState(savedMode === 'guru' ? 'guru' : 'admin');
    } catch {
      setAdminViewModeState('admin');
    }
    try {
      const savedOpMode = localStorage.getItem(getOperatorViewModeStorageKey(emailLower));
      setOperatorViewModeState(savedOpMode === 'guru' ? 'guru' : 'operator');
    } catch {
      setOperatorViewModeState('operator');
    }

    setConnectionError(null);

    try {
      const staffRef = doc(db, 'staffAccounts', emailLower);
      const staffSnap = await fetchStaffDocResilient(emailLower);

      if (staffSnap.exists()) {
        const data = staffSnap.data() as Omit<StaffAccount, 'id'>;
        if (data.active || isRootAdmin) {
          const resolved: StaffAccount = {
            id: staffSnap.id,
            ...data,
            role: isRootAdmin ? 'admin' : data.role,
            active: isRootAdmin ? true : data.active,
            canAccessAllClasses: isRootAdmin ? true : data.canAccessAllClasses,
          };
          setStaffProfile(resolved);
          setAuditActorContext({
            role: resolved.role,
            displayName: resolved.displayName || user.displayName || emailLower,
            email: emailLower,
          });
          setAuthStatus('authorized');
          const logSessionKey = `siakad_login_logged_${user.uid}`;
          if (!sessionStorage.getItem(logSessionKey)) {
            sessionStorage.setItem(logSessionKey, '1');
            void recordUserLogin({
              userId: user.uid,
              email: emailLower,
              displayName: resolved.displayName || user.displayName || emailLower,
              role: resolved.role,
              provider: user.providerData?.[0]?.providerId || 'google.com',
            });
          }
        } else {
          setStaffProfile(null);
          setAuditActorContext(null);
          setAuthStatus('unauthorized');
        }
      } else if (isRootAdmin) {
        const newAdminProfile: Omit<StaffAccount, 'id'> = {
          email: emailLower,
          displayName: user.displayName?.slice(0, 100) || 'Administrator Utama',
          nip: '',
          role: 'admin',
          active: true,
          canAccessAllClasses: true,
          allowedClassIds: [],
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        await setDoc(staffRef, newAdminProfile);
        trackFirestoreWrite('Auth & Profil', 'bootstrapAdminStaffDoc', 1, `staffAccounts/${emailLower}`);
        await setDoc(doc(db, 'admins', user.uid), {
          email: emailLower,
          displayName: newAdminProfile.displayName,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        trackFirestoreWrite('Auth & Profil', 'bootstrapAdminDoc', 1, `admins/${user.uid}`);
        const resolvedAdmin: StaffAccount = { id: emailLower, ...newAdminProfile };
        setStaffProfile(resolvedAdmin);
        setAuditActorContext({
          role: 'admin',
          displayName: resolvedAdmin.displayName,
          email: emailLower,
        });
        setAuthStatus('authorized');
        const logSessionKey = `siakad_login_logged_${user.uid}`;
        if (!sessionStorage.getItem(logSessionKey)) {
          sessionStorage.setItem(logSessionKey, '1');
          void recordUserLogin({
            userId: user.uid,
            email: emailLower,
            displayName: resolvedAdmin.displayName,
            role: 'admin',
            provider: user.providerData?.[0]?.providerId || 'google.com',
          });
        }
      } else {
        setStaffProfile(null);
        setAuditActorContext(null);
        setAuthStatus('unauthorized');
      }
    } catch (err) {
      if (isFirestorePermissionError(err)) {
        setStaffProfile(null);
        setConnectionError(null);
        setAuthStatus('unauthorized');
      } else if (isFirestoreOfflineError(err)) {
        console.warn('Firestore offline saat memuat profil staf:', err);
        setStaffProfile(null);
        setConnectionError(
          'Tidak dapat terhubung ke server Cloud Firestore. Periksa koneksi internet atau jaringan Anda, lalu coba hubungkan ulang.',
        );
        setAuthStatus('connection_error');
      } else {
        console.error('Gagal memverifikasi profil staf:', err);
        setStaffProfile(null);
        setConnectionError(
          err instanceof Error
            ? `Kendala koneksi saat memuat profil akun: ${err.message}`
            : 'Kendala koneksi saat memuat profil akun. Silakan coba lagi.',
        );
        setAuthStatus('connection_error');
      }
    } finally {
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    if (!isConfigured || !auth) {
      setStaffProfile(null);
      setConnectionError(null);
      setAuthStatus('unauthenticated');
      setAuthReady(true);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setTelemetryAuthUser(user);
      void resolveStaffProfile(user);
    });
    return unsubscribe;
  }, [isConfigured, resolveStaffProfile]);

  useEffect(() => {
    if (authStatus !== 'connection_error' || !firebaseUser) return;
    const handleOnline = () => {
      void resolveStaffProfile(firebaseUser);
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [authStatus, firebaseUser, resolveStaffProfile]);

  const loginWithGoogle = async () => {
    setLoginError(null);
    if (!isConfigured || !auth || !googleProvider) {
      setLoginError(
        firebaseInitError ||
          'Konfigurasi Firebase belum diisi pada build ini (VITE_FIREBASE_*).',
      );
      return;
    }
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Gagal masuk dengan akun Google.';
      if (!message.includes('popup-closed-by-user')) {
        setLoginError(message);
      }
    }
  };

  const logout = async () => {
    setLoginError(null);
    setConnectionError(null);
    if (firebaseUser?.uid) {
      sessionStorage.removeItem(`siakad_login_logged_${firebaseUser.uid}`);
    }
    try {
      sessionStorage.removeItem('siakad_active_tab');
      sessionStorage.removeItem('siakad_master_subtab');
      sessionStorage.removeItem('siakad_grades_viewmode');
      sessionStorage.removeItem('siakad_history_subtab');
      sessionStorage.removeItem('siakad_monitor_subtab');
      localStorage.removeItem('siakad_active_tab');
    } catch {
      // ignore storage errors
    }
    if (typeof navigator === 'undefined' || navigator.onLine) {
      await Promise.race([
        flushPendingTelemetryNow(true),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]).catch(() => {});
    }
    setTelemetryAuthUser(null);
    setAuditActorContext(null);
    clearAllFirestoreCache();
    syncCacheScopeUid(null);
    if (!auth) return;
    await signOut(auth);
  };

  const refreshProfile = async () => {
    if (!firebaseUser) return;
    if (authStatus === 'authorized') {
      setProfileRefreshing(true);
      try {
        await resolveStaffProfile(firebaseUser);
      } finally {
        setProfileRefreshing(false);
      }
    } else {
      setAuthStatus('loading');
      await resolveStaffProfile(firebaseUser);
    }
  };

  const isActualAdmin =
    staffProfile?.role === 'admin' ||
    firebaseUser?.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
  const isActualOperator = !isActualAdmin && staffProfile?.role === 'operator';
  const actualOperatorFeatures = isActualOperator ? resolveOperatorFeatures(staffProfile) : [];
  const operatorCanSwitchToGuru = isActualOperator;
  const effectiveOperatorViewMode: OperatorViewMode =
    isActualOperator && operatorCanSwitchToGuru ? operatorViewMode : 'operator';

  const setAdminViewMode = (mode: AdminViewMode) => {
    if (!isActualAdmin) return;
    setAdminViewModeState(mode);
    try {
      const key = getAdminViewModeStorageKey(staffProfile?.email || firebaseUser?.email);
      localStorage.setItem(key, mode);
    } catch {
      // ignore storage errors
    }
  };

  const setOperatorViewMode = (mode: OperatorViewMode) => {
    if (!isActualOperator) return;
    if (mode === 'guru' && !operatorCanSwitchToGuru) return;
    setOperatorViewModeState(mode);
    try {
      const key = getOperatorViewModeStorageKey(staffProfile?.email || firebaseUser?.email);
      localStorage.setItem(key, mode);
    } catch {
      // ignore storage errors
    }
  };

  const isAdmin = isActualAdmin && adminViewMode === 'admin';
  const isOperator = isActualOperator && effectiveOperatorViewMode === 'operator';
  const operatorFeatures = isOperator ? actualOperatorFeatures : [];

  const hasOperatorMasterAccess =
    operatorFeatures.includes('master_classes') ||
    operatorFeatures.includes('master_subjects') ||
    operatorFeatures.includes('master_students') ||
    operatorFeatures.includes('master_merge');

  const canManageMasterData = isAdmin || (isOperator && hasOperatorMasterAccess);
  const canViewTeacherClasses =
    isAdmin || (isOperator && operatorFeatures.includes('teacher_classes'));
  const canManageReportCardFormats =
    isAdmin || (isOperator && operatorFeatures.includes('report_card_formats'));
  const canManageExcelFormats =
    isAdmin || (isOperator && operatorFeatures.includes('excel_formats'));
  const canManageExamSchedules =
    isAdmin || (isOperator && operatorFeatures.includes('exam_schedules'));
  const canManageGradingPolicy =
    isAdmin || (isOperator && operatorFeatures.includes('grading_policy'));
  const canManageGradingLockOverrides =
    isAdmin || (isOperator && operatorFeatures.includes('grading_lock_overrides'));
  const canViewGlobalHistory =
    isAdmin || (isOperator && operatorFeatures.includes('global_history'));
  const canManageAccounts =
    isAdmin || (isOperator && operatorFeatures.includes('manage_accounts'));
  const canViewDbMonitor =
    isAdmin || (isOperator && operatorFeatures.includes('db_monitor'));
  const canSendNotifications =
    isAdmin || (isOperator && operatorFeatures.includes('send_notifications'));

  // Ruang Kerja Mengajar (modul akademik dasar) tersedia untuk seluruh pengguna terdaftar (Admin, Operator, Guru)
  const canUseTeachingClasses = true;
  const canUseTeachingGrades = true;
  const canUseTeachingAttendance = true;
  const canUseTeachingCombined = true;
  const canUseTeachingReportCard = true;
  const canUseTeachingExcel = true;
  const canUseTeachingShare = true;
  const canUseTeachingWorkspace = true;

  return (
    <AuthContext.Provider
      value={{
        authReady,
        authStatus,
        firebaseUser,
        staffProfile,
        isAdmin,
        isActualAdmin,
        isOperator,
        isActualOperator,
        operatorFeatures,
        canManageMasterData,
        canViewTeacherClasses,
        canManageReportCardFormats,
        canManageExcelFormats,
        canManageExamSchedules,
        canManageGradingPolicy,
        canManageGradingLockOverrides,
        canViewGlobalHistory,
        canManageAccounts,
        canViewDbMonitor,
        canSendNotifications,
        canUseTeachingWorkspace,
        canUseTeachingClasses,
        canUseTeachingGrades,
        canUseTeachingAttendance,
        canUseTeachingCombined,
        canUseTeachingReportCard,
        canUseTeachingExcel,
        canUseTeachingShare,
        adminViewMode,
        setAdminViewMode,
        operatorViewMode: effectiveOperatorViewMode,
        setOperatorViewMode,
        isConfigured,
        configError: firebaseInitError,
        loginError,
        connectionError,
        loginWithGoogle,
        logout,
        refreshProfile,
        profileRefreshing,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
