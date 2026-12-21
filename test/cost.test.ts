import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CostTracker,
  PRICING,
  availableModelsFor,
  costFor,
  formatUsd,
  pricingFor,
} from "../src/cost.js";
import {
  DEFAULT_ANTHROPIC_MODEL,
  DEFAULT_GOOGLE_MODEL,
  DEFAULT_OPENAI_MODEL,
  defaultModelForProvider,
} from "../src/agent.js";
import type { Provider } from "../src/llm/types.js";

const PROVIDERS: Provider[] = ["anthropic", "openai", "google"];

function assertClose(actual: number, expected: number, epsilon = 1e-12): void {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `expected ${actual} to be within ${epsilon} of ${expected}`
  );
}

describe("pricing and model listing", () => {
  it("returns pricing entries and throws a helpful error for unknown models", () => {
    assert.equal(
      pricingFor("anthropic", "claude-haiku-5-5"),
      PRICING["anthropic:claude-haiku-5-5"]
    );
    assert.deepEqual(pricingFor("google", "gemini-4-neon"), {
      inputUsdPerMTok: 3,
      outputUsdPerMTok: 15,
      cacheWriteUsdPerMTok: 3,
      cacheReadUsdPerMTok: 0.15,
    });
    assert.deepEqual(pricingFor("google", "gemini-helium"), {
      inputUsdPerMTok: 1.5,
      outputUsdPerMTok: 7.5,
      cacheWriteUsdPerMTok: 1.5,
      cacheReadUsdPerMTok: 0.075,
    });

    assert.throws(() => pricingFor("openai", "missing-model"), {
      message:
        'No pricing entry for openai model "missing-model". Add it to PRICING in src/cost.ts.',
    });
  });

  it("filters available models by provider and sorts them", () => {
    for (const provider of PROVIDERS) {
      const models = availableModelsFor(provider);
      assert.ok(models.length > 0, `${provider} should have models`);
      assert.deepEqual(models, [...models].sort(), `${provider} models are sorted`);
      for (const model of models) {
        assert.ok(
          PRICING[`${provider}:${model}`],
          `${provider}:${model} should exist in PRICING`
        );
      }
    }

    assert.deepEqual(availableModelsFor("anthropic"), [
      "claude-haiku-5-5",
      "claude-opus-5-5",
      "claude-sonnet-5-5",
    ]);
    assert.deepEqual(availableModelsFor("openai"), [
      "gpt-6-luna",
      "gpt-6.1-terra",
      "gpt-6.2-sol",
      "gpt-6.3-astra",
    ]);
    assert.deepEqual(availableModelsFor("google"), [
      "gemini-4-hydrogen",
      "gemini-4-neon",
      "gemini-helium",
    ]);
  });

  it("has pricing for every provider's default model", () => {
    assert.equal(DEFAULT_ANTHROPIC_MODEL, "claude-sonnet-5-5");
    assert.equal(DEFAULT_OPENAI_MODEL, "gpt-6.2-sol");
    assert.equal(DEFAULT_GOOGLE_MODEL, "gemini-4-hydrogen");

    for (const provider of PROVIDERS) {
      const model = defaultModelForProvider(provider);
      assert.ok(
        PRICING[`${provider}:${model}`],
        `${provider} default model "${model}" should exist in PRICING`
      );
      assert.equal(pricingFor(provider, model), PRICING[`${provider}:${model}`]);
    }
  });
});

describe("costFor", () => {
  it("applies input, output, cache-read, and cache-write rates", () => {
    // anthropic:claude-opus-5-5: input $4, output $20, cache write $5, cache read $0.20 per MTok.
    assert.equal(costFor("anthropic", "claude-opus-5-5", 1_000_000, 0), 4);
    assert.equal(costFor("anthropic", "claude-opus-5-5", 0, 1_000_000), 20);
    assert.equal(costFor("anthropic", "claude-opus-5-5", 0, 0, 1_000_000), 0.2);
    assert.equal(costFor("anthropic", "claude-opus-5-5", 0, 0, 0, 1_000_000), 5);
    assert.equal(
      costFor("anthropic", "claude-opus-5-5", 1_000_000, 1_000_000, 1_000_000, 1_000_000),
      29.2
    );
    // anthropic:claude-haiku-5-5: up to 100k prompt tokens, input $0.10,
    // output $0.50, cache write $0.125, cache read $0.01 per MTok.
    assertClose(costFor("anthropic", "claude-haiku-5-5", 100_000, 0), 0.01);
    assertClose(costFor("anthropic", "claude-haiku-5-5", 0, 1_000_000), 0.5);
    assertClose(costFor("anthropic", "claude-haiku-5-5", 0, 0, 1_000_000), 0.01);
    assertClose(costFor("anthropic", "claude-haiku-5-5", 0, 0, 0, 1_000_000), 0.125);
  });

  it("uses higher rates above the prompt threshold", () => {
    // anthropic:claude-haiku-5-5 threshold 100,000 prompt tokens: above it,
    // input $0.50, output $2.50, cache write $0.625, cache read $0.05 per MTok.
    assertClose(costFor("anthropic", "claude-haiku-5-5", 100_001, 0), 0.0500005);
    assertClose(
      costFor(
        "anthropic",
        "claude-haiku-5-5",
        100_001,
        1_000_000,
        1_000_000,
        1_000_000
      ),
      (100_001 * 0.5 + 1_000_000 * 2.5 + 1_000_000 * 0.05 + 1_000_000 * 0.625) / 1e6
    );
  });

  it("uses base rates at and below the long-context threshold and above-threshold rates above it", () => {
    // openai:gpt-6.2-sol threshold 272,000 prompt tokens.
    // Base rates: input $2, output $10, cache write $2.50, cache read $0.10.
    // Above threshold: input $4, output $15, cache write $5, cache read $0.20.
    assertClose(costFor("openai", "gpt-6.2-sol", 271_999, 0), (271_999 * 2) / 1e6);
    assertClose(costFor("openai", "gpt-6.2-sol", 272_000, 0), (272_000 * 2) / 1e6);
    assertClose(costFor("openai", "gpt-6.2-sol", 272_001, 0), (272_001 * 4) / 1e6);

    assertClose(
      costFor("openai", "gpt-6.2-sol", 272_000, 10_000, 50_000, 20_000),
      (272_000 * 2 + 10_000 * 10 + 50_000 * 0.1 + 20_000 * 2.5) / 1e6
    );
    assertClose(
      costFor("openai", "gpt-6.2-sol", 272_001, 10_000, 50_000, 20_000),
      (272_001 * 4 + 10_000 * 15 + 50_000 * 0.2 + 20_000 * 5) / 1e6
    );
  });

  it("propagates unknown-model errors", () => {
    assert.throws(
      () => costFor("google", "no-such-model", 10, 10),
      /No pricing entry for google model "no-such-model"/
    );
    assert.throws(
      () => new CostTracker(1, "anthropic", "no-such-model").add(10, 10),
      /No pricing entry for anthropic model "no-such-model"/
    );
  });
});

describe("CostTracker", () => {
  it("accumulates costs across multiple add() calls", () => {
    const tracker = new CostTracker(10, "anthropic", "claude-opus-5-5");

    const first = tracker.add(1_000_000, 0);
    assert.deepEqual(first, { usd: 4, total: 4 });

    const second = tracker.add(0, 1_000_000, 1_000_000, 1_000_000);
    assert.equal(second.usd, 25.2);
    assert.equal(second.total, 29.2);
    assert.equal(tracker.total(), 29.2);
  });

  it("clamps remaining() at zero", () => {
    const tracker = new CostTracker(1, "anthropic", "claude-sonnet-5-5");
    // claude-sonnet-5-5 input is $2/MTok: 250k tokens = $0.50.
    tracker.add(250_000, 0);
    assert.equal(tracker.remaining(), 0.5);

    tracker.add(500_000, 0);
    assert.equal(tracker.total(), 1.5);
    assert.equal(tracker.remaining(), 0);
  });

  it("treats exceeded() as strict (spent > cap, not >=)", () => {
    const atCap = new CostTracker(1, "anthropic", "claude-sonnet-5-5");
    atCap.add(500_000, 0);
    assert.equal(atCap.total(), 1);
    assert.equal(atCap.remaining(), 0);
    assert.equal(atCap.exceeded(), false);

    const overCap = new CostTracker(1, "anthropic", "claude-sonnet-5-5");
    overCap.add(500_001, 0);
    assert.equal(overCap.exceeded(), true);
    assert.equal(overCap.remaining(), 0);
  });

  it("formats USD with four decimal places", () => {
    assert.equal(formatUsd(0), "$0.0000");
    assert.equal(formatUsd(0.5), "$0.5000");
    assert.equal(formatUsd(1.23456), "$1.2346");
    assert.equal(formatUsd(12.3), "$12.3000");
  });
});
