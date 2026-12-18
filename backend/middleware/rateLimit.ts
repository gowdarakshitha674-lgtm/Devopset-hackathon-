import rateLimit from 'express-rate-limit';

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
  message: { error: 'AI request rate limit reached. Please wait a few minutes before trying again.' },
});
