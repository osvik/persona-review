import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AnthropicClient,
  type AnthropicMessagesClient,
} from "../src/llm/anthropic.js";
import type {
  CreateModelResponseOptions,
  Message,
  ToolDefinition,
} from "../src/llm/types.js";

type Reply =
  | Record<string, unknown>
  | Error
  | ((params: Record<string, unknown>) => Record<string, unknown>);

function makeFakeAnthropicClient(replies: Reply[]) {
  const calls: Array<Record<string, any>> = [];
  const queue = [...replies];
  const client = {
    messages: {
      create: async (params: Record<string, unknown>) => {
        calls.push(structuredClone(params));
        const reply = queue.shift();
        if (!reply) throw new Error("Fake Anthropic: no queued reply");
        if (reply instanceof Error) throw reply;
        if (typeof reply === "function") return reply(params);
        return reply;
      },
    },
  } as unknown as AnthropicMessagesClient;
  return { client, calls };
}

function baseResponse(overrides: Record<string, unknown> = {}) {
  return {
    content: [{ type: "text", text: "Hello" }],
    stop_reason: "end_turn",
    usage: { input_tokens: 10, output_tokens: 5 },
    ...overrides,
  };
}

const tools: ToolDefinition[] = [
  {
    name: "scroll",
    description: "Scroll the page",
    inputSchema: {
      type: "object",
      properties: {
        direction: { type: "string" },
      },
      required: ["direction"],
    },
  },
];

const baseOptions: CreateModelResponseOptions = {
  model: "claude-sonnet-5",
  maxOutputTokens: 1024,
  systemPrompt: "You are a helpful reviewer.",
  tools,
  toolChoice: { type: "any" },
  messages: [],
};

describe("AnthropicClient constructor", () => {
  it("rejects missing or blank API keys", () => {
    const message =
      "ANTHROPIC_API_KEY is required. Set it as an environment variable or add it to ~/.persona-review/keys.yaml.";
    assert.throws(() => new AnthropicClient(""), { message });
    assert.throws(() => new AnthropicClient("   "), { message });
  });

  it("exposes the provider name", () => {
    const { client: sdk } = makeFakeAnthropicClient([]);
    const client = new AnthropicClient("test-key", sdk);
    assert.equal(client.provider, "anthropic");
  });
});

describe("AnthropicClient request mapping", () => {
  it("maps system prompt, tools, messages, and Anthropic provider items", async () => {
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
          { type: "text", text: "thinking out loud" },
          {
            type: "tool_use",
            id: "call_1",
            name: "scroll",
            input: { direction: "down" },
          },
          {
            type: "provider_item",
            provider: "anthropic",
            item: { type: "thinking", thinking: "hmm", signature: "sig" },
          },
          {
            type: "provider_item",
            provider: "openai",
            item: { type: "reasoning", id: "rs_1" },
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
            isError: true,
          },
        ],
      },
    ];
    const { client: sdk, calls } = makeFakeAnthropicClient([
      baseResponse(),
    ]);
    const client = new AnthropicClient("test-key", sdk);

    await client.createResponse({
      ...baseOptions,
      toolChoice: { type: "tool", name: "submit_feedback" },
      messages,
    });

    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], {
      model: "claude-sonnet-5",
      max_tokens: 1024,
      system: [
        {
          type: "text",
          text: "You are a helpful reviewer.",
          cache_control: { type: "ephemeral" },
        },
      ],
      tools: [
        {
          name: "scroll",
          description: "Scroll the page",
          input_schema: tools[0].inputSchema,
        },
      ],
      tool_choice: { type: "tool", name: "submit_feedback" },
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "hello" },
            {
              type: "image",
              source: {
                type: "base64",
                media_type: "image/jpeg",
                data: "abcd",
              },
            },
          ],
        },
        {
          role: "assistant",
          content: [
            {
              type: "text",
              text: "thinking out loud",
              cache_control: { type: "ephemeral" },
            },
            {
              type: "tool_use",
              id: "call_1",
              name: "scroll",
              input: { direction: "down" },
            },
            { type: "thinking", thinking: "hmm", signature: "sig" },
          ],
        },
        {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: "call_1",
              content: "scrolled",
              is_error: true,
            },
          ],
        },
      ],
    });
  });

  it("places a cache breakpoint on the last text block of the last assistant message", async () => {
    const messages: Message[] = [
      { role: "user", content: [{ type: "text", text: "u1" }] },
      { role: "assistant", content: [{ type: "text", text: "a1" }] },
      { role: "user", content: [{ type: "text", text: "u2" }] },
      {
        role: "assistant",
        content: [
          { type: "text", text: "a2-first" },
          {
            type: "tool_use",
            id: "t1",
            name: "scroll",
            input: {},
          },
          { type: "text", text: "a2-last" },
        ],
      },
      {
        role: "user",
        content: [
          { type: "tool_result", toolUseId: "t1", content: "ok" },
        ],
      },
    ];
    const { client: sdk, calls } = makeFakeAnthropicClient([
      baseResponse(),
      baseResponse(),
    ]);
    const client = new AnthropicClient("test-key", sdk);

    await client.createResponse({ ...baseOptions, messages });

    const sentMessages = calls[0].messages as Array<{
      role: string;
      content: Array<Record<string, unknown>>;
    }>;
    assert.equal(sentMessages[0].content[0].cache_control, undefined);
    assert.equal(sentMessages[1].content[0].cache_control, undefined);
    assert.equal(sentMessages[2].content[0].cache_control, undefined);
    assert.equal(sentMessages[3].content[0].cache_control, undefined);
    assert.equal(sentMessages[3].content[1].type, "tool_use");
    assert.deepEqual(sentMessages[3].content[2], {
      type: "text",
      text: "a2-last",
      cache_control: { type: "ephemeral" },
    });
    // Original messages are not mutated.
    assert.equal(
      (messages[3].content[2] as { cacheControl?: boolean }).cacheControl,
      undefined
    );

    // An assistant turn with no text block gets no cache breakpoint.
    const noTextMessages: Message[] = [
      { role: "user", content: [{ type: "text", text: "u" }] },
      {
        role: "assistant",
        content: [
          { type: "tool_use", id: "t2", name: "scroll", input: {} },
        ],
      },
    ];
    await client.createResponse({
      ...baseOptions,
      messages: noTextMessages,
    });
    const secondSent = calls[1].messages as Array<{
      content: Array<Record<string, unknown>>;
    }>;
    assert.equal(secondSent[1].content[0].cache_control, undefined);
  });

  it("falls back to auto tool choice for newer or unknown models", async () => {
    const cases: Array<{
      model: string;
      toolChoice: CreateModelResponseOptions["toolChoice"];
      expected: unknown;
    }> = [
      {
        model: "claude-sonnet-5-5",
        toolChoice: { type: "any" },
        expected: { type: "auto" },
      },
      {
        model: "claude-sonnet-5-5",
        toolChoice: { type: "tool", name: "submit_feedback" },
        expected: { type: "auto" },
      },
      {
        model: "claude-opus-5-5",
        toolChoice: { type: "any" },
        expected: { type: "auto" },
      },
      {
        model: "claude-future-9",
        toolChoice: { type: "any" },
        expected: { type: "auto" },
      },
      {
        model: "claude-sonnet-5",
        toolChoice: { type: "any" },
        expected: { type: "any" },
      },
      {
        model: "claude-sonnet-5",
        toolChoice: { type: "tool", name: "submit_feedback" },
        expected: { type: "tool", name: "submit_feedback" },
      },
      {
        model: "claude-haiku-4-5",
        toolChoice: { type: "any" },
        expected: { type: "any" },
      },
    ];
    const { client: sdk, calls } = makeFakeAnthropicClient(
      cases.map(() => baseResponse())
    );
    const client = new AnthropicClient("test-key", sdk);

    for (const testCase of cases) {
      await client.createResponse({
        ...baseOptions,
        model: testCase.model,
        toolChoice: testCase.toolChoice,
      });
    }

    assert.equal(calls.length, cases.length);
    for (let i = 0; i < cases.length; i++) {
      assert.deepEqual(
        calls[i].tool_choice,
        cases[i].expected,
        `${cases[i].model} ${JSON.stringify(cases[i].toolChoice)}`
      );
    }
  });
});

describe("AnthropicClient response parsing", () => {
  it("parses text, tool use, provider items, stop reason, and usage", async () => {
    const { client: sdk } = makeFakeAnthropicClient([
      baseResponse({
        content: [
          { type: "text", text: "Hello" },
          {
            type: "tool_use",
            id: "toolu_1",
            name: "scroll",
            input: { direction: "down" },
          },
          { type: "thinking", thinking: "hmm", signature: "sig" },
          { type: "redacted_thinking", data: "xyz" },
        ],
        stop_reason: "tool_use",
        usage: {
          input_tokens: 100,
          output_tokens: 20,
          cache_read_input_tokens: 30,
          cache_creation_input_tokens: 40,
        },
      }),
    ]);
    const client = new AnthropicClient("test-key", sdk);

    const response = await client.createResponse(baseOptions);

    assert.equal(response.stopReason, "tool_use");
    assert.deepEqual(response.usage, {
      inputTokens: 100,
      outputTokens: 20,
      cacheReadTokens: 30,
      cacheWriteTokens: 40,
      reasoningOutputTokens: 0,
    });
    assert.deepEqual(response.content, [
      { type: "text", text: "Hello" },
      {
        type: "tool_use",
        id: "toolu_1",
        name: "scroll",
        input: { direction: "down" },
      },
      {
        type: "provider_item",
        provider: "anthropic",
        item: { type: "thinking", thinking: "hmm", signature: "sig" },
      },
      {
        type: "provider_item",
        provider: "anthropic",
        item: { type: "redacted_thinking", data: "xyz" },
      },
    ]);
  });

  it("defaults missing cache token fields to zero and propagates client errors", async () => {
    const { client: sdk } = makeFakeAnthropicClient([
      baseResponse({
        usage: { input_tokens: 7, output_tokens: 3 },
        stop_reason: null,
      }),
      new Error("anthropic unavailable"),
    ]);
    const client = new AnthropicClient("test-key", sdk);

    const response = await client.createResponse(baseOptions);
    assert.equal(response.stopReason, null);
    assert.deepEqual(response.usage, {
      inputTokens: 7,
      outputTokens: 3,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      reasoningOutputTokens: 0,
    });

    await assert.rejects(client.createResponse(baseOptions), {
      message: "anthropic unavailable",
    });
  });
});
