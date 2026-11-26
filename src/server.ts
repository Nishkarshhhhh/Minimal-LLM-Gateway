import { env } from './config/env';
import { app } from './app';
import { prisma } from './db/prisma';
import { redis } from './db/redis';

const server = app.listen(env.PORT, () => {
  console.log(
    `[Server] LLM Gateway listening on port ${env.PORT} (${env.NODE_ENV})`
  );
});

let isShuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  console.log(`[Server] Received ${signal}. Starting graceful shutdown...`);

  server.close(async (serverErr) => {
    if (serverErr) {
      console.error('[Server] Error closing HTTP server:', serverErr);
    }

    try {
      await prisma.$disconnect();
      console.log('[Server] Prisma disconnected.');
    } catch (err) {
      console.error('[Server] Error disconnecting Prisma:', err);
    }

    try {
      if (redis.status !== 'end') {
        await redis.quit();
      }
      console.log('[Server] Redis connection closed.');
    } catch (err) {
      console.error('[Server] Error closing Redis:', err);
    }

    process.exit(serverErr ? 1 : 0);
  });
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
