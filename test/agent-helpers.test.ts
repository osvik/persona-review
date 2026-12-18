import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_ANTHROPIC_MODEL,
  DEFAULT_GOOGLE_MODEL,
  DEFAULT_MODEL,
  DEFAULT_OPENAI_MODEL,
  DEFAULT_PROVIDER,
  PROVIDER_ENV_VARS,
  defaultModelForProvider,
  openConversation,
  resolveDevice,
} from "../src/agent.js";
import { samplePersona } from "./helpers/index.js";

describe("agent configuration helpers", () => {
  it("resolves devices from persona defaults and explicit overrides", () => {
    assert.equal(resolveDevice("mobile"), "mobile");
    assert.equal(resolveDevice("desktop"), "desktop");
    assert.equal(resolveDevice("either"), "desktop");
    assert.equal(resolveDevice("either", undefined), "desktop");

    assert.equal(resolveDevice("mobile", "desktop"), "desktop");
    assert.equal(resolveDevice("desktop", "mobile"), "mobile");
    assert.equal(resolveDevice("either", "mobile"), "mobile");
    assert.equal(resolveDevice("either", "desktop"), "desktop");
  });

  it("returns the default model for every provider", () => {
    assert.equal(DEFAULT_ANTHROPIC_MODEL, "claude-sonnet-5-5");
    assert.equal(DEFAULT_OPENAI_MODEL, "gpt-6.2-sol");
    assert.equal(DEFAULT_GOOGLE_MODEL, "gemini-4-hydrogen");
    assert.equal(DEFAULT_MODEL, DEFAULT_ANTHROPIC_MODEL);
    assert.equal(DEFAULT_PROVIDER, "anthropic");

    assert.equal(
      defaultModelForProvider("anthropic"),
      DEFAULT_ANTHROPIC_MODEL
    );
    assert.equal(defaultModelForProvider("openai"), DEFAULT_OPENAI_MODEL);
    assert.equal(defaultModelForProvider("google"), DEFAULT_GOOGLE_MODEL);
  });

  it("maps providers to their API key environment variables", () => {
    assert.deepEqual(PROVIDER_ENV_VARS, {
      anthropic: "ANTHROPIC_API_KEY",
      openai: "OPENAI_API_KEY",
      google: "GEMINI_API_KEY",
    });
  });
});

describe("openConversation pre-browser validation", () => {
  it("rejects allowSubmit without submitData before opening a browser session", async () => {
    const statusMessages: string[] = [];

    await assert.rejects(
      openConversation(samplePersona(), "https://example.org/", {
        allowSubmit: true,
        onStatus: (msg) => statusMessages.push(msg),
      }),
      {
        message:
          "openConversation: allowSubmit=true requires submitData. Load it with loadSubmitData() and pass it in.",
      }
    );

    assert.deepEqual(statusMessages, []);
  });
});
