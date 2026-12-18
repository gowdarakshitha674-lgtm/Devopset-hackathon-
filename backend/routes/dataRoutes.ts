import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import {
  FirestoreRestError,
  createDocWithServerTimestamp,
  deleteUserDoc,
  runUserQuery,
} from '../services/firestoreRestService.ts';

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
const VALID_SOURCE_TYPES = new Set(['chat', 'analysis', 'recommendation']);
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function parseQueryLimit(raw: unknown, defaultLimit = 50): number {
  const num = typeof raw === 'string' ? Number.parseInt(raw, 10) : defaultLimit;
  if (!Number.isFinite(num) || num < 1) return defaultLimit;
  return Math.min(num, 100);
}

function handleDataError(res: Response, err: unknown, fallback: string) {
  if (err instanceof FirestoreRestError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error('Data route error:', err instanceof Error ? err.message : 'Unknown error');
  res.status(500).json({ error: fallback });
}

export const dataRoutes = Router();

dataRoutes.get('/problems', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const limitCount = parseQueryLimit(req.query.limit, 50);
    const problems = await runUserQuery(req.idToken!, 'problems', req.user!.uid, limitCount, 'createdAt');
    res.status(200).json({ problems });
  } catch (err) {
    handleDataError(res, err, 'Failed to load problems.');
  }
});

dataRoutes.post('/problems', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  if (!isPlainObject(req.body)) {
    res.status(400).json({ error: 'Invalid request payload.' });
    return;
  }

  const { title, description, category, priority } = req.body;

  if (typeof title !== 'string' || title.trim().length < 3 || title.trim().length > 200) {
    res.status(400).json({ error: 'Title must be between 3 and 200 characters.' });
    return;
  }
  if (typeof description !== 'string' || description.trim().length < 10 || description.trim().length > 8000) {
    res.status(400).json({ error: 'Description must be between 10 and 8,000 characters.' });
    return;
  }
  if (typeof category !== 'string' || !VALID_CATEGORIES.has(category)) {
    res.status(400).json({ error: 'Invalid category.' });
    return;
  }
  if (typeof priority !== 'string' || !VALID_PRIORITIES.has(priority)) {
    res.status(400).json({ error: 'Invalid priority.' });
    return;
  }

  const problemId = `prob_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

  try {
    const problem = await createDocWithServerTimestamp(
      req.idToken!,
      'problems',
      problemId,
      {
        problemId,
        userId: req.user!.uid,
        title: title.trim(),
        description: description.trim(),
        category,
        priority,
      },
      ['createdAt'],
    );
    res.status(201).json({ problem });
  } catch (err) {
    handleDataError(res, err, 'Failed to create problem.');
  }
});

dataRoutes.get('/history', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const limitCount = parseQueryLimit(req.query.limit, 50);
    const [analyses, conversations] = await Promise.all([
      runUserQuery(req.idToken!, 'analyses', req.user!.uid, limitCount, 'createdAt'),
      runUserQuery(req.idToken!, 'conversations', req.user!.uid, limitCount, 'updatedAt'),
    ]);
    res.status(200).json({ analyses, conversations });
  } catch (err) {
    handleDataError(res, err, 'Failed to load history.');
  }
});

dataRoutes.get('/solutions', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const limitCount = parseQueryLimit(req.query.limit, 50);
    const solutions = await runUserQuery(
      req.idToken!,
      'savedSolutions',
      req.user!.uid,
      limitCount,
      'createdAt',
    );
    res.status(200).json({ solutions });
  } catch (err) {
    handleDataError(res, err, 'Failed to load saved solutions.');
  }
});

dataRoutes.post('/solutions/save', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  if (!isPlainObject(req.body)) {
    res.status(400).json({ error: 'Invalid request payload.' });
    return;
  }

  const { title, content, category, sourceType } = req.body;

  if (typeof title !== 'string' || title.trim().length < 1 || title.trim().length > 200) {
    res.status(400).json({ error: 'Title must be between 1 and 200 characters.' });
    return;
  }
  if (typeof content !== 'string' || content.trim().length < 1 || content.trim().length > 20000) {
    res.status(400).json({ error: 'Content must be between 1 and 20,000 characters.' });
    return;
  }
  if (category !== undefined && (typeof category !== 'string' || !VALID_CATEGORIES.has(category))) {
    res.status(400).json({ error: 'Invalid category.' });
    return;
  }
  if (sourceType !== undefined && (typeof sourceType !== 'string' || !VALID_SOURCE_TYPES.has(sourceType))) {
    res.status(400).json({ error: 'Invalid source type.' });
    return;
  }

  const safeCategory = typeof category === 'string' ? category : 'General Problems';
  const safeSource = typeof sourceType === 'string' ? sourceType : 'chat';
  const solutionId = `sol_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

  try {
    const solution = await createDocWithServerTimestamp(
      req.idToken!,
      'savedSolutions',
      solutionId,
      {
        solutionId,
        userId: req.user!.uid,
        title: title.trim(),
        content: content.trim(),
        category: safeCategory,
        sourceType: safeSource,
      },
      ['createdAt'],
    );
    res.status(201).json({ solution });
  } catch (err) {
    handleDataError(res, err, 'Failed to save solution.');
  }
});

dataRoutes.delete('/solutions/:id', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const rawId = req.params.id;
  const solutionId = Array.isArray(rawId) ? rawId[0] : rawId;
  if (!solutionId || !SAFE_ID_REGEX.test(solutionId)) {
    res.status(400).json({ error: 'Invalid solution identifier.' });
    return;
  }

  try {
    await deleteUserDoc(req.idToken!, 'savedSolutions', solutionId);
    res.status(200).json({ deleted: true, solutionId });
  } catch (err) {
    handleDataError(res, err, 'Failed to delete solution.');
  }
});
