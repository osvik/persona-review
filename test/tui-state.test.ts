import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_COST_CAP_USD,
  DEFAULT_MAX_ACTIONS,
  DEFAULT_MAX_OUTPUT_TOKENS,
  DEFAULT_PROVIDER,
  type PersonaConversation,
  type ReviewRun,
} from "../src/agent.js";
import { DEFAULT_PERSONA_ID } from "../src/persona.js";
import {
  initialState,
  reducer,
  type ApiKeyState,
  type ChatTurn,
  type State,
} from "../src/tui/state.js";
import {
  sampleFeedback,
  samplePersona,
  sampleSubmitData,
} from "./helpers/index.js";

const personas = [samplePersona()];
const apiKey: ApiKeyState = {
  ready: true,
  envVar: "ANTHROPIC_API_KEY",
  source: "environment",
  filePath: "test-keys.yaml",
};

function baseState(): State {
  return initialState({}, personas, apiKey);
}

function sampleReview(): ReviewRun {
  return {
    feedback: sampleFeedback(),
    provider: "openai",
    model: "gpt-6.2-sol",
    actionsTaken: 4,
    inputTokens: 100,
    outputTokens: 50,
    costUsd: 0.01,
    costCapUsd: 1,
  };
}

function sampleChatTurn(): ChatTurn {
  return {
    q: "Question?",
    a: "Answer.",
    costUsd: 0.02,
    costRemaining: 0.98,
    actionsTaken: 1,
    inputTokens: 50,
    outputTokens: 20,
  };
}

describe("initialState", () => {
  it("uses software defaults when no user defaults are provided", () => {
    assert.deepEqual(baseState(), {
      screen: "form",
      url: "",
      personaId: DEFAULT_PERSONA_ID,
      device: undefined,
      provider: DEFAULT_PROVIDER,
      model: undefined,
      maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
      maxActions: DEFAULT_MAX_ACTIONS,
      costCapUsd: DEFAULT_COST_CAP_USD,
      fullPage: false,
      allowSubmit: false,
      allowDownloads: false,
      allowCrossPageNavigation: false,
      submitDataPath: undefined,
      submitData: null,
      inspectingPersonaId: null,
      personas,
      conv: null,
      statusLog: [],
      review: null,
      chat: [],
      apiKey,
      error: null,
      busy: false,
    });
  });

  it("initializes persona, device, provider, model, toggles, and limits from user defaults", () => {
    const state = initialState(
      {
        personaId: "custom-persona",
        device: "mobile",
        provider: "openai",
        model: "gpt-6.3-astra",
        maxOutputTokens: 2048,
        maxActions: 7,
        costCapUsd: 2.5,
        fullPage: true,
        allowSubmit: true,
        allowDownloads: true,
        allowCrossPageNavigation: true,
        submitDataPath: "custom.yaml",
      },
      personas,
      apiKey
    );

    assert.equal(state.screen, "form");
    assert.equal(state.personaId, "custom-persona");
    assert.equal(state.device, "mobile");
    assert.equal(state.provider, "openai");
    assert.equal(state.model, "gpt-6.3-astra");
    assert.equal(state.maxOutputTokens, 2048);
    assert.equal(state.maxActions, 7);
    assert.equal(state.costCapUsd, 2.5);
    assert.equal(state.fullPage, true);
    assert.equal(state.allowSubmit, true);
    assert.equal(state.allowDownloads, true);
    assert.equal(state.allowCrossPageNavigation, true);
    assert.equal(state.submitDataPath, "custom.yaml");
    assert.equal(state.submitData, null);
    assert.equal(state.error, null);
    assert.equal(state.busy, false);
  });
});

describe("reducer transitions", () => {
  it("handles navigation, URL, persona, device, provider, model, and API key updates", () => {
    const state = { ...baseState(), error: "previous error" };

    const withUrl = reducer(state, {
      type: "SET_URL",
      url: "https://example.org/",
    });
    assert.equal(withUrl.url, "https://example.org/");
    assert.notEqual(withUrl, state);
    assert.equal(state.url, "");

    const navigated = reducer(state, { type: "NAVIGATE", screen: "settings" });
    assert.equal(navigated.screen, "settings");
    assert.equal(navigated.error, null);
    assert.equal(state.screen, "form");
    assert.equal(state.error, "previous error");

    const withPersona = reducer(state, {
      type: "SET_PERSONA_ID",
      personaId: "alpha",
    });
    assert.equal(withPersona.personaId, "alpha");

    const mobile = reducer(state, { type: "SET_DEVICE", device: "mobile" });
    assert.equal(mobile.device, "mobile");
    assert.equal(
      reducer(mobile, { type: "SET_DEVICE", device: undefined }).device,
      undefined
    );

    const updatedKey: ApiKeyState = {
      ...apiKey,
      ready: false,
      source: "missing",
    };
    assert.equal(
      reducer(state, { type: "SET_API_KEY", apiKey: updatedKey }).apiKey,
      updatedKey
    );

    const switchedProvider = reducer(
      { ...state, provider: "anthropic", model: "claude-sonnet-5" },
      { type: "SET_PROVIDER", provider: "openai" }
    );
    assert.equal(switchedProvider.provider, "openai");
    assert.equal(switchedProvider.model, undefined);

    const updatedModel = reducer(state, {
      type: "SET_MODEL",
      model: "gpt-6.3-astra",
    });
    assert.equal(updatedModel.model, "gpt-6.3-astra");
    assert.equal(state.model, undefined);

    const inspecting = reducer(state, {
      type: "OPEN_PERSONA_INSPECTOR",
      personaId: "alpha",
    });
    assert.equal(inspecting.inspectingPersonaId, "alpha");
    assert.equal(inspecting.screen, "personaInspector");
    assert.equal(inspecting.error, null);
  });

  it("clears parsed submit data when allowSubmit is switched off", () => {
    const submitData = sampleSubmitData();
    const enabled = reducer(baseState(), { type: "TOGGLE_ALLOW_SUBMIT" });
    assert.equal(enabled.allowSubmit, true);
    assert.equal(enabled.submitData, null);

    const withData = reducer(
      { ...enabled, submitData },
      { type: "SET_SUBMIT_DATA_PATH", path: "custom.yaml" }
    );
    assert.equal(withData.submitData, submitData);
    assert.equal(withData.submitDataPath, "custom.yaml");

    const withSetData = reducer(withData, {
      type: "SET_SUBMIT_DATA",
      data: submitData,
    });
    assert.equal(withSetData.submitData, submitData);

    const disabled = reducer(withSetData, { type: "TOGGLE_ALLOW_SUBMIT" });
    assert.equal(disabled.allowSubmit, false);
    assert.equal(disabled.submitData, null);
    assert.equal(withSetData.submitData, submitData);

    const reenabled = reducer(
      { ...withSetData, allowSubmit: false },
      { type: "TOGGLE_ALLOW_SUBMIT" }
    );
    assert.equal(reenabled.allowSubmit, true);
    assert.equal(reenabled.submitData, submitData);
  });

  it("handles other toggles and numeric setters", () => {
    const base = baseState();

    const fullPage = reducer(base, { type: "TOGGLE_FULL_PAGE" });
    assert.equal(fullPage.fullPage, true);
    assert.equal(base.fullPage, false);
    assert.equal(
      reducer(fullPage, { type: "TOGGLE_FULL_PAGE" }).fullPage,
      false
    );

    assert.equal(
      reducer(base, { type: "TOGGLE_ALLOW_DOWNLOADS" }).allowDownloads,
      true
    );
    assert.equal(
      reducer(base, { type: "TOGGLE_ALLOW_CROSS_PAGE_NAVIGATION" })
        .allowCrossPageNavigation,
      true
    );

    assert.equal(
      reducer(base, { type: "SET_COST_CAP", value: 3.5 }).costCapUsd,
      3.5
    );
    assert.equal(
      reducer(base, { type: "SET_MAX_ACTIONS", value: 20 }).maxActions,
      20
    );
    assert.equal(
      reducer(base, { type: "SET_MAX_TOKENS", value: 8192 }).maxOutputTokens,
      8192
    );

    const withPath = reducer(base, {
      type: "SET_SUBMIT_DATA_PATH",
      path: "foo.yaml",
    });
    assert.equal(withPath.submitDataPath, "foo.yaml");
    assert.equal(
      reducer(withPath, { type: "SET_SUBMIT_DATA_PATH", path: undefined })
        .submitDataPath,
      undefined
    );
  });

  it("handles conversation, review, chat, busy, error, and reset actions", () => {
    const conv = {
      url: "https://example.org/",
    } as unknown as PersonaConversation;

    const convReady = reducer(baseState(), { type: "CONV_READY", conv });
    assert.equal(convReady.conv, conv);

    const review = sampleReview();
    const done = reducer(
      { ...baseState(), busy: true },
      { type: "REVIEW_DONE", review }
    );
    assert.equal(done.review, review);
    assert.equal(done.busy, false);

    const turn = sampleChatTurn();
    const appended = reducer(
      { ...baseState(), busy: true, chat: [] },
      { type: "REPL_APPEND", turn }
    );
    assert.deepEqual(appended.chat, [turn]);
    assert.equal(appended.busy, false);

    const busy = reducer(baseState(), { type: "BUSY", busy: true });
    assert.equal(busy.busy, true);

    const failed = reducer(
      { ...busy, error: null },
      { type: "ERROR", error: "something failed" }
    );
    assert.equal(failed.error, "something failed");
    assert.equal(failed.busy, false);

    const cleared = reducer(failed, { type: "ERROR", error: null });
    assert.equal(cleared.error, null);

    const reset = reducer(
      {
        ...baseState(),
        conv,
        statusLog: ["one", "two"],
        review,
        chat: [turn],
        busy: true,
        error: "boom",
        url: "https://kept.example/",
        maxActions: 15,
      },
      { type: "RESET_RUN" }
    );
    assert.equal(reset.conv, null);
    assert.deepEqual(reset.statusLog, []);
    assert.equal(reset.review, null);
    assert.deepEqual(reset.chat, []);
    assert.equal(reset.busy, false);
    assert.equal(reset.error, null);
    assert.equal(reset.url, "https://kept.example/");
    assert.equal(reset.maxActions, 15);
  });

  it("caps the status log at 200 entries and does not mutate the source state", () => {
    const base = baseState();
    let state = base;
    for (let i = 0; i < 205; i++) {
      state = reducer(state, { type: "STATUS", msg: `msg-${i}` });
    }

    assert.equal(state.statusLog.length, 200);
    assert.equal(state.statusLog[0], "msg-5");
    assert.equal(state.statusLog[199], "msg-204");
    assert.deepEqual(base.statusLog, []);

    const previous = { ...base, statusLog: ["existing"], chat: [] };
    const withStatus = reducer(previous, { type: "STATUS", msg: "next" });
    assert.notEqual(withStatus.statusLog, previous.statusLog);
    assert.deepEqual(previous.statusLog, ["existing"]);
    assert.deepEqual(withStatus.statusLog, ["existing", "next"]);

    const withChat = reducer(previous, {
      type: "REPL_APPEND",
      turn: sampleChatTurn(),
    });
    assert.notEqual(withChat.chat, previous.chat);
    assert.deepEqual(previous.chat, []);
    assert.equal(withChat.chat.length, 1);
  });
});
