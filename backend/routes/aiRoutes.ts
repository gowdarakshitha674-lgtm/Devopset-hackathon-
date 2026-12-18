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

function mapGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : 'Unexpected AI service error.';
  if (msg.includes('GEMINI_API_KEY')) {
    return { status: 503, message: msg };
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
      message: 'AI API key is invalid or unauthorized. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  return { status: 500, message: msg };
}

export const aiRoutes = Router();

aiRoutes.use(aiLimiter);

aiRoutes.post('/chat', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const { message, history, stream } = req.body ?? {};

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

  if (stream === true) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');

    try {
      const fullReply = await streamChatResponse(sanitizedHistory, message.trim(), (chunk) => {
        res.write(`data: ${JSON.stringify({ type: 'delta', text: chunk })}\n\n`);
      });
      res.write(`data: ${JSON.stringify({ type: 'done', reply: fullReply })}\n\n`);
      res.end();
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.write(`data: ${JSON.stringify({ type: 'error', error: mapped.message })}\n\n`);
      res.end();
    }
    return;
  }

  try {
    const reply = await generateChatResponse(sanitizedHistory, message.trim());
    res.status(200).json({ reply });
  } catch (err) {
    const mapped = mapGeminiError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

aiRoutes.post('/analyze', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const { title, description, category, priority } = req.body ?? {};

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

  try {
    const analysis = await analyzeProblemWithAI({
      title: title.trim(),
      description: description.trim(),
      category,
      priority,
    });
    res.status(200).json({ analysis });
  } catch (err) {
    const mapped = mapGeminiError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

aiRoutes.post('/recommend', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const { title, description, category, priority, constraints } = req.body ?? {};

  if (typeof title !== 'string' || title.trim().length < 3 || title.trim().length > 200) {
    res.status(400).json({ error: 'Problem title must be between 3 and 200 characters.' });
    return;
  }

  if (typeof description !== 'string' || description.trim().length < 10 || description.trim().length > 8000) {
    res.status(400).json({ error: 'Problem description must be between 10 and 8,000 characters.' });
    return;
  }

  const safeCategory = typeof category === 'string' && VALID_CATEGORIES.has(category) ? category : 'General Problems';
  const safePriority = typeof priority === 'string' && VALID_PRIORITIES.has(priority) ? priority : 'Medium';
  const safeConstraints = typeof constraints === 'string' ? constraints.trim().slice(0, 1500) : undefined;

  try {
    const recommendations = await generateSmartRecommendations({
      title: title.trim(),
      description: description.trim(),
      category: safeCategory,
      priority: safePriority,
      constraints: safeConstraints,
    });
    res.status(200).json({ recommendations });
  } catch (err) {
    const mapped = mapGeminiError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});
