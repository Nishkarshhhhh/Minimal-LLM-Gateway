import { NextFunction, Request, Response } from 'express';
import { AppError } from '../middleware/error.middleware';
import { usageRepository } from '../repositories/usage.repository';

function parseLimit(rawLimit: unknown): number {
  if (typeof rawLimit !== 'string' || rawLimit.trim() === '') {
    return 50;
  }

  const parsed = Number(rawLimit);
  if (!Number.isFinite(parsed)) {
    return 50;
  }

  return Math.min(100, Math.max(1, Math.trunc(parsed)));
}

export async function getUsageLogs(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.apiKey) {
      throw new AppError(401, 'UNAUTHORIZED', 'API key context is missing');
    }

    const limit = parseLimit(req.query.limit);
    const logs = await usageRepository.findByApiKey(req.apiKey.id, limit);

    res.status(200).json({ data: logs });
  } catch (err) {
    next(err);
  }
}

export async function getUsageSummary(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.apiKey) {
      throw new AppError(401, 'UNAUTHORIZED', 'API key context is missing');
    }

    const summary = await usageRepository.getSummaryByApiKey(req.apiKey.id);

    res.status(200).json({
      apiKeyId: req.apiKey.id,
      keyPrefix: req.apiKey.keyPrefix,
      dailyRequestLimit: req.apiKey.dailyRequestLimit,
      summary,
    });
  } catch (err) {
    next(err);
  }
}
