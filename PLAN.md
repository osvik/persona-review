# Automated test improvement plan

## Baseline

- Test runner: Node's built-in test runner via `tsx` (`npm test`, `test:watch`, `test:coverage`).
- Existing tests: `test/validate.test.ts` — 2 suites, 6 passing tests, covering only `src/tui/validate.ts`.
- Type checking: `npm run typecheck` covers both `tsconfig.json` and `tsconfig.test.json`.
- No CI configuration and no browser, server, CLI, agent-loop, or LLM adapter tests.
- Goal: a fast, deterministic default suite that needs no API keys, no Chromium, no network, and never modifies `~/.persona-review`.

## Progress

- [x] 1. Establish test foundations — completed 2026-12-18. Added `test/helpers/` (temp workspace, env isolation, fixtures, fake `ModelClient`, fake browser session) and reserved `npm run test:browser` for `test/integration/**/*.test.ts`; `typecheck`, `test`, and `build` pass.
- [x] 2. Cover pure modules with unit tests — completed 2026-12-18. Added tests for cost, submit data, personas, defaults, API keys, review schemas/prompt, TUI state reducer, agent helpers, and Playwright env helpers; existing validation tests kept unchanged; `typecheck` and `test` (83 passing) pass.
- [x] 3. Refactor for testability and test high-risk flows — completed 2026-12-18. Extracted pure CLI modules (`src/cli-args.ts`, `src/cli-format.ts`, `src/numeric.ts`) and added isolated-HOME CLI subprocess smoke tests; added `BrowserSessionLike`/`OpenableBrowserSessionLike` plus session/client injection to `openConversation` and scripted agent-loop tests; split `src/server.ts` into `createApp()` + entrypoint with ephemeral-port route tests; added fetch/SDK injection seams and mapping/parsing tests for Anthropic, OpenAI, and Google adapters. `npm test` passes 175 offline tests; `npm run typecheck` passes.
- [x] 4. Add browser safety integration tests — completed 2026-12-18. Added local `node:http` fixture server and Playwright suite under `test/integration/` covering observation/device profiles, typing/scrolling/clicking, opt-in submission, and cross-page navigation blocking/enabling; added configurable `settleDelayMs` option (default preserved); suite skips with a clear message when Chromium is absent. `npm run test:browser` passes 12 tests with Chromium installed.
- [x] 5. Add CI, coverage, and documentation — completed 2026-12-18. Added Codeberg Forgejo Actions workflow `.forgejo/workflows/ci.yml` (Node 22 + current LTS: `npm ci`, typecheck, test, build); documented test commands, conventions, and CI/Chromium requirements in README; recorded coverage baseline and resolved open decisions. Also added `scripts/run-tests.mjs` so the default suite runs only top-level `test/*.test.ts` on Node 22+ (no glob dependency, browser tests stay out of `npm test`).

> Continuation notes for the next session are at the end of this file under "Session handoff".

---

## 1. Establish test foundations (completed)

### 1.1 Adopt test conventions

#### 1.1.1 Keep `npm test` fast and offline
- Default suite must not launch Chromium, call LLM APIs, fetch external pages, or read real API keys.
- Keep browser-dependent tests in a separate script and directory.

#### 1.1.2 Isolate filesystem and environment state
- Use temporary directories for every file operation.
- Save and restore any modified environment variables with `t.after()` or equivalent cleanup.
- Never write to the user's real `~/.persona-review` directory or keys/defaults files.

#### 1.1.3 Test behavior rather than implementation details
- Prefer public functions and observable outcomes.
- Avoid large prompt/text snapshots; assert the meaningful policy phrases and structural properties instead.
- Do not lock in accidental behavior: resolve suspected bugs intentionally before writing characterization tests.

### 1.2 Add shared test helpers under `test/helpers/`

#### 1.2.1 Temporary workspace helper
- Create temp directories/files with `mkdtemp`, expose a cleanup helper, and support nested paths needed by defaults/keys/submit-data tests.

#### 1.2.2 Environment isolation helper
- Provide helpers to set, unset, and restore environment variables reliably, including on test failure.

#### 1.2.3 Fixture builders
- Add reusable sample persona, feedback, submit-data, and page-observation fixtures.

#### 1.2.4 Fake `ModelClient`
- Create a scripted fake implementing `ModelClient` that returns queued responses or throws errors, and records requests/messages for assertions.

#### 1.2.5 Fake browser session
- Create a lightweight fake exposing `observe`, `scroll`, `click`, `type`, `close`, and mutable `allowSubmit`, matching the minimal interface needed by the agent loop.

### 1.3 Confirm test layout and scripts

#### 1.3.1 Keep existing scripts working
- Preserve `npm test`, `npm run test:watch`, `npm run test:coverage`, and `npm run typecheck` behavior.

#### 1.3.2 Ensure helpers are not executed as tests
- Keep helpers under `test/helpers/` without `.test.ts` suffix so the `test/**/*.test.ts` glob ignores them.

#### 1.3.3 Keep test type checking intact
- Verify `tsconfig.test.json` continues to include all tests and helpers without errors.

#### 1.3.4 Plan the browser test script for Phase 3
- Reserve `npm run test:browser` for `test/integration/**/*.test.ts`, separate from the default unit suite.

---

## 2. Cover pure modules with unit tests (completed)

### 2.1 Cost and pricing (`test/cost.test.ts`)

#### 2.1.1 Pricing and model listing
- Test `pricingFor` returns entries and throws a helpful error for unknown models.
- Test `availableModelsFor` filters by provider and sorts results.
- Verify each provider's default model exists in `PRICING`.

#### 2.1.2 Cost calculation
- Test input/output/cache-read/cache-write rates.
- Test long-context threshold boundary behavior at, below, and above the threshold.
- Test unknown-model failure propagation.

#### 2.1.3 `CostTracker`
- Test accumulation across multiple `add()` calls.
- Test `remaining()` clamps at zero.
- Test `exceeded()` is strict (`spent > cap`, not `>=`).
- Test `formatUsd` output.

### 2.2 Submit data (`test/submit-data.test.ts`)

#### 2.2.1 Loading and schema validation
- Test `.yaml`/`.yml` extension acceptance and rejection for other extensions.
- Test empty file falls back to schema defaults.
- Test bundled `submit-data.yaml` loads successfully.
- Test custom passthrough fields are retained.

#### 2.2.2 Identity resolution and description
- Test `resolveIdentity` first-name fallback, explicit overrides, trimming, and default last name/email.
- Test `describeSubmitData` formatting for identity, address, payment, donation, and custom fields.
- Test null/empty fields are omitted and extra fields are surfaced with their YAML keys.

### 2.3 Personas (`test/persona.test.ts`)

#### 2.3.1 Built-in persona dataset
- Validate every bundled persona against `PersonaSchema`.
- Assert ids are unique and `DEFAULT_PERSONA_ID` exists.

#### 2.3.2 Directory loading and precedence
- Test loading `.yaml` and `.yml` files from temp directories.
- Test missing directories are ignored.
- Test malformed YAML/schema failures surface clear errors.
- Test custom persona overrides built-in persona with the same id.
- Test `listPersonas` sorting and `loadPersonaById` success/error messages.

#### 2.3.3 Source lookup
- Test `findPersonaSource` returns raw source, respects override precedence, and returns `null` for unknown ids.
- Test malformed candidate files are skipped as intended.

### 2.4 User defaults (`test/defaults.test.ts`)

#### 2.4.1 Loading defaults
- Test empty/null YAML returns `{}`.
- Test all documented aliases (`snake_case`, `kebab-case`, `camelCase`) map to internal fields.
- Test unknown keys, non-object roots, and invalid value types produce clear errors.
- Test `submit_data` path extension validation.

#### 2.4.2 Writing defaults
- Test `writeUserDefaults` writes canonical `snake_case` keys.
- Test `undefined` values are skipped.
- Test write/read round-trip.
- Test `ensureUserDefaultsFile` creates a file in a temp location.

### 2.5 API keys (`test/keys.test.ts`)

#### 2.5.1 Key lookup
- Test environment variable takes precedence over the keys file.
- Test whitespace trimming and empty values treated as missing.
- Test keys-file fallback and creation of a missing file.
- Test missing key reports `source: "missing"`.
- Test `getRequiredApiKey` returns a value or throws a helpful error.

#### 2.5.2 Key file writing and safety
- Test `writeApiKey` preserves other keys.
- Test empty/whitespace value removes an entry.
- Test malformed root values and non-string entries throw.
- Test file mode `0600` on POSIX platforms (skip permission assertion on Windows).

### 2.6 Review schemas and system prompt (`test/review.test.ts`)

#### 2.6.1 Zod schemas
- Test valid and invalid `FeedbackSchema` payloads, including severity enum and nullable `abandoned_at`.
- Test `FollowUpAnswerSchema` validation.

#### 2.6.2 Tool schema alignment
- Assert required tool-schema fields match required keys in the corresponding Zod schemas.
- Assert constants such as tool names remain consistent.

#### 2.6.3 System prompt policy variants
- Test defaults omit submission/navigation permission language.
- Test `allowSubmit` enables submission policy text and constraints.
- Test `allowCrossPageNavigation` switches navigation policy text and constraints.
- Test combined options and persona identifiers appear in the prompt.

### 2.7 TUI state reducer (`test/tui-state.test.ts`)

#### 2.7.1 Initial state
- Test defaults from software and user defaults.
- Test provider/model/toggle/limit initialization.

#### 2.7.2 Reducer transitions
- Test navigation, URL/persona/device, provider switch resets model, model update.
- Test `allowSubmit` toggle clears parsed submit data when switched off.
- Test other toggles, numeric setters, inspector open, conversation/review/chat actions.
- Test `STATUS` caps the log at 200 entries.
- Test `ERROR` clears `busy`; `RESET_RUN` clears run state.
- Assert state immutability where relevant.

### 2.8 Agent pure helpers (`test/agent-helpers.test.ts`)

#### 2.8.1 Configuration helpers
- Test `resolveDevice` for mobile, desktop, and `either` personas with and without overrides.
- Test `defaultModelForProvider` for all providers.
- Test `PROVIDER_ENV_VARS` mappings.

#### 2.8.2 Pre-browser validation
- Test `openConversation` rejects `allowSubmit: true` without `submitData` before constructing/launching a browser session.

### 2.9 Playwright environment helpers (`test/playwright-env.test.ts`)

#### 2.9.1 Cloud Shell detection
- Test `isGoogleCloudShell` with `CLOUD_SHELL` and `DEVSHELL_PROJECT_ID`.
- Test helper cleanup restores environment.

#### 2.9.2 Browser path configuration
- Test `cloudShellPersistentBrowserPath` uses the home cache path.
- Test `configurePlaywrightEnvironment` sets the managed path only when applicable and when no explicit path exists.

### 2.10 Existing validation tests (`test/validate.test.ts`)

#### 2.10.1 Keep current coverage
- Retain existing positive/negative/message tests for `parsePositiveInteger` and `parsePositiveNumber`.

#### 2.10.2 Add only decided edge cases
- Clarify intended handling of inputs such as `+5`, scientific notation, and hex before adding tests; avoid accidental acceptance/rejection assumptions.

---

## 3. Refactor for testability and test high-risk flows (completed)

### 3.1 CLI argument handling and formatting

#### 3.1.1 Extract pure CLI helpers
- Move argument parsing, resolution, validation, and output formatting into exported pure functions/module(s).
- Replace direct `process.exit()` calls inside parsers with typed errors or result objects; let `main()` print and exit.

#### 3.1.2 Unit-test argument parsing
- Test all flag aliases, boolean flags and `--no-*` negations, missing values, invalid numeric/provider/device values, unknown flags, duplicate positional URLs, and `--submit-data` extension validation.

#### 3.1.3 Unit-test option resolution and conflicts
- Test precedence: software defaults < user defaults < CLI overrides.
- Test `--json` conflicts with `--repl`, `--repl-only`, `--ui`, and `--web`.

#### 3.1.4 Test output helpers
- Test prose rendering with populated, optional, and empty feedback sections.
- Test default-source/status formatting helpers where practical.

#### 3.1.5 Add CLI subprocess smoke tests
- Run built CLI with isolated `HOME` and environment.
- Test `--help`, `--version`, `--list-personas`, `--status`, missing URL, and missing API key paths.
- Ensure tests do not require network, Chromium, or real user config.

### 3.2 Agent orchestration loop

#### 3.2.1 Introduce minimal browser interface
- Define a `BrowserSessionLike` interface for methods used by agent loops (`observe`, `scroll`, `click`, `type`, `close`, mutable `allowSubmit`).
- Update `PersonaConversation` typing so fakes can be supplied without casting through concrete Playwright types.
- Add optional dependency injection where needed for `openConversation`/model client creation without changing defaults.

#### 3.2.2 Test review loop success paths
- Scripted model calls actions then valid `submit_feedback`; assert returned feedback, action count, token/cost totals, and messages.
- Test direct final feedback with zero actions.
- Test status callback messages and tool results.

#### 3.2.3 Test review loop validation and retries
- Test invalid final feedback is rejected and retried.
- Test every tool_use receives a matching tool_result, including sibling calls.
- Test failure after exceeding the retry limit includes validation issues.
- Test missing tool call produces an error.

#### 3.2.4 Test action and cost limits
- Test action cap forces final tool choice.
- Test actions beyond cap are refused with an error tool result.
- Test cost cap exceeded throws with cost/action context.

#### 3.2.5 Test action execution
- Test scroll, click, type success/failure tool results and status callbacks.
- Test unknown tool result.
- Test successful form-submit click increments `submitsTaken`, disables `allowSubmit` at the submit limit, and returns the expected submission guidance.

#### 3.2.6 Test follow-up turns and lifecycle
- Test first follow-up turn on an empty conversation includes initial observation/question.
- Test subsequent follow-up turns close unanswered final-tool calls with synthetic results, append a fresh observation, and add the question.
- Test closed conversation and exhausted cost cap rejections.
- Test result fields (`answer`, tokens, cost, remaining).
- Test `runReviewLoop` guard when review already completed.
- Test `closeConversation` is idempotent and closes the session once.

### 3.3 Web server routes

#### 3.3.1 Split app creation from listening
- Refactor `src/server.ts` into an exported `createApp(dependencies)` factory and a small entrypoint that only starts listening when run as the server entry.
- Allow injecting persona/agent/API-key lookup dependencies and session storage for tests.

#### 3.3.2 Test config and persona routes
- Test `GET /api/config` provider readiness, env var names, default models, and model lists.
- Test `GET /api/personas` success and error (500) responses.

#### 3.3.3 Test review lifecycle routes
- Test `POST /api/review/start`: missing URL, missing API key, unknown persona, invalid provider behavior, successful background start, and background failure handling.
- Test `GET /api/review/status/:id`: 404, running/completed/failed fields, and cost tracker payload.
- Test `POST /api/review/chat/:id`: 404, no conversation, missing message, background success/failure behavior.
- Test `POST /api/review/close/:id`: closes conversation, removes session, and returns 404 for unknown ids.

#### 3.3.4 Use real HTTP requests against an ephemeral port
- Start the app on port `0` and exercise routes with `fetch`; no new HTTP test dependency required.
- Use fake agent functions and temp config paths only.

### 3.4 LLM provider adapters

#### 3.4.1 Injection seams
- Allow OpenAI and Gemini clients to accept an injectable `fetch` implementation defaulting to global `fetch`.
- Allow Anthropic client to accept an injectable SDK client/transport defaulting to the real SDK client.

#### 3.4.2 Request mapping tests
- Test system prompt, messages, text/image blocks, tool definitions, and tool-choice mapping for each provider.
- Test Anthropic cache-control breakpoints and tool-choice fallback policy.
- Test OpenAI input conversion and provider-item round-tripping.
- Test Gemini schema conversion (including nullable type arrays), model path prefixing, and function-call/function-response grouping.

#### 3.4.3 Response parsing tests
- Test text blocks, tool-use blocks, provider items, stop reason, and usage tokens (including cache/reasoning token fields).
- Test malformed/missing JSON and missing optional fields fall back safely.
- Test HTTP error formatting includes status and provider message.
- Test constructor rejection for missing or blank API keys.

---

## 4. Add browser safety integration tests (completed)

### 4.1 Create offline fixtures

#### 4.1.1 Local fixture server
- Add a lightweight `node:http` server serving controlled HTML pages for form, navigation, console-error, failed-request, and scrolling scenarios.

#### 4.1.2 Separate integration script
- Add `test:browser` script targeting `test/integration/**/*.test.ts`.
- Make tests skip with a clear message if Chromium is unavailable; keep default `npm test` browser-free.

### 4.2 Test observation and device behavior

#### 4.2.1 Open and observe
- Test URL, title, `htmlLang`, ARIA snapshot, JPEG screenshot metadata/base64, scroll metrics, console errors, and failed requests.

#### 4.2.2 Device profiles
- Test viewport, user agent, mobile flag, touch support, and scale factor for mobile/desktop profiles.

### 4.3 Test page actions

#### 4.3.1 Typing and scrolling
- Test `type` fills fields and returns errors for invalid refs.
- Test all scroll directions and amounts, including top/bottom.

#### 4.3.2 Clicking controls
- Test clicking a normal control works.
- Test clicking a form submit button is refused when submission is disabled.
- Test plain `<button>` defaulting to submit type outside a form remains clickable (cookie banner/modal regression).

### 4.4 Test opt-in submission

#### 4.4.1 Submission enabled
- Test `allowSubmit: true` lets a form submit, reports `submitted: true`, and allows observing the result page.

#### 4.4.2 Cross-page navigation allowance during submit
- Test submit navigation succeeds even when cross-page navigation is disabled.
- Verify post-submit state is observable.

### 4.5 Test cross-page navigation controls

#### 4.5.1 Default blocking
- Test different paths, hosts, queries, and `target="_blank"` are refused with the expected explanation and do not navigate.
- Test same-page anchors and `javascript:` links remain allowed.

#### 4.5.2 Enabled navigation
- Test `allowCrossPageNavigation: true` allows following a link to another local fixture page.

### 4.6 Optional deterministic delay seam

#### 4.6.1 Configurable settle delay
- Make post-load settle delay configurable via session options with current default behavior preserved.
- Use a minimal delay in integration tests to keep runtime reasonable.

---

## 5. Add CI, coverage, and documentation (completed)

### 5.1 CI workflow

#### 5.1.1 Choose CI host
- Add workflow for the primary repository host (Codeberg/Forgejo or GitHub Actions, based on where CI should run).

#### 5.1.2 Core job
- Run `npm ci`, `npm run typecheck`, `npm test`, and `npm run build` on Node 22 and current LTS.

#### 5.1.3 Optional browser job
- Add a separate job for browser integration tests only if Chromium installation is reliable in CI; otherwise document local/nightly execution.

### 5.2 Coverage baseline

#### 5.2.1 Record initial coverage
- Run `npm run test:coverage` after each phase and record baseline.
- Track coverage of critical modules rather than introducing an arbitrary global 100% gate.

#### 5.2.2 Add focused thresholds
- If thresholds are added later, set them per critical area after reviewing real coverage rather than failing early builds.

#### 5.2.3 Recorded baseline (2026-12-18, default offline suite)
- All files: 89.32% lines / 92.74% branches / 81.56% functions.
- Pure/refactored modules: `cli-args.ts`, `cli-format.ts`, `cost.ts`, `defaults.ts`, `keys.ts`, `review.ts`, `numeric.ts`, `tui/state.ts`, `tui/validate.ts`, `playwright-env.ts` at 100% lines; `agent.ts` 97.67%; `server.ts` 95.53%; `llm/anthropic.ts` 98.10%; `llm/google.ts` and `llm/openai.ts` 100%.
- `cli.ts` 49.76% lines (process dispatch/install/repl remains only partly exercised by subprocess smoke tests, which are not instrumented by the in-process coverage runner) and `browser.ts` 55.45% lines (covered separately by `npm run test:browser`, not included in default coverage). No global threshold was added.

### 5.3 Documentation

#### 5.3.1 Update README development section
- Document `npm test`, `npm run test:watch`, `npm run test:coverage`, `npm run test:browser`, and test conventions (temp dirs, env isolation, no real keys/browser in unit tests).

#### 5.3.2 Document CI/optional requirements
- Note Node version matrix and Chromium requirement for browser tests.

---

## 6. Execution order and completion criteria

### 6.1 Recommended order

#### 6.1.1 Phase 1: foundations and pure tests
- Complete sections 1 and 2 first; fastest and lowest risk.

#### 6.1.2 Phase 2: refactors and orchestration tests
- Complete section 3: CLI, agent loop, server, LLM adapters.

#### 6.1.3 Phase 3: browser safety tests
- Complete section 4.

#### 6.1.4 Phase 4: CI, coverage, docs
- Complete section 5.

### 6.2 Definition of done

#### 6.2.1 Default suite properties
- `npm test` is deterministic, offline, needs no API keys or Chromium, and does not touch real user config.

#### 6.2.2 Safety invariants covered
- Cost cap, action cap, one-submit limit, submission blocking, cross-page blocking, API-key handling, and defaults precedence each have tests that fail if enforcement is removed.

#### 6.2.3 Automation
- Typecheck, tests, and build run in CI on supported Node versions.

#### 6.2.4 Documentation
- Test commands and conventions are documented and discoverable.

### 6.3 Decisions to confirm before locking tests

#### 6.3.1 Server chat failure status
- **Decided 2026-12-18:** a failed chat turn now sets `session.status = "failed"` and records `session.error`, matching the web UI's `"failed"` branch. A retry sets `"running"` again and clears `error` on success. Covered in `test/server.test.ts`.

#### 6.3.2 Anthropic forced tool choice policy
- **Decided 2026-12-18:** forced tool choice is an allowlist of models known to support it (renamed `SUPPORTS_FORCED_TOOL_CHOICE_MODELS` with clarified comments); newer or unknown models fall back to `{ type: "auto" }`. Locked in `test/llm-anthropic.test.ts` (including `claude-sonnet-5-5`, `claude-opus-5-5`, `claude-future-9`, `claude-sonnet-5`, and `claude-haiku-4-5`).

#### 6.3.3 Numeric input edge cases
- **Decided 2026-12-18:** CLI and TUI validators accept plain decimal notation only (trimmed); leading `+`, scientific notation, hex strings, `Infinity`, and `NaN` are rejected. Shared strict parser lives in `src/numeric.ts`; edge-case tests added to `test/validate.test.ts` and `test/cli-args.test.ts`.

---

## Session handoff (2026-12-18, final)

### Current state
- All phases (1–5) are complete. No commits were made; leave git history/commits to the user. Git changes include new source modules (`src/cli-args.ts`, `src/cli-format.ts`, `src/numeric.ts`), updates to `src/cli.ts`, `src/agent.ts`, `src/browser.ts`, `src/server.ts`, `src/llm/*.ts`, and `src/tui/validate.ts`, new tests under `test/` and `test/integration/`, new helpers under `test/helpers/`, script updates in `package.json`, `.forgejo/workflows/ci.yml`, plus `README.md` and `PLAN.md`.
- Verified commands:
  - `npm run typecheck` passes.
  - `npm test` passes 175/175 in ~2–4s, offline and browser-free.
  - `npm run test:coverage` passes; baseline is recorded in section 5.2.3.
  - `npm run test:browser` passes 12/12 (~20s) with Chromium installed; it skips with a clear message when Chromium is missing.
  - `npm run build` passes.
- **Important script fix:** test scripts now use `scripts/run-tests.mjs`, which collects top-level `test/*.test.ts` for `test`/`test:watch`/`test:coverage` and recursively collects `test/integration/**/*.test.ts` for `test:browser`. The previous `test/**/*.test.ts` glob also matched `test/integration/browser.test.ts` because `**` can match zero directories, pulling browser tests into the default suite; the JavaScript launcher also avoids relying on Node 21+ glob support in Node 22 CI or on shell globbing on Windows.

### What changed / key seams for future work
- **CLI:** pure parsing/resolution/conflict checks and `CliError` live in `src/cli-args.ts`; pure formatting lives in `src/cli-format.ts`; strict decimal parsing shared with the TUI lives in `src/numeric.ts`. `src/cli.ts` handles I/O/process orchestration. Subprocess smoke tests spawn `node --import tsx src/cli.ts` with an isolated temp `HOME` and provider keys unset (source entrypoint, so no prior build is required).
- **Agent:** `BrowserSessionLike` and `OpenableBrowserSessionLike` are exported from `src/browser.ts`; `OpenConversationOptions` accepts injected `session` and `client`; `PersonaConversation.session` is `BrowserSessionLike`. Tests use `FakeBrowserSession` (now implements `open`) and `FakeModelClient`.
- **Server:** `createApp(deps)` is exported with injectable persona/agent/API-key/submit-data/session/logging dependencies and only listens when run as the server entrypoint. Invalid providers return an explicit 400 message. Failed chat turns now set `status: "failed"` and `error` (retry resets to running and clears the error).
- **LLM adapters:** OpenAI and Gemini constructors accept an injectable `fetch` second argument; Anthropic accepts an injectable SDK `messages` client second argument. Anthropic forced-tool-choice allowlist renamed to `SUPPORTS_FORCED_TOOL_CHOICE_MODELS` with clarified comments.
- **Browser:** `SessionOptions.settleDelayMs` added (default remains the 1000–1500ms random cushion; integration tests use `0`). Local fixture server is `test/integration/fixture-server.ts`; browser helpers are `test/integration/browser-helpers.ts`.
- **Test helpers:** added `test/helpers/conversation.ts` (`sampleConversation`) and `test/helpers/http-server.ts` (`startTestServer`); `test/helpers/fake-browser.ts` now re-exports `BrowserSessionLike` from `src`; `test/helpers/index.ts` exports all helpers.

### Notes / possible follow-ups (not required)
- `browser.ts` click/type still use hardcoded 5s action timeouts; the invalid-ref integration test takes ~5s. An injectable action-timeout option could speed up `test:browser` if desired.
- Default coverage under-reports `cli.ts` (dispatch/install-browsers/REPL partly only in subprocess smoke tests) and `browser.ts` (exercised separately by `test:browser`). No global coverage threshold was added.
- CI (`ci.yml`) runs only the offline core job on Node 22 and current LTS (`lts` container tag). Browser tests are documented as local because Chromium download/installation reliability in CI was not verified.
- Existing data quirks intentionally left untouched: `describeSubmitData` untrimmed custom values/whitespace optional fields/missing `region`, `test_bic`, `test_account_holder`; `writeApiKey` does not validate non-string sibling entries.
