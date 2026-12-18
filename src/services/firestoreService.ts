import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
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

export function timestampToMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts) {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    return Number((ts as { seconds: number }).seconds) * 1000;
  }
  return 0;
}

export function formatTimestamp(ts: unknown): string {
  const ms = timestampToMillis(ts);
  if (!ms) return 'Just now';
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
    return {
      ...profilePayload,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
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

    const nowMs = Date.now();
    return {
      problem: { ...problemDoc, createdAt: nowMs },
      analysis: { ...analysisDoc, createdAt: nowMs },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listUserProblems(uid: string, maxItems = 50): Promise<ProblemRecord[]> {
  const path = 'problems';
  try {
    const q = query(collection(db, path), where('userId', '==', uid), limit(maxItems));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as ProblemRecord)
      .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listUserAnalyses(uid: string, maxItems = 50): Promise<AnalysisRecord[]> {
  const path = 'analyses';
  try {
    const q = query(collection(db, path), where('userId', '==', uid), limit(maxItems));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as AnalysisRecord)
      .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteAnalysisRecord(analysisId: string): Promise<void> {
  const path = `analyses/${analysisId}`;
  try {
    await deleteDoc(doc(db, 'analyses', analysisId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listUserConversations(
  uid: string,
  maxItems = 40,
): Promise<ConversationRecord[]> {
  const path = 'conversations';
  try {
    const q = query(collection(db, path), where('userId', '==', uid), limit(maxItems));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as ConversationRecord)
      .sort((a, b) => timestampToMillis(b.updatedAt) - timestampToMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listConversationMessages(
  conversationId: string,
  maxItems = 100,
): Promise<ChatMessage[]> {
  const path = `conversations/${conversationId}/messages`;
  try {
    const q = query(
      collection(db, 'conversations', conversationId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(maxItems),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ChatMessage);
  } catch (error) {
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
    const nextCount = (params.existingMessageCount ?? 0) + 2;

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

    const nowMs = Date.now();
    return {
      conversationId,
      userMessage: { ...userDoc, createdAt: nowMs },
      assistantMessage: { ...assistantDoc, createdAt: nowMs + 1 },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteConversationRecord(conversationId: string): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    const msgSnap = await getDocs(
      query(collection(db, 'conversations', conversationId, 'messages'), limit(200)),
    );
    const batch = writeBatch(db);
    msgSnap.docs.forEach((m) => batch.delete(m.ref));
    batch.delete(doc(db, 'conversations', conversationId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listSavedSolutions(
  uid: string,
  maxItems = 60,
): Promise<SavedSolutionRecord[]> {
  const path = 'savedSolutions';
  try {
    const q = query(collection(db, path), where('userId', '==', uid), limit(maxItems));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as SavedSolutionRecord)
      .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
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
    const payload = {
      solutionId,
      userId: params.uid,
      title: clampString(params.title, 200) || 'Saved Solution',
      content: clampString(params.content, 20000),
      category: params.category,
      sourceType: params.sourceType,
      createdAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'savedSolutions', solutionId), payload);
    return { ...payload, createdAt: Date.now() };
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
