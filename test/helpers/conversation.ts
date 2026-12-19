import type { PersonaConversation } from "../../src/agent.js";
import { profileFor } from "../../src/browser.js";
import { CostTracker } from "../../src/cost.js";
import { FakeBrowserSession } from "./fake-browser.js";
import { FakeModelClient } from "./fake-model-client.js";
import { sampleObservation, samplePersona } from "./fixtures.js";

/**
 * Build a complete `PersonaConversation` fixture backed by fakes, with any
 * fields overridable. Useful for server route tests and web-session fixtures.
 */
export function sampleConversation(
  overrides: Partial<PersonaConversation> = {}
): PersonaConversation {
  const persona = overrides.persona ?? samplePersona();
  const provider = overrides.provider ?? "anthropic";
  const model = overrides.model ?? "claude-sonnet-5-5";
  const costCapUsd = overrides.costCapUsd ?? 1;

  const defaults: PersonaConversation = {
    persona,
    url: "https://example.org/",
    session: new FakeBrowserSession(),
    costTracker: new CostTracker(costCapUsd, provider, model),
    client: new FakeModelClient({ provider }),
    provider,
    model,
    maxOutputTokens: 4096,
    maxActions: 15,
    costCapUsd,
    systemPrompt: "test system prompt",
    profile: profileFor("desktop"),
    messages: [],
    totalInputTokens: 0,
    totalOutputTokens: 0,
    status: () => {},
    initialObservation: sampleObservation(),
    reviewCompleted: false,
    closed: false,
    allowSubmit: false,
    submitData: undefined,
    submitsTaken: 0,
    maxSubmits: 1,
    allowCrossPageNavigation: false,
  };

  return { ...defaults, ...overrides };
}
