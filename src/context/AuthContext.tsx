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
  googleProvider,
  handleFirestoreError,
} from '../lib/firebase';
import { StaffAccount } from '../types/academic';

export type AuthStatus = 'loading' | 'unauthenticated' | 'unauthorized' | 'authorized';

interface AuthContextValue {
  authReady: boolean;
  authStatus: AuthStatus;
  firebaseUser: User | null;
  staffProfile: StaffAccount | null;
  isAdmin: boolean;
  loginError: string | null;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [staffProfile, setStaffProfile] = useState<StaffAccount | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>('loading');
  const [loginError, setLoginError] = useState<string | null>(null);

  const resolveStaffProfile = async (user: User | null) => {
    if (!user || !user.email) {
      setStaffProfile(null);
      setAuthStatus('unauthenticated');
      setAuthReady(true);
      return;
    }

    const emailLower = user.email.trim().toLowerCase();
    const isRootAdmin = emailLower === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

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
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      void resolveStaffProfile(user);
    });
    return unsubscribe;
  }, []);

  const loginWithGoogle = async () => {
    setLoginError(null);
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
    await signOut(auth);
  };

  const refreshProfile = async () => {
    if (firebaseUser) {
      await resolveStaffProfile(firebaseUser);
    }
  };

  const isAdmin =
    staffProfile?.role === 'admin' ||
    firebaseUser?.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

  return (
    <AuthContext.Provider
      value={{
        authReady,
        authStatus,
        firebaseUser,
        staffProfile,
        isAdmin,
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
