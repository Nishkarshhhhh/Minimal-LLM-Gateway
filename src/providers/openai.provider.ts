import { env } from '../config/env';
import { AppError } from '../middleware/error.middleware';
import { ChatCompletionRequest, ChatCompletionResult } from '../types/llm';
import { LLMProvider } from './provider.interface';

interface OpenAIChatResponse {
  id?: string;
  model?: string;
  choices?: Array<{
    message?: {
      content?: string | null;
    };
    finish_reason?: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

export class OpenAIProvider implements LLMProvider {
  public readonly name = 'openai';

  public async chatCompletion(
    req: ChatCompletionRequest,
    signal?: AbortSignal
  ): Promise<ChatCompletionResult> {
    if (!env.OPENAI_API_KEY) {
      throw new AppError(
        502,
        'PROVIDER_MISCONFIGURED',
        'Upstream provider API key is not configured'
      );
    }

    const model = req.model ?? env.DEFAULT_MODEL;
    const url = `${env.OPENAI_BASE_URL.replace(/\/+$/, '')}/chat/completions`;

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model,
          messages: req.messages,
          ...(req.temperature !== undefined
            ? { temperature: req.temperature }
            : {}),
          ...(req.max_tokens !== undefined
            ? { max_tokens: req.max_tokens }
            : {}),
          stream: false,
        }),
        signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new AppError(
          504,
          'PROVIDER_TIMEOUT',
          'Upstream provider request timed out'
        );
      }
      throw new AppError(
        502,
        'PROVIDER_ERROR',
        'Failed to reach upstream provider'
      );
    }

    if (!response.ok) {
      if (response.status === 400) {
        throw new AppError(
          400,
          'UPSTREAM_BAD_REQUEST',
          'Upstream provider rejected the request payload'
        );
      }
      if (response.status === 401 || response.status === 403) {
        throw new AppError(
          502,
          'PROVIDER_AUTH_ERROR',
          'Upstream provider authentication failed'
        );
      }
      if (response.status === 429) {
        throw new AppError(
          429,
          'UPSTREAM_RATE_LIMIT',
          'Upstream provider rate limit exceeded'
        );
      }
      throw new AppError(
        502,
        'PROVIDER_ERROR',
        `Upstream provider returned status ${response.status}`
      );
    }

    const data = (await response.json()) as OpenAIChatResponse;
    const firstChoice = data.choices?.[0];
    const content = firstChoice?.message?.content;

    if (typeof content !== 'string') {
      throw new AppError(
        502,
        'PROVIDER_INVALID_RESPONSE',
        'Upstream provider returned an unexpected response format'
      );
    }

    const promptTokens = data.usage?.prompt_tokens ?? 0;
    const completionTokens = data.usage?.completion_tokens ?? 0;
    const totalTokens =
      data.usage?.total_tokens ?? promptTokens + completionTokens;

    return {
      id: data.id ?? `chatcmpl-${Date.now()}`,
      provider: this.name,
      model: data.model ?? model,
      content,
      finishReason: firstChoice?.finish_reason ?? 'stop',
      usage: {
        promptTokens,
        completionTokens,
        totalTokens,
      },
    };
  }
}
