import { NextFunction, Request, Response } from 'express';
import { redis } from '../db/redis';
import { AppError } from './error.middleware';

const RATE_LIMIT_LUA_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return current
`;

export async function rateLimitMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.apiKey) {
      throw new AppError(401, 'UNAUTHORIZED', 'API key context is missing');
    }

    const windowSeconds = 60;
    const bucket = Math.floor(Date.now() / (windowSeconds * 1000));
    const redisKey = `ratelimit:${req.apiKey.id}:${bucket}`;

    let currentCount: number;
    try {
      const rawCount = await redis.eval(
        RATE_LIMIT_LUA_SCRIPT,
        1,
        redisKey,
        String(windowSeconds + 5)
      );
      currentCount = Number(rawCount);
      if (!Number.isFinite(currentCount)) {
        throw new Error('Invalid Redis rate limit counter response');
      }
    } catch {
      throw new AppError(
        503,
        'RATE_LIMITER_UNAVAILABLE',
        'Rate limiter service unavailable; failing closed'
      );
    }

    const limit = req.apiKey.rateLimitPerMin;
    res.setHeader('X-RateLimit-Limit', String(limit));
    res.setHeader(
      'X-RateLimit-Remaining',
      String(Math.max(0, limit - currentCount))
    );

    if (currentCount > limit) {
      const retryAfterSec =
        windowSeconds - (Math.floor(Date.now() / 1000) % windowSeconds);
      res.setHeader('Retry-After', String(retryAfterSec));
      throw new AppError(
        429,
        'RATE_LIMIT_EXCEEDED',
        `Rate limit of ${limit} requests per minute exceeded`
      );
    }

    next();
  } catch (err) {
    next(err);
  }
}
