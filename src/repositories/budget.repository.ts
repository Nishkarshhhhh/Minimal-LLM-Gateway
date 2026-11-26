import { prisma } from '../db/prisma';

export interface ConsumeDailyRequestResult {
  allowed: boolean;
  currentCount: number;
}

export const budgetRepository = {
  async tryConsumeDailyRequest(
    apiKeyId: string,
    usageDateStr: string,
    dailyLimit: number
  ): Promise<ConsumeDailyRequestResult> {
    if (dailyLimit <= 0) {
      return { allowed: false, currentCount: 0 };
    }

    const rows = await prisma.$queryRaw<Array<{ requestCount: number }>>`
      INSERT INTO "daily_usages" (
        "id",
        "api_key_id",
        "usage_date",
        "request_count",
        "total_cost_usd",
        "updated_at"
      )
      VALUES (
        gen_random_uuid(),
        ${apiKeyId}::uuid,
        ${usageDateStr}::date,
        1,
        0,
        NOW()
      )
      ON CONFLICT ("api_key_id", "usage_date")
      DO UPDATE SET
        "request_count" = "daily_usages"."request_count" + 1,
        "updated_at" = NOW()
      WHERE "daily_usages"."request_count" < ${dailyLimit}
      RETURNING "request_count" AS "requestCount"
    `;

    if (rows.length === 1) {
      return {
        allowed: true,
        currentCount: Number(rows[0].requestCount),
      };
    }

    return {
      allowed: false,
      currentCount: dailyLimit,
    };
  },

  async addDailySpend(
    apiKeyId: string,
    usageDateStr: string,
    costUsd: string
  ): Promise<void> {
    await prisma.$executeRaw`
      UPDATE "daily_usages"
      SET "total_cost_usd" = "total_cost_usd" + ${costUsd}::numeric,
          "updated_at" = NOW()
      WHERE "api_key_id" = ${apiKeyId}::uuid
        AND "usage_date" = ${usageDateStr}::date
    `;
  },
};
