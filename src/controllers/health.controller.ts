import { Request, Response } from 'express';
import { prisma } from '../db/prisma';
import { redis } from '../db/redis';

const HEALTH_CHECK_TIMEOUT_MS = 2000;

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Health check timed out after ${ms}ms`));
    }, ms);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export async function getHealth(_req: Request, res: Response): Promise<void> {
  const [dbResult, redisResult] = await Promise.allSettled([
    withTimeout(prisma.$queryRaw`SELECT 1`, HEALTH_CHECK_TIMEOUT_MS),
    withTimeout(redis.ping(), HEALTH_CHECK_TIMEOUT_MS),
  ]);

  const database = dbResult.status === 'fulfilled' ? 'up' : 'down';
  const redisStatus =
    redisResult.status === 'fulfilled' && redisResult.value === 'PONG'
      ? 'up'
      : 'down';

  const isHealthy = database === 'up' && redisStatus === 'up';

  res.status(isHealthy ? 200 : 503).json({
    status: isHealthy ? 'ok' : 'degraded',
    services: {
      database,
      redis: redisStatus,
    },
    timestamp: new Date().toISOString(),
  });
}
