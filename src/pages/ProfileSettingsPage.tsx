import { LogOut, Moon, Save, Sun, User as UserIcon } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatUserFriendlyError } from '../services/firebase';
import { formatTimestamp } from '../services/firestoreService';
import type { ThemePreference } from '../types/novexa';

interface ProfileSettingsPageProps {
  section: 'profile' | 'settings';
  loggingOut?: boolean;
  onRequestLogout: () => void;
}

export function ProfileSettingsPage({
  section,
  loggingOut = false,
  onRequestLogout,
}: ProfileSettingsPageProps) {
  const { user, profile, theme, updateUserSettings } = useAuth();
  const { showToast } = useToast();

  const [name, setName] = useState(profile?.name || user?.displayName || '');
  const [selectedTheme, setSelectedTheme] = useState<ThemePreference>(theme);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingTheme, setSavingTheme] = useState(false);

  useEffect(() => {
    setName(profile?.name || user?.displayName || '');
    setSelectedTheme(profile?.themePreference || theme);
  }, [profile, user, theme]);

  const isBusy = savingProfile || savingTheme;

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (isBusy) return;

    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      showToast('Display name must be at least 2 characters.', 'error');
      return;
    }

    setSavingProfile(true);
    try {
      await updateUserSettings({ name: trimmedName, themePreference: selectedTheme });
      showToast('Profile and preferences saved.', 'success');
    } catch (err) {
      showToast(formatUserFriendlyError(err, 'Failed to update profile.'), 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleThemeSwitch = async (nextTheme: ThemePreference) => {
    if (isBusy || nextTheme === selectedTheme) return;

    const previousTheme = selectedTheme;
    setSelectedTheme(nextTheme);
    setSavingTheme(true);
    try {
      await updateUserSettings({ themePreference: nextTheme });
      showToast(`Theme switched to ${nextTheme === 'dark' ? 'Dark Navy' : 'Light'} mode.`, 'success');
    } catch (err) {
      setSelectedTheme(previousTheme);
      showToast(formatUserFriendlyError(err, 'Could not persist theme setting.'), 'error');
    } finally {
      setSavingTheme(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6 sm:p-8">
        <div className="flex items-center gap-4 pb-6 mb-6 border-b border-slate-200 dark:border-slate-800">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-cyan-600 text-lg font-bold text-white">
            <UserIcon className="h-6 w-6" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              {section === 'profile' ? 'User Profile' : 'Workspace Settings'}
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Manage your account identity, appearance preference, and active session.
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveProfile} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label
                htmlFor="profile-name"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Full Name
              </label>
              <input
                id="profile-name"
                type="text"
                value={name}
                disabled={savingProfile}
                onChange={(e) => setName(e.target.value)}
                maxLength={120}
                required
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060918] px-4 py-2.5 text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none disabled:opacity-60"
              />
            </div>

            <div>
              <label
                htmlFor="profile-email"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Email Address
              </label>
              <input
                id="profile-email"
                type="email"
                value={profile?.email || user?.email || ''}
                disabled
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/60 px-4 py-2.5 text-sm text-slate-500 dark:text-slate-400 cursor-not-allowed"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-2 text-xs text-slate-500 dark:text-slate-400">
            <div>
              <span className="font-medium text-slate-700 dark:text-slate-300">Account ID: </span>
              <span className="font-mono">{user?.uid}</span>
            </div>
            <div>
              <span className="font-medium text-slate-700 dark:text-slate-300">Member Since: </span>
              <span className="font-mono tabular-nums">
                {profile?.createdAt ? formatTimestamp(profile.createdAt) : 'Active Session'}
              </span>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={isBusy}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <Save className="h-4 w-4" />
              {savingProfile ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </section>

      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6 sm:p-8">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-1">
          Theme Preference
        </h3>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-5">
          Choose how NOVEXA renders across your workspace.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleThemeSwitch('dark')}
            className={`flex items-center gap-3 rounded-xl border p-4 text-left transition-colors disabled:opacity-60 cursor-pointer ${
              selectedTheme === 'dark'
                ? 'border-indigo-500 bg-indigo-600/10 dark:bg-indigo-500/15'
                : 'border-slate-200 dark:border-slate-800 hover:border-slate-400'
            }`}
          >
            <Moon className="h-5 w-5 text-indigo-400 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Dark Navy (Default)
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Deep navy surfaces with indigo and cyan accents
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleThemeSwitch('light')}
            className={`flex items-center gap-3 rounded-xl border p-4 text-left transition-colors disabled:opacity-60 cursor-pointer ${
              selectedTheme === 'light'
                ? 'border-indigo-500 bg-indigo-600/10'
                : 'border-slate-200 dark:border-slate-800 hover:border-slate-400'
            }`}
          >
            <Sun className="h-5 w-5 text-amber-500 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">Crisp Light</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                High-contrast slate surfaces for bright environments
              </p>
            </div>
          </button>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6 flex items-center justify-between gap-4">
        <div>
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Sign Out
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            End your authenticated session on this device.
          </p>
        </div>
        <button
          type="button"
          disabled={loggingOut}
          onClick={onRequestLogout}
          className="inline-flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
        >
          <LogOut className="h-4 w-4" />
          {loggingOut ? 'Signing out...' : 'Logout'}
        </button>
      </section>
    </div>
  );
}
