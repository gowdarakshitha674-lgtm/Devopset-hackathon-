import type { Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import type { AuthenticatedRequest } from './auth.ts';

export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 180,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a moment and try again.' },
});

export const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 45,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req: Request) => {
    const authReq = req as AuthenticatedRequest;
    if (authReq.user?.uid) {
      return `uid:${authReq.user.uid}`;
    }
    return `ip:${ipKeyGenerator(req.ip || '127.0.0.1')}`;
  },
  message: { error: 'AI request rate limit reached. Please wait a few minutes before trying again.' },
});
