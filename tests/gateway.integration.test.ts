process.env.LLM_PROVIDER = 'mock';

import request from 'supertest';
import { app } from '../src/app';
import { prisma } from '../src/db/prisma';
import { redis } from '../src/db/redis';
import { generateVirtualApiKey } from '../src/utils/crypto';
import { getUtcDateString } from '../src/utils/date';

interface CreatedTestKey {
  id: string;
  rawKey: string;
}

async function createTestKey(options: {
  name: string;
  dailyRequestLimit: number;
  rateLimitPerMin: number;
  isActive?: boolean;
  expiresAt?: Date | null;
}): Promise<CreatedTestKey> {
  const generated = generateVirtualApiKey();
  const record = await prisma.virtualApiKey.create({
    data: {
      name: options.name,
      keyPrefix: generated.keyPrefix,
      keyHash: generated.keyHash,
      isActive: options.isActive ?? true,
      dailyRequestLimit: options.dailyRequestLimit,
      rateLimitPerMin: options.rateLimitPerMin,
      expiresAt: options.expiresAt ?? null,
    },
  });

  return {
    id: record.id,
    rawKey: generated.rawKey,
  };
}

describe('LLM Gateway Integration Tests', () => {
  const createdKeyIds: string[] = [];

  let standardKey: CreatedTestKey;
  let revokedKey: CreatedTestKey;
  let expiredKey: CreatedTestKey;
  let concurrencyKey: CreatedTestKey;
  let rateLimitKey: CreatedTestKey;
  let isolationKeyB: CreatedTestKey;

  beforeAll(async () => {
    standardKey = await createTestKey({
      name: 'test-standard-key',
      dailyRequestLimit: 100,
      rateLimitPerMin: 50,
    });
    revokedKey = await createTestKey({
      name: 'test-revoked-key',
      dailyRequestLimit: 100,
      rateLimitPerMin: 50,
      isActive: false,
    });
    expiredKey = await createTestKey({
      name: 'test-expired-key',
      dailyRequestLimit: 100,
      rateLimitPerMin: 50,
      isActive: true,
      expiresAt: new Date(Date.now() - 60_000),
    });
    concurrencyKey = await createTestKey({
      name: 'test-concurrency-key',
      dailyRequestLimit: 3,
      rateLimitPerMin: 50,
    });
    rateLimitKey = await createTestKey({
      name: 'test-ratelimit-key',
      dailyRequestLimit: 50,
      rateLimitPerMin: 2,
    });
    isolationKeyB = await createTestKey({
      name: 'test-isolation-key-b',
      dailyRequestLimit: 50,
      rateLimitPerMin: 50,
    });

    createdKeyIds.push(
      standardKey.id,
      revokedKey.id,
      expiredKey.id,
      concurrencyKey.id,
      rateLimitKey.id,
      isolationKeyB.id
    );
  });

  afterAll(async () => {
    try {
      for (const keyId of createdKeyIds) {
        const keys = await redis.keys(`ratelimit:${keyId}:*`);
        if (keys.length > 0) {
          await redis.del(...keys);
        }
      }
      if (createdKeyIds.length > 0) {
        await prisma.virtualApiKey.deleteMany({
          where: { id: { in: createdKeyIds } },
        });
      }
    } finally {
      await prisma.$disconnect();
      if (redis.status !== 'end') {
        await redis.quit();
      }
    }
  });

  it('1. Health Check: GET /health returns 200 with ok status', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.services).toEqual({
      database: 'up',
      redis: 'up',
    });
    expect(typeof res.body.timestamp).toBe('string');
  });

  it('2. Authentication: rejects missing, invalid, revoked, and expired keys with 401 UNAUTHORIZED', async () => {
    const payload = {
      messages: [{ role: 'user', content: 'Hello' }],
    };

    const missingRes = await request(app)
      .post('/v1/chat/completions')
      .send(payload);
    expect(missingRes.status).toBe(401);
    expect(missingRes.body.error.code).toBe('UNAUTHORIZED');

    const invalidRes = await request(app)
      .post('/v1/chat/completions')
      .set('Authorization', 'Bearer invalid_token_value')
      .send(payload);
    expect(invalidRes.status).toBe(401);
    expect(invalidRes.body.error.code).toBe('UNAUTHORIZED');

    const revokedRes = await request(app)
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${revokedKey.rawKey}`)
      .send(payload);
    expect(revokedRes.status).toBe(401);
    expect(revokedRes.body.error.code).toBe('UNAUTHORIZED');

    const expiredRes = await request(app)
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${expiredKey.rawKey}`)
      .send(payload);
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.error.code).toBe('UNAUTHORIZED');
  });

  it('3. Validation & Budget Preservation: rejects stream:true and empty messages with 400 without consuming budget', async () => {
    const streamRes = await request(app)
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${standardKey.rawKey}`)
      .send({
        messages: [{ role: 'user', content: 'Hello' }],
        stream: true,
      });

    expect(streamRes.status).toBe(400);
    expect(streamRes.body.error.code).toBe('VALIDATION_ERROR');

    const emptyMsgRes = await request(app)
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${standardKey.rawKey}`)
      .send({
        messages: [],
      });

    expect(emptyMsgRes.status).toBe(400);
    expect(emptyMsgRes.body.error.code).toBe('VALIDATION_ERROR');

    const today = new Date(`${getUtcDateString()}T00:00:00.000Z`);
    const usage = await prisma.dailyUsage.findUnique({
      where: {
        apiKeyId_usageDate: {
          apiKeyId: standardKey.id,
          usageDate: today,
        },
      },
    });
    expect(usage).toBeNull();
  });

  it('4. Atomic Concurrency Race Test: allows exactly 3 of 10 concurrent requests and rejects 7 with 429 DAILY_BUDGET_EXCEEDED', async () => {
    const requests = Array.from({ length: 10 }, (_, idx) =>
      request(app)
        .post('/v1/chat/completions')
        .set('Authorization', `Bearer ${concurrencyKey.rawKey}`)
        .send({
          messages: [{ role: 'user', content: `Concurrent request ${idx}` }],
        })
    );

    const responses = await Promise.all(requests);

    const okResponses = responses.filter((r) => r.status === 200);
    const rejectedResponses = responses.filter((r) => r.status === 429);

    expect(okResponses).toHaveLength(3);
    expect(rejectedResponses).toHaveLength(7);

    for (const rejected of rejectedResponses) {
      expect(rejected.body.error.code).toBe('DAILY_BUDGET_EXCEEDED');
    }

    const today = new Date(`${getUtcDateString()}T00:00:00.000Z`);
    const dailyUsage = await prisma.dailyUsage.findUnique({
      where: {
        apiKeyId_usageDate: {
          apiKeyId: concurrencyKey.id,
          usageDate: today,
        },
      },
    });

    expect(dailyUsage).not.toBeNull();
    expect(dailyUsage?.requestCount).toBe(3);
  });

  it('5. Per-Key Redis Rate Limit: allows 2 requests and rejects 3rd with 429 RATE_LIMIT_EXCEEDED and Retry-After', async () => {
    const res1 = await request(app)
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${rateLimitKey.rawKey}`)
      .send({ messages: [{ role: 'user', content: 'Rate limit 1' }] });
    expect(res1.status).toBe(200);
    expect(res1.headers['x-ratelimit-limit']).toBe('2');
    expect(res1.headers['x-ratelimit-remaining']).toBe('1');

    const res2 = await request(app)
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${rateLimitKey.rawKey}`)
      .send({ messages: [{ role: 'user', content: 'Rate limit 2' }] });
    expect(res2.status).toBe(200);
    expect(res2.headers['x-ratelimit-limit']).toBe('2');
    expect(res2.headers['x-ratelimit-remaining']).toBe('0');

    const res3 = await request(app)
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${rateLimitKey.rawKey}`)
      .send({ messages: [{ role: 'user', content: 'Rate limit 3' }] });
    expect(res3.status).toBe(429);
    expect(res3.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(res3.headers['retry-after']).toBeDefined();
    expect(Number(res3.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('6. Resilience & Failure Logging: retries transient error once to succeed and logs 502 on permanent failure', async () => {
    const transientRes = await request(app)
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${standardKey.rawKey}`)
      .send({
        messages: [
          {
            role: 'user',
            content: 'Test __SIMULATE_TRANSIENT_ONCE__ recovery',
          },
        ],
      });

    expect(transientRes.status).toBe(200);
    expect(transientRes.body.choices[0].message.content).toContain(
      '__SIMULATE_TRANSIENT_ONCE__'
    );

    const errorRes = await request(app)
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${standardKey.rawKey}`)
      .send({
        messages: [
          {
            role: 'user',
            content: 'Test __SIMULATE_ERROR__ failure',
          },
        ],
      });

    expect(errorRes.status).toBe(502);
    expect(errorRes.body.error.code).toBe('PROVIDER_ERROR');

    const failedLog = await prisma.usageLog.findFirst({
      where: {
        apiKeyId: standardKey.id,
        statusCode: 502,
      },
      orderBy: { createdAt: 'desc' },
    });

    expect(failedLog).not.toBeNull();
    expect(failedLog?.statusCode).toBe(502);
    expect(failedLog?.errorMessage).toContain('Simulated upstream provider failure');
  });

  it('7. Usage Isolation: Key A usage and summary never leak Key B activity', async () => {
    const keyBRes = await request(app)
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${isolationKeyB.rawKey}`)
      .send({
        messages: [{ role: 'user', content: 'Isolated key B message' }],
      });
    expect(keyBRes.status).toBe(200);

    const keyAUsageRes = await request(app)
      .get('/v1/usage')
      .set('Authorization', `Bearer ${standardKey.rawKey}`);
    expect(keyAUsageRes.status).toBe(200);
    expect(Array.isArray(keyAUsageRes.body.data)).toBe(true);
    expect(keyAUsageRes.body.data.length).toBeGreaterThan(0);

    for (const log of keyAUsageRes.body.data) {
      expect(log.apiKeyId).toBe(standardKey.id);
      expect(log.apiKeyId).not.toBe(isolationKeyB.id);
    }

    const keyASummaryRes = await request(app)
      .get('/v1/usage/summary')
      .set('Authorization', `Bearer ${standardKey.rawKey}`);
    expect(keyASummaryRes.status).toBe(200);
    expect(keyASummaryRes.body.apiKeyId).toBe(standardKey.id);
    expect(keyASummaryRes.body.summary.totalRequests).toBe(2);

    const keyBSummaryRes = await request(app)
      .get('/v1/usage/summary')
      .set('Authorization', `Bearer ${isolationKeyB.rawKey}`);
    expect(keyBSummaryRes.status).toBe(200);
    expect(keyBSummaryRes.body.apiKeyId).toBe(isolationKeyB.id);
    expect(keyBSummaryRes.body.summary.totalRequests).toBe(1);
  });
});
