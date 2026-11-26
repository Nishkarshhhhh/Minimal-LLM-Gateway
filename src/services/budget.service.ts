import { VirtualApiKey } from '@prisma/client';
import { AppError } from '../middleware/error.middleware';
import { budgetRepository } from '../repositories/budget.repository';
import { getUtcDateString } from '../utils/date';

export interface DailyUsageQuotaResult {
  currentCount: number;
  limit: number;
}

export const budgetService = {
  async enforceDailyQuota(
    apiKey: VirtualApiKey
  ): Promise<DailyUsageQuotaResult> {
    const usageDateStr = getUtcDateString();
    const { allowed, currentCount } =
      await budgetRepository.tryConsumeDailyRequest(
        apiKey.id,
        usageDateStr,
        apiKey.dailyRequestLimit
      );

    if (!allowed) {
      throw new AppError(
        429,
        'DAILY_BUDGET_EXCEEDED',
        `Daily request limit of ${apiKey.dailyRequestLimit} reached`
      );
    }

    return {
      currentCount,
      limit: apiKey.dailyRequestLimit,
    };
  },
};
