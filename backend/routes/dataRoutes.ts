import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import {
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

export const dataRoutes = Router();

dataRoutes.get('/problems', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const problems = await runUserQuery(req.idToken!, 'problems', req.user!.uid, 50);
    res.status(200).json({ problems });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load problems.' });
  }
});

dataRoutes.post('/problems', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const { title, description, category, priority } = req.body ?? {};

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
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create problem.' });
  }
});

dataRoutes.get('/history', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const [analyses, conversations] = await Promise.all([
      runUserQuery(req.idToken!, 'analyses', req.user!.uid, 50),
      runUserQuery(req.idToken!, 'conversations', req.user!.uid, 50),
    ]);
    res.status(200).json({ analyses, conversations });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load history.' });
  }
});

dataRoutes.get('/solutions', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const solutions = await runUserQuery(req.idToken!, 'savedSolutions', req.user!.uid, 50);
    res.status(200).json({ solutions });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load saved solutions.' });
  }
});

dataRoutes.post('/solutions/save', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const { title, content, category, sourceType } = req.body ?? {};

  if (typeof title !== 'string' || title.trim().length < 1 || title.trim().length > 200) {
    res.status(400).json({ error: 'Title must be between 1 and 200 characters.' });
    return;
  }
  if (typeof content !== 'string' || content.trim().length < 1 || content.trim().length > 20000) {
    res.status(400).json({ error: 'Content must be between 1 and 20,000 characters.' });
    return;
  }
  const safeCategory = typeof category === 'string' && VALID_CATEGORIES.has(category) ? category : 'General Problems';
  const safeSource = typeof sourceType === 'string' && VALID_SOURCE_TYPES.has(sourceType) ? sourceType : 'chat';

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
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save solution.' });
  }
});

dataRoutes.delete('/solutions/:id', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const solutionId = req.params.id;
  if (!solutionId || !SAFE_ID_REGEX.test(solutionId)) {
    res.status(400).json({ error: 'Invalid solution identifier.' });
    return;
  }

  try {
    await deleteUserDoc(req.idToken!, 'savedSolutions', solutionId);
    res.status(200).json({ deleted: true, solutionId });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete solution.' });
  }
});
