import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
  createApp,
  type ServerDependencies,
  type WebSession,
} from "../src/server.js";
import { DEFAULT_PROVIDER } from "../src/agent.js";
import { availableModelsFor } from "../src/cost.js";
import type { ApiKeyLookup } from "../src/keys.js";
import type { FollowUpRun, PersonaConversation, ReviewRun } from "../src/agent.js";
import {
  sampleConversation,
  sampleFeedback,
  sampleObservation,
  samplePersona,
  sampleSubmitData,
  startTestServer,
} from "./helpers/index.js";

const KEYS_PATH = "/tmp/persona-review-test/keys.yaml";

function lookupWith(
  values: Record<string, string | undefined>
): (name: string) => ApiKeyLookup {
  return (name: string) => ({
    name,
    value: values[name],
    source: values[name] ? "environment" : "missing",
    filePath: KEYS_PATH,
  });
}

function allKeysReady(): Record<string, string> {
  return {
    ANTHROPIC_API_KEY: "anthropic-test-key",
    OPENAI_API_KEY: "openai-test-key",
    GEMINI_API_KEY: "gemini-test-key",
  };
}

async function setupServer(
  t: Pick<TestContext, "after">,
  deps: ServerDependencies = {}
): Promise<{ baseUrl: string; sessions: Map<string, WebSession> }> {
  const sessions = deps.sessions ?? new Map<string, WebSession>();
  const app = createApp({
    lookupApiKey: lookupWith(allKeysReady()),
    onError: () => {},
    sessions,
    userKeysPath: KEYS_PATH,
    ...deps,
  });
  const baseUrl = await startTestServer(t, app);
  return { baseUrl, sessions };
}

async function postJson(
  baseUrl: string,
  pathname: string,
  body: unknown
): Promise<Response> {
  return fetch(`${baseUrl}${pathname}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function getJson(baseUrl: string, pathname: string): Promise<Response> {
  return fetch(`${baseUrl}${pathname}`);
}

async function waitForStatus(
  baseUrl: string,
  id: string,
  predicate: (body: any) => boolean,
  timeoutMs = 2000
): Promise<any> {
  const deadline = Date.now() + timeoutMs;
  let last: any;
  while (Date.now() < deadline) {
    const res = await getJson(baseUrl, `/api/review/status/${id}`);
    assert.equal(res.status, 200);
    last = await res.json();
    if (predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`Timed out waiting for session ${id}: ${JSON.stringify(last)}`);
}

function reviewRun(feedback = sampleFeedback()): ReviewRun {
  return {
    feedback,
    provider: "anthropic",
    model: "claude-sonnet-5-5",
    actionsTaken: 1,
    inputTokens: 1000,
    outputTokens: 100,
    costUsd: 0.003,
    costCapUsd: 1,
  };
}

function followUpRun(
  answer: string,
  overrides: Partial<FollowUpRun> = {}
): FollowUpRun {
  return {
    answer,
    provider: "anthropic",
    model: "claude-sonnet-5-5",
    actionsTaken: 0,
    inputTokens: 100,
    outputTokens: 50,
    costUsd: 0.0123,
    costCapUsd: 1,
    costRemaining: 0.9877,
    ...overrides,
  };
}

describe("GET /api/config", () => {
  it("reports provider readiness, env vars, default models, and model lists", async (t) => {
    const { baseUrl } = await setupServer(t, {
      lookupApiKey: lookupWith({
        ANTHROPIC_API_KEY: "set-key",
        GEMINI_API_KEY: "gemini-key",
      }),
    });

    const res = await getJson(baseUrl, "/api/config");
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(body.defaultProvider, DEFAULT_PROVIDER);
    assert.deepEqual(Object.keys(body.providers).sort(), [
      "anthropic",
      "google",
      "openai",
    ]);
    assert.deepEqual(body.providers.anthropic, {
      ready: true,
      envVar: "ANTHROPIC_API_KEY",
      defaultModel: "claude-sonnet-5-5",
      models: availableModelsFor("anthropic"),
    });
    assert.deepEqual(body.providers.openai, {
      ready: false,
      envVar: "OPENAI_API_KEY",
      defaultModel: "gpt-6.2-sol",
      models: availableModelsFor("openai"),
    });
    assert.deepEqual(body.providers.google, {
      ready: true,
      envVar: "GEMINI_API_KEY",
      defaultModel: "gemini-4-hydrogen",
      models: availableModelsFor("google"),
    });
  });
});

describe("GET /api/personas", () => {
  it("returns personas on success", async (t) => {
    const personas = [
      samplePersona({ id: "p1", name: "One" }),
      samplePersona({ id: "p2", name: "Two" }),
    ];
    const { baseUrl } = await setupServer(t, {
      listPersonas: async () => personas,
    });

    const res = await getJson(baseUrl, "/api/personas");
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), personas);
  });

  it("returns 500 when persona loading fails", async (t) => {
    const { baseUrl } = await setupServer(t, {
      listPersonas: async () => {
        throw new Error("persona read failed");
      },
    });

    const res = await getJson(baseUrl, "/api/personas");
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: "persona read failed" });
  });
});

describe("POST /api/review/start", () => {
  it("validates missing URL, missing API key, invalid provider, and unknown persona", async (t) => {
    let loadedPersona: unknown;
    let lookupCalls: string[] = [];
    const { baseUrl } = await setupServer(t, {
      lookupApiKey: (name: string) => {
        lookupCalls.push(name);
        const values: Record<string, string | undefined> = {
          ANTHROPIC_API_KEY: undefined,
          OPENAI_API_KEY: "openai-key",
        };
        return {
          name,
          value: values[name],
          source: values[name] ? "environment" : "missing",
          filePath: KEYS_PATH,
        };
      },
      loadPersonaById: async (id: string) => {
        loadedPersona = id;
        throw new Error(`Persona "${id}" not found.`);
      },
    });

    const missingUrl = await postJson(baseUrl, "/api/review/start", {});
    assert.equal(missingUrl.status, 400);
    assert.deepEqual(await missingUrl.json(), { error: "URL is required" });
    assert.equal(loadedPersona, undefined);

    const missingKey = await postJson(baseUrl, "/api/review/start", {
      url: "https://example.org/",
      personaId: "sample-persona",
    });
    assert.equal(missingKey.status, 400);
    assert.deepEqual(await missingKey.json(), {
      error: `API key ANTHROPIC_API_KEY is required for provider anthropic. Please set it as an environment variable or add it to ${KEYS_PATH}.`,
    });
    assert.equal(loadedPersona, undefined);

    lookupCalls = [];
    const invalidProvider = await postJson(baseUrl, "/api/review/start", {
      url: "https://example.org/",
      personaId: "sample-persona",
      provider: "bogus",
    });
    assert.equal(invalidProvider.status, 400);
    assert.deepEqual(await invalidProvider.json(), {
      error: `Unknown provider "bogus". Use 'anthropic', 'openai', or 'google'.`,
    });
    assert.deepEqual(lookupCalls, []);
    assert.equal(loadedPersona, undefined);

    const unknownPersona = await postJson(baseUrl, "/api/review/start", {
      url: "https://example.org/",
      personaId: "ghost",
      provider: "openai",
    });
    assert.equal(unknownPersona.status, 500);
    assert.deepEqual(await unknownPersona.json(), {
      error: 'Persona "ghost" not found.',
    });
    assert.equal(loadedPersona, "ghost");
  });

  it("starts a background review, serves running status, and completes with cost data", async (t) => {
    const conv = sampleConversation({ costCapUsd: 2 });
    conv.costTracker.add(1000, 100);
    const expectedTotal = conv.costTracker.total();
    const expectedRemaining = conv.costTracker.remaining();
    const submitData = sampleSubmitData();
    const feedback = sampleFeedback();
    const loadedSubmitPaths: Array<string | undefined> = [];
    let openedOptions: any;
    let resolveOpen!: (value: PersonaConversation) => void;
    const openPromise = new Promise<PersonaConversation>((resolve) => {
      resolveOpen = resolve;
    });

    const { baseUrl, sessions } = await setupServer(t, {
      generateSessionId: () => "session-1",
      loadSubmitData: (filePath?: string) => {
        loadedSubmitPaths.push(filePath);
        return submitData;
      },
      loadPersonaById: async () => samplePersona(),
      openConversation: async (_persona, _url, opts) => {
        openedOptions = opts;
        opts?.onStatus?.("[status] loading page");
        return openPromise;
      },
      runReviewLoop: async () => reviewRun(feedback),
    });

    const res = await postJson(baseUrl, "/api/review/start", {
      url: "https://example.org/",
      personaId: "sample-persona",
      provider: "openai",
      model: "gpt-6.2-sol",
      allowSubmit: true,
      allowCrossPageNavigation: true,
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { sessionId: "session-1" });
    assert.equal(sessions.size, 1);
    assert.deepEqual(loadedSubmitPaths, [undefined]);
    assert.equal(openedOptions.provider, "openai");
    assert.equal(openedOptions.model, "gpt-6.2-sol");
    assert.equal(openedOptions.allowSubmit, true);
    assert.equal(openedOptions.allowCrossPageNavigation, true);
    assert.equal(openedOptions.submitData, submitData);

    const runningRes = await getJson(baseUrl, "/api/review/status/session-1");
    assert.equal(runningRes.status, 200);
    const running = await runningRes.json();
    assert.equal(running.status, "running");
    assert.equal(running.statusMessage, "[status] loading page");
    assert.equal(running.screenshot, null);
    assert.equal(running.costTracker, null);
    assert.deepEqual(running.logs, [
      "Initializing browser session...",
      "[status] loading page",
    ]);

    resolveOpen(conv);
    const completed = await waitForStatus(
      baseUrl,
      "session-1",
      (body) => body.status === "completed"
    );

    assert.deepEqual(completed.feedback, feedback);
    assert.equal(completed.statusMessage, "Review completed successfully.");
    assert.equal(
      completed.screenshot,
      "data:image/jpeg;base64,ZmFrZS1qcGVnLWJ5dGVz"
    );
    assert.equal(completed.error, undefined);
    assert.deepEqual(completed.persona, samplePersona());
    assert.equal(completed.url, "https://example.org/");
    assert.deepEqual(completed.messages, []);
    assert.deepEqual(completed.costTracker, {
      total: expectedTotal,
      remaining: expectedRemaining,
      limit: 2,
    });
    assert.ok(completed.logs.includes("Review completed successfully."));
  });

  it("handles background failures from review loops and session setup", async (t) => {
    const errors: Array<[string, unknown]> = [];
    const closed: PersonaConversation[] = [];
    const conv = sampleConversation();
    let call = 0;
    const { baseUrl } = await setupServer(t, {
      generateSessionId: () => `failure-${++call}`,
      loadPersonaById: async () => samplePersona(),
      openConversation: async () => {
        if (call === 2) throw new Error("open boom");
        return conv;
      },
      runReviewLoop: async () => {
        throw new Error("review boom");
      },
      closeConversation: async (c) => {
        closed.push(c);
      },
      onError: (context, err) => {
        errors.push([context, err]);
      },
    });

    const first = await postJson(baseUrl, "/api/review/start", {
      url: "https://example.org/",
      personaId: "sample-persona",
    });
    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), { sessionId: "failure-1" });

    const failedReview = await waitForStatus(
      baseUrl,
      "failure-1",
      (body) => body.status === "failed"
    );
    assert.equal(failedReview.statusMessage, "Failed: review boom");
    assert.equal(failedReview.error, "review boom");
    assert.ok(failedReview.logs.includes("Error: review boom"));
    assert.deepEqual(closed, [conv]);
    assert.equal(errors.length, 1);
    assert.equal(errors[0][0], "Review failed:");
    assert.ok(errors[0][1] instanceof Error);
    assert.equal((errors[0][1] as Error).message, "review boom");

    const second = await postJson(baseUrl, "/api/review/start", {
      url: "https://example.org/",
      personaId: "sample-persona",
    });
    assert.equal(second.status, 200);
    assert.deepEqual(await second.json(), { sessionId: "failure-2" });

    const failedOpen = await waitForStatus(
      baseUrl,
      "failure-2",
      (body) => body.status === "failed"
    );
    assert.equal(failedOpen.statusMessage, "Failed: open boom");
    assert.equal(failedOpen.error, "open boom");
    assert.deepEqual(closed, [conv]);
    assert.equal(errors.length, 2);
  });
});

describe("GET /api/review/status/:id", () => {
  it("returns 404 for unknown sessions", async (t) => {
    const { baseUrl } = await setupServer(t);
    const res = await getJson(baseUrl, "/api/review/status/missing");
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: "Session not found" });
  });

  it("returns stored session fields and cost tracker state", async (t) => {
    const conv = sampleConversation({ costCapUsd: 0.5 });
    conv.costTracker.add(500, 50);
    const session: WebSession = {
      id: "stored",
      status: "running",
      statusMessage: "working",
      screenshot: "data:image/jpeg;base64,abc",
      logs: ["line"],
      messages: [{ role: "user", text: "hello" }],
      persona: samplePersona(),
      url: "https://example.org/page",
      conv,
    };
    const { baseUrl } = await setupServer(t, {
      sessions: new Map([[session.id, session]]),
    });

    const res = await getJson(baseUrl, "/api/review/status/stored");
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.id, "stored");
    assert.equal(body.status, "running");
    assert.equal(body.statusMessage, "working");
    assert.equal(body.screenshot, "data:image/jpeg;base64,abc");
    assert.deepEqual(body.messages, [{ role: "user", text: "hello" }]);
    assert.deepEqual(body.persona, samplePersona());
    assert.equal(body.url, "https://example.org/page");
    assert.deepEqual(body.costTracker, {
      total: conv.costTracker.total(),
      remaining: conv.costTracker.remaining(),
      limit: 0.5,
    });
  });
});

describe("POST /api/review/chat/:id", () => {
  it("validates unknown sessions, missing conversation, and missing message", async (t) => {
    const session: WebSession = {
      id: "chat-validation",
      status: "completed",
      statusMessage: "done",
      screenshot: null,
      logs: [],
      messages: [],
      persona: samplePersona(),
      url: "https://example.org/",
    };
    const noConv: WebSession = { ...session, id: "no-conv" };
    const withConv: WebSession = {
      ...session,
      id: "with-conv",
      conv: sampleConversation(),
    };
    const { baseUrl } = await setupServer(t, {
      sessions: new Map([
        [noConv.id, noConv],
        [withConv.id, withConv],
      ]),
    });

    const unknown = await postJson(baseUrl, "/api/review/chat/missing", {
      message: "Hi",
    });
    assert.equal(unknown.status, 404);
    assert.deepEqual(await unknown.json(), { error: "Session not found" });

    const noBrowser = await postJson(baseUrl, "/api/review/chat/no-conv", {
      message: "Hi",
    });
    assert.equal(noBrowser.status, 400);
    assert.deepEqual(await noBrowser.json(), {
      error: "Session browser is not open",
    });

    const noMessage = await postJson(baseUrl, "/api/review/chat/with-conv", {});
    assert.equal(noMessage.status, 400);
    assert.deepEqual(await noMessage.json(), { error: "Message is required" });
    assert.equal(withConv.status, "completed");
  });

  it("runs follow-up turns in the background and records the persona answer", async (t) => {
    const conv = sampleConversation();
    const session: WebSession = {
      id: "chat-1",
      status: "completed",
      statusMessage: "done",
      screenshot: null,
      logs: [],
      messages: [],
      persona: samplePersona(),
      url: "https://example.org/",
      conv,
    };
    const calls: Array<{ conv: PersonaConversation; question: string }> = [];
    let resolveTurn!: (value: FollowUpRun) => void;
    const turnPromise = new Promise<FollowUpRun>((resolve) => {
      resolveTurn = resolve;
    });
    const { baseUrl } = await setupServer(t, {
      sessions: new Map([[session.id, session]]),
      runFollowUpTurn: async (c, question) => {
        calls.push({ conv: c, question });
        return turnPromise;
      },
    });

    const res = await postJson(baseUrl, "/api/review/chat/chat-1", {
      message: "Why?",
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].conv, conv);
    assert.equal(calls[0].question, "Why?");

    const running = await (await getJson(baseUrl, "/api/review/status/chat-1")).json();
    assert.equal(running.status, "running");
    assert.equal(running.statusMessage, 'Thinking about follow-up: "Why?"...');
    assert.deepEqual(running.messages, [{ role: "user", text: "Why?" }]);
    assert.ok(running.logs.includes('User asked: "Why?"'));

    resolveTurn(followUpRun("Because the layout is confusing."));
    const completed = await waitForStatus(
      baseUrl,
      "chat-1",
      (body) => body.status === "completed"
    );

    assert.equal(completed.statusMessage, "Answer received.");
    assert.equal(completed.error, undefined);
    assert.equal(completed.screenshot, "data:image/jpeg;base64,ZmFrZS1qcGVnLWJ5dGVz");
    assert.deepEqual(completed.messages, [
      { role: "user", text: "Why?" },
      {
        role: "persona",
        text: "Because the layout is confusing.",
        screenshot: "data:image/jpeg;base64,ZmFrZS1qcGVnLWJ5dGVz",
        costUsd: 0.0123,
      },
    ]);
    assert.ok(
      completed.logs.includes(
        'Answer received: "Because the layout is confusing...."'
      )
    );
  });

  it("marks failed chat turns as failed and allows retrying", async (t) => {
    const conv = sampleConversation();
    const session: WebSession = {
      id: "chat-fail",
      status: "completed",
      statusMessage: "done",
      screenshot: null,
      logs: [],
      messages: [],
      persona: samplePersona(),
      url: "https://example.org/",
      conv,
    };
    const errors: Array<[string, unknown]> = [];
    let attempt = 0;
    const { baseUrl } = await setupServer(t, {
      sessions: new Map([[session.id, session]]),
      runFollowUpTurn: async () => {
        attempt++;
        if (attempt === 1) throw new Error("chat boom");
        return followUpRun("Recovered answer");
      },
      onError: (context, err) => {
        errors.push([context, err]);
      },
    });

    const first = await postJson(baseUrl, "/api/review/chat/chat-fail", {
      message: "First try",
    });
    assert.equal(first.status, 200);
    const failed = await waitForStatus(
      baseUrl,
      "chat-fail",
      (body) => body.status === "failed"
    );
    assert.equal(failed.statusMessage, "Failed to get response: chat boom");
    assert.equal(failed.error, "chat boom");
    assert.ok(failed.logs.includes("Chat error: chat boom"));
    assert.deepEqual(failed.messages, [
      { role: "user", text: "First try" },
    ]);
    assert.equal(errors.length, 1);
    assert.equal(errors[0][0], "Chat turn failed:");

    const second = await postJson(baseUrl, "/api/review/chat/chat-fail", {
      message: "Second try",
    });
    assert.equal(second.status, 200);
    const recovered = await waitForStatus(
      baseUrl,
      "chat-fail",
      (body) => body.status === "completed"
    );
    assert.equal(recovered.statusMessage, "Answer received.");
    assert.equal(recovered.error, undefined);
    assert.deepEqual(
      recovered.messages.map((m: { role: string; text: string }) => ({
        role: m.role,
        text: m.text,
      })),
      [
        { role: "user", text: "First try" },
        { role: "user", text: "Second try" },
        { role: "persona", text: "Recovered answer" },
      ]
    );
  });
});

describe("POST /api/review/close/:id", () => {
  it("returns 404 for unknown sessions", async (t) => {
    const { baseUrl } = await setupServer(t);
    const res = await postJson(baseUrl, "/api/review/close/missing", {});
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: "Session not found" });
  });

  it("closes the conversation and removes the session", async (t) => {
    const conv = sampleConversation();
    const session: WebSession = {
      id: "close-me",
      status: "completed",
      statusMessage: "done",
      screenshot: null,
      logs: [],
      messages: [],
      persona: samplePersona(),
      url: "https://example.org/",
      conv,
    };
    const closed: PersonaConversation[] = [];
    const sessions = new Map([[session.id, session]]);
    const { baseUrl } = await setupServer(t, {
      sessions,
      closeConversation: async (c) => {
        closed.push(c);
      },
    });

    const res = await postJson(baseUrl, "/api/review/close/close-me", {});
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    assert.deepEqual(closed, [conv]);
    assert.equal(sessions.has("close-me"), false);
    assert.equal(
      (await getJson(baseUrl, "/api/review/status/close-me")).status,
      404
    );
    assert.equal(
      (await postJson(baseUrl, "/api/review/close/close-me", {})).status,
      404
    );
  });

  it("handles sessions without a conversation and close errors", async (t) => {
    const noConv: WebSession = {
      id: "no-conv",
      status: "failed",
      statusMessage: "failed",
      screenshot: null,
      logs: [],
      messages: [],
      persona: samplePersona(),
      url: "https://example.org/",
    };
    const failingConv = sampleConversation();
    const withFailingClose: WebSession = {
      ...noConv,
      id: "close-error",
      conv: failingConv,
    };
    const sessions = new Map([
      [noConv.id, noConv],
      [withFailingClose.id, withFailingClose],
    ]);
    const closed: PersonaConversation[] = [];
    const { baseUrl } = await setupServer(t, {
      sessions,
      closeConversation: async (c) => {
        closed.push(c);
        throw new Error("close failed");
      },
    });

    const noConvRes = await postJson(baseUrl, "/api/review/close/no-conv", {});
    assert.equal(noConvRes.status, 200);
    assert.deepEqual(closed, []);
    assert.equal(sessions.has("no-conv"), false);

    const errorRes = await postJson(baseUrl, "/api/review/close/close-error", {});
    assert.equal(errorRes.status, 200);
    assert.deepEqual(closed, [failingConv]);
    assert.equal(sessions.has("close-error"), false);
  });
});
