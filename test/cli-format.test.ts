import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  describeDefaultSources,
  formatFollowUpUsage,
  formatHelp,
  formatPersonaList,
  formatProse,
  formatReviewUsage,
  formatStatusReport,
  formatSubmitConsentBanner,
} from "../src/cli-format.js";
import { parseArgs, resolveArgs } from "../src/cli-args.js";
import type { ApiKeyLookup } from "../src/keys.js";
import type { Provider } from "../src/llm/types.js";
import {
  sampleFeedback,
  samplePersona,
  sampleSubmitData,
} from "./helpers/index.js";

describe("formatProse", () => {
  it("renders all populated feedback sections", () => {
    const persona = samplePersona();
    const feedback = sampleFeedback({ abandoned_at: "Sign-up form" });
    const text = formatProse(persona, feedback);
    const lines = text.split("\n");

    assert.equal(lines[0], "");
    assert.equal(lines[1], "── Maya Thompson's feedback (sample-persona) ──");
    assert.ok(text.includes(feedback.summary));
    assert.ok(text.includes("Liked:       Clear headline; Plain-language explanation"));
    assert.ok(text.includes("Confused by: Unclear what happens after signing"));
    assert.ok(text.includes("Abandoned:   Sign-up form"));
    assert.ok(text.includes("Friction:"));
    assert.ok(text.includes('  - [medium] Sign-up form: "We will be in touch soon."'));
    assert.ok(text.includes("Accessibility concerns:"));
    assert.ok(text.includes("  - Low-contrast secondary text"));
    assert.ok(text.includes("Trust signals:"));
    assert.ok(text.includes("  + Named campaign team"));
    assert.ok(text.includes("  - No privacy note near the form"));
    assert.ok(text.includes("Trace:"));
    assert.ok(
      text.includes("  • Opened the page — Understood the cause immediately")
    );
    assert.ok(
      text.includes("  • Scrolled to the form — Hesitated before filling it in")
    );
    assert.ok(
      text.includes(
        "— Note: simulation ≠ user research. This is a plausible reaction, not evidence."
      )
    );
  });

  it("omits optional sections when their arrays are empty", () => {
    const feedback = sampleFeedback({
      liked: [],
      confused_by: [],
      abandoned_at: null,
      friction: [],
      accessibility_issues: [],
      trust_signals: { positive: [], negative: [] },
      trace: [],
    });
    const text = formatProse(samplePersona(), feedback);

    assert.ok(text.includes(feedback.summary));
    for (const heading of [
      "Liked:",
      "Confused by:",
      "Abandoned:",
      "Friction:",
      "Accessibility concerns:",
      "Trust signals:",
      "Trace:",
    ]) {
      assert.equal(text.includes(heading), false, `unexpected ${heading}`);
    }
    assert.ok(text.includes("— Note: simulation ≠ user research."));
  });

  it("renders trust signals when only one polarity is present", () => {
    const positiveOnly = formatProse(
      samplePersona(),
      sampleFeedback({
        trust_signals: { positive: ["Named team"], negative: [] },
      })
    );
    assert.ok(positiveOnly.includes("Trust signals:"));
    assert.ok(positiveOnly.includes("  + Named team"));
    assert.equal(positiveOnly.includes("  - Named team"), false);

    const negativeOnly = formatProse(
      samplePersona(),
      sampleFeedback({
        trust_signals: { positive: [], negative: ["No privacy note"] },
      })
    );
    assert.ok(negativeOnly.includes("Trust signals:"));
    assert.ok(negativeOnly.includes("  - No privacy note"));
    assert.equal(negativeOnly.includes("  + "), false);
  });
});

describe("describeDefaultSources", () => {
  it("labels every default as software or user and resolves values", () => {
    const parsed = parseArgs(["node", "persona-review"]);
    const userDefaults = {
      provider: "openai" as Provider,
      maxActions: 20,
      device: "mobile" as const,
      allowSubmit: true,
      submitDataPath: "custom.yaml",
    };
    const opts = resolveArgs(parsed, userDefaults);
    const sources = describeDefaultSources(opts, userDefaults);
    const byName = Object.fromEntries(sources.map((s) => [s.name, s]));

    assert.equal(byName.persona.value, "newcomer-orientation-seeker");
    assert.equal(byName.persona.source, "software");
    assert.equal(byName.provider.value, "openai");
    assert.equal(byName.provider.source, "user");
    assert.equal(byName.model.value, "gpt-6.2-sol");
    assert.equal(byName.model.source, "software");
    assert.equal(byName.device.value, "mobile");
    assert.equal(byName.device.source, "user");
    assert.equal(byName.max_actions.value, "20");
    assert.equal(byName.max_actions.source, "user");
    assert.equal(byName.max_tokens.value, "4096");
    assert.equal(byName.max_tokens.source, "software");
    assert.equal(byName.allow_submit.value, "true");
    assert.equal(byName.allow_submit.source, "user");
    assert.equal(byName.submit_data.value, "custom.yaml");
    assert.equal(byName.submit_data.source, "user");
    assert.equal(byName.json.value, "false");
    assert.equal(byName.json.source, "software");
  });
});

describe("formatStatusReport", () => {
  it("formats provider readiness, model lists, and default sources", () => {
    const lookups: Record<Provider, ApiKeyLookup> = {
      anthropic: {
        name: "ANTHROPIC_API_KEY",
        value: "sk-test",
        source: "environment",
        filePath: "/tmp/keys.yaml",
      },
      openai: {
        name: "OPENAI_API_KEY",
        value: "sk-file",
        source: "keys-file",
        filePath: "/tmp/keys.yaml",
      },
      google: {
        name: "GEMINI_API_KEY",
        source: "missing",
        filePath: "/tmp/keys.yaml",
      },
    };

    const text = formatStatusReport("/tmp/defaults.yaml", { provider: "openai" }, lookups);

    assert.ok(text.includes("Provider status:"));
    assert.ok(text.includes("  anthropic: ready (ANTHROPIC_API_KEY set in environment)"));
    assert.ok(text.includes("  openai: ready (OPENAI_API_KEY set in /tmp/keys.yaml)"));
    assert.ok(text.includes("  google: not ready (GEMINI_API_KEY missing)"));
    assert.ok(text.includes("Models for --model:"));
    assert.ok(text.includes("  anthropic:"));
    assert.ok(text.includes("    - claude-sonnet-5-5 (default)"));
    assert.ok(text.includes("    - claude-haiku-5-5"));
    assert.ok(text.includes("    - claude-opus-5-5"));
    assert.ok(text.includes("  openai:"));
    assert.ok(text.includes("    - gpt-6.3-astra"));
    assert.ok(text.includes("    - gpt-6.2-sol (default)"));
    assert.ok(text.includes("  google:"));
    assert.ok(text.includes("    - gemini-4-hydrogen (default)"));
    assert.ok(text.includes("    - gemini-helium"));
    assert.ok(text.includes("Default sources:"));
    assert.ok(text.includes("  user defaults file: /tmp/defaults.yaml"));
    assert.ok(text.includes("  provider: openai (user)"));
    assert.ok(text.includes("  model: gpt-6.2-sol (software)"));
    assert.ok(text.includes("  max_actions: 15 (software)"));
  });
});

describe("formatPersonaList", () => {
  it("prints persona details and optional accessibility line", () => {
    const withAccessibility = samplePersona({
      id: "persona-a",
      name: "Alex",
      role: "Tester",
      accessibility: ["screen reader"],
    });
    const withoutAccessibility = samplePersona({
      id: "persona-b",
      name: "Sam",
      role: "Reviewer",
      accessibility: [],
    });

    const text = formatPersonaList([withAccessibility, withoutAccessibility]);

    assert.ok(text.startsWith("2 persona archetypes available:\n"));
    assert.ok(text.includes("  persona-a"));
    assert.ok(text.includes("    Alex — Tester"));
    assert.ok(
      text.includes(
        "    device=desktop  tech=medium  engagement=casual  scrutiny=medium  reading=general"
      )
    );
    assert.ok(text.includes("    accessibility: screen reader"));
    assert.ok(text.includes("  persona-b"));
    assert.ok(text.includes("    Sam — Reviewer"));
    assert.equal(
      text.split("accessibility:").length - 1,
      1,
      "persona without accessibility traits should omit the line"
    );
    assert.ok(text.includes("Default persona: newcomer-orientation-seeker"));
    assert.ok(text.includes("Use --persona <id> to pick one."));
  });
});

describe("usage formatting", () => {
  it("formats the review usage line", () => {
    const line = formatReviewUsage({
      feedback: sampleFeedback(),
      provider: "anthropic",
      model: "claude-sonnet-5-5",
      actionsTaken: 3,
      inputTokens: 1234,
      outputTokens: 567,
      costUsd: 0.0123,
      costCapUsd: 1,
    });
    assert.equal(
      line,
      "[model: anthropic/claude-sonnet-5-5 — 3 review action(s) — 1234 in + 567 out tokens — $0.0123 of $1.0000 cap]"
    );
  });

  it("formats the follow-up usage line", () => {
    const line = formatFollowUpUsage({
      answer: "Yes",
      provider: "openai",
      model: "gpt-6.2-sol",
      actionsTaken: 1,
      inputTokens: 500,
      outputTokens: 100,
      costUsd: 0.005,
      costCapUsd: 1,
      costRemaining: 0.995,
    });
    assert.equal(
      line,
      "[model: openai/gpt-6.2-sol — 1 action(s) — $0.0050 of $1.0000 cap — $0.9950 remaining]"
    );
  });

  it("formats help with the supplied defaults path and key flags", () => {
    const text = formatHelp("/custom/defaults.yaml");
    assert.ok(text.includes("persona-review — AI persona feedback"));
    assert.ok(text.includes("--allow-submit"));
    assert.ok(text.includes("--allow-cross-page-navigation"));
    assert.ok(text.includes("--port <n>"));
    assert.ok(text.includes("ANTHROPIC_API_KEY"));
    assert.ok(text.includes("creates /custom/defaults.yaml"));
  });
});

describe("formatSubmitConsentBanner", () => {
  it("summarizes the target, persona, source, and test identity", () => {
    const banner = formatSubmitConsentBanner({
      persona: samplePersona({ name: "Daniel", id: "regular-supporter-donor" }),
      url: "https://example.org/petition",
      submitData: sampleSubmitData({ identity: { first_name: null } }),
      submitDataPath: "submit-data.local.yaml",
    });

    assert.ok(banner.startsWith("\n=== --allow-submit: form submission ENABLED for this run ==="));
    assert.ok(banner.includes("Target URL: https://example.org/petition"));
    assert.ok(banner.includes("Persona:    Daniel (regular-supporter-donor)"));
    assert.ok(banner.includes("Source: submit-data.local.yaml"));
    assert.ok(banner.includes("Test identity that will be typed into form fields:"));
    assert.ok(banner.includes("  Name:    Daniel PersonaReview"));
    assert.ok(banner.includes("delete them after the run."));
    assert.ok(banner.includes("Hard limit: at most one successful submission per session."));
  });

  it("labels the bundled default source when no path is given", () => {
    const banner = formatSubmitConsentBanner({
      persona: samplePersona(),
      url: "https://example.org/",
      submitData: sampleSubmitData(),
      submitDataPath: undefined,
    });
    assert.ok(
      banner.includes(
        "Source: ./submit-data.yaml (default — pass --submit-data <path> to override)"
      )
    );
  });
});
