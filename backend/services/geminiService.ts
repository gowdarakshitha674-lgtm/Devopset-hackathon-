import { GEMINI_MODEL, getGeminiClient } from '../config/gemini.ts';

export interface ChatTurnInput {
  role: 'user' | 'assistant';
  content: string;
}

export interface AnalyzeProblemInput {
  title: string;
  description: string;
  category: string;
  priority: string;
}

export interface SolutionOption {
  title: string;
  approach: string;
  pros: string[];
  cons: string[];
  effort: string;
  difficulty: 'Low' | 'Medium' | 'High';
}

export interface ProblemAnalysisResult {
  summary: string;
  rootCause: string;
  challenges: string[];
  solutions: SolutionOption[];
  recommendedSolution: string;
  actionPlan: string[];
  expectedOutcome: string;
}

export interface RecommendationResult {
  recommendedActions: Array<{
    action: string;
    rationale: string;
    impact: string;
  }>;
  alternativeSolutions: Array<{
    title: string;
    description: string;
    pros: string[];
    cons: string[];
    requiredResources: string[];
    difficultyLevel: 'Low' | 'Medium' | 'High';
    estimatedEffort: string;
  }>;
  disclaimer: string;
}

const CHAT_SYSTEM_INSTRUCTION = `You are NOVEXA, an intelligent problem-solving and decision-support AI assistant.
Your mission is to help users understand complex challenges, clarify ambiguity, and arrive at clear, practical solutions.

Guidelines for every response:
1. Understand the user's core problem and context first. Ask concise clarifying questions when key constraints are missing.
2. Explain complicated concepts in clear, accessible language without unnecessary jargon.
3. Provide structured, step-by-step solutions using clean Markdown headings (## or ###), bullet points, and numbered steps.
4. Offer practical real-world examples and alternative approaches when tradeoffs exist.
5. End multi-step responses with a brief "Key Takeaways" summary.
6. Never fabricate citations, metrics, or external facts. Be candid about assumptions.`;

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

function createAbortError(): Error {
  const err = new Error('Request cancelled.');
  err.name = 'AbortError';
  return err;
}

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    function onAbort() {
      clearTimeout(timer);
      reject(createAbortError());
    }

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function withRetry<T>(
  fn: () => Promise<T>,
  options: { maxAttempts?: number; signal?: AbortSignal } = {},
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 3;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (options.signal?.aborted) {
      throw createAbortError();
    }
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (isAbortError(err) || options.signal?.aborted) {
        throw createAbortError();
      }
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('500') ||
        msg.includes('429') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('ECONNRESET') ||
        msg.includes('ETIMEDOUT');

      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }

      const jitter = Math.floor(Math.random() * 150);
      await sleepWithSignal(350 * 2 ** (attempt - 1) + jitter, options.signal);
    }
  }

  throw lastError;
}

function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

function parseJsonObject(raw: string): Record<string, unknown> {
  const cleaned = stripJsonCodeFence(raw);
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error('AI_INVALID_JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('AI_INVALID_JSON');
  }
  return parsed as Record<string, unknown>;
}

function asNonEmptyString(val: unknown, maxLen: number): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function asStringArray(val: unknown, maxItems: number, maxItemLen = 600): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .slice(0, maxItems)
    .map((item) => item.trim().slice(0, maxItemLen));
}

function normalizeDifficulty(val: unknown): 'Low' | 'Medium' | 'High' {
  if (val === 'Low' || val === 'Medium' || val === 'High') return val;
  if (typeof val === 'string') {
    const lower = val.toLowerCase();
    if (lower.includes('low') || lower.includes('easy')) return 'Low';
    if (lower.includes('high') || lower.includes('hard')) return 'High';
  }
  return 'Medium';
}

function validateAnalysisResult(raw: Record<string, unknown>): ProblemAnalysisResult {
  const summary = asNonEmptyString(raw.summary, 4000);
  const rootCause = asNonEmptyString(raw.rootCause, 4000);
  const recommendedSolution = asNonEmptyString(raw.recommendedSolution, 4000);
  const expectedOutcome = asNonEmptyString(raw.expectedOutcome, 4000);
  const challenges = asStringArray(raw.challenges, 20, 600);
  const actionPlan = asStringArray(raw.actionPlan, 25, 600);

  const rawSolutions = Array.isArray(raw.solutions) ? raw.solutions : [];
  const solutions: SolutionOption[] = rawSolutions
    .filter((s): s is Record<string, unknown> => Boolean(s) && typeof s === 'object' && !Array.isArray(s))
    .slice(0, 15)
    .map((s) => ({
      title: asNonEmptyString(s.title, 200) ?? 'Candidate Solution',
      approach: asNonEmptyString(s.approach, 1500) ?? 'Structured incremental implementation.',
      pros: asStringArray(s.pros, 6, 300),
      cons: asStringArray(s.cons, 6, 300),
      effort: asNonEmptyString(s.effort, 100) ?? 'Varies by scope',
      difficulty: normalizeDifficulty(s.difficulty),
    }))
    .filter((s) => s.pros.length > 0 || s.cons.length > 0 || s.approach.length > 0);

  if (
    !summary ||
    !rootCause ||
    !recommendedSolution ||
    !expectedOutcome ||
    challenges.length === 0 ||
    solutions.length === 0 ||
    actionPlan.length === 0
  ) {
    throw new Error('AI_INCOMPLETE_RESPONSE');
  }

  return {
    summary,
    rootCause,
    challenges,
    solutions,
    recommendedSolution,
    actionPlan,
    expectedOutcome,
  };
}

function validateRecommendationResult(raw: Record<string, unknown>): RecommendationResult {
  const rawActions = Array.isArray(raw.recommendedActions) ? raw.recommendedActions : [];
  const recommendedActions = rawActions
    .filter((a): a is Record<string, unknown> => Boolean(a) && typeof a === 'object' && !Array.isArray(a))
    .slice(0, 10)
    .map((a) => ({
      action: asNonEmptyString(a.action, 300) ?? '',
      rationale: asNonEmptyString(a.rationale, 1200) ?? '',
      impact: asNonEmptyString(a.impact, 200) ?? 'Medium',
    }))
    .filter((a) => a.action.length > 0 && a.rationale.length > 0);

  const rawAlts = Array.isArray(raw.alternativeSolutions) ? raw.alternativeSolutions : [];
  const alternativeSolutions = rawAlts
    .filter((a): a is Record<string, unknown> => Boolean(a) && typeof a === 'object' && !Array.isArray(a))
    .slice(0, 8)
    .map((a) => ({
      title: asNonEmptyString(a.title, 200) ?? '',
      description: asNonEmptyString(a.description, 1500) ?? '',
      pros: asStringArray(a.pros, 6, 300),
      cons: asStringArray(a.cons, 6, 300),
      requiredResources: asStringArray(a.requiredResources, 8, 300),
      difficultyLevel: normalizeDifficulty(a.difficultyLevel),
      estimatedEffort: asNonEmptyString(a.estimatedEffort, 120) ?? 'Flexible',
    }))
    .filter((a) => a.title.length > 0 && a.description.length > 0);

  const disclaimer =
    asNonEmptyString(raw.disclaimer, 600) ??
    'AI-generated suggestions: please review all actions and tradeoffs against your own constraints before implementation.';

  if (recommendedActions.length === 0 || alternativeSolutions.length === 0) {
    throw new Error('AI_INCOMPLETE_RESPONSE');
  }

  return {
    recommendedActions,
    alternativeSolutions,
    disclaimer,
  };
}

export function buildConversationInput(history: ChatTurnInput[], message: string) {
  const trimmedHistory = history.slice(-16);
  if (trimmedHistory.length === 0) {
    return message;
  }

  return [
    ...trimmedHistory.map((turn) =>
      turn.role === 'user'
        ? { type: 'user_input' as const, content: [{ type: 'text' as const, text: turn.content }] }
        : { type: 'model_output' as const, content: [{ type: 'text' as const, text: turn.content }] },
    ),
    { type: 'user_input' as const, content: [{ type: 'text' as const, text: message }] },
  ];
}

export async function generateChatResponse(
  history: ChatTurnInput[],
  message: string,
  signal?: AbortSignal,
): Promise<string> {
  const ai = getGeminiClient();
  const input = buildConversationInput(history, message);

  const interaction = await withRetry(
    () =>
      ai.interactions.create({
        model: GEMINI_MODEL,
        input,
        system_instruction: CHAT_SYSTEM_INSTRUCTION,
        store: false,
      }),
    { signal },
  );

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('AI_EMPTY_RESPONSE');
  }
  return text;
}

export async function streamChatResponse(
  history: ChatTurnInput[],
  message: string,
  onDelta: (chunk: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const ai = getGeminiClient();
  const input = buildConversationInput(history, message);

  const stream = await withRetry(
    () =>
      ai.interactions.create({
        model: GEMINI_MODEL,
        input,
        system_instruction: CHAT_SYSTEM_INSTRUCTION,
        stream: true,
        store: false,
      }),
    { signal },
  );

  let fullText = '';
  for await (const event of stream) {
    if (signal?.aborted) {
      throw createAbortError();
    }
    if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
      fullText += event.delta.text;
      onDelta(event.delta.text);
    }
  }

  if (!fullText.trim()) {
    throw new Error('AI_EMPTY_RESPONSE');
  }
  return fullText;
}

export async function analyzeProblemWithAI(
  payload: AnalyzeProblemInput,
  signal?: AbortSignal,
): Promise<ProblemAnalysisResult> {
  const ai = getGeminiClient();

  const prompt = `Analyze the following problem and return a rigorous, practical, structured solution breakdown.

Problem Title: ${payload.title}
Category: ${payload.category}
Priority Level: ${payload.priority}
Detailed Description:
${payload.description}`;

  const interaction = await withRetry(
    () =>
      ai.interactions.create({
        model: GEMINI_MODEL,
        input: prompt,
        system_instruction:
          'You are a senior analytical strategist at NOVEXA. Break down user problems into clear root causes, actionable solutions with realistic tradeoffs, and a concrete step-by-step execution plan. Always return valid JSON matching the requested schema.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: {
                type: 'string',
                description: 'Concise 2-4 sentence executive summary of the problem.',
              },
              rootCause: {
                type: 'string',
                description: 'Underlying root cause analysis explaining why the issue occurs.',
              },
              challenges: {
                type: 'array',
                items: { type: 'string' },
                description: '3 to 6 key challenges or constraints to address.',
              },
              solutions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    approach: { type: 'string' },
                    pros: { type: 'array', items: { type: 'string' } },
                    cons: { type: 'array', items: { type: 'string' } },
                    effort: { type: 'string', description: 'e.g. 2-4 hours, 1-2 weeks' },
                    difficulty: { type: 'string', enum: ['Low', 'Medium', 'High'] },
                  },
                  required: ['title', 'approach', 'pros', 'cons', 'effort', 'difficulty'],
                },
                description: '2 to 4 viable candidate solutions with tradeoffs.',
              },
              recommendedSolution: {
                type: 'string',
                description: 'Clear recommendation explaining which solution to pick and why.',
              },
              actionPlan: {
                type: 'array',
                items: { type: 'string' },
                description: '4 to 8 concrete, ordered steps to execute the recommended solution.',
              },
              expectedOutcome: {
                type: 'string',
                description: 'Realistic outcome and measurable signals of success after implementation.',
              },
            },
            required: [
              'summary',
              'rootCause',
              'challenges',
              'solutions',
              'recommendedSolution',
              'actionPlan',
              'expectedOutcome',
            ],
          },
        },
      }),
    { signal },
  );

  const rawJson = interaction.output_text?.trim();
  if (!rawJson) {
    throw new Error('AI_EMPTY_RESPONSE');
  }

  return validateAnalysisResult(parseJsonObject(rawJson));
}

export async function generateSmartRecommendations(
  payload: {
    title: string;
    description: string;
    category: string;
    priority: string;
    constraints?: string;
  },
  signal?: AbortSignal,
): Promise<RecommendationResult> {
  const ai = getGeminiClient();

  const prompt = `Generate smart, decision-ready recommendations for this challenge:

Title: ${payload.title}
Category: ${payload.category}
Priority: ${payload.priority}
Context / Description:
${payload.description}
${payload.constraints ? `Additional Constraints / Goals:\n${payload.constraints}` : ''}`;

  const interaction = await withRetry(
    () =>
      ai.interactions.create({
        model: GEMINI_MODEL,
        input: prompt,
        system_instruction:
          'You are NOVEXA Decision Advisor. Provide high-leverage recommended actions and distinct alternative approaches with balanced pros, cons, required resources, difficulty level, and estimated effort.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              recommendedActions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    action: { type: 'string' },
                    rationale: { type: 'string' },
                    impact: { type: 'string' },
                  },
                  required: ['action', 'rationale', 'impact'],
                },
                description: '3 to 5 immediate recommended actions.',
              },
              alternativeSolutions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    description: { type: 'string' },
                    pros: { type: 'array', items: { type: 'string' } },
                    cons: { type: 'array', items: { type: 'string' } },
                    requiredResources: { type: 'array', items: { type: 'string' } },
                    difficultyLevel: { type: 'string', enum: ['Low', 'Medium', 'High'] },
                    estimatedEffort: { type: 'string' },
                  },
                  required: [
                    'title',
                    'description',
                    'pros',
                    'cons',
                    'requiredResources',
                    'difficultyLevel',
                    'estimatedEffort',
                  ],
                },
                description: '3 alternative solution paths comparing resources, pros/cons, and effort.',
              },
              disclaimer: {
                type: 'string',
                description:
                  'Short advisory note reminding the user that these are AI-generated suggestions to review against their specific context.',
              },
            },
            required: ['recommendedActions', 'alternativeSolutions', 'disclaimer'],
          },
        },
      }),
    { signal },
  );

  const rawJson = interaction.output_text?.trim();
  if (!rawJson) {
    throw new Error('AI_EMPTY_RESPONSE');
  }

  return validateRecommendationResult(parseJsonObject(rawJson));
}
