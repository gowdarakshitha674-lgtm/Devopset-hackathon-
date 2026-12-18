import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { ArrowRight, BrainCircuit, Info, MessageSquare, Search, Trash2 } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatUserFriendlyError } from '../services/firebase';
import {
  deleteAnalysisRecord,
  deleteConversationRecord,
  formatTimestamp,
  listUserAnalysesPage,
  listUserConversationsPage,
  timestampToMillis,
} from '../services/firestoreService';
import {
  PROBLEM_CATEGORIES,
  type AnalysisRecord,
  type ConversationRecord,
} from '../types/novexa';

interface HistoryPageProps {
  refreshKey?: number;
  onOpenAnalysis: (analysis: AnalysisRecord) => void;
  onOpenConversation: (conversationId: string) => void;
  onDataChanged?: () => void;
}

const HISTORY_PAGE_SIZE = 25;

export function HistoryPage({
  refreshKey = 0,
  onOpenAnalysis,
  onOpenConversation,
  onDataChanged,
}: HistoryPageProps) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [analyses, setAnalyses] = useState<AnalysisRecord[]>([]);
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);

  const [analysesHasMore, setAnalysesHasMore] = useState(false);
  const [convsHasMore, setConvsHasMore] = useState(false);
  const [loadingMoreAnalyses, setLoadingMoreAnalyses] = useState(false);
  const [loadingMoreConvs, setLoadingMoreConvs] = useState(false);

  const analysesCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const convsCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);

  const [tab, setTab] = useState<'all' | 'analyses' | 'conversations'>('all');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');

  const [deleteTarget, setDeleteTarget] = useState<{
    type: 'analysis' | 'conversation';
    id: string;
    title: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!user) {
      setAnalyses([]);
      setConversations([]);
      setAnalysesHasMore(false);
      setConvsHasMore(false);
      analysesCursorRef.current = null;
      convsCursorRef.current = null;
      setLoading(false);
      return;
    }

    const uid = user.uid;
    let cancelled = false;

    async function loadInitialPages() {
      setLoading(true);
      analysesCursorRef.current = null;
      convsCursorRef.current = null;
      const direction = sortOrder === 'newest' ? 'desc' : 'asc';

      try {
        const [analysesPage, convsPage] = await Promise.all([
          listUserAnalysesPage(uid, { pageSize: HISTORY_PAGE_SIZE, direction }),
          listUserConversationsPage(uid, { pageSize: HISTORY_PAGE_SIZE, direction }),
        ]);

        if (!cancelled) {
          setAnalyses(analysesPage.items);
          analysesCursorRef.current = analysesPage.lastCursor;
          setAnalysesHasMore(analysesPage.hasMore);

          setConversations(convsPage.items);
          convsCursorRef.current = convsPage.lastCursor;
          setConvsHasMore(convsPage.hasMore);
        }
      } catch (err) {
        if (!cancelled) {
          showToast(formatUserFriendlyError(err, 'Failed to load history.'), 'error');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadInitialPages();
    return () => {
      cancelled = true;
    };
  }, [user, sortOrder, refreshKey, showToast]);

  const handleLoadMoreAnalyses = async () => {
    if (!user || loadingMoreAnalyses || !analysesHasMore) return;
    setLoadingMoreAnalyses(true);
    try {
      const page = await listUserAnalysesPage(user.uid, {
        pageSize: HISTORY_PAGE_SIZE,
        cursor: analysesCursorRef.current,
        direction: sortOrder === 'newest' ? 'desc' : 'asc',
      });
      setAnalyses((prev) => {
        const existingIds = new Set(prev.map((a) => a.analysisId));
        return [...prev, ...page.items.filter((item) => !existingIds.has(item.analysisId))];
      });
      analysesCursorRef.current = page.lastCursor;
      setAnalysesHasMore(page.hasMore);
    } catch (err) {
      showToast(formatUserFriendlyError(err, 'Failed to load more analyses.'), 'error');
    } finally {
      setLoadingMoreAnalyses(false);
    }
  };

  const handleLoadMoreConversations = async () => {
    if (!user || loadingMoreConvs || !convsHasMore) return;
    setLoadingMoreConvs(true);
    try {
      const page = await listUserConversationsPage(user.uid, {
        pageSize: HISTORY_PAGE_SIZE,
        cursor: convsCursorRef.current,
        direction: sortOrder === 'newest' ? 'desc' : 'asc',
      });
      setConversations((prev) => {
        const existingIds = new Set(prev.map((c) => c.conversationId));
        return [...prev, ...page.items.filter((item) => !existingIds.has(item.conversationId))];
      });
      convsCursorRef.current = page.lastCursor;
      setConvsHasMore(page.hasMore);
    } catch (err) {
      showToast(formatUserFriendlyError(err, 'Failed to load more conversations.'), 'error');
    } finally {
      setLoadingMoreConvs(false);
    }
  };

  const filteredAnalyses = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return analyses
      .filter((item) => {
        if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
        if (!q) return true;
        return (
          item.problemTitle.toLowerCase().includes(q) ||
          item.summary.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const diff = timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt);
        return sortOrder === 'newest' ? diff : -diff;
      });
  }, [analyses, deferredSearch, categoryFilter, sortOrder]);

  const filteredConversations = useMemo(() => {
    if (categoryFilter !== 'ALL') return [];
    const q = deferredSearch.trim().toLowerCase();
    return conversations
      .filter((conv) => {
        if (!q) return true;
        return (
          conv.title.toLowerCase().includes(q) ||
          conv.lastMessagePreview.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const diff = timestampToMillis(b.updatedAt) - timestampToMillis(a.updatedAt);
        return sortOrder === 'newest' ? diff : -diff;
      });
  }, [conversations, deferredSearch, categoryFilter, sortOrder]);

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      if (deleteTarget.type === 'analysis') {
        await deleteAnalysisRecord(deleteTarget.id);
        setAnalyses((prev) => prev.filter((a) => a.analysisId !== deleteTarget.id));
        showToast('Analysis deleted from history.', 'success');
      } else {
        await deleteConversationRecord(deleteTarget.id);
        setConversations((prev) => prev.filter((c) => c.conversationId !== deleteTarget.id));
        showToast('Conversation deleted from history.', 'success');
      }
      onDataChanged?.();
    } catch (err) {
      showToast(formatUserFriendlyError(err, 'Delete failed.'), 'error');
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const showAnalyses = tab === 'all' || tab === 'analyses';
  const showConversations = tab === 'all' || tab === 'conversations';
  const hasActiveSearch = deferredSearch.trim().length > 0;

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Solution & Analysis History
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Search, filter, revisit, or remove your saved problem analyses and AI conversations.
            </p>
          </div>

          {/* Segmented Control */}
          <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-900 p-1 border border-slate-200 dark:border-slate-800 self-start">
            {(
              [
                { id: 'all', label: 'All Records' },
                { id: 'analyses', label: 'Analyses' },
                { id: 'conversations', label: 'Conversations' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTab(opt.id)}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  tab === opt.id
                    ? 'bg-white dark:bg-indigo-600 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Filter Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-6 relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                analysesHasMore || convsHasMore
                  ? 'Search loaded history by title or keyword...'
                  : 'Search by title or keyword...'
              }
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060918] pl-10 pr-4 py-2 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-3">
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060918] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
            >
              <option value="ALL">All Categories</option>
              {PROBLEM_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-3">
            <select
              aria-label="Sort by date"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as 'newest' | 'oldest')}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060918] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
            </select>
          </div>
        </div>

        {hasActiveSearch && (analysesHasMore || convsHasMore) && (
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            Search filters the currently loaded records. Load more entries below if you are looking
            for older history.
          </p>
        )}
      </section>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-24 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] animate-pulse"
            />
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          {showAnalyses && (
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <BrainCircuit className="h-4 w-4 text-indigo-500" />
                  Problem Analyses ({filteredAnalyses.length})
                </h3>
              </div>

              {filteredAnalyses.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
                  No problem analyses match your current filters.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredAnalyses.map((item) => (
                    <div
                      key={item.analysisId}
                      className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="min-w-0 flex-1">
                        <h4 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {item.problemTitle}
                        </h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
                          <span>{item.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>{item.priority} Priority</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatTimestamp(item.createdAt)}
                          </span>
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 line-clamp-2">
                          {item.summary}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenAnalysis(item)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Open
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() =>
                            setDeleteTarget({
                              type: 'analysis',
                              id: item.analysisId,
                              title: item.problemTitle,
                            })
                          }
                          className="rounded-xl border border-slate-200 dark:border-slate-700 p-2 text-slate-400 hover:text-rose-500 transition-colors disabled:opacity-50 cursor-pointer"
                          aria-label={`Delete analysis ${item.problemTitle}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {analysesHasMore && (
                <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 flex justify-center">
                  <button
                    type="button"
                    disabled={loadingMoreAnalyses}
                    onClick={() => void handleLoadMoreAnalyses()}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {loadingMoreAnalyses ? 'Loading more...' : 'Load More Analyses'}
                  </button>
                </div>
              )}
            </section>
          )}

          {showConversations && (
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-cyan-500" />
                  AI Conversations ({filteredConversations.length})
                </h3>
              </div>

              {categoryFilter !== 'ALL' ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060918] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                    <Info className="h-4 w-4 text-indigo-500 mt-0.5 shrink-0" />
                    <span>
                      Conversations do not carry category tags, so filtering by{' '}
                      <strong>{categoryFilter}</strong> applies only to Problem Analyses.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('ALL')}
                    className="self-start sm:self-auto rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-indigo-600 dark:text-cyan-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Reset Category Filter
                  </button>
                </div>
              ) : filteredConversations.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
                  No conversations match your current search.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredConversations.map((conv) => (
                    <div
                      key={conv.conversationId}
                      className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="min-w-0 flex-1">
                        <h4 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {conv.title}
                        </h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2 font-mono tabular-nums">
                          <span>{conv.messageCount} messages</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatTimestamp(conv.updatedAt)}</span>
                        </p>
                        {conv.lastMessagePreview && (
                          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 line-clamp-2">
                            {conv.lastMessagePreview}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenConversation(conv.conversationId)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Resume Chat
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() =>
                            setDeleteTarget({
                              type: 'conversation',
                              id: conv.conversationId,
                              title: conv.title,
                            })
                          }
                          className="rounded-xl border border-slate-200 dark:border-slate-700 p-2 text-slate-400 hover:text-rose-500 transition-colors disabled:opacity-50 cursor-pointer"
                          aria-label={`Delete conversation ${conv.title}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {categoryFilter === 'ALL' && convsHasMore && (
                <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 flex justify-center">
                  <button
                    type="button"
                    disabled={loadingMoreConvs}
                    onClick={() => void handleLoadMoreConversations()}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {loadingMoreConvs ? 'Loading more...' : 'Load More Conversations'}
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete record from history?"
        description={`Are you sure you want to permanently delete "${deleteTarget?.title ?? ''}"?`}
        confirmLabel="Delete"
        danger
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
    </div>
  );
}
