import {
  ArrowRight,
  Bookmark,
  BrainCircuit,
  Compass,
  MessageSquare,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  formatTimestamp,
  listSavedSolutions,
  listUserAnalyses,
  listUserConversations,
  listUserProblems,
} from '../services/firestoreService';
import type {
  AnalysisRecord,
  AppRoute,
  ConversationRecord,
  ProblemRecord,
  SavedSolutionRecord,
} from '../types/novexa';

interface DashboardHomeProps {
  onNavigate: (route: AppRoute) => void;
  onOpenAnalysis: (analysis: AnalysisRecord) => void;
  onStartSuggestedPrompt: (prompt: string, target: 'assistant' | 'analyzer') => void;
}

const SUGGESTED_ACTIONS = [
  {
    title: 'Debug a Technical Bottleneck',
    description: 'Walk through slow database queries or API latency step-by-step.',
    target: 'analyzer' as const,
    prompt: 'API response latency spikes above 2 seconds during peak traffic hours',
  },
  {
    title: 'Plan a Study or Learning Sprint',
    description: 'Turn an unfamiliar subject into a focused 14-day study schedule.',
    target: 'assistant' as const,
    prompt:
      'I need a structured 2-week plan to master system design fundamentals while working full time.',
  },
  {
    title: 'Evaluate a Business Decision',
    description: 'Compare build-vs-buy options with resource and effort estimates.',
    target: 'recommendations' as const,
    prompt: 'Deciding whether to build an internal analytics portal or integrate an external BI tool',
  },
];

export function DashboardHome({
  onNavigate,
  onOpenAnalysis,
  onStartSuggestedPrompt,
}: DashboardHomeProps) {
  const { user, profile } = useAuth();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<ProblemRecord[]>([]);
  const [analyses, setAnalyses] = useState<AnalysisRecord[]>([]);
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [savedSolutions, setSavedSolutions] = useState<SavedSolutionRecord[]>([]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    async function loadSummary() {
      setLoading(true);
      setError(null);
      try {
        const [p, a, c, s] = await Promise.all([
          listUserProblems(user!.uid, 30),
          listUserAnalyses(user!.uid, 30),
          listUserConversations(user!.uid, 30),
          listSavedSolutions(user!.uid, 30),
        ]);
        if (!cancelled) {
          setProblems(p);
          setAnalyses(a);
          setConversations(c);
          setSavedSolutions(s);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load dashboard activity.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadSummary();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const firstName =
    (profile?.name || user?.displayName || user?.email?.split('@')[0] || 'there').split(' ')[0];

  const totalSolutionsCount = analyses.reduce((acc, a) => acc + (a.solutions?.length ?? 0), 0);

  return (
    <div className="space-y-8">
      {/* Welcome Banner */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126]/90 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div>
          <p className="text-xs font-medium text-indigo-600 dark:text-cyan-400 mb-1.5">
            Personal Problem-Solving Workspace
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight">
            Welcome back, {firstName}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 max-w-2xl leading-relaxed">
            Break down complex problems with structured AI analysis, explore weighted decision
            recommendations, or start a live conversation with the NOVEXA Assistant.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('assistant')}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-5 py-2.5 text-sm font-semibold text-white hover:brightness-110 transition-all whitespace-nowrap cursor-pointer"
          >
            <MessageSquare className="h-4 w-4" />
            Open AI Assistant
          </button>
          <button
            type="button"
            onClick={() => onNavigate('analyzer')}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-5 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-200 hover:border-indigo-500/50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <BrainCircuit className="h-4 w-4" />
            New Problem Analysis
          </button>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-200"
        >
          {error}
        </div>
      )}

      {/* Metrics Row */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {loading ? (
          Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-5 animate-pulse"
            >
              <div className="h-3 w-28 rounded bg-slate-200 dark:bg-slate-800 mb-3" />
              <div className="h-8 w-16 rounded bg-slate-200 dark:bg-slate-800" />
            </div>
          ))
        ) : (
          <>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Problems Analyzed
              </p>
              <p className="font-display text-3xl font-bold text-slate-900 dark:text-white mt-2 tabular-nums">
                {analyses.length}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                {problems.length} logged problem statements
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Solutions Generated
              </p>
              <p className="font-display text-3xl font-bold text-slate-900 dark:text-white mt-2 tabular-nums">
                {totalSolutionsCount}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Structured candidate options
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                AI Conversations
              </p>
              <p className="font-display text-3xl font-bold text-slate-900 dark:text-white mt-2 tabular-nums">
                {conversations.length}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Saved dialogue threads
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Saved Bookmarks
              </p>
              <p className="font-display text-3xl font-bold text-slate-900 dark:text-white mt-2 tabular-nums">
                {savedSolutions.length}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Ready-to-reuse playbooks
              </p>
            </div>
          </>
        )}
      </section>

      {/* Main Split: Recent Problem History & Suggested Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Recent Problem History
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Revisit your latest structured analyses
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-medium text-indigo-600 dark:text-cyan-400 hover:underline cursor-pointer"
            >
              View All History
            </button>
          </div>

          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div
                  key={i}
                  className="h-16 rounded-xl bg-slate-100 dark:bg-slate-900/70 animate-pulse"
                />
              ))}
            </div>
          ) : analyses.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center">
              <BrainCircuit className="h-8 w-8 text-slate-400 mx-auto mb-3" />
              <p className="text-sm font-medium text-slate-900 dark:text-white">
                No problem analyses yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-4">
                Submit your first challenge in the Problem Analyzer to generate a root-cause and
                action plan.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('analyzer')}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors cursor-pointer"
              >
                Analyze Your First Problem
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800/80">
              {analyses.slice(0, 5).map((item) => (
                <button
                  key={item.analysisId}
                  type="button"
                  onClick={() => onOpenAnalysis(item)}
                  className="w-full py-3.5 flex items-center justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-900/50 rounded-lg px-2 -mx-2 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {item.problemTitle}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2">
                      <span>{item.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.priority} Priority</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatTimestamp(item.createdAt)}
                      </span>
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6">
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white mb-1">
              Suggested Actions
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              Jump straight into a guided workflow
            </p>

            <div className="space-y-3">
              {SUGGESTED_ACTIONS.map((action) => (
                <button
                  key={action.title}
                  type="button"
                  onClick={() => {
                    if (action.target === 'recommendations') {
                      onNavigate('recommendations');
                    } else {
                      onStartSuggestedPrompt(action.prompt, action.target);
                    }
                  }}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 text-left hover:border-indigo-500/50 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      {action.title}
                    </p>
                    <ArrowRight className="h-4 w-4 text-indigo-500 shrink-0" />
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    {action.description}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Recent Saved Solutions
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('saved')}
                className="text-xs font-medium text-indigo-600 dark:text-cyan-400 hover:underline cursor-pointer"
              >
                Open Vault
              </button>
            </div>

            {savedSolutions.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Bookmark useful AI replies or analyses to access them quickly here.
              </p>
            ) : (
              <div className="space-y-2.5">
                {savedSolutions.slice(0, 3).map((sol) => (
                  <button
                    key={sol.solutionId}
                    type="button"
                    onClick={() => onNavigate('saved')}
                    className="w-full flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800/80 px-3.5 py-2.5 text-left hover:border-indigo-500/40 transition-colors cursor-pointer"
                  >
                    <Bookmark className="h-4 w-4 text-indigo-500 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-slate-900 dark:text-white truncate">
                        {sol.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {sol.category} · {sol.sourceType}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}

            <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <button
                type="button"
                onClick={() => onNavigate('recommendations')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-cyan-400 cursor-pointer"
              >
                <Compass className="h-3.5 w-3.5" />
                Explore Smart Recommendations
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
