import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  OpenAIResponsesClient,
  type FetchLike,
} from "../src/llm/openai.js";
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
    name: "scroll",
    description: "Scroll the page",
    inputSchema: {
      type: "object",
      properties: {
        direction: { type: "string", enum: ["up", "down"] },
      },
      required: ["direction"],
    },
  },
];

const baseOptions: CreateModelResponseOptions = {
  model: "gpt-6.2-sol",
  maxOutputTokens: 1024,
  systemPrompt: "You are a helpful reviewer.",
  tools,
  toolChoice: { type: "any" },
  messages: [],
};

describe("OpenAIResponsesClient constructor", () => {
  it("rejects missing or blank API keys", () => {
    const message =
      "OPENAI_API_KEY is required. Set it as an environment variable or add it to ~/.persona-review/keys.yaml.";
    assert.throws(() => new OpenAIResponsesClient(""), { message });
    assert.throws(() => new OpenAIResponsesClient("   "), { message });
  });

  it("exposes the provider name", () => {
    const { fetchImpl } = makeFetch([]);
    const client = new OpenAIResponsesClient("test-key", fetchImpl);
    assert.equal(client.provider, "openai");
  });
});

describe("OpenAIResponsesClient request mapping", () => {
  it("maps system prompt, tools, tool choice, messages, and provider items", async () => {
    const messages: Message[] = [
      {
        role: "user",
        content: [
          { type: "text", text: "hello" },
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
            providerItem: {
              type: "function_call",
              id: "fc_2",
              call_id: "call_2",
              name: "click",
              arguments: '{"ref":"e1"}',
            },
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
            content: "error: no",
            isError: true,
          },
          {
            type: "provider_item",
            provider: "openai",
            item: { type: "reasoning", id: "rs_1", summary: [] },
          },
          {
            type: "provider_item",
            provider: "google",
            item: { role: "model", parts: [] },
          },
        ],
      },
    ];

    const { fetchImpl, calls } = makeFetch([
      {
        json: {
          status: "completed",
          output: [
            {
              type: "function_call",
              call_id: "call_1",
              name: "scroll",
              arguments: '{"direction":"down"}',
            },
          ],
          usage: {
            input_tokens: 10,
            output_tokens: 5,
            input_tokens_details: { cached_tokens: 2 },
            output_tokens_details: { reasoning_tokens: 1 },
          },
        },
      },
    ]);
    const client = new OpenAIResponsesClient("test-key", fetchImpl);

    await client.createResponse({ ...baseOptions, messages });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api.openai.com/v1/responses");
    assert.equal(calls[0].init?.method, "POST");
    const headers = calls[0].init?.headers as Record<string, string>;
    assert.equal(headers.Authorization, "Bearer test-key");
    assert.equal(headers["Content-Type"], "application/json");
    const body = JSON.parse(String(calls[0].init?.body));

    assert.equal(body.model, "gpt-6.2-sol");
    assert.equal(body.instructions, "You are a helpful reviewer.");
    assert.equal(body.max_output_tokens, 1024);
    assert.equal(body.tool_choice, "required");
    assert.deepEqual(body.tools, [
      {
        type: "function",
        name: "scroll",
        description: "Scroll the page",
        parameters: tools[0].inputSchema,
      },
    ]);
    assert.deepEqual(body.input, [
      {
        role: "user",
        content: [
          { type: "input_text", text: "hello" },
          {
            type: "input_image",
            image_url: "data:image/jpeg;base64,abcd",
            detail: "auto",
          },
        ],
      },
      {
        type: "function_call",
        call_id: "call_1",
        name: "scroll",
        arguments: '{"direction":"down"}',
      },
      {
        type: "function_call",
        id: "fc_2",
        call_id: "call_2",
        name: "click",
        arguments: '{"ref":"e1"}',
      },
      {
        type: "function_call_output",
        call_id: "call_1",
        output: "scrolled",
      },
      {
        type: "function_call_output",
        call_id: "call_2",
        output: "error: no",
      },
      { type: "reasoning", id: "rs_1", summary: [] },
    ]);
  });

  it("maps a named tool choice to a function choice", async () => {
    const { fetchImpl, calls } = makeFetch([
      { json: { output: [] } },
    ]);
    const client = new OpenAIResponsesClient("test-key", fetchImpl);

    await client.createResponse({
      ...baseOptions,
      toolChoice: { type: "tool", name: "submit_feedback" },
    });

    const body = JSON.parse(String(calls[0].init?.body));
    assert.deepEqual(body.tool_choice, {
      type: "function",
      name: "submit_feedback",
    });
  });
});

describe("OpenAIResponsesClient response parsing", () => {
  it("parses text, tool use, provider items, stop reason, and usage", async () => {
    const functionCallRecord = {
      type: "function_call",
      id: "fc_1",
      call_id: "call_1",
      name: "scroll",
      arguments: '{"direction":"down"}',
    };
    const { fetchImpl } = makeFetch([
      {
        json: {
          status: "completed",
          output: [
            {
              type: "message",
              id: "msg_1",
              content: [
                { type: "output_text", text: "Hello" },
                { type: "output_text", text: " world" },
                { type: "refusal", refusal: "no" },
              ],
            },
            { type: "reasoning", id: "rs_1", summary: [] },
            functionCallRecord,
            { type: "future_item", value: 1 },
          ],
          usage: {
            input_tokens: 123,
            output_tokens: 45,
            input_tokens_details: { cached_tokens: 10 },
            output_tokens_details: { reasoning_tokens: 7 },
          },
        },
      },
    ]);
    const client = new OpenAIResponsesClient("test-key", fetchImpl);

    const response = await client.createResponse(baseOptions);

    assert.equal(response.stopReason, "completed");
    assert.deepEqual(response.usage, {
      inputTokens: 123,
      outputTokens: 45,
      cacheReadTokens: 10,
      cacheWriteTokens: 0,
      reasoningOutputTokens: 7,
    });
    assert.equal(response.content.length, 6);
    assert.deepEqual(response.content[0], { type: "text", text: "Hello" });
    assert.deepEqual(response.content[1], { type: "text", text: " world" });
    assert.deepEqual(response.content[2], {
      type: "provider_item",
      provider: "openai",
      item: {
        type: "message",
        id: "msg_1",
        content: [
          { type: "output_text", text: "Hello" },
          { type: "output_text", text: " world" },
          { type: "refusal", refusal: "no" },
        ],
      },
    });
    assert.equal(response.content[3].type, "provider_item");
    assert.ok(
      response.content[3].type === "provider_item" &&
        response.content[3].provider === "openai"
    );
    assert.deepEqual(response.content[4], {
      type: "tool_use",
      id: "call_1",
      name: "scroll",
      input: { direction: "down" },
      providerItem: functionCallRecord,
    });
    assert.equal(response.content[5].type, "provider_item");
    assert.ok(
      response.content[5].type === "provider_item" &&
        (response.content[5].item as { type: string }).type === "future_item"
    );
  });

  it("falls back safely on malformed arguments and missing optional fields", async () => {
    const { fetchImpl } = makeFetch([
      {
        json: {
          output: [
            {
              type: "function_call",
              name: "click",
              arguments: "not json",
            },
            {
              type: "function_call",
              id: "fc_only",
              arguments: "",
            },
          ],
          usage: {
            input_tokens: "bad",
            output_tokens: null,
            input_tokens_details: { cached_tokens: "nope" },
            output_tokens_details: { reasoning_tokens: Number.NaN },
          },
        },
      },
      { json: {} },
      { status: 200, text: "not-json" },
    ]);
    const client = new OpenAIResponsesClient("test-key", fetchImpl);

    const first = await client.createResponse(baseOptions);
    assert.equal(first.stopReason, null);
    assert.deepEqual(first.usage, {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      reasoningOutputTokens: 0,
    });
    assert.equal(first.content.length, 2);
    const call = first.content[0];
    assert.equal(call.type, "tool_use");
    assert.ok(
      call.type === "tool_use" &&
        call.id.startsWith("openai_call_") &&
        call.name === "click" &&
        call.input !== undefined
    );
    assert.deepEqual(call.type === "tool_use" ? call.input : null, {});

    const secondCall = first.content[1];
    assert.equal(secondCall.type, "tool_use");
    assert.ok(
      secondCall.type === "tool_use" &&
        secondCall.id === "fc_only" &&
        secondCall.name === "" &&
        secondCall.input !== undefined
    );
    assert.deepEqual(secondCall.type === "tool_use" ? secondCall.input : null, {});

    const empty = await client.createResponse(baseOptions);
    assert.deepEqual(empty, {
      content: [],
      stopReason: null,
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        reasoningOutputTokens: 0,
      },
    });

    const malformed = await client.createResponse(baseOptions);
    assert.deepEqual(malformed, empty);
  });

  it("formats HTTP errors with status and provider message", async () => {
    const { fetchImpl } = makeFetch([
      { status: 401, json: { error: { message: "Invalid API key" } } },
      { status: 429, json: { error: { code: "rate_limit" } } },
    ]);
    const client = new OpenAIResponsesClient("test-key", fetchImpl);

    await assert.rejects(client.createResponse(baseOptions), {
      message: "OpenAI Responses API error 401: Invalid API key",
    });
    await assert.rejects(client.createResponse(baseOptions), {
      message: `OpenAI Responses API error 429: {"error":{"code":"rate_limit"}}`,
    });
  });
});
