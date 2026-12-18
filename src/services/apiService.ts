import type {
  AnalysisRecord,
  PriorityLevel,
  ProblemCategory,
  RecommendationPayload,
} from '../types/novexa';
import { auth } from './firebase';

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

export async function streamChatReply(params: {
  message: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  onDelta: (chunk: string) => void;
}): Promise<string> {
  const headers = await getAuthHeaders();
  const response = await fetch('/api/ai/chat', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      message: params.message,
      history: params.history,
      stream: true,
    }),
  });

  if (!response.ok) {
    const errData = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(errData.error || `Request failed with status ${response.status}`);
  }

  if (!response.body) {
    throw new Error('Streaming response body unavailable.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalReply = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const events = buffer.split('\n\n');
    buffer = events.pop() ?? '';

    for (const rawEvent of events) {
      const dataLine = rawEvent
        .split('\n')
        .find((line) => line.startsWith('data: '));
      if (!dataLine) continue;
      const parsed = JSON.parse(dataLine.slice(6)) as {
        type: 'delta' | 'done' | 'error';
        text?: string;
        reply?: string;
        error?: string;
      };
      if (parsed.type === 'delta' && parsed.text) {
        finalReply += parsed.text;
        params.onDelta(parsed.text);
      } else if (parsed.type === 'done' && parsed.reply) {
        finalReply = parsed.reply;
      } else if (parsed.type === 'error') {
        throw new Error(parsed.error || 'AI stream encountered an error.');
      }
    }
  }

  return finalReply;
}

export async function analyzeProblemRequest(params: {
  title: string;
  description: string;
  category: ProblemCategory;
  priority: PriorityLevel;
}): Promise<
  Omit<
    AnalysisRecord,
    'analysisId' | 'userId' | 'problemId' | 'problemTitle' | 'category' | 'priority' | 'createdAt'
  >
> {
  const headers = await getAuthHeaders();
  const response = await fetch('/api/ai/analyze', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });

  const data = (await response.json().catch(() => ({}))) as {
    analysis?: Omit<
      AnalysisRecord,
      'analysisId' | 'userId' | 'problemId' | 'problemTitle' | 'category' | 'priority' | 'createdAt'
    >;
    error?: string;
  };

  if (!response.ok || !data.analysis) {
    throw new Error(data.error || 'Failed to analyze problem.');
  }

  return data.analysis;
}

export async function recommendSolutionsRequest(params: {
  title: string;
  description: string;
  category: ProblemCategory;
  priority: PriorityLevel;
  constraints?: string;
}): Promise<RecommendationPayload> {
  const headers = await getAuthHeaders();
  const response = await fetch('/api/ai/recommend', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });

  const data = (await response.json().catch(() => ({}))) as {
    recommendations?: RecommendationPayload;
    error?: string;
  };

  if (!response.ok || !data.recommendations) {
    throw new Error(data.error || 'Failed to generate recommendations.');
  }

  return data.recommendations;
}
