import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  FEEDBACK_TOOL_NAME,
  FEEDBACK_TOOL_SCHEMA,
  FeedbackSchema,
  FOLLOW_UP_TOOL_NAME,
  FOLLOW_UP_TOOL_SCHEMA,
  FollowUpAnswerSchema,
  buildSystemPrompt,
} from "../src/review.js";
import { sampleFeedback, samplePersona } from "./helpers/index.js";

describe("review schemas", () => {
  it("accepts valid FeedbackSchema payloads including nullable abandoned_at", () => {
    const withNull = sampleFeedback();
    assert.equal(withNull.abandoned_at, null);
    assert.deepEqual(FeedbackSchema.parse(withNull), withNull);

    const withLocation = sampleFeedback({ abandoned_at: "Contact form" });
    assert.deepEqual(FeedbackSchema.parse(withLocation), withLocation);
  });

  it("validates every friction severity value and rejects others", () => {
    for (const severity of ["low", "medium", "high"] as const) {
      const payload = sampleFeedback({
        friction: [{ where: "Form", severity, quote: "Quote" }],
      });
      assert.equal(FeedbackSchema.parse(payload).friction[0].severity, severity);
    }

    const invalid = {
      ...sampleFeedback(),
      friction: [{ where: "Form", severity: "critical", quote: "Quote" }],
    };
    assert.equal(FeedbackSchema.safeParse(invalid).success, false);
  });

  it("rejects missing or mistyped FeedbackSchema fields", () => {
    const { summary: _summary, ...missingSummary } = sampleFeedback();
    assert.equal(FeedbackSchema.safeParse(missingSummary).success, false);

    assert.equal(
      FeedbackSchema.safeParse({ ...sampleFeedback(), abandoned_at: 42 })
        .success,
      false
    );
    assert.equal(
      FeedbackSchema.safeParse({ ...sampleFeedback(), liked: "not an array" })
        .success,
      false
    );
    assert.equal(
      FeedbackSchema.safeParse({
        ...sampleFeedback(),
        trust_signals: { positive: [] },
      }).success,
      false
    );
    assert.equal(FeedbackSchema.safeParse(null).success, false);
  });

  it("validates FollowUpAnswerSchema", () => {
    assert.deepEqual(FollowUpAnswerSchema.parse({ answer: "Yes." }), {
      answer: "Yes.",
    });
    assert.equal(FollowUpAnswerSchema.safeParse({}).success, false);
    assert.equal(
      FollowUpAnswerSchema.safeParse({ answer: 123 }).success,
      false
    );
  });
});

describe("tool schema alignment", () => {
  it("matches required tool-schema fields to the Zod schema keys", () => {
    const feedbackKeys = Object.keys(FeedbackSchema.shape).sort();
    assert.deepEqual([...FEEDBACK_TOOL_SCHEMA.required].sort(), feedbackKeys);
    assert.deepEqual(
      Object.keys(FEEDBACK_TOOL_SCHEMA.properties).sort(),
      feedbackKeys
    );

    const followUpKeys = Object.keys(FollowUpAnswerSchema.shape).sort();
    assert.deepEqual([...FOLLOW_UP_TOOL_SCHEMA.required].sort(), followUpKeys);
    assert.deepEqual(
      Object.keys(FOLLOW_UP_TOOL_SCHEMA.properties).sort(),
      followUpKeys
    );

    const frictionSchema = FEEDBACK_TOOL_SCHEMA.properties.friction.items;
    assert.deepEqual(
      [...frictionSchema.required].sort(),
      Object.keys(FeedbackSchema.shape.friction.element.shape).sort()
    );
    const trustSchema = FEEDBACK_TOOL_SCHEMA.properties.trust_signals;
    assert.deepEqual(
      [...trustSchema.required].sort(),
      Object.keys(FeedbackSchema.shape.trust_signals.shape).sort()
    );
    const traceSchema = FEEDBACK_TOOL_SCHEMA.properties.trace.items;
    assert.deepEqual(
      [...traceSchema.required].sort(),
      Object.keys(FeedbackSchema.shape.trace.element.shape).sort()
    );

    assert.deepEqual(
      [...frictionSchema.properties.severity.enum],
      [...FeedbackSchema.shape.friction.element.shape.severity.options]
    );
  });

  it("keeps tool name constants and schema structure consistent", () => {
    assert.equal(FEEDBACK_TOOL_NAME, "submit_feedback");
    assert.equal(FOLLOW_UP_TOOL_NAME, "submit_answer");
    assert.notEqual(FEEDBACK_TOOL_NAME, FOLLOW_UP_TOOL_NAME);
    assert.equal(FEEDBACK_TOOL_SCHEMA.type, "object");
    assert.equal(FOLLOW_UP_TOOL_SCHEMA.type, "object");

    for (const required of FEEDBACK_TOOL_SCHEMA.required) {
      assert.ok(required in FEEDBACK_TOOL_SCHEMA.properties, required);
    }
    for (const required of FOLLOW_UP_TOOL_SCHEMA.required) {
      assert.ok(required in FOLLOW_UP_TOOL_SCHEMA.properties, required);
    }
  });
});

describe("buildSystemPrompt", () => {
  const persona = samplePersona({
    id: "test-persona",
    name: "Maya Thompson",
  });

  it("omits submission and navigation permission language by default", () => {
    const prompt = buildSystemPrompt(persona);

    assert.ok(prompt.includes(persona.name));
    assert.ok(prompt.includes(persona.id));
    assert.match(prompt, /SUBMISSION NOT ALLOWED in this run/);
    assert.match(prompt, /STAY ON THE REVIEWED URL/);
    assert.ok(prompt.includes("Form-submit buttons are blocked at the browser layer"));
    assert.ok(prompt.includes("Do NOT treat that refusal as website friction"));
    assert.ok(prompt.includes(FEEDBACK_TOOL_NAME));
    assert.ok(prompt.includes(FOLLOW_UP_TOOL_NAME));

    assert.ok(!prompt.includes("SUBMISSION ALLOWED in this run"));
    assert.ok(!prompt.includes("CROSS-PAGE NAVIGATION ALLOWED in this run"));
    assert.ok(!prompt.includes("The operator passed --allow-submit"));
    assert.ok(
      !prompt.includes("The operator passed --allow-cross-page-navigation")
    );
    assert.ok(!prompt.includes("ONE successful form submission per session"));
  });

  it("enables submission policy text and constraints when allowSubmit is true", () => {
    const prompt = buildSystemPrompt(persona, { allowSubmit: true });

    assert.ok(prompt.includes("SUBMISSION ALLOWED in this run"));
    assert.ok(prompt.includes("The operator passed --allow-submit"));
    assert.ok(prompt.includes("ONE successful form submission per session"));
    assert.ok(
      prompt.includes("Use ONLY the test identity supplied in the user message")
    );
    assert.ok(prompt.includes("do not retry"));
    assert.ok(!prompt.includes("SUBMISSION NOT ALLOWED in this run"));
    assert.ok(prompt.includes("STAY ON THE REVIEWED URL"));
    assert.ok(!prompt.includes("CROSS-PAGE NAVIGATION ALLOWED in this run"));
    assert.ok(
      !prompt.includes("The operator passed --allow-cross-page-navigation")
    );
  });

  it("switches navigation policy text and constraints when allowCrossPageNavigation is true", () => {
    const prompt = buildSystemPrompt(persona, {
      allowCrossPageNavigation: true,
    });

    assert.ok(prompt.includes("CROSS-PAGE NAVIGATION ALLOWED in this run"));
    assert.ok(
      prompt.includes("The operator passed --allow-cross-page-navigation")
    );
    assert.ok(prompt.includes("Do not browse broadly"));
    assert.ok(!prompt.includes("STAY ON THE REVIEWED URL"));
    assert.ok(prompt.includes("SUBMISSION NOT ALLOWED in this run"));
    assert.ok(!prompt.includes("SUBMISSION ALLOWED in this run"));
    assert.ok(!prompt.includes("The operator passed --allow-submit"));
  });

  it("combines options and includes persona identifiers", () => {
    const custom = samplePersona({
      id: "custom-persona-id",
      name: "Lucia Vega",
    });
    const prompt = buildSystemPrompt(custom, {
      allowSubmit: true,
      allowCrossPageNavigation: true,
    });

    assert.ok(prompt.includes("Lucia Vega"));
    assert.ok(prompt.includes("custom-persona-id"));
    assert.ok(prompt.includes("SUBMISSION ALLOWED in this run"));
    assert.ok(prompt.includes("CROSS-PAGE NAVIGATION ALLOWED in this run"));
    assert.ok(prompt.includes("ONE successful form submission per session"));
    assert.ok(!prompt.includes("SUBMISSION NOT ALLOWED in this run"));
    assert.ok(!prompt.includes("STAY ON THE REVIEWED URL"));
  });
});
