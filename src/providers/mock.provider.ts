import { randomUUID } from 'node:crypto';
import { env } from '../config/env';
import { AppError } from '../middleware/error.middleware';
import { ChatCompletionRequest, ChatCompletionResult } from '../types/llm';
import { LLMProvider } from './provider.interface';

const seenTransientKeys = new Set<string>();

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function waitForAbortOrTimeout(
  ms: number,
  signal?: AbortSignal
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AppError(504, 'PROVIDER_TIMEOUT', 'Mock provider request aborted'));
      return;
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      reject(new AppError(504, 'PROVIDER_TIMEOUT', 'Mock provider request aborted'));
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class MockProvider implements LLMProvider {
  public readonly name = 'mock';

  public async chatCompletion(
    req: ChatCompletionRequest,
    signal?: AbortSignal
  ): Promise<ChatCompletionResult> {
    if (signal?.aborted) {
      throw new AppError(504, 'PROVIDER_TIMEOUT', 'Mock provider request aborted');
    }

    const lastUserMessage =
      [...req.messages].reverse().find((m) => m.role === 'user')?.content ??
      req.messages[req.messages.length - 1]?.content ??
      '';

    if (lastUserMessage.includes('__SIMULATE_TIMEOUT__')) {
      await waitForAbortOrTimeout(15000, signal);
    }

    if (lastUserMessage.includes('__SIMULATE_TRANSIENT_ONCE__')) {
      if (!seenTransientKeys.has(lastUserMessage)) {
        seenTransientKeys.add(lastUserMessage);
        throw new AppError(
          502,
          'PROVIDER_TRANSIENT_ERROR',
          'Simulated transient upstream failure'
        );
      }
      seenTransientKeys.delete(lastUserMessage);
    }

    if (lastUserMessage.includes('__SIMULATE_ERROR__')) {
      throw new AppError(
        502,
        'PROVIDER_ERROR',
        'Simulated upstream provider failure'
      );
    }

    const content = `Mock response to: ${lastUserMessage}`;
    const promptText = req.messages.map((m) => m.content).join(' ');
    const promptTokens = estimateTokens(promptText);
    const completionTokens = estimateTokens(content);

    return {
      id: `chatcmpl-mock-${randomUUID()}`,
      provider: this.name,
      model: req.model ?? env.DEFAULT_MODEL,
      content,
      finishReason: 'stop',
      usage: {
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
      },
    };
  }
}
