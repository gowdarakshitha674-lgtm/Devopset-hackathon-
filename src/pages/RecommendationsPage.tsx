import { BookmarkPlus, Compass, Info, Sparkles } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { recommendSolutionsRequest } from '../services/apiService';
import { createSavedSolution } from '../services/firestoreService';
import {
  PRIORITY_LEVELS,
  PROBLEM_CATEGORIES,
  type PriorityLevel,
  type ProblemCategory,
  type RecommendationPayload,
} from '../types/novexa';

interface RecommendationsPageProps {
  initialDraft?: {
    title: string;
    description: string;
    category: ProblemCategory;
    priority: PriorityLevel;
  } | null;
  onClearDraft?: () => void;
}

export function RecommendationsPage({ initialDraft, onClearDraft }: RecommendationsPageProps) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ProblemCategory>('Business');
  const [priority, setPriority] = useState<PriorityLevel>('High');
  const [constraints, setConstraints] = useState('');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<RecommendationPayload | null>(null);

  useEffect(() => {
    if (initialDraft) {
      setTitle(initialDraft.title);
      setDescription(initialDraft.description);
      setCategory(initialDraft.category);
      setPriority(initialDraft.priority);
      onClearDraft?.();
    }
  }, [initialDraft, onClearDraft]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (title.trim().length < 3) {
      setErrorMsg('Please enter a problem title (at least 3 characters).');
      return;
    }
    if (description.trim().length < 10) {
      setErrorMsg('Please provide at least 10 characters describing the context.');
      return;
    }

    setLoading(true);
    try {
      const payload = await recommendSolutionsRequest({
        title: title.trim(),
        description: description.trim(),
        category,
        priority,
        constraints: constraints.trim() || undefined,
      });
      setResult(payload);
      showToast('Smart recommendations generated.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate recommendations.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleBookmarkAlternative = async (altTitle: string, body: string) => {
    if (!user) return;
    try {
      await createSavedSolution({
        uid: user.uid,
        title: `${title || 'Recommendation'}: ${altTitle}`.slice(0, 200),
        content: body,
        category,
        sourceType: 'recommendation',
      });
      showToast('Recommendation saved to bookmarks.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save bookmark.', 'error');
    }
  };

  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6 sm:p-8">
        <div className="mb-6">
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Smart Decision Recommendations
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Compare immediate recommended actions alongside alternative solutions, resource needs,
            difficulty, and effort.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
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
                htmlFor="rec-title"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Decision or Problem Title
              </label>
              <input
                id="rec-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={200}
                required
                placeholder="e.g., Choosing a caching architecture for multi-region traffic"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060918] px-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="md:col-span-3">
              <label
                htmlFor="rec-category"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Category
              </label>
              <select
                id="rec-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ProblemCategory)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060918] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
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
                htmlFor="rec-priority"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Priority
              </label>
              <select
                id="rec-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060918] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
              >
                {PRIORITY_LEVELS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label
                htmlFor="rec-description"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Problem Context
              </label>
              <textarea
                id="rec-description"
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={8000}
                required
                placeholder="Describe the situation, goals, and key stakeholders..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060918] px-4 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="rec-constraints"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Constraints & Budget (Optional)
              </label>
              <textarea
                id="rec-constraints"
                rows={4}
                value={constraints}
                onChange={(e) => setConstraints(e.target.value)}
                maxLength={1500}
                placeholder="e.g., 2-week timeline, team of 3 engineers, minimal recurring cost..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060918] px-4 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-6 py-2.5 text-sm font-semibold text-white hover:brightness-110 transition-all disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="h-4 w-4" />
              {loading ? 'Generating Recommendations...' : 'Generate Recommendations'}
            </button>
          </div>
        </form>
      </section>

      {loading && (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="h-28 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] animate-pulse"
            />
          ))}
        </div>
      )}

      {!loading && result && (
        <div className="space-y-6">
          {/* Advisory Notice */}
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 flex items-start gap-3">
            <Info className="h-4 w-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
            <p className="text-xs sm:text-sm text-amber-900 dark:text-amber-200 leading-relaxed">
              {result.disclaimer ||
                'AI-generated suggestions: please review these options against your operational constraints, compliance rules, and judgment before implementation.'}
            </p>
          </div>

          {/* Recommended Actions */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6">
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white mb-4">
              Recommended Actions
            </h3>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {result.recommendedActions.map((item, idx) => (
                <div key={idx} className="py-4 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      {idx + 1}. {item.action}
                    </p>
                    <span className="text-xs font-medium text-indigo-600 dark:text-cyan-400">
                      Impact: {item.impact}
                    </span>
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {item.rationale}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Alternative Solutions */}
          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <Compass className="h-5 w-5 text-indigo-500" />
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Alternative Solutions & Tradeoffs
              </h3>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {result.alternativeSolutions.map((alt, idx) => {
                const bookmarkBody = [
                  `Alternative Solution: ${alt.title}`,
                  `Difficulty: ${alt.difficultyLevel} · Effort: ${alt.estimatedEffort}`,
                  '',
                  alt.description,
                  '',
                  `Advantages:\n${alt.pros.map((p) => `- ${p}`).join('\n')}`,
                  '',
                  `Disadvantages:\n${alt.cons.map((c) => `- ${c}`).join('\n')}`,
                  '',
                  `Required Resources:\n${alt.requiredResources.map((r) => `- ${r}`).join('\n')}`,
                ].join('\n');

                return (
                  <article
                    key={idx}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6 flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                          {alt.title}
                        </h4>
                      </div>
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mb-3 tabular-nums">
                        {alt.difficultyLevel} Difficulty · {alt.estimatedEffort}
                      </p>
                      <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-4">
                        {alt.description}
                      </p>

                      <div className="space-y-3 text-xs border-t border-slate-200 dark:border-slate-800 pt-4">
                        <div>
                          <p className="font-semibold text-emerald-700 dark:text-emerald-400 mb-1">
                            Advantages
                          </p>
                          <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                            {alt.pros.map((p, pIdx) => (
                              <li key={pIdx}>{p}</li>
                            ))}
                          </ul>
                        </div>

                        <div>
                          <p className="font-semibold text-amber-700 dark:text-amber-400 mb-1">
                            Disadvantages
                          </p>
                          <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                            {alt.cons.map((c, cIdx) => (
                              <li key={cIdx}>{c}</li>
                            ))}
                          </ul>
                        </div>

                        <div>
                          <p className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
                            Required Resources
                          </p>
                          <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                            {alt.requiredResources.map((r, rIdx) => (
                              <li key={rIdx}>{r}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleBookmarkAlternative(alt.title, bookmarkBody)}
                      className="mt-5 w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <BookmarkPlus className="h-3.5 w-3.5" />
                      Bookmark Solution
                    </button>
                  </article>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
