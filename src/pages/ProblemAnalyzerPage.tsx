import {
  BookmarkPlus,
  Check,
  Compass,
  Copy,
  RotateCcw,
  Sparkles,
  Square,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { analyzeProblemRequest } from '../services/apiService';
import { formatUserFriendlyError } from '../services/firebase';
import {
  createSavedSolution,
  formatTimestamp,
  getProblemById,
  saveProblemAndAnalysis,
} from '../services/firestoreService';
import {
  PRIORITY_LEVELS,
  PROBLEM_CATEGORIES,
  type AnalysisRecord,
  type PriorityLevel,
  type ProblemCategory,
} from '../types/novexa';

interface ProblemAnalyzerPageProps {
  selectedAnalysis: AnalysisRecord | null;
  initialProblemDraft?: string;
  onClearInitialDraft?: () => void;
  onSelectAnalysis: (analysis: AnalysisRecord | null) => void;
  onSendToRecommendations: (payload: {
    title: string;
    description: string;
    category: ProblemCategory;
    priority: PriorityLevel;
  }) => void;
  onDataChanged?: () => void;
}

export function ProblemAnalyzerPage({
  selectedAnalysis,
  initialProblemDraft,
  onClearInitialDraft,
  onSelectAnalysis,
  onSendToRecommendations,
  onDataChanged,
}: ProblemAnalyzerPageProps) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ProblemCategory>('Technology');
  const [priority, setPriority] = useState<PriorityLevel>('High');
  const [hydratedAnalysisDescription, setHydratedAnalysisDescription] = useState('');

  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [savingBookmark, setSavingBookmark] = useState(false);

  const analyzeAbortRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (analyzeAbortRef.current) {
        analyzeAbortRef.current.abort();
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (initialProblemDraft) {
      if (analyzeAbortRef.current) {
        analyzeAbortRef.current.abort();
        analyzeAbortRef.current = null;
      }
      setAnalyzing(false);
      setTitle(initialProblemDraft.slice(0, 120));
      setDescription(initialProblemDraft);
      setHydratedAnalysisDescription('');
      setErrorMsg(null);
      onSelectAnalysis(null);
      onClearInitialDraft?.();
    }
  }, [initialProblemDraft, onClearInitialDraft, onSelectAnalysis]);

  useEffect(() => {
    if (!selectedAnalysis) {
      setHydratedAnalysisDescription('');
      return;
    }

    let cancelled = false;
    setTitle(selectedAnalysis.problemTitle);
    setCategory(selectedAnalysis.category);
    setPriority(selectedAnalysis.priority);

    async function loadOriginalProblem() {
      try {
        const problem = await getProblemById(selectedAnalysis!.problemId);
        if (!cancelled && problem) {
          setDescription(problem.description);
          setHydratedAnalysisDescription(problem.description);
        }
      } catch {
        if (!cancelled) {
          setHydratedAnalysisDescription(selectedAnalysis!.summary);
        }
      }
    }

    void loadOriginalProblem();
    return () => {
      cancelled = true;
    };
  }, [selectedAnalysis]);

  const handleCancelAnalysis = () => {
    if (analyzeAbortRef.current) {
      analyzeAbortRef.current.abort();
      analyzeAbortRef.current = null;
    }
    setAnalyzing(false);
  };

  const handleAnalyze = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || analyzing) return;
    setErrorMsg(null);

    if (title.trim().length < 3) {
      setErrorMsg('Please provide a problem title of at least 3 characters.');
      return;
    }
    if (description.trim().length < 10) {
      setErrorMsg('Please describe the problem in at least 10 characters for accurate analysis.');
      return;
    }

    const controller = new AbortController();
    analyzeAbortRef.current = controller;
    const submittedDesc = description.trim();
    const submittedTitle = title.trim();

    setAnalyzing(true);
    try {
      const aiResult = await analyzeProblemRequest({
        title: submittedTitle,
        description: submittedDesc,
        category,
        priority,
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      const saved = await saveProblemAndAnalysis({
        uid: user.uid,
        title: submittedTitle,
        description: submittedDesc,
        category,
        priority,
        analysis: aiResult,
      });

      if (controller.signal.aborted) return;

      setHydratedAnalysisDescription(submittedDesc);
      onSelectAnalysis(saved.analysis);
      onDataChanged?.();
      showToast('Problem analyzed and saved to your history.', 'success');
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        return;
      }
      const msg = formatUserFriendlyError(err, 'Failed to analyze problem.');
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      if (analyzeAbortRef.current === controller) {
        analyzeAbortRef.current = null;
      }
      setAnalyzing(false);
    }
  };

  const buildPlainTextSummary = (analysis: AnalysisRecord): string => {
    const challenges = analysis.challenges ?? [];
    const solutions = analysis.solutions ?? [];
    const actionPlan = analysis.actionPlan ?? [];
    return [
      `NOVEXA Problem Analysis: ${analysis.problemTitle}`,
      `Category: ${analysis.category} | Priority: ${analysis.priority}`,
      '',
      `1. Problem Summary\n${analysis.summary}`,
      '',
      `2. Root Cause Analysis\n${analysis.rootCause}`,
      '',
      `3. Key Challenges\n${challenges.map((c, i) => `${i + 1}. ${c}`).join('\n')}`,
      '',
      `4. Possible Solutions\n${solutions
        .map(
          (s, i) =>
            `${i + 1}. ${s.title} (${s.difficulty} difficulty · ${s.effort})\n   Approach: ${s.approach}\n   Pros: ${(s.pros ?? []).join('; ')}\n   Cons: ${(s.cons ?? []).join('; ')}`,
        )
        .join('\n')}`,
      '',
      `5. Recommended Solution\n${analysis.recommendedSolution}`,
      '',
      `6. Step-by-Step Action Plan\n${actionPlan.map((step, i) => `${i + 1}. ${step}`).join('\n')}`,
      '',
      `7. Expected Outcome\n${analysis.expectedOutcome}`,
    ].join('\n');
  };

  const handleCopyAnalysis = async () => {
    if (!selectedAnalysis) return;
    try {
      await navigator.clipboard.writeText(buildPlainTextSummary(selectedAnalysis));
      setCopied(true);
      showToast('Full analysis copied to clipboard.', 'success');
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      showToast('Could not copy analysis.', 'error');
    }
  };

  const handleSaveBookmark = async () => {
    if (!selectedAnalysis || !user || savingBookmark) return;
    setSavingBookmark(true);
    try {
      await createSavedSolution({
        uid: user.uid,
        title: selectedAnalysis.problemTitle,
        content: buildPlainTextSummary(selectedAnalysis),
        category: selectedAnalysis.category,
        sourceType: 'analysis',
      });
      onDataChanged?.();
      showToast('Analysis saved to your Saved Solutions.', 'success');
    } catch (err) {
      showToast(formatUserFriendlyError(err, 'Failed to save solution.'), 'error');
    } finally {
      setSavingBookmark(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Submission Form */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Structured AI Problem Analyzer
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Enter the challenge details to generate a seven-part diagnostic and execution plan.
            </p>
          </div>
          {selectedAnalysis && !analyzing && (
            <button
              type="button"
              onClick={() => {
                onSelectAnalysis(null);
                setTitle('');
                setDescription('');
                setHydratedAnalysisDescription('');
                setErrorMsg(null);
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              New Analysis
            </button>
          )}
        </div>

        <form onSubmit={handleAnalyze} className="space-y-5">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-200"
            >
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
            <div className="md:col-span-6">
              <label
                htmlFor="problem-title"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Problem Title
              </label>
              <input
                id="problem-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={analyzing}
                maxLength={200}
                required
                placeholder="e.g., High API p95 latency during batch imports"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060918] px-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
              />
            </div>

            <div className="md:col-span-3">
              <label
                htmlFor="problem-category"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Category
              </label>
              <select
                id="problem-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ProblemCategory)}
                disabled={analyzing}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060918] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none disabled:opacity-60"
              >
                {PROBLEM_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label
                htmlFor="problem-priority"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Priority Level
              </label>
              <select
                id="problem-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                disabled={analyzing}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060918] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none disabled:opacity-60"
              >
                {PRIORITY_LEVELS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="problem-description"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Detailed Problem Description
            </label>
            <textarea
              id="problem-description"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={analyzing}
              maxLength={8000}
              required
              placeholder="Include context, constraints, symptoms observed, what you have tried so far, and your target outcome..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060918] px-4 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
            />
          </div>

          <div className="flex justify-end gap-3">
            {analyzing && (
              <button
                type="button"
                onClick={handleCancelAnalysis}
                className="inline-flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Square className="h-3.5 w-3.5" />
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={analyzing}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-6 py-2.5 text-sm font-semibold text-white hover:brightness-110 transition-all disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="h-4 w-4" />
              {analyzing ? 'Analyzing Problem...' : 'Analyze Problem'}
            </button>
          </div>
        </form>
      </section>

      {/* Loading Skeleton */}
      {analyzing && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6 animate-pulse space-y-3"
            >
              <div className="h-4 w-40 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-3 w-full rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-3 w-5/6 rounded bg-slate-200 dark:bg-slate-800" />
            </div>
          ))}
        </div>
      )}

      {/* 7-Card Structured Results */}
      {!analyzing && selectedAnalysis && (
        <section className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {selectedAnalysis.problemTitle}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-2">
                <span>{selectedAnalysis.category}</span>
                <span aria-hidden="true">·</span>
                <span>{selectedAnalysis.priority} Priority</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {formatTimestamp(selectedAnalysis.createdAt)}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => void handleCopyAnalysis()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy Analysis'}
              </button>

              <button
                type="button"
                disabled={savingBookmark}
                onClick={() => void handleSaveBookmark()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                {savingBookmark ? 'Saving...' : 'Save Solution'}
              </button>

              <button
                type="button"
                onClick={() =>
                  onSendToRecommendations({
                    title: selectedAnalysis.problemTitle,
                    description:
                      hydratedAnalysisDescription ||
                      description.trim() ||
                      selectedAnalysis.summary,
                    category: selectedAnalysis.category,
                    priority: selectedAnalysis.priority,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Compass className="h-3.5 w-3.5" />
                Compare Options
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <article className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6">
              <p className="text-xs font-mono text-indigo-600 dark:text-cyan-400 mb-1.5">01</p>
              <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-2.5">
                Problem Summary
              </h4>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {selectedAnalysis.summary}
              </p>
            </article>

            <article className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6">
              <p className="text-xs font-mono text-indigo-600 dark:text-cyan-400 mb-1.5">02</p>
              <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-2.5">
                Root Cause Analysis
              </h4>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {selectedAnalysis.rootCause}
              </p>
            </article>

            <article className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6">
              <p className="text-xs font-mono text-indigo-600 dark:text-cyan-400 mb-1.5">03</p>
              <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-3">
                Key Challenges
              </h4>
              <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300 list-disc pl-5">
                {(selectedAnalysis.challenges ?? []).map((challenge, i) => (
                  <li key={i} className="leading-relaxed">
                    {challenge}
                  </li>
                ))}
              </ul>
            </article>

            <article className="rounded-2xl border border-indigo-500/35 bg-indigo-50/40 dark:bg-indigo-950/25 p-6">
              <p className="text-xs font-mono text-indigo-600 dark:text-cyan-400 mb-1.5">05</p>
              <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-2.5">
                Recommended Solution
              </h4>
              <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                {selectedAnalysis.recommendedSolution}
              </p>
            </article>
          </div>

          <article className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6">
            <p className="text-xs font-mono text-indigo-600 dark:text-cyan-400 mb-1.5">04</p>
            <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-4">
              Possible Solutions
            </h4>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {(selectedAnalysis.solutions ?? []).map((sol, idx) => (
                <div key={idx} className="py-4 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <h5 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {sol.title}
                    </h5>
                    <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      {sol.difficulty} Difficulty · Est. {sol.effort}
                    </span>
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-3">
                    {sol.approach}
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div>
                      <p className="font-semibold text-emerald-700 dark:text-emerald-400 mb-1">
                        Advantages
                      </p>
                      <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                        {(sol.pros ?? []).map((pro, pIdx) => (
                          <li key={pIdx}>{pro}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <p className="font-semibold text-amber-700 dark:text-amber-400 mb-1">
                        Tradeoffs
                      </p>
                      <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                        {(sol.cons ?? []).map((con, cIdx) => (
                          <li key={cIdx}>{con}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </article>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <article className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6">
              <p className="text-xs font-mono text-indigo-600 dark:text-cyan-400 mb-1.5">06</p>
              <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-3">
                Step-by-Step Action Plan
              </h4>
              <ol className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300 list-decimal pl-5">
                {(selectedAnalysis.actionPlan ?? []).map((step, i) => (
                  <li key={i} className="leading-relaxed">
                    {step}
                  </li>
                ))}
              </ol>
            </article>

            <article className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6">
              <p className="text-xs font-mono text-indigo-600 dark:text-cyan-400 mb-1.5">07</p>
              <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-2.5">
                Expected Outcome
              </h4>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {selectedAnalysis.expectedOutcome}
              </p>
            </article>
          </div>
        </section>
      )}
    </div>
  );
}
