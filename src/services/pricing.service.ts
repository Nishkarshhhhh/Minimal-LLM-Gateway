import { DEFAULT_PRICING, MODEL_PRICING } from '../config/pricing';

export function calculateCostUsd(
  model: string,
  promptTokens: number,
  completionTokens: number
): string {
  const pricing = MODEL_PRICING[model] ?? DEFAULT_PRICING;
  const cost =
    (promptTokens * pricing.inputPer1M +
      completionTokens * pricing.outputPer1M) /
    1_000_000;

  return cost.toFixed(6);
}
