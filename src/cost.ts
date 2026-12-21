import type { Provider } from "./llm/types.js";

export interface ModelPricing {
  inputUsdPerMTok: number;
  outputUsdPerMTok: number;
  cacheWriteUsdPerMTok: number;
  cacheReadUsdPerMTok: number;
  promptTokenThreshold?: number;
  inputUsdPerMTokAboveThreshold?: number;
  outputUsdPerMTokAboveThreshold?: number;
  cacheWriteUsdPerMTokAboveThreshold?: number;
  cacheReadUsdPerMTokAboveThreshold?: number;
}

// Public list prices, USD per million tokens.
// Update if provider prices change.
export const PRICING: Record<string, ModelPricing> = {
  "anthropic:claude-haiku-5-5": {
    inputUsdPerMTok: 0.1,
    outputUsdPerMTok: 0.5,
    cacheWriteUsdPerMTok: 0.125,
    cacheReadUsdPerMTok: 0.01,
    promptTokenThreshold: 100_000,
    inputUsdPerMTokAboveThreshold: 0.5,
    outputUsdPerMTokAboveThreshold: 2.5,
    cacheWriteUsdPerMTokAboveThreshold: 0.625,
    cacheReadUsdPerMTokAboveThreshold: 0.05,
  },
  "anthropic:claude-opus-5-5": {
    inputUsdPerMTok: 4,
    outputUsdPerMTok: 20,
    cacheWriteUsdPerMTok: 5,
    cacheReadUsdPerMTok: 0.2,
  },
  "anthropic:claude-sonnet-5-5": {
    inputUsdPerMTok: 2,
    outputUsdPerMTok: 10,
    cacheWriteUsdPerMTok: 2.5,
    cacheReadUsdPerMTok: 0.1,
  },
  "openai:gpt-6.3-astra": {
    inputUsdPerMTok: 8,
    outputUsdPerMTok: 40,
    cacheWriteUsdPerMTok: 10,
    cacheReadUsdPerMTok: 0.4,
    promptTokenThreshold: 272_000,
    inputUsdPerMTokAboveThreshold: 16,
    outputUsdPerMTokAboveThreshold: 60,
    cacheWriteUsdPerMTokAboveThreshold: 20,
    cacheReadUsdPerMTokAboveThreshold: 0.8,
  },
  "openai:gpt-6.2-sol": {
    inputUsdPerMTok: 2,
    outputUsdPerMTok: 10,
    cacheWriteUsdPerMTok: 2.5,
    cacheReadUsdPerMTok: 0.1,
    promptTokenThreshold: 272_000,
    inputUsdPerMTokAboveThreshold: 4,
    outputUsdPerMTokAboveThreshold: 15,
    cacheWriteUsdPerMTokAboveThreshold: 5,
    cacheReadUsdPerMTokAboveThreshold: 0.2,
  },
  "openai:gpt-6.1-terra": {
    inputUsdPerMTok: 1,
    outputUsdPerMTok: 5,
    cacheWriteUsdPerMTok: 1.25,
    cacheReadUsdPerMTok: 0.05,
    promptTokenThreshold: 272_000,
    inputUsdPerMTokAboveThreshold: 2,
    outputUsdPerMTokAboveThreshold: 7.5,
    cacheWriteUsdPerMTokAboveThreshold: 2.5,
    cacheReadUsdPerMTokAboveThreshold: 0.1,
  },
  "openai:gpt-6-luna": {
    inputUsdPerMTok: 0.1,
    outputUsdPerMTok: 0.5,
    cacheWriteUsdPerMTok: 0.125,
    cacheReadUsdPerMTok: 0.01,
    promptTokenThreshold: 272_000,
    inputUsdPerMTokAboveThreshold: 0.2,
    outputUsdPerMTokAboveThreshold: 0.75,
    cacheWriteUsdPerMTokAboveThreshold: 0.25,
    cacheReadUsdPerMTokAboveThreshold: 0.02,
  },
  "google:gemini-4-hydrogen": {
    inputUsdPerMTok: 1.5,
    outputUsdPerMTok: 7.5,
    // Google charges cached-context reads, not a per-token cache-write premium.
    cacheWriteUsdPerMTok: 1.5,
    cacheReadUsdPerMTok: 0.075,
  },
  "google:gemini-4-neon": {
    inputUsdPerMTok: 3,
    outputUsdPerMTok: 15,
    // Google charges cached-context reads, not a per-token cache-write premium.
    cacheWriteUsdPerMTok: 3,
    cacheReadUsdPerMTok: 0.15,
  },
  "google:gemini-helium": {
    inputUsdPerMTok: 1.5,
    outputUsdPerMTok: 7.5,
    // Google charges cached-context reads, not a per-token cache-write premium.
    cacheWriteUsdPerMTok: 1.5,
    cacheReadUsdPerMTok: 0.075,
  },
};

function pricingKey(provider: Provider, model: string): string {
  return `${provider}:${model}`;
}

export function availableModelsFor(provider: Provider): string[] {
  const prefix = `${provider}:`;
  return Object.keys(PRICING)
    .filter((key) => key.startsWith(prefix))
    .map((key) => key.slice(prefix.length))
    .sort();
}

export function pricingFor(provider: Provider, model: string): ModelPricing {
  const p = PRICING[pricingKey(provider, model)];
  if (!p) {
    throw new Error(
      `No pricing entry for ${provider} model "${model}". Add it to PRICING in src/cost.ts.`
    );
  }
  return p;
}

export function costFor(
  provider: Provider,
  model: string,
  inputTokens: number,
  outputTokens: number,
  cacheReadTokens = 0,
  cacheWriteTokens = 0
): number {
  const p = pricingFor(provider, model);
  const thresholdApplies =
    p.promptTokenThreshold !== undefined && inputTokens > p.promptTokenThreshold;
  const inputRate =
    thresholdApplies && p.inputUsdPerMTokAboveThreshold !== undefined
      ? p.inputUsdPerMTokAboveThreshold
      : p.inputUsdPerMTok;
  const outputRate =
    thresholdApplies && p.outputUsdPerMTokAboveThreshold !== undefined
      ? p.outputUsdPerMTokAboveThreshold
      : p.outputUsdPerMTok;
  const cacheReadRate =
    thresholdApplies && p.cacheReadUsdPerMTokAboveThreshold !== undefined
      ? p.cacheReadUsdPerMTokAboveThreshold
      : p.cacheReadUsdPerMTok;
  const cacheWriteRate =
    thresholdApplies && p.cacheWriteUsdPerMTokAboveThreshold !== undefined
      ? p.cacheWriteUsdPerMTokAboveThreshold
      : p.cacheWriteUsdPerMTok;
  return (
    (inputTokens * inputRate +
      outputTokens * outputRate +
      cacheReadTokens * cacheReadRate +
      cacheWriteTokens * cacheWriteRate) /
    1_000_000
  );
}

export class CostTracker {
  private spent = 0;
  public readonly capUsd: number;
  public readonly provider: Provider;
  public readonly model: string;

  constructor(capUsd: number, provider: Provider, model: string) {
    this.capUsd = capUsd;
    this.provider = provider;
    this.model = model;
  }

  add(
    inputTokens: number,
    outputTokens: number,
    cacheReadTokens = 0,
    cacheWriteTokens = 0
  ): { usd: number; total: number } {
    const usd = costFor(
      this.provider,
      this.model,
      inputTokens,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens
    );
    this.spent += usd;
    return { usd, total: this.spent };
  }

  total(): number {
    return this.spent;
  }

  remaining(): number {
    return Math.max(0, this.capUsd - this.spent);
  }

  exceeded(): boolean {
    return this.spent > this.capUsd;
  }
}

export function formatUsd(n: number): string {
  return `$${n.toFixed(4)}`;
}
