import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  closeConversation,
  openConversation,
  runFollowUpTurn,
  runReviewLoop,
  type OpenConversationOptions,
} from "../src/agent.js";
import type { PageObservation } from "../src/browser.js";
import type { ContentBlock, ToolUseBlock } from "../src/llm/types.js";
import {
  FakeBrowserSession,
  FakeModelClient,
  fakeModelResponse,
  sampleFeedback,
  sampleObservation,
  samplePersona,
  sampleSubmitData,
  type FakeBrowserSessionOptions,
  type FakeModelStep,
} from "./helpers/index.js";

function toolUse(id: string, name: string, input: unknown): ToolUseBlock {
  return { type: "tool_use", id, name, input };
}

function feedbackCall(id: string, feedback: unknown = sampleFeedback()): ToolUseBlock {
  return toolUse(id, "submit_feedback", feedback);
}

function answerCall(id: string, answer: string): ToolUseBlock {
  return toolUse(id, "submit_answer", { answer });
}

async function setupConversation(options: {
  responses?: FakeModelStep[];
  browser?: FakeBrowserSessionOptions;
  conversation?: Omit<OpenConversationOptions, "session" | "client" | "onStatus">;
  observations?: PageObservation[];
} = {}) {
  const persona = samplePersona();
  const session = new FakeBrowserSession({
    observations: options.observations,
    ...options.browser,
  });
  const client = new FakeModelClient({
    responses: options.responses ?? [],
  });
  const status: string[] = [];
  const conv = await openConversation(persona, "https://example.org/", {
    session,
    client,
    onStatus: (msg) => status.push(msg),
    ...options.conversation,
  });
  return { conv, session, client, status, persona };
}

function approx(actual: number, expected: number, epsilon = 1e-12): void {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `expected ${actual} to be within ${epsilon} of ${expected}`
  );
}

function toolResultsIn(message: { content: ContentBlock[] }) {
  return message.content.filter((b) => b.type === "tool_result");
}

describe("openConversation dependency injection", () => {
  it("uses the injected session and client and reports load status", async () => {
    const initial = sampleObservation({
      htmlLang: "es",
      screenshotBytes: 2048,
      failedRequests: [
        { url: "https://example.org/missing.png", status: 404 },
        { url: "https://example.org/aborted" },
      ],
    });
    const { conv, session, status, client } = await setupConversation({
      observations: [initial],
      browser: { loadMs: 25 },
    });

    assert.deepEqual(session.openCalls, ["https://example.org/"]);
    assert.equal(conv.client, client);
    assert.equal(conv.session, session);
    assert.deepEqual(conv.initialObservation, initial);
    assert.equal(conv.profile.device, "desktop");
    assert.deepEqual(status, [
      "[Maya Thompson (sample-persona, desktop 1280x800, anthropic/claude-sonnet-5-5) is loading https://example.org/...]",
      "[page loaded in 25 ms — lang=es — 2.0 KB screenshot]",
      "[2 failed requests during load]",
    ]);
  });

  it("rejects allowSubmit without submitData before opening an injected session", async () => {
    const session = new FakeBrowserSession();
    const client = new FakeModelClient();

    await assert.rejects(
      openConversation(samplePersona(), "https://example.org/", {
        allowSubmit: true,
        session,
        client,
      }),
      {
        message:
          "openConversation: allowSubmit=true requires submitData. Load it with loadSubmitData() and pass it in.",
      }
    );
    assert.deepEqual(session.openCalls, []);
    assert.equal(client.callCount, 0);
  });
});

describe("runReviewLoop success paths", () => {
  it("runs scripted actions then returns valid feedback with totals", async () => {
    const feedback = sampleFeedback();
    const { conv, session, client, status } = await setupConversation({
      observations: [
        sampleObservation(),
        sampleObservation({ scrollY: 640 }),
      ],
      responses: [
        fakeModelResponse(
          [
            toolUse("call_1", "scroll", {
              direction: "down",
              amount: "viewport",
              label: "read below fold",
            }),
          ],
          { usage: { inputTokens: 1000, outputTokens: 200 } }
        ),
        fakeModelResponse([feedbackCall("call_2", feedback)], {
          usage: { inputTokens: 1500, outputTokens: 500 },
        }),
      ],
    });

    const run = await runReviewLoop(conv);

    assert.deepEqual(run.feedback, feedback);
    assert.equal(run.provider, "anthropic");
    assert.equal(run.model, "claude-sonnet-5-5");
    assert.equal(run.actionsTaken, 1);
    assert.equal(run.inputTokens, 2500);
    assert.equal(run.outputTokens, 700);
    approx(run.costUsd, 0.012);
    assert.equal(run.costCapUsd, 1);
    assert.equal(conv.reviewCompleted, true);
    assert.deepEqual(session.scrollCalls, [
      { direction: "down", amount: "viewport" },
    ]);
    assert.deepEqual(session.clickCalls, []);
    assert.deepEqual(session.typeCalls, []);
    assert.equal(session.observeCalls, 2);
    assert.equal(client.callCount, 2);

    const firstRequest = client.requests[0];
    assert.equal(firstRequest.toolChoice.type, "any");
    assert.equal(firstRequest.messages.length, 1);
    assert.equal(firstRequest.messages[0].role, "user");
    const initialStateText = firstRequest.messages[0].content[0];
    assert.equal(initialStateText.type, "text");
    assert.ok(
      initialStateText.type === "text" &&
        initialStateText.text.includes("PHASE: INITIAL REVIEW")
    );

    const secondRequest = client.requests[1];
    assert.equal(secondRequest.messages.length, 3);
    const actionResultMessage = secondRequest.messages[2];
    assert.equal(actionResultMessage.role, "user");
    const results = toolResultsIn(actionResultMessage);
    assert.equal(results.length, 1);
    assert.equal(results[0].toolUseId, "call_1");
    assert.equal(results[0].content, "scrolled");
    assert.equal(results[0].isError, false);
    const observationText = actionResultMessage.content.find(
      (b) => b.type === "text" && b.text.includes("Updated page state:")
    );
    assert.ok(
      observationText?.type === "text" &&
        observationText.text.includes(
          "Updated page state: scrollY=640/2400, console errors=0, failed requests=0."
        )
    );

    assert.equal(conv.messages.length, 4);
    assert.ok(
      status.includes("[Maya Thompson is exploring the page...]")
    );
    assert.ok(
      status.includes(
        "[Maya Thompson scrolls down (viewport) — read below fold]"
      )
    );
  });

  it("returns direct final feedback with zero actions", async () => {
    const feedback = sampleFeedback();
    const { conv, session, client, status } = await setupConversation({
      responses: [fakeModelResponse([feedbackCall("final_1", feedback)])],
    });

    const run = await runReviewLoop(conv);

    assert.deepEqual(run.feedback, feedback);
    assert.equal(run.actionsTaken, 0);
    assert.equal(session.observeCalls, 1);
    assert.deepEqual(session.scrollCalls, []);
    assert.equal(client.callCount, 1);
    assert.equal(client.requests[0].toolChoice.type, "any");
    assert.equal(conv.messages.length, 2);
    assert.deepEqual(status, [
      "[Maya Thompson (sample-persona, desktop 1280x800, anthropic/claude-sonnet-5-5) is loading https://example.org/...]",
      "[page loaded in 12 ms — lang=en — 1.0 KB screenshot]",
      "[Maya Thompson is exploring the page...]",
    ]);
  });
});

describe("runReviewLoop validation and retries", () => {
  it("rejects invalid feedback, matches every sibling tool_use with a tool_result, and retries", async () => {
    const { summary: _summary, ...invalidFeedback } = sampleFeedback();
    const validFeedback = sampleFeedback();
    const { conv, session, client, status } = await setupConversation({
      responses: [
        fakeModelResponse([
          feedbackCall("final_bad", invalidFeedback),
          toolUse("sibling_scroll", "scroll", {
            direction: "down",
            label: "must not run",
          }),
        ]),
        fakeModelResponse([feedbackCall("final_good", validFeedback)]),
      ],
    });

    const run = await runReviewLoop(conv);

    assert.deepEqual(run.feedback, validFeedback);
    assert.equal(run.actionsTaken, 0);
    assert.deepEqual(session.scrollCalls, []);
    assert.equal(client.callCount, 2);
    assert.ok(
      status.some(
        (msg) =>
          msg.startsWith(
            "[Maya Thompson submitted invalid feedback — asking them to correct:"
          ) && msg.includes("summary")
      )
    );

    const retryRequest = client.requests[1];
    assert.equal(retryRequest.messages.length, 3);
    const retryResults = toolResultsIn(retryRequest.messages[2]);
    assert.equal(retryResults.length, 2);
    assert.deepEqual(
      retryResults.map((r) => r.toolUseId),
      ["final_bad", "sibling_scroll"]
    );
    for (const result of retryResults) {
      assert.equal(result.isError, true);
    }
    const finalResult = retryResults.find((r) => r.toolUseId === "final_bad")!;
    assert.ok(finalResult.content.includes("Invalid input for submit_feedback:"));
    assert.ok(finalResult.content.includes("summary"));
    assert.ok(
      finalResult.content.includes("Call submit_feedback again with a corrected")
    );
    const siblingResult = retryResults.find(
      (r) => r.toolUseId === "sibling_scroll"
    )!;
    assert.equal(
      siblingResult.content,
      "Not executed because the submit_feedback call in the same turn had invalid input."
    );
  });

  it("fails after exceeding the final-validation retry limit with the issues", async () => {
    const { summary: _summary, ...invalidFeedback } = sampleFeedback();
    const { conv, client } = await setupConversation({
      responses: [
        fakeModelResponse([feedbackCall("bad_1", invalidFeedback)]),
        fakeModelResponse([feedbackCall("bad_2", invalidFeedback)]),
        fakeModelResponse([feedbackCall("bad_3", invalidFeedback)]),
      ],
    });

    await assert.rejects(runReviewLoop(conv), (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(
        err.message,
        /^Model returned invalid feedback after 3 attempts: .*summary/
      );
      return true;
    });
    assert.equal(client.callCount, 3);
  });

  it("errors when the model response has no tool call", async () => {
    const { conv, client } = await setupConversation({
      responses: [
        fakeModelResponse([{ type: "text", text: "I am done." }], {
          stopReason: "end_turn",
        }),
      ],
    });

    await assert.rejects(runReviewLoop(conv), {
      message: "Model did not call a tool. Stop reason: end_turn.",
    });
    assert.equal(client.callCount, 1);
    assert.equal(conv.messages.length, 1);
  });
});

describe("runReviewLoop action and cost limits", () => {
  it("forces the final tool choice once the action cap is reached", async () => {
    const { conv, client } = await setupConversation({
      conversation: { maxActions: 1 },
      responses: [
        fakeModelResponse([
          toolUse("scroll_1", "scroll", {
            direction: "down",
            label: "look",
          }),
        ]),
        fakeModelResponse([feedbackCall("final_1")]),
      ],
    });

    const run = await runReviewLoop(conv);

    assert.equal(run.actionsTaken, 1);
    assert.equal(client.callCount, 2);
    assert.deepEqual(client.requests[0].toolChoice, { type: "any" });
    assert.deepEqual(client.requests[1].toolChoice, {
      type: "tool",
      name: "submit_feedback",
    });
  });

  it("refuses actions beyond the cap with an error tool_result", async () => {
    const { conv, session, client, status } = await setupConversation({
      conversation: { maxActions: 1 },
      responses: [
        fakeModelResponse([
          toolUse("scroll_1", "scroll", {
            direction: "down",
            label: "first",
          }),
        ]),
        fakeModelResponse([
          toolUse("scroll_2", "scroll", {
            direction: "up",
            label: "second",
          }),
        ]),
        fakeModelResponse([feedbackCall("final_1")]),
      ],
    });

    const run = await runReviewLoop(conv);

    assert.equal(run.actionsTaken, 1);
    assert.deepEqual(session.scrollCalls, [
      { direction: "down", amount: "viewport" },
    ]);
    assert.equal(client.callCount, 3);
    const thirdRequest = client.requests[2];
    const results = toolResultsIn(thirdRequest.messages[thirdRequest.messages.length - 1]);
    assert.equal(results.length, 1);
    assert.equal(results[0].toolUseId, "scroll_2");
    assert.equal(results[0].isError, true);
    assert.equal(
      results[0].content,
      "Action limit reached (1). Submit your feedback now via submit_feedback."
    );
    assert.equal(
      status.some((msg) => msg.includes("scrolls up")),
      false
    );
  });

  it("throws with cost and action context when the cost cap is exceeded", async () => {
    const { conv, session } = await setupConversation({
      conversation: { costCapUsd: 0.01 },
      responses: [
        fakeModelResponse(
          [
            toolUse("scroll_1", "scroll", {
              direction: "down",
              label: "look",
            }),
          ],
          { usage: { inputTokens: 100, outputTokens: 10 } }
        ),
        fakeModelResponse([feedbackCall("final_1")], {
          usage: { inputTokens: 10000, outputTokens: 1000 },
        }),
      ],
    });

    await assert.rejects(runReviewLoop(conv), {
      message:
        "Cost cap exceeded: $0.0303 > $0.0100 after 1 action(s) in this feedback turn. Stop early or raise --cost-cap-usd.",
    });
    assert.deepEqual(session.scrollCalls, [
      { direction: "down", amount: "viewport" },
    ]);
    assert.equal(conv.reviewCompleted, false);
  });
});

describe("runReviewLoop action execution", () => {
  it("executes scroll, click, and type and reports success results and statuses", async () => {
    const { conv, session, client, status } = await setupConversation({
      responses: [
        fakeModelResponse([
          toolUse("scroll_1", "scroll", {
            direction: "down",
            amount: "page",
            label: "check footer",
          }),
          toolUse("click_1", "click", { ref: "e1", label: "open menu" }),
          toolUse("type_1", "type", {
            ref: "e2",
            text: "Test value",
            label: "fill name",
          }),
        ]),
        fakeModelResponse([feedbackCall("final_1")]),
      ],
    });

    const run = await runReviewLoop(conv);

    assert.equal(run.actionsTaken, 3);
    assert.deepEqual(session.scrollCalls, [
      { direction: "down", amount: "page" },
    ]);
    assert.deepEqual(session.clickCalls, ["e1"]);
    assert.deepEqual(session.typeCalls, [
      { ref: "e2", text: "Test value" },
    ]);

    const results = toolResultsIn(
      client.requests[1].messages[client.requests[1].messages.length - 1]
    );
    assert.deepEqual(
      results.map((r) => ({ id: r.toolUseId, content: r.content, isError: r.isError })),
      [
        { id: "scroll_1", content: "scrolled", isError: false },
        { id: "click_1", content: "clicked", isError: false },
        { id: "type_1", content: "typed", isError: false },
      ]
    );
    assert.ok(status.includes("[Maya Thompson scrolls down (page) — check footer]"));
    assert.ok(status.includes("[Maya Thompson clicks ref=e1 — open menu]"));
    assert.ok(status.includes("[Maya Thompson types into ref=e2 — fill name]"));
  });

  it("returns error tool_results when browser actions fail", async () => {
    const { conv, client, status } = await setupConversation({
      browser: {
        scrollResult: { ok: false, reason: "scroll failed" },
        clickResult: { ok: false, reason: "click failed" },
        typeResult: { ok: false, reason: "type failed" },
      },
      responses: [
        fakeModelResponse([
          toolUse("scroll_1", "scroll", {
            direction: "down",
            label: "try scroll",
          }),
          toolUse("click_1", "click", { ref: "e1", label: "try click" }),
          toolUse("type_1", "type", {
            ref: "e2",
            text: "x",
            label: "try type",
          }),
        ]),
        fakeModelResponse([feedbackCall("final_1")]),
      ],
    });

    await runReviewLoop(conv);

    const results = toolResultsIn(
      client.requests[1].messages[client.requests[1].messages.length - 1]
    );
    assert.deepEqual(
      results.map((r) => ({ content: r.content, isError: r.isError })),
      [
        { content: "error: scroll failed", isError: true },
        { content: "error: click failed", isError: true },
        { content: "error: type failed", isError: true },
      ]
    );
    assert.ok(status.includes("[Maya Thompson scrolls down (viewport) — try scroll]"));
    assert.ok(status.includes("[Maya Thompson clicks ref=e1 — try click]"));
    assert.ok(status.includes("[Maya Thompson types into ref=e2 — try type]"));
  });

  it("returns an error tool_result for an unknown tool", async () => {
    const { conv, client } = await setupConversation({
      responses: [
        fakeModelResponse([toolUse("unknown_1", "hover", { ref: "e1" })]),
        fakeModelResponse([feedbackCall("final_1")]),
      ],
    });

    const run = await runReviewLoop(conv);

    assert.equal(run.actionsTaken, 1);
    const results = toolResultsIn(
      client.requests[1].messages[client.requests[1].messages.length - 1]
    );
    assert.equal(results[0].toolUseId, "unknown_1");
    assert.equal(results[0].content, "Unknown tool: hover");
    assert.equal(results[0].isError, true);
  });

  it("counts a successful submit click, disables allowSubmit at the limit, and returns guidance", async () => {
    const { conv, session, client, status } = await setupConversation({
      conversation: {
        allowSubmit: true,
        submitData: sampleSubmitData(),
      },
      browser: { clickResult: { ok: true, submitted: true } },
      responses: [
        fakeModelResponse([
          toolUse("click_submit", "click", {
            ref: "e9",
            label: "send petition",
          }),
        ]),
        fakeModelResponse([feedbackCall("final_1")]),
      ],
    });

    assert.equal(session.allowSubmit, true);
    const run = await runReviewLoop(conv);

    assert.equal(run.actionsTaken, 1);
    assert.equal(conv.submitsTaken, 1);
    assert.equal(session.allowSubmit, false);
    assert.ok(
      status.includes(
        "[Maya Thompson SUBMITS the form — send petition (submission 1/1)]"
      )
    );
    assert.equal(
      status.some((msg) => msg.includes("clicks ref=e9")),
      false
    );
    const results = toolResultsIn(
      client.requests[1].messages[client.requests[1].messages.length - 1]
    );
    assert.equal(results[0].toolUseId, "click_submit");
    assert.ok(!results[0].isError);
    assert.ok(results[0].content.startsWith("submitted — the form was sent."));
    assert.ok(results[0].content.includes("Do NOT submit again."));
    assert.ok(
      results[0].content.includes(
        "call submit_feedback (review) or submit_answer (follow-up)"
      )
    );
  });
});

describe("follow-up turns and lifecycle", () => {
  it("builds the first follow-up turn from the initial observation and question", async () => {
    const observation = sampleObservation({
      ariaSnapshot: '- heading "Example Campaign" [ref=e1]',
      screenshotBase64: "aW5pdGlhbA==",
    });
    const { conv, client, status } = await setupConversation({
      observations: [observation],
      responses: [
        fakeModelResponse([answerCall("ans_1", "Yes, headings help.")], {
          usage: { inputTokens: 400, outputTokens: 100 },
        }),
      ],
    });

    const result = await runFollowUpTurn(conv, "Are headings clear?");

    assert.equal(result.answer, "Yes, headings help.");
    assert.equal(result.provider, "anthropic");
    assert.equal(result.model, "claude-sonnet-5-5");
    assert.equal(result.actionsTaken, 0);
    assert.equal(result.inputTokens, 400);
    assert.equal(result.outputTokens, 100);
    approx(result.costUsd, 0.0018);
    assert.equal(result.costCapUsd, 1);
    approx(result.costRemaining, 0.9982);
    assert.ok(status.includes('[Maya Thompson is considering: "Are headings clear?"]'));

    const request = client.requests[0];
    assert.equal(request.messages.length, 1);
    assert.equal(request.messages[0].role, "user");
    const content = request.messages[0].content;
    const intro = content[0];
    assert.equal(intro.type, "text");
    assert.ok(
      intro.type === "text" && intro.text.includes("PHASE: FOLLOW-UP Q&A")
    );
    const image = content[1];
    assert.equal(image.type, "image");
    assert.ok(image.type === "image" && image.data === "aW5pdGlhbA==");
    const tree = content[2];
    assert.ok(
      tree.type === "text" &&
        tree.text.includes('heading "Example Campaign"') &&
        tree.text.includes('User\'s question: "Are headings clear?"')
    );
    const toolNames = request.tools.map((tool) => tool.name);
    assert.ok(toolNames.includes("submit_answer"));
    assert.equal(toolNames.includes("submit_feedback"), false);
  });

  it("closes unanswered final-tool calls with synthetic results and appends a fresh observation", async () => {
    const fresh = sampleObservation({
      url: "https://example.org/updated",
      title: "Updated Title",
      ariaSnapshot: '- heading "Updated" [ref=e1]',
      screenshotBase64: "ZnJlc2g=",
      scrollY: 100,
      documentHeight: 3000,
    });
    const { conv, session, client } = await setupConversation({
      observations: [sampleObservation(), fresh],
      responses: [
        fakeModelResponse([answerCall("ans_1", "First answer")]),
        fakeModelResponse([answerCall("ans_2", "Second answer")]),
      ],
    });

    const first = await runFollowUpTurn(conv, "First?");
    assert.equal(first.answer, "First answer");
    assert.equal(session.observeCalls, 1);

    const second = await runFollowUpTurn(conv, "Second?");
    assert.equal(second.answer, "Second answer");
    assert.equal(session.observeCalls, 2);
    assert.equal(client.callCount, 2);

    const secondRequest = client.requests[1];
    assert.equal(secondRequest.messages.length, 3);
    const userContent = secondRequest.messages[2].content;

    const synthetic = userContent[0];
    assert.equal(synthetic.type, "tool_result");
    assert.ok(
      synthetic.type === "tool_result" &&
        synthetic.toolUseId === "ans_1" &&
        synthetic.content ===
          "Answer received. The user has another follow-up question."
    );
    const text = userContent[1];
    assert.ok(
      text.type === "text" &&
        text.text.includes(
          "New follow-up question from the user. Current page state: scrollY=100/3000"
        )
    );
    const image = userContent[2];
    assert.ok(image.type === "image" && image.data === "ZnJlc2g=");
    const tree = userContent[3];
    assert.ok(
      tree.type === "text" &&
        tree.text.includes('heading "Updated"') &&
        tree.text.includes('User\'s question: "Second?"')
    );
  });

  it("closes an unanswered review feedback call when a follow-up starts", async () => {
    const { conv, client } = await setupConversation({
      observations: [sampleObservation(), sampleObservation({ scrollY: 10 })],
      responses: [
        fakeModelResponse([feedbackCall("fb_1")]),
        fakeModelResponse([answerCall("ans_1", "Follow-up answer")]),
      ],
    });

    await runReviewLoop(conv);
    const result = await runFollowUpTurn(conv, "What would you change?");

    assert.equal(result.answer, "Follow-up answer");
    const followUpMessages = client.requests[1].messages;
    const userContent = followUpMessages[followUpMessages.length - 1].content;
    const synthetic = userContent[0];
    assert.equal(synthetic.type, "tool_result");
    assert.ok(
      synthetic.type === "tool_result" &&
        synthetic.toolUseId === "fb_1" &&
        synthetic.content ===
          "Review feedback received. The user now has a follow-up question."
    );
  });

  it("rejects follow-up turns on a closed conversation and when the cost cap is exhausted", async () => {
    const closed = await setupConversation();
    await closeConversation(closed.conv);
    await assert.rejects(
      runFollowUpTurn(closed.conv, "Question?"),
      { message: "Conversation is closed." }
    );
    assert.equal(closed.client.callCount, 0);

    const exhausted = await setupConversation();
    exhausted.conv.costTracker.add(1_000_000, 0);
    assert.equal(exhausted.conv.costTracker.remaining(), 0);
    await assert.rejects(
      runFollowUpTurn(exhausted.conv, "Question?"),
      {
        message: "Cost cap already exhausted ($2.0000 of $1.0000).",
      }
    );
    assert.equal(exhausted.client.callCount, 0);
  });

  it("rejects a second review loop and closes conversations idempotently", async () => {
    const { conv, session, client } = await setupConversation({
      responses: [fakeModelResponse([feedbackCall("fb_1")])],
    });

    await runReviewLoop(conv);
    await assert.rejects(runReviewLoop(conv), {
      message: "Review has already been completed for this conversation.",
    });
    assert.equal(client.callCount, 1);

    assert.equal(conv.closed, false);
    await closeConversation(conv);
    await closeConversation(conv);
    assert.equal(conv.closed, true);
    assert.equal(session.closeCalls, 1);
  });
});
