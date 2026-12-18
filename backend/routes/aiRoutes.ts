import { Router, type Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { aiLimiter } from '../middleware/rateLimit.ts';
import {
  analyzeProblemWithAI,
  generateChatResponse,
  generateSmartRecommendations,
  streamChatResponse,
  type ChatTurnInput,
} from '../services/geminiService.ts';

const VALID_CATEGORIES = new Set([
  'Education',
  'Technology',
  'Programming',
  'Productivity',
  'Business',
  'Personal Development',
  'General Problems',
]);

const VALID_PRIORITIES = new Set(['Low', 'Medium', 'High', 'Critical']);

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function mapGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : '';
  console.error('Gemini API route error:', msg || 'Unknown error');

  if (msg === 'GEMINI_API_KEY_MISSING') {
    return {
      status: 503,
      message: 'AI service is not configured yet. Please set GEMINI_API_KEY in server secrets.',
    };
  }
  if (msg === 'AI_INVALID_JSON' || msg === 'AI_INCOMPLETE_RESPONSE' || msg === 'AI_EMPTY_RESPONSE') {
    return {
      status: 502,
      message: 'The AI returned an incomplete response. Please try again or add more detail.',
    };
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'AI rate limit reached. Please wait a moment and try again.',
    };
  }
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 502,
      message: 'AI service authorization failed. Please verify the configured Gemini API key.',
    };
  }
  return {
    status: 500,
    message: 'Unable to complete the AI request right now. Please try again shortly.',
  };
}

export const aiRoutes = Router();

aiRoutes.use(aiLimiter);

aiRoutes.post('/chat', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  if (!isPlainObject(req.body)) {
    res.status(400).json({ error: 'Invalid request payload.' });
    return;
  }

  const { message, history, stream } = req.body;

  if (typeof message !== 'string' || message.trim().length === 0 || message.length > 6000) {
    res.status(400).json({ error: 'Message must be a non-empty string up to 6,000 characters.' });
    return;
  }

  const sanitizedHistory: ChatTurnInput[] = Array.isArray(history)
    ? history
        .filter(
          (item): item is ChatTurnInput =>
            Boolean(item) &&
            typeof item === 'object' &&
            (item.role === 'user' || item.role === 'assistant') &&
            typeof item.content === 'string' &&
            item.content.trim().length > 0 &&
            item.content.length <= 15000,
        )
        .slice(-16)
    : [];

  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });

  if (stream === true) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    try {
      const fullReply = await streamChatResponse(
        sanitizedHistory,
        message.trim(),
        (chunk) => {
          if (!res.writableEnded && !controller.signal.aborted) {
            res.write(`data: ${JSON.stringify({ type: 'delta', text: chunk })}\n\n`);
          }
        },
        controller.signal,
      );

      if (!res.writableEnded && !controller.signal.aborted) {
        res.write(`data: ${JSON.stringify({ type: 'done', reply: fullReply })}\n\n`);
        res.end();
      }
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        if (!res.writableEnded) res.end();
        return;
      }
      const mapped = mapGeminiError(err);
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ type: 'error', error: mapped.message })}\n\n`);
        res.end();
      }
    }
    return;
  }

  try {
    const reply = await generateChatResponse(sanitizedHistory, message.trim(), controller.signal);
    if (!controller.signal.aborted) {
      res.status(200).json({ reply });
    }
  } catch (err) {
    if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      return;
    }
    const mapped = mapGeminiError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

aiRoutes.post('/analyze', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  if (!isPlainObject(req.body)) {
    res.status(400).json({ error: 'Invalid request payload.' });
    return;
  }

  const { title, description, category, priority } = req.body;

  if (typeof title !== 'string' || title.trim().length < 3 || title.trim().length > 200) {
    res.status(400).json({ error: 'Problem title must be between 3 and 200 characters.' });
    return;
  }

  if (typeof description !== 'string' || description.trim().length < 10 || description.trim().length > 8000) {
    res.status(400).json({ error: 'Problem description must be between 10 and 8,000 characters.' });
    return;
  }

  if (typeof category !== 'string' || !VALID_CATEGORIES.has(category)) {
    res.status(400).json({ error: 'Invalid problem category selected.' });
    return;
  }

  if (typeof priority !== 'string' || !VALID_PRIORITIES.has(priority)) {
    res.status(400).json({ error: 'Invalid priority level selected.' });
    return;
  }

  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });

  try {
    const analysis = await analyzeProblemWithAI(
      {
        title: title.trim(),
        description: description.trim(),
        category,
        priority,
      },
      controller.signal,
    );
    if (!controller.signal.aborted) {
      res.status(200).json({ analysis });
    }
  } catch (err) {
    if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      return;
    }
    const mapped = mapGeminiError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

aiRoutes.post('/recommend', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  if (!isPlainObject(req.body)) {
    res.status(400).json({ error: 'Invalid request payload.' });
    return;
  }

  const { title, description, category, priority, constraints } = req.body;

  if (typeof title !== 'string' || title.trim().length < 3 || title.trim().length > 200) {
    res.status(400).json({ error: 'Problem title must be between 3 and 200 characters.' });
    return;
  }

  if (typeof description !== 'string' || description.trim().length < 10 || description.trim().length > 8000) {
    res.status(400).json({ error: 'Problem description must be between 10 and 8,000 characters.' });
    return;
  }

  if (typeof category !== 'string' || !VALID_CATEGORIES.has(category)) {
    res.status(400).json({ error: 'Invalid problem category selected.' });
    return;
  }

  if (typeof priority !== 'string' || !VALID_PRIORITIES.has(priority)) {
    res.status(400).json({ error: 'Invalid priority level selected.' });
    return;
  }

  if (constraints !== undefined && typeof constraints !== 'string') {
    res.status(400).json({ error: 'Constraints must be text.' });
    return;
  }

  const safeConstraints =
    typeof constraints === 'string' && constraints.trim().length > 0
      ? constraints.trim().slice(0, 1500)
      : undefined;

  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });

  try {
    const recommendations = await generateSmartRecommendations(
      {
        title: title.trim(),
        description: description.trim(),
        category,
        priority,
        constraints: safeConstraints,
      },
      controller.signal,
    );
    if (!controller.signal.aborted) {
      res.status(200).json({ recommendations });
    }
  } catch (err) {
    if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      return;
    }
    const mapped = mapGeminiError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});
