import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { auth, formatUserFriendlyError, googleProvider } from '../services/firebase';
import { ensureUserProfile, updateUserProfileRecord } from '../services/firestoreService';
import type { ThemePreference, UserProfile } from '../types/novexa';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  theme: ThemePreference;
  signInWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  updateUserSettings: (updates: { name?: string; themePreference?: ThemePreference }) => Promise<void>;
  setThemeLocal: (theme: ThemePreference) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function applyThemeToDocument(theme: ThemePreference) {
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

export function mapAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: string }).code)
      : '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Sign-in window was closed before completing.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Please allow popups for this site and try again.';
    case 'auth/network-request-failed':
      return 'Network error while signing in. Please check your internet connection and try again.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact support for assistance.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled in Firebase Authentication yet. Enable it under Authentication > Sign-in method, or use Google Sign-In.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a moment and try again.';
    default:
      return formatUserFriendlyError(err, 'Unable to complete authentication. Please try again.');
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [theme, setTheme] = useState<ThemePreference>('dark');

  const pendingSignupNameRef = useRef<string | null>(null);
  const authSeqRef = useRef(0);

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      const seq = ++authSeqRef.current;
      setUser(firebaseUser);

      if (firebaseUser) {
        try {
          const preferredName =
            pendingSignupNameRef.current ||
            firebaseUser.displayName ||
            firebaseUser.email?.split('@')[0] ||
            'NOVEXA User';
          const userProf = await ensureUserProfile({
            uid: firebaseUser.uid,
            name: preferredName,
            email: firebaseUser.email || 'user@novexa.app',
          });
          if (authSeqRef.current !== seq) return;
          setProfile(userProf);
          setTheme(userProf.themePreference || 'dark');
        } catch (err) {
          console.error('Failed to load user profile:', formatUserFriendlyError(err, 'Profile load error'));
        }
      } else {
        setProfile(null);
      }

      if (authSeqRef.current === seq) {
        setAuthReady(true);
      }
    });

    return unsubscribe;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleProvider);
  }, []);

  const loginWithEmail = useCallback(async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  }, []);

  const registerWithEmail = useCallback(async (name: string, email: string, password: string) => {
    const trimmedName = name.trim();
    pendingSignupNameRef.current = trimmedName || null;
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (trimmedName) {
        await updateProfile(cred.user, { displayName: trimmedName });
      }
      const createdProfile = await ensureUserProfile({
        uid: cred.user.uid,
        name: trimmedName || email.trim().split('@')[0] || 'NOVEXA User',
        email: email.trim(),
      });
      setProfile(createdProfile);
    } finally {
      pendingSignupNameRef.current = null;
    }
  }, []);

  const logout = useCallback(async () => {
    pendingSignupNameRef.current = null;
    await signOut(auth);
  }, []);

  const setThemeLocal = useCallback((nextTheme: ThemePreference) => {
    setTheme(nextTheme);
  }, []);

  const updateUserSettings = useCallback(
    async (updates: { name?: string; themePreference?: ThemePreference }) => {
      if (!user) return;
      const previousTheme = theme;
      const nextTheme = updates.themePreference;

      if (nextTheme) {
        setTheme(nextTheme);
      }

      try {
        if (updates.name && updates.name.trim()) {
          await updateProfile(user, { displayName: updates.name.trim() });
        }
        await updateUserProfileRecord(user.uid, updates);
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                name: updates.name ? updates.name.trim() : prev.name,
                themePreference: updates.themePreference ?? prev.themePreference,
              }
            : prev,
        );
      } catch (err) {
        if (nextTheme) {
          setTheme(previousTheme);
        }
        throw err;
      }
    },
    [user, theme],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        theme,
        signInWithGoogle,
        loginWithEmail,
        registerWithEmail,
        logout,
        updateUserSettings,
        setThemeLocal,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
