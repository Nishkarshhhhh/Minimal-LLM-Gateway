import { NextFunction, Request, Response } from 'express';
import { budgetService } from '../services/budget.service';
import { AppError } from './error.middleware';

export async function budgetMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.apiKey) {
      throw new AppError(401, 'UNAUTHORIZED', 'API key context is missing');
    }

    const result = await budgetService.enforceDailyQuota(req.apiKey);
    req.dailyUsage = result;
    next();
  } catch (err) {
    next(err);
  }
}
