import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  OperationType,
  auth,
  db,
  firebaseInitError,
  googleProvider,
  handleFirestoreError,
  isFirebaseConfigured,
} from '../lib/firebase';
import { StaffAccount } from '../types/academic';

export type AuthStatus = 'loading' | 'unauthenticated' | 'unauthorized' | 'authorized';
export type AdminViewMode = 'admin' | 'guru';

interface AuthContextValue {
  authReady: boolean;
  authStatus: AuthStatus;
  firebaseUser: User | null;
  staffProfile: StaffAccount | null;
  isAdmin: boolean;
  isActualAdmin: boolean;
  adminViewMode: AdminViewMode;
  setAdminViewMode: (mode: AdminViewMode) => void;
  isConfigured: boolean;
  configError: string | null;
  loginError: string | null;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function getAdminViewModeStorageKey(email?: string | null): string {
  const norm = (email || 'default').trim().toLowerCase();
  return `siakad_admin_view_mode_${norm}`;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [staffProfile, setStaffProfile] = useState<StaffAccount | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>('loading');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [adminViewMode, setAdminViewModeState] = useState<AdminViewMode>('admin');

  const isConfigured = isFirebaseConfigured && !firebaseInitError && Boolean(auth && db);

  const resolveStaffProfile = async (user: User | null) => {
    if (!user || !user.email || !db) {
      setStaffProfile(null);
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
      const staffRef = doc(db, 'staffAccounts', emailLower);
      const staffSnap = await getDoc(staffRef);

      if (staffSnap.exists()) {
        const data = staffSnap.data() as Omit<StaffAccount, 'id'>;
        if (data.active || isRootAdmin) {
          setStaffProfile({
            id: staffSnap.id,
            ...data,
            role: isRootAdmin ? 'admin' : data.role,
            active: isRootAdmin ? true : data.active,
            canAccessAllClasses: isRootAdmin ? true : data.canAccessAllClasses,
          });
          setAuthStatus('authorized');
        } else {
          setStaffProfile(null);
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
        await setDoc(doc(db, 'admins', user.uid), {
          email: emailLower,
          displayName: newAdminProfile.displayName,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setStaffProfile({ id: emailLower, ...newAdminProfile });
        setAuthStatus('authorized');
      } else {
        setStaffProfile(null);
        setAuthStatus('unauthorized');
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
        setStaffProfile(null);
        setAuthStatus('unauthorized');
      } else {
        handleFirestoreError(err, OperationType.GET, `staffAccounts/${emailLower}`);
      }
    } finally {
      setAuthReady(true);
    }
  };

  useEffect(() => {
    if (!isConfigured || !auth) {
      setStaffProfile(null);
      setAuthStatus('unauthenticated');
      setAuthReady(true);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      void resolveStaffProfile(user);
    });
    return unsubscribe;
  }, [isConfigured]);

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
    if (!auth) return;
    await signOut(auth);
  };

  const refreshProfile = async () => {
    if (firebaseUser) {
      await resolveStaffProfile(firebaseUser);
    }
  };

  const isActualAdmin =
    staffProfile?.role === 'admin' ||
    firebaseUser?.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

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

  const isAdmin = isActualAdmin && adminViewMode === 'admin';

  return (
    <AuthContext.Provider
      value={{
        authReady,
        authStatus,
        firebaseUser,
        staffProfile,
        isAdmin,
        isActualAdmin,
        adminViewMode,
        setAdminViewMode,
        isConfigured,
        configError: firebaseInitError,
        loginError,
        loginWithGoogle,
        logout,
        refreshProfile,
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
