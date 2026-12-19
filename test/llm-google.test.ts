import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GoogleGeminiClient, type FetchLike } from "../src/llm/google.js";
import type {
  CreateModelResponseOptions,
  Message,
  ToolDefinition,
} from "../src/llm/types.js";

interface FakeReply {
  status?: number;
  json?: unknown;
  text?: string;
}

function makeFetch(replies: FakeReply[]) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const queue = [...replies];
  const fetchImpl: FetchLike = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    const reply = queue.shift();
    if (!reply) throw new Error("Fake fetch: no queued reply");
    const status = reply.status ?? 200;
    const body =
      reply.text !== undefined
        ? reply.text
        : reply.json !== undefined
          ? JSON.stringify(reply.json)
          : "{}";
    return new Response(body, { status });
  }) as FetchLike;
  return { fetchImpl, calls };
}

const tools: ToolDefinition[] = [
  {
    name: "submit_feedback",
    description: "Send feedback",
    inputSchema: {
      type: "object",
      properties: {
        summary: { type: "string" },
        abandoned_at: { type: ["string", "null"] },
        mixed: { type: ["string", "number", "null"] },
        noNullUnion: { type: ["string", "number"] },
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              severity: { type: "string", enum: ["low", "high"] },
            },
          },
        },
      },
      required: ["summary"],
    },
  },
];

const baseOptions: CreateModelResponseOptions = {
  model: "gemini-4-hydrogen",
  maxOutputTokens: 2048,
  systemPrompt: "You are a helpful reviewer.",
  tools,
  toolChoice: { type: "any" },
  messages: [],
};

describe("GoogleGeminiClient constructor", () => {
  it("rejects missing or blank API keys", () => {
    const message =
      "GEMINI_API_KEY is required. Set it as an environment variable or add it to ~/.persona-review/keys.yaml.";
    assert.throws(() => new GoogleGeminiClient(""), { message });
    assert.throws(() => new GoogleGeminiClient("   "), { message });
  });

  it("exposes the provider name", () => {
    const { fetchImpl } = makeFetch([]);
    const client = new GoogleGeminiClient("test-key", fetchImpl);
    assert.equal(client.provider, "google");
  });
});

describe("GoogleGeminiClient request mapping", () => {
  it("maps system prompt, tools, Gemini schema, tool choice, and model path", async () => {
    const { fetchImpl, calls } = makeFetch([
      { json: { candidates: [] } },
      { json: { candidates: [] } },
    ]);
    const client = new GoogleGeminiClient("test-key", fetchImpl);

    await client.createResponse(baseOptions);
    await client.createResponse({
      ...baseOptions,
      model: "models/gemini-4-neon",
      toolChoice: { type: "tool", name: "submit_feedback" },
    });

    assert.equal(calls.length, 2);
    assert.equal(
      calls[0].url,
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent"
    );
    assert.equal(
      calls[1].url,
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:generateContent"
    );
    assert.equal(calls[0].init?.method, "POST");
    const headers = calls[0].init?.headers as Record<string, string>;
    assert.equal(headers["x-goog-api-key"], "test-key");
    assert.equal(headers["Content-Type"], "application/json");

    const body = JSON.parse(String(calls[0].init?.body));
    assert.deepEqual(body.systemInstruction, {
      parts: [{ text: "You are a helpful reviewer." }],
    });
    assert.deepEqual(body.generationConfig, {
      maxOutputTokens: 2048,
      thinkingConfig: { thinkingLevel: "high" },
    });
    assert.deepEqual(body.toolConfig, {
      functionCallingConfig: { mode: "ANY" },
    });
    assert.deepEqual(body.tools, [
      {
        functionDeclarations: [
          {
            name: "submit_feedback",
            description: "Send feedback",
            parameters: {
              type: "object",
              properties: {
                summary: { type: "string" },
                abandoned_at: { type: "string", nullable: true },
                mixed: {
                  type: ["string", "number"],
                  nullable: true,
                },
                noNullUnion: { type: ["string", "number"] },
                items: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      severity: { type: "string", enum: ["low", "high"] },
                    },
                  },
                },
              },
              required: ["summary"],
            },
          },
        ],
      },
    ]);

    const secondBody = JSON.parse(String(calls[1].init?.body));
    assert.deepEqual(secondBody.toolConfig, {
      functionCallingConfig: {
        mode: "ANY",
        allowedFunctionNames: ["submit_feedback"],
      },
    });
  });

  it("maps content blocks, groups function responses, and round-trips provider content", async () => {
    const providerRecord = {
      role: "model",
      parts: [{ text: "provider content" }],
    };
    const messages: Message[] = [
      {
        role: "user",
        content: [
          { type: "text", text: "Look" },
          { type: "image", mediaType: "image/jpeg", data: "abcd" },
        ],
      },
      {
        role: "assistant",
        content: [
          {
            type: "tool_use",
            id: "call_1",
            name: "scroll",
            input: { direction: "down" },
          },
          {
            type: "tool_use",
            id: "call_2",
            name: "click",
            input: { ref: "e1" },
          },
        ],
      },
      {
        role: "user",
        content: [
          {
            type: "tool_result",
            toolUseId: "call_1",
            content: "scrolled",
          },
          {
            type: "tool_result",
            toolUseId: "call_2",
            content: "error!",
            isError: true,
          },
          { type: "text", text: "after results" },
        ],
      },
      {
        role: "user",
        content: [
          {
            type: "provider_item",
            provider: "google",
            item: providerRecord,
          },
          { type: "text", text: "ignored because provider item wins" },
        ],
      },
      {
        role: "user",
        content: [
          {
            type: "provider_item",
            provider: "google",
            item: { role: "model", parts: "not-an-array" },
          },
          { type: "text", text: "fallback text" },
        ],
      },
      {
        role: "user",
        content: [
          {
            type: "tool_result",
            toolUseId: "missing_id",
            content: "unknown name",
          },
        ],
      },
    ];

    const { fetchImpl, calls } = makeFetch([{ json: { candidates: [] } }]);
    const client = new GoogleGeminiClient("test-key", fetchImpl);

    await client.createResponse({ ...baseOptions, messages });

    const body = JSON.parse(String(calls[0].init?.body));
    assert.deepEqual(body.contents, [
      {
        role: "user",
        parts: [
          { text: "Look" },
          { inlineData: { mimeType: "image/jpeg", data: "abcd" } },
        ],
      },
      {
        role: "model",
        parts: [
          {
            functionCall: {
              name: "scroll",
              args: { direction: "down" },
              id: "call_1",
            },
          },
          {
            functionCall: {
              name: "click",
              args: { ref: "e1" },
              id: "call_2",
            },
          },
        ],
      },
      {
        role: "user",
        parts: [
          {
            functionResponse: {
              id: "call_1",
              name: "scroll",
              response: { output: "scrolled" },
            },
          },
          {
            functionResponse: {
              id: "call_2",
              name: "click",
              response: { error: "error!" },
            },
          },
        ],
      },
      { role: "user", parts: [{ text: "after results" }] },
      providerRecord,
      { role: "user", parts: [{ text: "fallback text" }] },
      {
        role: "user",
        parts: [
          {
            functionResponse: {
              id: "missing_id",
              name: "unknown_tool",
              response: { output: "unknown name" },
            },
          },
        ],
      },
    ]);
  });
});

describe("GoogleGeminiClient response parsing", () => {
  it("parses text, function calls, provider content, stop reason, and usage", async () => {
    const parts = [
      { text: "Hello" },
      {
        functionCall: {
          name: "scroll",
          args: { direction: "down" },
          id: "call_1",
        },
      },
      { functionCall: { name: "click", args: { ref: "e1" } } },
      { functionCall: { name: "noargs" } },
      { functionCall: { args: "not a record" } },
      { text: 42 },
    ];
    const contentRecord = { role: "model", parts };
    const { fetchImpl } = makeFetch([
      {
        json: {
          candidates: [
            {
              content: contentRecord,
              finishReason: "STOP",
            },
          ],
          usageMetadata: {
            promptTokenCount: 100,
            candidatesTokenCount: 20,
            thoughtsTokenCount: 5,
            cachedContentTokenCount: 7,
          },
        },
      },
    ]);
    const client = new GoogleGeminiClient("test-key", fetchImpl);

    const response = await client.createResponse(baseOptions);

    assert.equal(response.stopReason, "STOP");
    assert.deepEqual(response.usage, {
      inputTokens: 100,
      outputTokens: 25,
      cacheReadTokens: 7,
      cacheWriteTokens: 0,
      reasoningOutputTokens: 5,
    });
    assert.equal(response.content.length, 5);
    assert.deepEqual(response.content[0], { type: "text", text: "Hello" });
    assert.deepEqual(response.content[1], {
      type: "tool_use",
      id: "call_1",
      name: "scroll",
      input: { direction: "down" },
      providerItem: {
        name: "scroll",
        args: { direction: "down" },
        id: "call_1",
      },
    });
    const generated = response.content[2];
    assert.equal(generated.type, "tool_use");
    assert.ok(
      generated.type === "tool_use" &&
        generated.id.startsWith("google_call_") &&
        generated.name === "click"
    );
    assert.deepEqual(generated.type === "tool_use" ? generated.input : null, {
      ref: "e1",
    });
    const noArgs = response.content[3];
    assert.equal(noArgs.type, "tool_use");
    assert.ok(
      noArgs.type === "tool_use" &&
        noArgs.name === "noargs" &&
        noArgs.id.startsWith("google_call_")
    );
    assert.deepEqual(noArgs.type === "tool_use" ? noArgs.input : null, {});
    assert.deepEqual(response.content[4], {
      type: "provider_item",
      provider: "google",
      item: contentRecord,
    });
  });

  it("falls back safely on missing or malformed response fields", async () => {
    const { fetchImpl } = makeFetch([
      { json: {} },
      { json: { candidates: [{ content: { parts: [] } }] } },
      { status: 200, text: "not-json" },
    ]);
    const client = new GoogleGeminiClient("test-key", fetchImpl);
    const empty = {
      content: [],
      stopReason: null,
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        reasoningOutputTokens: 0,
      },
    };

    assert.deepEqual(await client.createResponse(baseOptions), empty);
    assert.deepEqual(await client.createResponse(baseOptions), empty);
    assert.deepEqual(await client.createResponse(baseOptions), empty);
  });

  it("formats HTTP errors with status and provider message", async () => {
    const { fetchImpl } = makeFetch([
      { status: 400, json: { error: { message: "Invalid argument" } } },
      { status: 503, json: { error: { code: "unavailable" } } },
    ]);
    const client = new GoogleGeminiClient("test-key", fetchImpl);

    await assert.rejects(client.createResponse(baseOptions), {
      message: "Google Gemini API error 400: Invalid argument",
    });
    await assert.rejects(client.createResponse(baseOptions), {
      message: `Google Gemini API error 503: {"error":{"code":"unavailable"}}`,
    });
  });
});
