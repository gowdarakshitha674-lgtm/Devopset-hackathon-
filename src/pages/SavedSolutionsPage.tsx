import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Bookmark, Check, Copy, Search, Trash2 } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatUserFriendlyError } from '../services/firebase';
import {
  deleteSavedSolution,
  formatTimestamp,
  listSavedSolutionsPage,
} from '../services/firestoreService';
import type { SavedSolutionRecord } from '../types/novexa';

interface SavedSolutionsPageProps {
  refreshKey?: number;
  onDataChanged?: () => void;
}

const SAVED_PAGE_SIZE = 25;

export function SavedSolutionsPage({
  refreshKey = 0,
  onDataChanged,
}: SavedSolutionsPageProps) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [solutions, setSolutions] = useState<SavedSolutionRecord[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const cursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);

  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [sourceFilter, setSourceFilter] = useState<'all' | 'chat' | 'analysis' | 'recommendation'>(
    'all',
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<SavedSolutionRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setSolutions([]);
      setHasMore(false);
      cursorRef.current = null;
      setLoading(false);
      return;
    }

    const uid = user.uid;
    let cancelled = false;

    async function loadSaved() {
      setLoading(true);
      cursorRef.current = null;
      try {
        const page = await listSavedSolutionsPage(uid, { pageSize: SAVED_PAGE_SIZE });
        if (!cancelled) {
          setSolutions(page.items);
          cursorRef.current = page.lastCursor;
          setHasMore(page.hasMore);
        }
      } catch (err) {
        if (!cancelled) {
          showToast(formatUserFriendlyError(err, 'Failed to load saved solutions.'), 'error');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadSaved();
    return () => {
      cancelled = true;
    };
  }, [user, refreshKey, showToast]);

  const handleLoadMore = async () => {
    if (!user || loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const page = await listSavedSolutionsPage(user.uid, {
        pageSize: SAVED_PAGE_SIZE,
        cursor: cursorRef.current,
      });
      setSolutions((prev) => {
        const seen = new Set(prev.map((s) => s.solutionId));
        return [...prev, ...page.items.filter((item) => !seen.has(item.solutionId))];
      });
      cursorRef.current = page.lastCursor;
      setHasMore(page.hasMore);
    } catch (err) {
      showToast(formatUserFriendlyError(err, 'Failed to load more saved solutions.'), 'error');
    } finally {
      setLoadingMore(false);
    }
  };

  const searchableSolutions = useMemo(
    () =>
      solutions.map((item) => ({
        item,
        searchText: `${item.title}\n${item.category}\n${item.content}`.toLowerCase(),
      })),
    [solutions],
  );

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return searchableSolutions
      .filter(({ item, searchText }) => {
        if (sourceFilter !== 'all' && item.sourceType !== sourceFilter) return false;
        if (!q) return true;
        return searchText.includes(q);
      })
      .map(({ item }) => item);
  }, [searchableSolutions, deferredSearch, sourceFilter]);

  const handleCopy = async (sol: SavedSolutionRecord) => {
    try {
      await navigator.clipboard.writeText(sol.content);
      setCopiedId(sol.solutionId);
      showToast('Saved solution copied to clipboard.', 'success');
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId(null);
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      showToast('Unable to copy content.', 'error');
    }
  };

  const confirmRemove = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteSavedSolution(deleteTarget.solutionId);
      setSolutions((prev) => prev.filter((s) => s.solutionId !== deleteTarget.solutionId));
      onDataChanged?.();
      showToast('Bookmark removed.', 'success');
    } catch (err) {
      showToast(formatUserFriendlyError(err, 'Failed to remove bookmark.'), 'error');
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Saved Solutions Vault
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Bookmark solutions from the AI Assistant, Problem Analyzer, or Smart Recommendations.
            </p>
          </div>

          <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-900 p-1 border border-slate-200 dark:border-slate-800 self-start">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'analysis', label: 'Analyses' },
                { id: 'chat', label: 'AI Chat' },
                { id: 'recommendation', label: 'Options' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSourceFilter(opt.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  sourceFilter === opt.id
                    ? 'bg-white dark:bg-indigo-600 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              hasMore ? 'Search loaded saved solutions...' : 'Search saved solutions...'
            }
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060918] pl-10 pr-4 py-2 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:border-indigo-500 focus:outline-none"
          />
        </div>
        {deferredSearch.trim().length > 0 && hasMore && (
          <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
            Search applies to currently loaded bookmarks. Load more below to include older entries.
          </p>
        )}
      </section>

      {loading ? (
        <div className="grid grid-cols-1 gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="h-36 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] animate-pulse"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/50 dark:bg-[#0B1126]/50 p-12 text-center">
          <Bookmark className="h-9 w-9 text-slate-400 mx-auto mb-3" />
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            {solutions.length === 0 ? 'No saved solutions yet' : 'No matching saved solutions'}
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
            {solutions.length === 0
              ? 'Click "Save Solution" on any AI Assistant response or Problem Analysis to bookmark it here.'
              : 'Try adjusting your search query or source filter.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((sol) => (
            <article
              key={sol.solutionId}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 mb-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    {sol.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-2">
                    <span>{sol.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{sol.sourceType}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {formatTimestamp(sol.createdAt)}
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCopy(sol)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {copiedId === sol.solutionId ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedId === sol.solutionId ? 'Copied' : 'Copy'}
                  </button>

                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setDeleteTarget(sol)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove
                  </button>
                </div>
              </div>

              <div className="max-h-80 overflow-y-auto pr-1">
                <MarkdownRenderer content={sol.content} />
              </div>
            </article>
          ))}

          {hasMore && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void handleLoadMore()}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1126] px-5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {loadingMore ? 'Loading more...' : 'Load More Saved Solutions'}
              </button>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove saved solution?"
        description={`Remove "${deleteTarget?.title ?? ''}" from your Saved Solutions?`}
        confirmLabel="Remove Bookmark"
        danger
        loading={deleting}
        onConfirm={() => void confirmRemove()}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
    </div>
  );
}
