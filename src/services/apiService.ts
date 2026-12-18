import type {
  AnalysisRecord,
  PriorityLevel,
  ProblemCategory,
  RecommendationPayload,
} from '../types/novexa';
import { auth } from './firebase';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

function apiUrl(path: string): string {
  return `${API_BASE_URL}${path}`;
}

async function getAuthHeaders(): Promise<HeadersInit> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('You must be signed in to run AI requests.');
  }
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

function validateClientAnalysis(data: unknown): Omit<
  AnalysisRecord,
  'analysisId' | 'userId' | 'problemId' | 'problemTitle' | 'category' | 'priority' | 'createdAt'
> {
  if (!data || typeof data !== 'object') {
    throw new Error('Received an invalid analysis response from the server.');
  }
  const obj = data as Record<string, unknown>;
  if (
    typeof obj.summary !== 'string' ||
    typeof obj.rootCause !== 'string' ||
    !Array.isArray(obj.challenges) ||
    !Array.isArray(obj.solutions) ||
    typeof obj.recommendedSolution !== 'string' ||
    !Array.isArray(obj.actionPlan) ||
    typeof obj.expectedOutcome !== 'string'
  ) {
    throw new Error('The AI analysis response was incomplete. Please try again.');
  }

  const solutions = obj.solutions
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item) => {
      const difficulty: 'Low' | 'Medium' | 'High' =
        item.difficulty === 'Low' || item.difficulty === 'Medium' || item.difficulty === 'High'
          ? item.difficulty
          : 'Medium';
      return {
        title: typeof item.title === 'string' ? item.title : 'Candidate Approach',
        approach: typeof item.approach === 'string' ? item.approach : '',
        pros: Array.isArray(item.pros) ? item.pros.map(String) : [],
        cons: Array.isArray(item.cons) ? item.cons.map(String) : [],
        effort: typeof item.effort === 'string' ? item.effort : 'TBD',
        difficulty,
      };
    });

  return {
    summary: obj.summary,
    rootCause: obj.rootCause,
    challenges: obj.challenges.map(String),
    solutions,
    recommendedSolution: obj.recommendedSolution,
    actionPlan: obj.actionPlan.map(String),
    expectedOutcome: obj.expectedOutcome,
  };
}

function validateClientRecommendations(data: unknown): RecommendationPayload {
  if (!data || typeof data !== 'object') {
    throw new Error('Received an invalid recommendations response from the server.');
  }
  const obj = data as Record<string, unknown>;
  if (!Array.isArray(obj.recommendedActions) || !Array.isArray(obj.alternativeSolutions)) {
    throw new Error('The AI recommendations response was incomplete. Please try again.');
  }

  const recommendedActions = obj.recommendedActions
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item) => ({
      action: typeof item.action === 'string' ? item.action : 'Recommended Action',
      rationale: typeof item.rationale === 'string' ? item.rationale : '',
      impact: typeof item.impact === 'string' ? item.impact : 'High',
    }));

  const alternativeSolutions = obj.alternativeSolutions
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item) => {
      const difficultyLevel: 'Low' | 'Medium' | 'High' =
        item.difficultyLevel === 'Low' ||
        item.difficultyLevel === 'Medium' ||
        item.difficultyLevel === 'High'
          ? item.difficultyLevel
          : 'Medium';
      return {
        title: typeof item.title === 'string' ? item.title : 'Alternative Option',
        description: typeof item.description === 'string' ? item.description : '',
        requiredResources: Array.isArray(item.requiredResources)
          ? item.requiredResources.map(String)
          : [],
        difficultyLevel,
        estimatedEffort: typeof item.estimatedEffort === 'string' ? item.estimatedEffort : 'TBD',
        pros: Array.isArray(item.pros) ? item.pros.map(String) : [],
        cons: Array.isArray(item.cons) ? item.cons.map(String) : [],
      };
    });

  return {
    recommendedActions,
    alternativeSolutions,
    disclaimer:
      typeof obj.disclaimer === 'string' && obj.disclaimer.trim()
        ? obj.disclaimer
        : 'AI-generated suggestions: please review these options against your operational constraints and judgment before implementation.',
  };
}

export async function streamChatReply(params: {
  message: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  onDelta: (chunk: string) => void;
  signal?: AbortSignal;
}): Promise<string> {
  const headers = await getAuthHeaders();
  const response = await fetch(apiUrl('/api/ai/chat'), {
    method: 'POST',
    headers,
    signal: params.signal,
    body: JSON.stringify({
      message: params.message,
      history: params.history,
      stream: true,
    }),
  });

  if (!response.ok) {
    const errData = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(errData.error || 'Unable to reach the AI assistant right now.');
  }

  if (!response.body) {
    throw new Error('Streaming response is unavailable in this browser.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalReply = '';
  let receivedDone = false;

  const processEventBlock = (rawBlock: string) => {
    const dataLines = rawBlock
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart());

    if (dataLines.length === 0) return;

    const payloadText = dataLines.join('\n').trim();
    if (!payloadText) return;

    let parsed: {
      type?: 'delta' | 'done' | 'error';
      text?: string;
      reply?: string;
      error?: string;
    };
    try {
      parsed = JSON.parse(payloadText) as typeof parsed;
    } catch {
      return;
    }

    if (parsed.type === 'delta' && parsed.text) {
      finalReply += parsed.text;
      params.onDelta(parsed.text);
    } else if (parsed.type === 'done') {
      receivedDone = true;
      if (parsed.reply) {
        finalReply = parsed.reply;
      }
    } else if (parsed.type === 'error') {
      throw new Error(parsed.error || 'The AI assistant encountered an error.');
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        break;
      }
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

      const events = buffer.split('\n\n');
      buffer = events.pop() ?? '';

      for (const rawEvent of events) {
        processEventBlock(rawEvent);
      }
    }

    const trailing = buffer.replace(/\r\n/g, '\n').trim();
    if (trailing) {
      for (const block of trailing.split('\n\n')) {
        processEventBlock(block);
      }
    }
  } finally {
    reader.releaseLock();
  }

  if (!finalReply.trim() && !receivedDone) {
    throw new Error('The AI stream ended unexpectedly. Please try again.');
  }
  if (!finalReply.trim()) {
    throw new Error('The AI assistant returned an empty response.');
  }

  return finalReply;
}

export async function analyzeProblemRequest(params: {
  title: string;
  description: string;
  category: ProblemCategory;
  priority: PriorityLevel;
  signal?: AbortSignal;
}): Promise<
  Omit<
    AnalysisRecord,
    'analysisId' | 'userId' | 'problemId' | 'problemTitle' | 'category' | 'priority' | 'createdAt'
  >
> {
  const headers = await getAuthHeaders();
  const response = await fetch(apiUrl('/api/ai/analyze'), {
    method: 'POST',
    headers,
    signal: params.signal,
    body: JSON.stringify({
      title: params.title,
      description: params.description,
      category: params.category,
      priority: params.priority,
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    analysis?: unknown;
    error?: string;
  };

  if (!response.ok || !data.analysis) {
    throw new Error(data.error || 'Failed to analyze problem. Please try again.');
  }

  return validateClientAnalysis(data.analysis);
}

export async function recommendSolutionsRequest(params: {
  title: string;
  description: string;
  category: ProblemCategory;
  priority: PriorityLevel;
  constraints?: string;
  signal?: AbortSignal;
}): Promise<RecommendationPayload> {
  const headers = await getAuthHeaders();
  const response = await fetch(apiUrl('/api/ai/recommend'), {
    method: 'POST',
    headers,
    signal: params.signal,
    body: JSON.stringify({
      title: params.title,
      description: params.description,
      category: params.category,
      priority: params.priority,
      constraints: params.constraints,
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    recommendations?: unknown;
    error?: string;
  };

  if (!response.ok || !data.recommendations) {
    throw new Error(data.error || 'Failed to generate recommendations. Please try again.');
  }

  return validateClientRecommendations(data.recommendations);
}
