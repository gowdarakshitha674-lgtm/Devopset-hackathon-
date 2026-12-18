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
  useState,
  type ReactNode,
} from 'react';
import { auth, googleProvider } from '../services/firebase';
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
  const msg = err instanceof Error ? err.message : 'Authentication error.';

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
      return 'Sign-in window was closed before completing.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled in the Firebase console yet. You can enable it under Authentication > Sign-in method, or use Google Sign-In.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a moment and try again.';
    default:
      return msg;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [theme, setTheme] = useState<ThemePreference>('dark');

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        try {
          const userProf = await ensureUserProfile({
            uid: firebaseUser.uid,
            name:
              firebaseUser.displayName ||
              firebaseUser.email?.split('@')[0] ||
              'NOVEXA User',
            email: firebaseUser.email || 'user@novexa.app',
          });
          setProfile(userProf);
          setTheme(userProf.themePreference || 'dark');
        } catch (err) {
          console.error('Failed to load user profile:', err);
        }
      } else {
        setProfile(null);
      }
      setAuthReady(true);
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
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    if (name.trim()) {
      await updateProfile(cred.user, { displayName: name.trim() });
    }
    const createdProfile = await ensureUserProfile({
      uid: cred.user.uid,
      name: name.trim(),
      email: email.trim(),
    });
    setProfile(createdProfile);
  }, []);

  const logout = useCallback(async () => {
    await signOut(auth);
  }, []);

  const setThemeLocal = useCallback((nextTheme: ThemePreference) => {
    setTheme(nextTheme);
  }, []);

  const updateUserSettings = useCallback(
    async (updates: { name?: string; themePreference?: ThemePreference }) => {
      if (!user) return;
      if (updates.themePreference) {
        setTheme(updates.themePreference);
      }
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
    },
    [user],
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
