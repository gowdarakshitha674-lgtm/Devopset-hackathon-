import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import type {
  AnalysisRecord,
  ChatMessage,
  ConversationRecord,
  PriorityLevel,
  ProblemCategory,
  ProblemRecord,
  SavedSolutionRecord,
  ThemePreference,
  UserProfile,
} from '../types/novexa';
import { OperationType, db, handleFirestoreError } from './firebase';

export interface PaginatedResult<T> {
  items: T[];
  lastCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

export interface DashboardStats {
  totalProblems: number;
  totalAnalyses: number;
  totalConversations: number;
  totalSavedSolutions: number;
}

const inFlightProfiles = new Map<string, Promise<UserProfile>>();

function makeId(prefix: string): string {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${raw}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function clampString(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

function clampPageSize(value: number | undefined, fallback = 25, max = 100): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(1, Math.floor(value)), max);
}

function isMissingIndexError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return msg.includes('failed-precondition') || msg.includes('requires an index');
}

export function timestampToMillis(ts: unknown): number {
  if (!ts) return 0;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'number') return Number.isFinite(ts) ? ts : 0;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts) {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    const sec = Number((ts as { seconds: unknown }).seconds);
    const ns = Number((ts as { nanoseconds?: unknown }).nanoseconds ?? 0);
    return Number.isFinite(sec) ? sec * 1000 + Math.floor(ns / 1_000_000) : 0;
  }
  return 0;
}

export function formatTimestamp(ts: unknown): string {
  const ms = timestampToMillis(ts);
  if (!ms) return 'Pending sync';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(ms));
}

export async function ensureUserProfile(params: {
  uid: string;
  name: string;
  email: string;
}): Promise<UserProfile> {
  const existingPromise = inFlightProfiles.get(params.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async (): Promise<UserProfile> => {
    const path = `users/${params.uid}`;
    try {
      const ref = doc(db, 'users', params.uid);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        return snap.data() as UserProfile;
      }

      const profilePayload = {
        userId: params.uid,
        name: clampString(params.name || 'NOVEXA User', 120) || 'NOVEXA User',
        email: clampString(params.email || 'user@novexa.app', 200),
        themePreference: 'dark' as ThemePreference,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(ref, profilePayload);
      const committed = await getDoc(ref);
      if (committed.exists()) {
        return committed.data() as UserProfile;
      }
      return {
        ...profilePayload,
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  })();

  inFlightProfiles.set(params.uid, run);
  try {
    return await run;
  } finally {
    inFlightProfiles.delete(params.uid);
  }
}

export async function updateUserProfileRecord(
  uid: string,
  updates: { name?: string; themePreference?: ThemePreference },
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (typeof updates.name === 'string') {
      const cleaned = clampString(updates.name, 120);
      if (cleaned.length > 0) {
        payload.name = cleaned;
      }
    }
    if (updates.themePreference === 'dark' || updates.themePreference === 'light') {
      payload.themePreference = updates.themePreference;
    }
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getDashboardStats(uid: string): Promise<DashboardStats> {
  try {
    const [probAgg, analAgg, convAgg, solAgg] = await Promise.all([
      getCountFromServer(query(collection(db, 'problems'), where('userId', '==', uid))),
      getCountFromServer(query(collection(db, 'analyses'), where('userId', '==', uid))),
      getCountFromServer(query(collection(db, 'conversations'), where('userId', '==', uid))),
      getCountFromServer(query(collection(db, 'savedSolutions'), where('userId', '==', uid))),
    ]);

    return {
      totalProblems: probAgg.data().count,
      totalAnalyses: analAgg.data().count,
      totalConversations: convAgg.data().count,
      totalSavedSolutions: solAgg.data().count,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'dashboard-aggregates');
  }
}

export async function saveProblemAndAnalysis(params: {
  uid: string;
  title: string;
  description: string;
  category: ProblemCategory;
  priority: PriorityLevel;
  analysis: Omit<
    AnalysisRecord,
    'analysisId' | 'userId' | 'problemId' | 'problemTitle' | 'category' | 'priority' | 'createdAt'
  >;
}): Promise<{ problem: ProblemRecord; analysis: AnalysisRecord }> {
  const problemId = makeId('prob');
  const analysisId = makeId('anal');
  const path = `analyses/${analysisId}`;

  try {
    const batch = writeBatch(db);
    const problemRef = doc(db, 'problems', problemId);
    const analysisRef = doc(db, 'analyses', analysisId);

    const safeTitle = clampString(params.title, 200);
    const safeDesc = clampString(params.description, 8000);

    const problemDoc = {
      problemId,
      userId: params.uid,
      title: safeTitle,
      description: safeDesc,
      category: params.category,
      priority: params.priority,
      createdAt: serverTimestamp(),
    };

    const safeChallenges = (params.analysis.challenges ?? [])
      .slice(0, 20)
      .map((c) => clampString(String(c), 600))
      .filter(Boolean);
    if (safeChallenges.length === 0) {
      safeChallenges.push('Clarify constraints and success metrics.');
    }

    const safeSolutions = (params.analysis.solutions ?? []).slice(0, 15).map((s) => ({
      title: clampString(s.title || 'Candidate Approach', 200),
      approach: clampString(s.approach || '', 1500),
      pros: (s.pros ?? []).slice(0, 6).map((p) => clampString(String(p), 300)),
      cons: (s.cons ?? []).slice(0, 6).map((c) => clampString(String(c), 300)),
      effort: clampString(s.effort || 'TBD', 100),
      difficulty: (['Low', 'Medium', 'High'].includes(s.difficulty) ? s.difficulty : 'Medium') as
        | 'Low'
        | 'Medium'
        | 'High',
    }));
    if (safeSolutions.length === 0) {
      safeSolutions.push({
        title: 'Structured Execution',
        approach: 'Break the problem into incremental verifiable milestones.',
        pros: ['Reduces risk'],
        cons: ['Requires upfront scoping'],
        effort: '1-2 days',
        difficulty: 'Low',
      });
    }

    const safePlan = (params.analysis.actionPlan ?? [])
      .slice(0, 25)
      .map((step) => clampString(String(step), 600))
      .filter(Boolean);
    if (safePlan.length === 0) {
      safePlan.push('Define immediate next action and validate results.');
    }

    const analysisDoc = {
      analysisId,
      userId: params.uid,
      problemId,
      problemTitle: safeTitle,
      category: params.category,
      priority: params.priority,
      summary: clampString(params.analysis.summary || 'Analysis summary generated.', 4000),
      rootCause: clampString(params.analysis.rootCause || 'Root cause identified.', 4000),
      challenges: safeChallenges,
      solutions: safeSolutions,
      recommendedSolution: clampString(
        params.analysis.recommendedSolution || 'Follow the prioritized action plan.',
        4000,
      ),
      actionPlan: safePlan,
      expectedOutcome: clampString(
        params.analysis.expectedOutcome || 'Measurable progress toward resolving the problem.',
        4000,
      ),
      createdAt: serverTimestamp(),
    };

    batch.set(problemRef, problemDoc);
    batch.set(analysisRef, analysisDoc);
    await batch.commit();

    const [savedProblemSnap, savedAnalysisSnap] = await Promise.all([
      getDoc(problemRef),
      getDoc(analysisRef),
    ]);

    return {
      problem: savedProblemSnap.exists()
        ? (savedProblemSnap.data() as ProblemRecord)
        : ({ ...problemDoc, createdAt: Timestamp.now() } as ProblemRecord),
      analysis: savedAnalysisSnap.exists()
        ? (savedAnalysisSnap.data() as AnalysisRecord)
        : ({ ...analysisDoc, createdAt: Timestamp.now() } as AnalysisRecord),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function runOrderedPaginatedQuery<T>(params: {
  collectionName: string;
  uid: string;
  orderField: 'createdAt' | 'updatedAt';
  direction?: 'asc' | 'desc';
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}): Promise<PaginatedResult<T>> {
  const safeLimit = clampPageSize(params.pageSize, 25, 100);
  const dir = params.direction ?? 'desc';

  try {
    const constraints: QueryConstraint[] = [
      where('userId', '==', params.uid),
      orderBy(params.orderField, dir),
      orderBy(documentId(), dir),
    ];
    if (params.cursor) {
      constraints.push(startAfter(params.cursor));
    }
    constraints.push(limit(safeLimit + 1));

    const snap = await getDocs(query(collection(db, params.collectionName), ...constraints));
    const hasMore = snap.docs.length > safeLimit;
    const pageDocs = hasMore ? snap.docs.slice(0, safeLimit) : snap.docs;

    return {
      items: pageDocs.map((d) => d.data() as T),
      lastCursor: pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null,
      hasMore,
    };
  } catch (error) {
    if (isMissingIndexError(error) && !params.cursor) {
      const fallbackSnap = await getDocs(
        query(collection(db, params.collectionName), where('userId', '==', params.uid), limit(safeLimit)),
      );
      const sorted = fallbackSnap.docs
        .map((d) => d.data() as T & Record<string, unknown>)
        .sort((a, b) => {
          const diff = timestampToMillis(b[params.orderField]) - timestampToMillis(a[params.orderField]);
          return dir === 'desc' ? diff : -diff;
        });
      return {
        items: sorted,
        lastCursor: null,
        hasMore: false,
      };
    }
    handleFirestoreError(error, OperationType.LIST, params.collectionName);
  }
}

export async function getProblemById(problemId: string): Promise<ProblemRecord | null> {
  const path = `problems/${problemId}`;
  try {
    const snap = await getDoc(doc(db, 'problems', problemId));
    return snap.exists() ? (snap.data() as ProblemRecord) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function listUserProblems(uid: string, maxItems = 25): Promise<ProblemRecord[]> {
  const page = await runOrderedPaginatedQuery<ProblemRecord>({
    collectionName: 'problems',
    uid,
    orderField: 'createdAt',
    direction: 'desc',
    pageSize: maxItems,
  });
  return page.items;
}

export async function listUserAnalysesPage(
  uid: string,
  options: {
    pageSize?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
    direction?: 'asc' | 'desc';
  } = {},
): Promise<PaginatedResult<AnalysisRecord>> {
  return runOrderedPaginatedQuery<AnalysisRecord>({
    collectionName: 'analyses',
    uid,
    orderField: 'createdAt',
    direction: options.direction ?? 'desc',
    pageSize: options.pageSize ?? 25,
    cursor: options.cursor,
  });
}

export async function listUserAnalyses(uid: string, maxItems = 25): Promise<AnalysisRecord[]> {
  const page = await listUserAnalysesPage(uid, { pageSize: maxItems });
  return page.items;
}

export async function deleteAnalysisRecord(analysisId: string): Promise<void> {
  const path = `analyses/${analysisId}`;
  try {
    await deleteDoc(doc(db, 'analyses', analysisId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listUserConversationsPage(
  uid: string,
  options: {
    pageSize?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
    direction?: 'asc' | 'desc';
  } = {},
): Promise<PaginatedResult<ConversationRecord>> {
  return runOrderedPaginatedQuery<ConversationRecord>({
    collectionName: 'conversations',
    uid,
    orderField: 'updatedAt',
    direction: options.direction ?? 'desc',
    pageSize: options.pageSize ?? 25,
    cursor: options.cursor,
  });
}

export async function listUserConversations(
  uid: string,
  maxItems = 25,
): Promise<ConversationRecord[]> {
  const page = await listUserConversationsPage(uid, { pageSize: maxItems });
  return page.items;
}

export async function listConversationMessages(
  conversationId: string,
  maxItems = 150,
): Promise<{ messages: ChatMessage[]; hasOlder: boolean }> {
  const path = `conversations/${conversationId}/messages`;
  const safeLimit = clampPageSize(maxItems, 150, 200);
  try {
    const q = query(
      collection(db, 'conversations', conversationId, 'messages'),
      orderBy('createdAt', 'desc'),
      orderBy(documentId(), 'desc'),
      limit(safeLimit + 1),
    );
    const snap = await getDocs(q);
    const hasOlder = snap.docs.length > safeLimit;
    const recentDocs = hasOlder ? snap.docs.slice(0, safeLimit) : snap.docs;
    const messages = recentDocs.map((d) => d.data() as ChatMessage).reverse();
    return { messages, hasOlder };
  } catch (error) {
    if (isMissingIndexError(error)) {
      const fallbackSnap = await getDocs(
        query(
          collection(db, 'conversations', conversationId, 'messages'),
          orderBy('createdAt', 'desc'),
          limit(safeLimit + 1),
        ),
      );
      const hasOlder = fallbackSnap.docs.length > safeLimit;
      const recentDocs = hasOlder ? fallbackSnap.docs.slice(0, safeLimit) : fallbackSnap.docs;
      return {
        messages: recentDocs.map((d) => d.data() as ChatMessage).reverse(),
        hasOlder,
      };
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function appendChatTurnToFirestore(params: {
  uid: string;
  conversationId?: string;
  existingMessageCount?: number;
  titleIfNew?: string;
  userText: string;
  assistantText: string;
}): Promise<{
  conversationId: string;
  userMessage: ChatMessage;
  assistantMessage: ChatMessage;
  totalMessageCount: number;
}> {
  const isNew = !params.conversationId;
  const conversationId = params.conversationId || makeId('conv');
  const userMessageId = makeId('msg');
  const assistantMessageId = makeId('msg');
  const path = `conversations/${conversationId}`;

  try {
    const batch = writeBatch(db);
    const convRef = doc(db, 'conversations', conversationId);
    const preview = clampString(params.assistantText.replace(/\s+/g, ' '), 280);

    let currentCount = params.existingMessageCount ?? 0;
    if (!isNew) {
      const convSnap = await getDoc(convRef);
      if (convSnap.exists()) {
        const storedCount = (convSnap.data() as ConversationRecord).messageCount;
        if (typeof storedCount === 'number' && Number.isFinite(storedCount)) {
          currentCount = Math.max(currentCount, storedCount);
        }
      }
    }

    const nextCount = currentCount + 2;

    if (isNew) {
      batch.set(convRef, {
        conversationId,
        userId: params.uid,
        title: clampString(params.titleIfNew || params.userText, 180) || 'New Conversation',
        lastMessagePreview: preview,
        messageCount: nextCount,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(convRef, {
        lastMessagePreview: preview,
        messageCount: nextCount,
        updatedAt: serverTimestamp(),
      });
    }

    const userMsgRef = doc(db, 'conversations', conversationId, 'messages', userMessageId);
    const assistantMsgRef = doc(db, 'conversations', conversationId, 'messages', assistantMessageId);

    const userDoc = {
      messageId: userMessageId,
      conversationId,
      userId: params.uid,
      role: 'user' as const,
      content: clampString(params.userText, 20000),
      createdAt: serverTimestamp(),
    };

    const assistantDoc = {
      messageId: assistantMessageId,
      conversationId,
      userId: params.uid,
      role: 'assistant' as const,
      content: clampString(params.assistantText, 20000),
      createdAt: serverTimestamp(),
    };

    batch.set(userMsgRef, userDoc);
    batch.set(assistantMsgRef, assistantDoc);
    await batch.commit();

    const [savedUserSnap, savedAssistantSnap] = await Promise.all([
      getDoc(userMsgRef),
      getDoc(assistantMsgRef),
    ]);

    return {
      conversationId,
      userMessage: savedUserSnap.exists()
        ? (savedUserSnap.data() as ChatMessage)
        : ({ ...userDoc, createdAt: Timestamp.now() } as ChatMessage),
      assistantMessage: savedAssistantSnap.exists()
        ? (savedAssistantSnap.data() as ChatMessage)
        : ({ ...assistantDoc, createdAt: Timestamp.now() } as ChatMessage),
      totalMessageCount: nextCount,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteConversationRecord(conversationId: string): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    while (true) {
      const msgSnap = await getDocs(
        query(collection(db, 'conversations', conversationId, 'messages'), limit(400)),
      );
      if (msgSnap.empty) break;

      const batch = writeBatch(db);
      msgSnap.docs.forEach((m) => batch.delete(m.ref));
      await batch.commit();

      if (msgSnap.size < 400) break;
    }

    await deleteDoc(doc(db, 'conversations', conversationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listSavedSolutionsPage(
  uid: string,
  options: {
    pageSize?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
  } = {},
): Promise<PaginatedResult<SavedSolutionRecord>> {
  return runOrderedPaginatedQuery<SavedSolutionRecord>({
    collectionName: 'savedSolutions',
    uid,
    orderField: 'createdAt',
    direction: 'desc',
    pageSize: options.pageSize ?? 25,
    cursor: options.cursor,
  });
}

export async function listSavedSolutions(
  uid: string,
  maxItems = 25,
): Promise<SavedSolutionRecord[]> {
  const page = await listSavedSolutionsPage(uid, { pageSize: maxItems });
  return page.items;
}

export async function createSavedSolution(params: {
  uid: string;
  title: string;
  content: string;
  category: ProblemCategory;
  sourceType: 'chat' | 'analysis' | 'recommendation';
}): Promise<SavedSolutionRecord> {
  const solutionId = makeId('sol');
  const path = `savedSolutions/${solutionId}`;
  try {
    const docRef = doc(db, 'savedSolutions', solutionId);
    const payload = {
      solutionId,
      userId: params.uid,
      title: clampString(params.title, 200) || 'Saved Solution',
      content: clampString(params.content, 20000),
      category: params.category,
      sourceType: params.sourceType,
      createdAt: serverTimestamp(),
    };
    await setDoc(docRef, payload);
    const savedSnap = await getDoc(docRef);
    return savedSnap.exists()
      ? (savedSnap.data() as SavedSolutionRecord)
      : ({ ...payload, createdAt: Timestamp.now() } as SavedSolutionRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteSavedSolution(solutionId: string): Promise<void> {
  const path = `savedSolutions/${solutionId}`;
  try {
    await deleteDoc(doc(db, 'savedSolutions', solutionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
