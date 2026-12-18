import { useEffect, useState } from 'react';
import { ConfirmDialog } from './components/ConfirmDialog';
import { ErrorBoundary } from './components/ErrorBoundary';
import { NovexaMark } from './components/NovexaLogo';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { DashboardLayout } from './layouts/DashboardLayout';
import { AiAssistantPage } from './pages/AiAssistantPage';
import { AuthPage } from './pages/AuthPage';
import { DashboardHome } from './pages/DashboardHome';
import { HistoryPage } from './pages/HistoryPage';
import { LandingPage } from './pages/LandingPage';
import { ProblemAnalyzerPage } from './pages/ProblemAnalyzerPage';
import { ProfileSettingsPage } from './pages/ProfileSettingsPage';
import { RecommendationsPage } from './pages/RecommendationsPage';
import { SavedSolutionsPage } from './pages/SavedSolutionsPage';
import type {
  AnalysisRecord,
  AppRoute,
  PriorityLevel,
  ProblemCategory,
} from './types/novexa';

const PROTECTED_ROUTES = new Set<AppRoute>([
  'dashboard',
  'assistant',
  'analyzer',
  'recommendations',
  'history',
  'saved',
  'profile',
  'settings',
]);

function NovexaAppShell() {
  const { user, profile, authReady, logout } = useAuth();
  const { showToast } = useToast();

  const [route, setRoute] = useState<AppRoute>('landing');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');

  const [selectedAnalysis, setSelectedAnalysis] = useState<AnalysisRecord | null>(null);
  const [assistantInitialPrompt, setAssistantInitialPrompt] = useState<string | undefined>(
    undefined,
  );
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [analyzerInitialDraft, setAnalyzerInitialDraft] = useState<string | undefined>(undefined);
  const [recommendationDraft, setRecommendationDraft] = useState<{
    title: string;
    description: string;
    category: ProblemCategory;
    priority: PriorityLevel;
  } | null>(null);

  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // Route guard: redirect authenticated users away from auth page, and protect workspace routes
  useEffect(() => {
    if (!authReady) return;
    if (user && route === 'auth') {
      setRoute('dashboard');
    } else if (!user && PROTECTED_ROUTES.has(route)) {
      setRoute('auth');
    }
  }, [authReady, user, route]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#060918] text-slate-200 flex flex-col items-center justify-center gap-4">
        <NovexaMark className="h-10 w-10" />
        <p className="text-sm text-slate-400">Initializing NOVEXA workspace...</p>
      </div>
    );
  }

  const handleConfirmLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      setRoute('landing');
      setSelectedAnalysis(null);
      setActiveConversationId(null);
      showToast('Signed out successfully.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to sign out.', 'error');
    } finally {
      setLoggingOut(false);
      setLogoutConfirmOpen(false);
    }
  };

  if (route === 'landing') {
    return (
      <LandingPage
        isAuthenticated={Boolean(user)}
        onNavigateAuth={(mode) => {
          setAuthMode(mode);
          setRoute('auth');
        }}
        onOpenWorkspace={() => setRoute('dashboard')}
      />
    );
  }

  if (route === 'auth' || !user) {
    return (
      <AuthPage
        initialMode={authMode}
        onBack={() => setRoute('landing')}
        onSuccess={() => setRoute('dashboard')}
      />
    );
  }

  return (
    <>
      <DashboardLayout
        activeRoute={route}
        profile={profile}
        userEmail={user.email || ''}
        onNavigate={(nextRoute) => setRoute(nextRoute)}
        onRequestLogout={() => setLogoutConfirmOpen(true)}
      >
        {route === 'dashboard' && (
          <DashboardHome
            onNavigate={(next) => setRoute(next)}
            onOpenAnalysis={(analysis) => {
              setSelectedAnalysis(analysis);
              setRoute('analyzer');
            }}
            onStartSuggestedPrompt={(prompt, target) => {
              if (target === 'assistant') {
                setActiveConversationId(null);
                setAssistantInitialPrompt(prompt);
                setRoute('assistant');
              } else {
                setAnalyzerInitialDraft(prompt);
                setRoute('analyzer');
              }
            }}
          />
        )}

        {route === 'assistant' && (
          <AiAssistantPage
            initialPrompt={assistantInitialPrompt}
            initialConversationId={activeConversationId}
            onClearInitialPrompt={() => setAssistantInitialPrompt(undefined)}
          />
        )}

        {route === 'analyzer' && (
          <ProblemAnalyzerPage
            selectedAnalysis={selectedAnalysis}
            initialProblemDraft={analyzerInitialDraft}
            onClearInitialDraft={() => setAnalyzerInitialDraft(undefined)}
            onSelectAnalysis={(analysis) => setSelectedAnalysis(analysis)}
            onSendToRecommendations={(payload) => {
              setRecommendationDraft(payload);
              setRoute('recommendations');
            }}
          />
        )}

        {route === 'recommendations' && (
          <RecommendationsPage
            initialDraft={recommendationDraft}
            onClearDraft={() => setRecommendationDraft(null)}
          />
        )}

        {route === 'history' && (
          <HistoryPage
            onOpenAnalysis={(analysis) => {
              setSelectedAnalysis(analysis);
              setRoute('analyzer');
            }}
            onOpenConversation={(convId) => {
              setActiveConversationId(convId);
              setRoute('assistant');
            }}
          />
        )}

        {route === 'saved' && <SavedSolutionsPage />}

        {(route === 'profile' || route === 'settings') && (
          <ProfileSettingsPage
            section={route}
            onRequestLogout={() => setLogoutConfirmOpen(true)}
          />
        )}
      </DashboardLayout>

      <ConfirmDialog
        open={logoutConfirmOpen}
        title="Sign out of NOVEXA?"
        description="You can sign back in anytime to access your saved analyses and AI conversations."
        confirmLabel="Logout"
        loading={loggingOut}
        onConfirm={() => void handleConfirmLogout()}
        onCancel={() => setLogoutConfirmOpen(false)}
      />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <NovexaAppShell />
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
