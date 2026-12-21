import {
  DEFAULT_ANTHROPIC_MODEL,
  DEFAULT_COST_CAP_USD,
  DEFAULT_GOOGLE_MODEL,
  DEFAULT_MAX_ACTIONS,
  DEFAULT_MAX_OUTPUT_TOKENS,
  DEFAULT_OPENAI_MODEL,
  DEFAULT_PROVIDER,
  PROVIDER_ENV_VARS,
  defaultModelForProvider,
  type FollowUpRun,
  type ReviewRun,
} from "./agent.js";
import { PROVIDERS, resolveArgs, type Args } from "./cli-args.js";
import { availableModelsFor, formatUsd } from "./cost.js";
import {
  USER_DEFAULTS_PATH,
  USER_PERSONAS_DIR,
  type UserDefaults,
} from "./defaults.js";
import { USER_KEYS_PATH, type ApiKeyLookup } from "./keys.js";
import { DEFAULT_PERSONA_ID, type Persona } from "./persona.js";
import type { Provider } from "./llm/types.js";
import type { Feedback } from "./review.js";
import { describeSubmitData, type SubmitData } from "./submit-data.js";

export function formatHelp(defaultsPath: string = USER_DEFAULTS_PATH): string {
  return `persona-review — AI persona feedback for non-profit web pages

Usage:

  npx persona-review --ui
  npx persona-review --web [--port <n>]

  npx persona-review <url> [options]
  npx persona-review --list-personas
  npx persona-review --status
  npx persona-review --install-browsers
  npx persona-review --version

Options:
  --persona <id>          Persona archetype id (default: ${DEFAULT_PERSONA_ID}).
  --provider <name>       LLM provider: 'anthropic', 'openai', or 'google'
                          (default: ${DEFAULT_PROVIDER}).
  --device <m|d>          Override the persona's device: 'mobile' (390x844)
                          or 'desktop' (1280x800). Default: per-persona.
  --status                Show provider readiness, available --model ids,
                          and whether each default comes from software or
                          user defaults.
  --port <n>              Listen on this port for --web (1-65535). Overrides
                          PORT from the environment or .env (default: 3000).
  --list-personas         Print available personas and exit.
  --install-browsers      Download Chromium for the Playwright version bundled
                          with persona-review. Run once after npm/npx install
                          or after a persona-review update. On Linux, this
                          also installs Chromium host dependencies.
  --json                  Emit JSON feedback instead of prose. Cannot be
                          combined with --repl or --repl-only.
  --repl                  After the initial review, enter an interactive
                          prompt to ask the persona follow-up questions.
                          The cost cap is shared across review + REPL.
  --repl-only             Skip the initial review; load the page and enter
                          the interactive prompt directly.
  --allow-downloads       Permit browser downloads. Default: downloads are
                          blocked by Playwright.
  --allow-cross-page-navigation
                          Permit persona clicks to navigate away from the
                          reviewed URL. Default: blocked; same-page anchors
                          and non-link UI controls still work.
  --allow-submit          Permit ONE form submission this session and ask
                          the persona to react to the resulting thank-you
                          or error page. Requires interactive consent.
  --submit-data <path>    Override the test identity used for form fills.
                          Must be a .yaml or .yml file
                          (default: ./submit-data.yaml).
  -y, --yes               Skip the --allow-submit consent prompt (for
                          automated runs).
  --model <id>            Provider-specific model id
                          (defaults: Anthropic ${DEFAULT_ANTHROPIC_MODEL},
                          OpenAI ${DEFAULT_OPENAI_MODEL},
                          Google ${DEFAULT_GOOGLE_MODEL}).
  --cost-cap-usd <n>      Hard cost cap in USD per (URL, persona) session
                          (default: ${DEFAULT_COST_CAP_USD}). Includes review + all REPL turns.
  --max-actions <n>       Soft cap on browser actions per phase (default: ${DEFAULT_MAX_ACTIONS}).
  --max-tokens <n>        Max output tokens per LLM call (default: ${DEFAULT_MAX_OUTPUT_TOKENS}).
  --full-page-snapshot    Send a full-page screenshot each turn instead of
                          just the viewport (default: viewport only, so the
                          persona has to scroll to see what's below).
  --no-<boolean-flag>     Disable a boolean option set in user defaults
                          for this run, e.g. --no-json or --no-repl.
  -v, --version           Show the package version.
  -h, --help              Show this help.

Environment:
  PORT                 Port for --web (default: 3000). --port overrides it.
  ANTHROPIC_API_KEY    Required for --provider anthropic.
  OPENAI_API_KEY       Required for --provider openai.
  GEMINI_API_KEY       Required for --provider google.

API keys:
  Environment variables take precedence. If a required environment variable
  is missing, persona-review reads ${USER_KEYS_PATH}. On first lookup, an
  empty keys.yaml is created if it does not exist.

User defaults:
  On first run, persona-review creates ${defaultsPath}.
  Custom personas can be added as YAML files in ${USER_PERSONAS_DIR}.
  Options set there override the built-in defaults. Command-line options
  override both.

Without --allow-submit (default), form-submit buttons are blocked at the
browser layer. With --allow-submit, the persona fills the form using the
shared test identity in ./submit-data.yaml (override with --submit-data),
clicks submit ONCE, and reacts to the resulting thank-you / error message.

Without --allow-downloads (default), browser downloads are blocked. With
--allow-downloads, Playwright stores downloads in temporary browser storage;
this tool does not save them into the project and they are deleted when the
browser context closes.

Without --allow-cross-page-navigation (default), persona clicks that would
leave the reviewed URL are blocked at the browser layer. Same-page anchors,
accordions, tabs, cookie banners, and other non-link UI controls still work.

Simulation != user research. Persona output is a plausible reaction, not
evidence — use it to notice things, not to decide things.`;
}

export function formatPersonaList(personas: Persona[]): string {
  const lines: string[] = [];
  lines.push(`${personas.length} persona archetypes available:\n`);
  for (const p of personas) {
    lines.push(`  ${p.id}`);
    lines.push(`    ${p.name} — ${p.role}`);
    lines.push(
      `    device=${p.device}  tech=${p.tech_confidence}  engagement=${p.cause_engagement}  scrutiny=${p.scrutiny}  reading=${p.reading_level}`
    );
    if (p.accessibility.length) {
      lines.push(`    accessibility: ${p.accessibility.join(", ")}`);
    }
    lines.push("");
  }
  lines.push(`Default persona: ${DEFAULT_PERSONA_ID}`);
  lines.push(`Use --persona <id> to pick one.`);
  return lines.join("\n");
}

export function formatStatusReport(
  defaultsPath: string,
  userDefaults: Partial<UserDefaults>,
  lookups: Record<Provider, ApiKeyLookup>
): string {
  const lines: string[] = [];
  lines.push("Provider status:");
  lines.push("");
  for (const provider of PROVIDERS) {
    const envVar = PROVIDER_ENV_VARS[provider];
    const lookup = lookups[provider];
    const ready = Boolean(lookup?.value);
    const source =
      lookup?.source === "environment"
        ? "set in environment"
        : lookup?.source === "keys-file"
          ? `set in ${lookup.filePath}`
          : "missing";
    lines.push(
      `  ${provider}: ${ready ? "ready" : "not ready"} (${envVar} ${source})`
    );
  }

  lines.push("");
  lines.push("Models for --model:");
  lines.push("");
  for (const provider of PROVIDERS) {
    const defaultModel = defaultModelForProvider(provider);
    lines.push(`  ${provider}:`);
    for (const model of availableModelsFor(provider)) {
      const marker = model === defaultModel ? " (default)" : "";
      lines.push(`    - ${model}${marker}`);
    }
  }

  lines.push("");
  lines.push("Default sources:");
  lines.push("");
  lines.push(`  user defaults file: ${defaultsPath}`);
  const opts = resolveArgs(
    { command: "review", overrides: {} },
    userDefaults
  );
  for (const item of describeDefaultSources(opts, userDefaults)) {
    lines.push(`  ${item.name}: ${item.value} (${item.source})`);
  }
  return lines.join("\n");
}

export function describeDefaultSources(
  opts: Args,
  userDefaults: Partial<UserDefaults>
): { name: string; value: string; source: "software" | "user" }[] {
  return [
    {
      name: "persona",
      value: opts.personaId,
      source: defaultSource(userDefaults, "personaId"),
    },
    {
      name: "provider",
      value: opts.provider,
      source: defaultSource(userDefaults, "provider"),
    },
    {
      name: "model",
      value: opts.model ?? defaultModelForProvider(opts.provider),
      source: defaultSource(userDefaults, "model"),
    },
    {
      name: "device",
      value: opts.device ?? "per persona",
      source: defaultSource(userDefaults, "device"),
    },
    {
      name: "json",
      value: formatDefaultValue(opts.json),
      source: defaultSource(userDefaults, "json"),
    },
    {
      name: "repl",
      value: formatDefaultValue(opts.repl),
      source: defaultSource(userDefaults, "repl"),
    },
    {
      name: "repl_only",
      value: formatDefaultValue(opts.replOnly),
      source: defaultSource(userDefaults, "replOnly"),
    },
    {
      name: "allow_submit",
      value: formatDefaultValue(opts.allowSubmit),
      source: defaultSource(userDefaults, "allowSubmit"),
    },
    {
      name: "allow_downloads",
      value: formatDefaultValue(opts.allowDownloads),
      source: defaultSource(userDefaults, "allowDownloads"),
    },
    {
      name: "allow_cross_page_navigation",
      value: formatDefaultValue(opts.allowCrossPageNavigation),
      source: defaultSource(userDefaults, "allowCrossPageNavigation"),
    },
    {
      name: "submit_data",
      value: opts.submitDataPath ?? "bundled submit-data.yaml",
      source: defaultSource(userDefaults, "submitDataPath"),
    },
    {
      name: "yes",
      value: formatDefaultValue(opts.yes),
      source: defaultSource(userDefaults, "yes"),
    },
    {
      name: "max_tokens",
      value: formatDefaultValue(opts.maxOutputTokens),
      source: defaultSource(userDefaults, "maxOutputTokens"),
    },
    {
      name: "max_actions",
      value: formatDefaultValue(opts.maxActions),
      source: defaultSource(userDefaults, "maxActions"),
    },
    {
      name: "cost_cap_usd",
      value: formatDefaultValue(opts.costCapUsd),
      source: defaultSource(userDefaults, "costCapUsd"),
    },
    {
      name: "full_page_snapshot",
      value: formatDefaultValue(opts.fullPage),
      source: defaultSource(userDefaults, "fullPage"),
    },
  ];
}

function defaultSource(
  userDefaults: Partial<UserDefaults>,
  key: keyof UserDefaults
): "software" | "user" {
  return Object.prototype.hasOwnProperty.call(userDefaults, key)
    ? "user"
    : "software";
}

function formatDefaultValue(value: string | number | boolean): string {
  return String(value);
}

export function formatProse(persona: Persona, f: Feedback): string {
  const lines: string[] = [];
  const line = (s = "") => lines.push(s);
  line();
  line(`── ${persona.name}'s feedback (${persona.id}) ──`);
  line();
  line(f.summary);
  line();

  if (f.liked.length) line(`Liked:       ${f.liked.join("; ")}`);
  if (f.liked.length && f.confused_by.length) line();
  if (f.confused_by.length) line(`Confused by: ${f.confused_by.join("; ")}`);
  if (f.abandoned_at) line(`Abandoned:   ${f.abandoned_at}`);

  if (f.friction.length) {
    line();
    line("Friction:");
    for (const x of f.friction) {
      line(`  - [${x.severity}] ${x.where}: "${x.quote}"`);
    }
  }

  if (f.accessibility_issues.length) {
    line();
    line("Accessibility concerns:");
    for (const x of f.accessibility_issues) line(`  - ${x}`);
  }

  const ts = f.trust_signals;
  if (ts.positive.length || ts.negative.length) {
    line();
    line("Trust signals:");
    for (const x of ts.positive) line(`  + ${x}`);
    for (const x of ts.negative) line(`  - ${x}`);
  }

  if (f.trace.length) {
    line();
    line("Trace:");
    for (const t of f.trace) line(`  • ${t.step} — ${t.reaction}`);
  }

  line();
  line(
    "— Note: simulation ≠ user research. This is a plausible reaction, not evidence."
  );
  return lines.join("\n");
}

export function formatReviewUsage(review: ReviewRun): string {
  return `[model: ${review.provider}/${review.model} — ${review.actionsTaken} review action(s) — ${review.inputTokens} in + ${review.outputTokens} out tokens — ${formatUsd(review.costUsd)} of ${formatUsd(review.costCapUsd)} cap]`;
}

export function formatFollowUpUsage(result: FollowUpRun): string {
  return `[model: ${result.provider}/${result.model} — ${result.actionsTaken} action(s) — ${formatUsd(result.costUsd)} of ${formatUsd(result.costCapUsd)} cap — ${formatUsd(result.costRemaining)} remaining]`;
}

export function formatSubmitConsentBanner(args: {
  persona: Persona;
  url: string;
  submitData: SubmitData;
  submitDataPath: string | undefined;
}): string {
  const { persona, url, submitData, submitDataPath } = args;
  const summary = describeSubmitData(submitData, persona);
  const sourceLine = submitDataPath
    ? `Source: ${submitDataPath}`
    : "Source: ./submit-data.yaml (default — pass --submit-data <path> to override)";

  return (
    `\n=== --allow-submit: form submission ENABLED for this run ===\n\n` +
    `Target URL: ${url}\n` +
    `Persona:    ${persona.name} (${persona.id})\n\n` +
    `${sourceLine}\n` +
    `Test identity that will be typed into form fields:\n\n` +
    indent(summary, "  ") +
    `\n\nThis may create a real record in the target site's CRM, marketing\n` +
    `automation, or analytics. Records will be findable by the name and email\n` +
    `above; delete them after the run.\n` +
    `Hard limit: at most one successful submission per session.\n`
  );
}

export function indent(text: string, prefix: string): string {
  return text
    .split("\n")
    .map((line) => (line.length ? prefix + line : line))
    .join("\n");
}
