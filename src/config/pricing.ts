export interface ModelPricing {
  inputPer1M: number;
  outputPer1M: number;
}

export const MODEL_PRICING: Record<string, ModelPricing> = {
  'gpt-4o-mini': {
    inputPer1M: 0.15,
    outputPer1M: 0.6,
  },
  'gpt-4o': {
    inputPer1M: 2.5,
    outputPer1M: 10.0,
  },
  'llama-3.1-8b-instant': {
    inputPer1M: 0.05,
    outputPer1M: 0.08,
  },
  'gemini-2.5-flash': {
    inputPer1M: 0.15,
    outputPer1M: 0.6,
  },
};

export const DEFAULT_PRICING: ModelPricing = {
  inputPer1M: 0.5,
  outputPer1M: 1.5,
};
