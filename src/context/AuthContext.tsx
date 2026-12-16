import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  auth,
  NINJA_ADMIN_EMAIL,
  signInWithGoogle,
  signOutUser,
  upsertUserProfile,
} from '../lib/firebase';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  isNinjaAdmin: boolean;
  authError: string | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        void upsertUserProfile();
      }
    });
    return unsubscribe;
  }, []);

  const signIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Sign-in was cancelled or failed.';
      setAuthError(msg);
    }
  };

  const signOut = async () => {
    setAuthError(null);
    try {
      await signOutUser();
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not sign out cleanly.';
      setAuthError(msg);
    }
  };

  const isNinjaAdmin = Boolean(
    user?.email &&
      user.emailVerified &&
      user.email.toLowerCase() === NINJA_ADMIN_EMAIL.toLowerCase(),
  );

  return (
    <AuthContext.Provider value={{ user, authReady, isNinjaAdmin, authError, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
