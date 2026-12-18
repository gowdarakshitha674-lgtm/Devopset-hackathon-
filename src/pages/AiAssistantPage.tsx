import {
  BookmarkPlus,
  Check,
  Copy,
  MessageSquarePlus,
  RefreshCw,
  Send,
  Square,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { streamChatReply } from '../services/apiService';
import { formatUserFriendlyError } from '../services/firebase';
import {
  appendChatTurnToFirestore,
  createSavedSolution,
  deleteConversationRecord,
  formatTimestamp,
  listConversationMessages,
  listUserConversations,
} from '../services/firestoreService';
import type { ChatMessage, ConversationRecord } from '../types/novexa';

interface AiAssistantPageProps {
  initialPrompt?: string;
  initialConversationId?: string | null;
  onClearInitialPrompt?: () => void;
  onDataChanged?: () => void;
}

const STARTER_PROMPTS = [
  'Help me break down a difficult software architecture decision and weigh tradeoffs.',
  'I feel overwhelmed by competing deadlines—help me prioritize my week step by step.',
  'Explain dynamic programming in simple terms with a practical real-world example.',
  'My startup onboarding drop-off is high. What clarifying questions should we investigate first?',
];

export function AiAssistantPage({
  initialPrompt,
  initialConversationId,
  onClearInitialPrompt,
  onDataChanged,
}: AiAssistantPageProps) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [activeConvId, setActiveConvId] = useState<string | null>(initialConversationId ?? null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [input, setInput] = useState(initialPrompt ?? '');
  const [sending, setSending] = useState(false);
  const [streamingReply, setStreamingReply] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [unsavedTurn, setUnsavedTurn] = useState<{
    conversationId?: string;
    userText: string;
    assistantText: string;
  } | null>(null);
  const [retryingSave, setRetryingSave] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [convToDelete, setConvToDelete] = useState<ConversationRecord | null>(null);
  const [deletingConv, setDeletingConv] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const requestSessionRef = useRef(0);

  const cancelActiveStream = () => {
    requestSessionRef.current += 1;
    if (streamAbortRef.current) {
      streamAbortRef.current.abort();
      streamAbortRef.current = null;
    }
    setSending(false);
    setStreamingReply('');
  };

  useEffect(() => {
    return () => {
      if (streamAbortRef.current) {
        streamAbortRef.current.abort();
      }
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (initialPrompt) {
      setInput(initialPrompt);
      onClearInitialPrompt?.();
    }
  }, [initialPrompt, onClearInitialPrompt]);

  useEffect(() => {
    if (initialConversationId !== undefined) {
      cancelActiveStream();
      setActiveConvId(initialConversationId);
    }
  }, [initialConversationId]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    async function loadConvs() {
      setLoadingConvs(true);
      try {
        const list = await listUserConversations(user!.uid, 50);
        if (!cancelled) {
          setConversations(list);
        }
      } catch (err) {
        if (!cancelled) {
          showToast(formatUserFriendlyError(err, 'Failed to load chat history.'), 'error');
        }
      } finally {
        if (!cancelled) setLoadingConvs(false);
      }
    }

    void loadConvs();
    return () => {
      cancelled = true;
    };
  }, [user, showToast]);

  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      setHasOlderMessages(false);
      return;
    }
    let cancelled = false;

    async function loadMsgs() {
      setLoadingMessages(true);
      setErrorMsg(null);
      setUnsavedTurn(null);
      try {
        const result = await listConversationMessages(activeConvId!, 150);
        if (!cancelled) {
          setMessages(result.messages);
          setHasOlderMessages(result.hasOlder);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(formatUserFriendlyError(err, 'Could not load conversation messages.'));
        }
      } finally {
        if (!cancelled) setLoadingMessages(false);
      }
    }

    void loadMsgs();
    return () => {
      cancelled = true;
    };
  }, [activeConvId]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingReply]);

  const startNewConversation = () => {
    cancelActiveStream();
    setActiveConvId(null);
    setMessages([]);
    setHasOlderMessages(false);
    setUnsavedTurn(null);
    setErrorMsg(null);
  };

  const selectConversation = (convId: string) => {
    if (convId === activeConvId) return;
    cancelActiveStream();
    setUnsavedTurn(null);
    setActiveConvId(convId);
  };

  const sendMessageText = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || !user || sending) return;

    const sessionToken = ++requestSessionRef.current;
    const controller = new AbortController();
    streamAbortRef.current = controller;

    const targetConvId = activeConvId;
    const activeConv = conversations.find((c) => c.conversationId === targetConvId);
    const knownCount = activeConv?.messageCount ?? messages.length;

    setErrorMsg(null);
    setUnsavedTurn(null);
    setSending(true);
    setInput('');
    setStreamingReply('');

    const optimisticUserMsg: ChatMessage = {
      messageId: `temp_u_${Date.now()}`,
      conversationId: targetConvId ?? 'pending',
      userId: user.uid,
      role: 'user',
      content: trimmed,
      createdAt: Date.now(),
    };

    const historySnapshot = messages.slice(-16).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, optimisticUserMsg]);

    let fullReply = '';
    try {
      fullReply = await streamChatReply({
        message: trimmed,
        history: historySnapshot,
        signal: controller.signal,
        onDelta: (chunk) => {
          if (requestSessionRef.current === sessionToken) {
            setStreamingReply((prev) => prev + chunk);
          }
        },
      });
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        if (requestSessionRef.current === sessionToken) {
          setMessages((prev) => prev.filter((m) => m.messageId !== optimisticUserMsg.messageId));
          setSending(false);
          setStreamingReply('');
        }
        return;
      }
      if (requestSessionRef.current === sessionToken) {
        setStreamingReply('');
        setMessages((prev) => prev.filter((m) => m.messageId !== optimisticUserMsg.messageId));
        setInput(trimmed);
        const message = formatUserFriendlyError(err, 'Failed to get AI response.');
        setErrorMsg(message);
        showToast(message, 'error');
        setSending(false);
      }
      return;
    } finally {
      if (streamAbortRef.current === controller) {
        streamAbortRef.current = null;
      }
    }

    if (requestSessionRef.current !== sessionToken) {
      return;
    }

    const optimisticAssistantMsg: ChatMessage = {
      messageId: `temp_a_${Date.now()}`,
      conversationId: targetConvId ?? 'pending',
      userId: user.uid,
      role: 'assistant',
      content: fullReply,
      createdAt: Date.now() + 1,
    };

    setStreamingReply('');
    setSending(false);
    setMessages((prev) => [...prev, optimisticAssistantMsg]);

    try {
      const saved = await appendChatTurnToFirestore({
        uid: user.uid,
        conversationId: targetConvId ?? undefined,
        existingMessageCount: knownCount,
        titleIfNew: trimmed.slice(0, 80),
        userText: trimmed,
        assistantText: fullReply,
      });

      if (requestSessionRef.current !== sessionToken) return;

      setActiveConvId(saved.conversationId);
      setMessages((prev) => [
        ...prev.filter(
          (m) =>
            m.messageId !== optimisticUserMsg.messageId &&
            m.messageId !== optimisticAssistantMsg.messageId,
        ),
        saved.userMessage,
        saved.assistantMessage,
      ]);

      const refreshed = await listUserConversations(user.uid, 50);
      if (requestSessionRef.current === sessionToken) {
        setConversations(refreshed);
        onDataChanged?.();
      }
    } catch (saveErr) {
      if (requestSessionRef.current !== sessionToken) return;
      setUnsavedTurn({
        conversationId: targetConvId ?? undefined,
        userText: trimmed,
        assistantText: fullReply,
      });
      const msg = formatUserFriendlyError(
        saveErr,
        'AI response generated, but saving to cloud history failed. You can retry saving or copy the response.',
      );
      setErrorMsg(msg);
      showToast(msg, 'error');
    }
  };

  const handleRetrySaveTurn = async () => {
    if (!unsavedTurn || !user || retryingSave) return;
    setRetryingSave(true);
    setErrorMsg(null);
    try {
      const activeConv = conversations.find((c) => c.conversationId === unsavedTurn.conversationId);
      const saved = await appendChatTurnToFirestore({
        uid: user.uid,
        conversationId: unsavedTurn.conversationId,
        existingMessageCount: activeConv?.messageCount ?? Math.max(0, messages.length - 2),
        titleIfNew: unsavedTurn.userText.slice(0, 80),
        userText: unsavedTurn.userText,
        assistantText: unsavedTurn.assistantText,
      });
      setActiveConvId(saved.conversationId);
      setUnsavedTurn(null);
      const refreshed = await listUserConversations(user.uid, 50);
      setConversations(refreshed);
      onDataChanged?.();
      showToast('Conversation saved to cloud history.', 'success');
    } catch (err) {
      const msg = formatUserFriendlyError(err, 'Still unable to save conversation.');
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setRetryingSave(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessageText(input);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessageText(input);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      showToast('Response copied to clipboard.', 'success');
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        setCopiedId(null);
        copiedTimerRef.current = null;
      }, 2000);
    } catch {
      showToast('Unable to copy to clipboard.', 'error');
    }
  };

  const handleBookmark = async (msg: ChatMessage) => {
    if (!user) return;
    const activeConv = conversations.find((c) => c.conversationId === activeConvId);
    const title = activeConv?.title || msg.content.split('\n')[0].replace(/^#+\s*/, '').slice(0, 80);
    try {
      await createSavedSolution({
        uid: user.uid,
        title: title || 'AI Assistant Solution',
        content: msg.content,
        category: 'General Problems',
        sourceType: 'chat',
      });
      onDataChanged?.();
      showToast('Solution saved to your bookmarks.', 'success');
    } catch (err) {
      showToast(formatUserFriendlyError(err, 'Failed to save bookmark.'), 'error');
    }
  };

  const confirmDeleteConversation = async () => {
    if (!convToDelete || deletingConv) return;
    if (convToDelete.conversationId === activeConvId && sending) {
      cancelActiveStream();
    }
    setDeletingConv(true);
    try {
      await deleteConversationRecord(convToDelete.conversationId);
      setConversations((prev) =>
        prev.filter((c) => c.conversationId !== convToDelete.conversationId),
      );
      if (activeConvId === convToDelete.conversationId) {
        startNewConversation();
      }
      onDataChanged?.();
      showToast('Conversation deleted.', 'success');
    } catch (err) {
      showToast(formatUserFriendlyError(err, 'Failed to delete conversation.'), 'error');
    } finally {
      setDeletingConv(false);
      setConvToDelete(null);
    }
  };

  const handleClearActive = async () => {
    if (deletingConv) return;
    cancelActiveStream();
    if (activeConvId) {
      setDeletingConv(true);
      try {
        await deleteConversationRecord(activeConvId);
        setConversations((prev) => prev.filter((c) => c.conversationId !== activeConvId));
        onDataChanged?.();
        showToast('Conversation cleared.', 'success');
      } catch (err) {
        showToast(formatUserFriendlyError(err, 'Failed to clear conversation.'), 'error');
      } finally {
        setDeletingConv(false);
      }
    }
    startNewConversation();
    setConfirmClearOpen(false);
  };

  const activeConv = conversations.find((c) => c.conversationId === activeConvId);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-[calc(100vh-8.5rem)] min-h-[580px]">
      {/* Conversation History Sidebar */}
      <aside className="lg:col-span-4 xl:col-span-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] flex flex-col overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Conversations
          </h2>
          <button
            type="button"
            onClick={startNewConversation}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors whitespace-nowrap cursor-pointer"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            New Chat
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
          {loadingConvs ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-14 rounded-xl bg-slate-100 dark:bg-slate-900/60 animate-pulse"
              />
            ))
          ) : conversations.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 p-3 text-center leading-relaxed">
              Your conversation history will appear here once you ask a question.
            </p>
          ) : (
            conversations.map((conv) => {
              const isSelected = conv.conversationId === activeConvId;
              return (
                <div
                  key={conv.conversationId}
                  className={`group flex items-start justify-between gap-2 rounded-xl border p-3 transition-colors ${
                    isSelected
                      ? 'border-indigo-500/40 bg-indigo-600/10 dark:bg-indigo-500/15'
                      : 'border-transparent hover:bg-slate-100 dark:hover:bg-slate-900/60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectConversation(conv.conversationId)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {conv.title}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                      {conv.messageCount} msgs · {formatTimestamp(conv.updatedAt)}
                    </p>
                  </button>
                  <button
                    type="button"
                    disabled={deletingConv}
                    onClick={() => setConvToDelete(conv)}
                    className="opacity-70 hover:opacity-100 text-slate-400 hover:text-rose-500 p-1 rounded cursor-pointer disabled:opacity-40"
                    aria-label={`Delete conversation ${conv.title}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Active Chat Panel */}
      <section className="lg:col-span-8 xl:col-span-9 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1126] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
              {activeConv?.title || 'New AI Problem-Solving Session'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Powered by Google Gemini · Structured step-by-step reasoning
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {sending && (
              <button
                type="button"
                onClick={cancelActiveStream}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Square className="h-3 w-3" />
                Stop
              </button>
            )}
            {(messages.length > 0 || activeConvId) && (
              <button
                type="button"
                disabled={deletingConv}
                onClick={() => setConfirmClearOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear Chat
              </button>
            )}
          </div>
        </div>

        {/* Message Stream */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {loadingMessages ? (
            <div className="space-y-4">
              <div className="h-16 w-2/3 ml-auto rounded-2xl bg-slate-100 dark:bg-slate-900 animate-pulse" />
              <div className="h-32 w-3/4 rounded-2xl bg-slate-100 dark:bg-slate-900 animate-pulse" />
            </div>
          ) : messages.length === 0 && !streamingReply ? (
            <div className="h-full flex flex-col items-center justify-center max-w-2xl mx-auto text-center py-8">
              <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white mb-2">
                What challenge are you working through today?
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 mb-6 leading-relaxed">
                Describe any technical, academic, strategic, or productivity problem. NOVEXA will
                ask clarifying questions if needed and lay out practical steps and alternatives.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full text-left">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={sending}
                    onClick={() => void sendMessageText(prompt)}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 text-xs text-slate-700 dark:text-slate-300 hover:border-indigo-500/50 transition-colors cursor-pointer leading-relaxed disabled:opacity-60"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {hasOlderMessages && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-4 py-2 text-xs text-slate-500 dark:text-slate-400 text-center">
                  Showing the most recent {messages.length} messages
                  {activeConv ? ` of ${activeConv.messageCount} total` : ''}.
                </div>
              )}

              {messages.map((msg) => (
                <div
                  key={msg.messageId}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-3.5 ${
                      msg.role === 'user'
                        ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white'
                        : 'border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D20]'
                    }`}
                  >
                    {msg.role === 'user' ? (
                      <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.content}</p>
                    ) : (
                      <>
                        <MarkdownRenderer content={msg.content} />
                        <div className="mt-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-800/80 flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => void handleCopy(msg.messageId, msg.content)}
                            className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                          >
                            {copiedId === msg.messageId ? (
                              <Check className="h-3.5 w-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            <span>{copiedId === msg.messageId ? 'Copied' : 'Copy'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleBookmark(msg)}
                            className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-cyan-400 transition-colors cursor-pointer"
                          >
                            <BookmarkPlus className="h-3.5 w-3.5" />
                            <span>Save Solution</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              ))}

              {sending && (
                <div className="flex justify-start">
                  <div className="max-w-[88%] sm:max-w-[78%] rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D20] px-4 py-3.5">
                    {streamingReply ? (
                      <MarkdownRenderer content={streamingReply} />
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span>Analyzing problem and structuring response...</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-200 flex flex-wrap items-center justify-between gap-3"
            >
              <span>{errorMsg}</span>
              {unsavedTurn && (
                <button
                  type="button"
                  disabled={retryingSave}
                  onClick={() => void handleRetrySaveTurn()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {retryingSave ? 'Saving...' : 'Retry Save'}
                </button>
              )}
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>

        {/* Input Composer */}
        <form
          onSubmit={handleSubmit}
          className="border-t border-slate-200 dark:border-slate-800 p-4 bg-slate-50/70 dark:bg-[#080D20]/90"
        >
          <div className="flex items-end gap-3">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={2}
              maxLength={6000}
              disabled={sending}
              placeholder="Describe your challenge, question, or goal... (Enter to send, Shift+Enter for new line)"
              className="flex-1 resize-none rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#060918] px-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-5 py-3 text-sm font-semibold text-white hover:brightness-110 transition-all disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">{sending ? 'Thinking...' : 'Send'}</span>
            </button>
          </div>
        </form>
      </section>

      <ConfirmDialog
        open={Boolean(convToDelete)}
        title="Delete conversation?"
        description="This permanently removes the selected conversation and all its messages from your history."
        confirmLabel="Delete"
        danger
        loading={deletingConv}
        onConfirm={() => void confirmDeleteConversation()}
        onCancel={() => setConvToDelete(null)}
      />

      <ConfirmDialog
        open={confirmClearOpen}
        title="Clear current conversation?"
        description="This will remove the current conversation thread and start a fresh session."
        confirmLabel="Clear Chat"
        danger
        loading={deletingConv}
        onConfirm={() => void handleClearActive()}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
}
