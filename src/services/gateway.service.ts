import { VirtualApiKey } from '@prisma/client';
import { env } from '../config/env';
import { AppError } from '../middleware/error.middleware';
import { getDefaultProvider } from '../providers/provider.registry';
import { budgetRepository } from '../repositories/budget.repository';
import { usageRepository } from '../repositories/usage.repository';
import { ChatCompletionRequest } from '../types/llm';
import { getUtcDateString } from '../utils/date';
import { executeWithTimeoutAndRetry } from '../utils/retry';
import { calculateCostUsd } from './pricing.service';

export interface GatewayChatResponse {
  id: string;
  object: 'chat.completion';
  created: number;
  model: string;
  provider: string;
  choices: Array<{
    index: number;
    message: {
      role: 'assistant';
      content: string;
    };
    finish_reason: string;
  }>;
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
  gateway: {
    requestId: string;
    latencyMs: number;
    estimated_cost_usd: string;
  };
}

export const gatewayService = {
  async createChatCompletion(
    request: ChatCompletionRequest,
    requestId: string,
    apiKey: VirtualApiKey
  ): Promise<GatewayChatResponse> {
    const provider = getDefaultProvider();
    const startTime = Date.now();

    try {
      const result = await executeWithTimeoutAndRetry(
        (signal) => provider.chatCompletion(request, signal),
        {
          timeoutMs: env.PROVIDER_TIMEOUT_MS,
          retryDelayMs: env.PROVIDER_RETRY_DELAY_MS,
          maxRetries: 1,
        }
      );
      const latencyMs = Date.now() - startTime;
      const estimatedCostUsd = calculateCostUsd(
        result.model,
        result.usage.promptTokens,
        result.usage.completionTokens
      );

      await Promise.all([
        usageRepository.createUsageLog({
          requestId,
          apiKeyId: apiKey.id,
          provider: result.provider,
          model: result.model,
          promptTokens: result.usage.promptTokens,
          completionTokens: result.usage.completionTokens,
          totalTokens: result.usage.totalTokens,
          estimatedCostUsd,
          latencyMs,
          statusCode: 200,
        }),
        budgetRepository.addDailySpend(
          apiKey.id,
          getUtcDateString(),
          estimatedCostUsd
        ),
      ]);

      return {
        id: result.id,
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model: result.model,
        provider: result.provider,
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: result.content,
            },
            finish_reason: result.finishReason,
          },
        ],
        usage: {
          prompt_tokens: result.usage.promptTokens,
          completion_tokens: result.usage.completionTokens,
          total_tokens: result.usage.totalTokens,
        },
        gateway: {
          requestId,
          latencyMs,
          estimated_cost_usd: estimatedCostUsd,
        },
      };
    } catch (err) {
      const latencyMs = Date.now() - startTime;
      const statusCode = err instanceof AppError ? err.statusCode : 502;
      const errorMessage =
        err instanceof Error ? err.message : 'Unknown provider error';

      try {
        await usageRepository.createUsageLog({
          requestId,
          apiKeyId: apiKey.id,
          provider: provider.name,
          model: request.model ?? env.DEFAULT_MODEL,
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          estimatedCostUsd: '0.000000',
          latencyMs,
          statusCode,
          errorMessage,
        });
      } catch (logErr) {
        console.error(
          `[UsageLog] Failed to record failed requestId=${requestId}:`,
          logErr
        );
      }

      throw err;
    }
  },
};
