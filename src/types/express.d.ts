import 'express';
import { VirtualApiKey } from '@prisma/client';

export interface DailyUsageInfo {
  currentCount: number;
  limit: number;
}

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      apiKey?: VirtualApiKey;
      dailyUsage?: DailyUsageInfo;
    }
  }
}
