import { UsageLog } from '@prisma/client';
import { prisma } from '../db/prisma';

export interface CreateUsageLogInput {
  requestId: string;
  apiKeyId: string;
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: string;
  latencyMs: number;
  statusCode: number;
  errorMessage?: string;
}

export interface UsageSummary {
  totalRequests: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  totalEstimatedCostUsd: string;
}

export const usageRepository = {
  async createUsageLog(data: CreateUsageLogInput): Promise<UsageLog> {
    return prisma.usageLog.create({
      data: {
        requestId: data.requestId,
        apiKeyId: data.apiKeyId,
        provider: data.provider,
        model: data.model,
        promptTokens: data.promptTokens,
        completionTokens: data.completionTokens,
        totalTokens: data.totalTokens,
        estimatedCostUsd: data.estimatedCostUsd,
        latencyMs: data.latencyMs,
        statusCode: data.statusCode,
        errorMessage: data.errorMessage,
      },
    });
  },

  async findByApiKey(apiKeyId: string, limit = 50): Promise<UsageLog[]> {
    return prisma.usageLog.findMany({
      where: { apiKeyId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  },

  async getSummaryByApiKey(apiKeyId: string): Promise<UsageSummary> {
    const aggregate = await prisma.usageLog.aggregate({
      where: { apiKeyId },
      _count: { _all: true },
      _sum: {
        promptTokens: true,
        completionTokens: true,
        totalTokens: true,
        estimatedCostUsd: true,
      },
    });

    return {
      totalRequests: aggregate._count._all,
      totalPromptTokens: aggregate._sum.promptTokens ?? 0,
      totalCompletionTokens: aggregate._sum.completionTokens ?? 0,
      totalTokens: aggregate._sum.totalTokens ?? 0,
      totalEstimatedCostUsd:
        aggregate._sum.estimatedCostUsd?.toFixed(6) ?? '0.000000',
    };
  },
};
