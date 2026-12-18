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

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = msg.includes('503') || msg.includes('500') || msg.includes('UNAVAILABLE');
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
    }
  }
  throw lastError;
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
): Promise<string> {
  const ai = getGeminiClient();
  const input = buildConversationInput(history, message);

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: GEMINI_MODEL,
      input,
      system_instruction: CHAT_SYSTEM_INSTRUCTION,
      store: false,
    }),
  );

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('The AI assistant returned an empty response. Please try rephrasing your question.');
  }
  return text;
}

export async function streamChatResponse(
  history: ChatTurnInput[],
  message: string,
  onDelta: (chunk: string) => void,
): Promise<string> {
  const ai = getGeminiClient();
  const input = buildConversationInput(history, message);

  const stream = await ai.interactions.create({
    model: GEMINI_MODEL,
    input,
    system_instruction: CHAT_SYSTEM_INSTRUCTION,
    stream: true,
    store: false,
  });

  let fullText = '';
  for await (const event of stream) {
    if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
      fullText += event.delta.text;
      onDelta(event.delta.text);
    }
  }

  if (!fullText.trim()) {
    throw new Error('The AI stream completed without text output.');
  }
  return fullText;
}

export async function analyzeProblemWithAI(
  payload: AnalyzeProblemInput,
): Promise<ProblemAnalysisResult> {
  const ai = getGeminiClient();

  const prompt = `Analyze the following problem and return a rigorous, practical, structured solution breakdown.

Problem Title: ${payload.title}
Category: ${payload.category}
Priority Level: ${payload.priority}
Detailed Description:
${payload.description}`;

  const interaction = await withRetry(() =>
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
  );

  const rawJson = interaction.output_text?.trim();
  if (!rawJson) {
    throw new Error('Failed to generate problem analysis.');
  }

  return JSON.parse(rawJson) as ProblemAnalysisResult;
}

export async function generateSmartRecommendations(payload: {
  title: string;
  description: string;
  category: string;
  priority: string;
  constraints?: string;
}): Promise<RecommendationResult> {
  const ai = getGeminiClient();

  const prompt = `Generate smart, decision-ready recommendations for this challenge:

Title: ${payload.title}
Category: ${payload.category}
Priority: ${payload.priority}
Context / Description:
${payload.description}
${payload.constraints ? `Additional Constraints / Goals:\n${payload.constraints}` : ''}`;

  const interaction = await withRetry(() =>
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
  );

  const rawJson = interaction.output_text?.trim();
  if (!rawJson) {
    throw new Error('Failed to generate recommendations.');
  }

  return JSON.parse(rawJson) as RecommendationResult;
}
