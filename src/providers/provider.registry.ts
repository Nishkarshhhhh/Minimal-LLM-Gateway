import { env } from '../config/env';
import { MockProvider } from './mock.provider';
import { OpenAIProvider } from './openai.provider';
import { LLMProvider } from './provider.interface';

const providers: Record<'mock' | 'openai', LLMProvider> = {
  mock: new MockProvider(),
  openai: new OpenAIProvider(),
};

export function getDefaultProvider(): LLMProvider {
  return providers[env.LLM_PROVIDER];
}
