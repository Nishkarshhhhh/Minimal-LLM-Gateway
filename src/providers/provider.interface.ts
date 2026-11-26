import { ChatCompletionRequest, ChatCompletionResult } from '../types/llm';

export interface LLMProvider {
  readonly name: string;
  chatCompletion(
    req: ChatCompletionRequest,
    signal?: AbortSignal
  ): Promise<ChatCompletionResult>;
}
