import {
  DEFAULT_COST_CAP_USD,
  DEFAULT_MAX_ACTIONS,
  DEFAULT_MAX_OUTPUT_TOKENS,
  DEFAULT_PROVIDER,
} from "./agent.js";
import { DEFAULT_PERSONA_ID } from "./persona.js";
import type { UserDefaults } from "./defaults.js";
import type { Provider } from "./llm/types.js";
import { isSubmitDataYamlPath } from "./submit-data.js";
import {
  parsePositiveIntegerText,
  parsePositiveNumberText,
} from "./numeric.js";

export type CliCommand =
  | "review"
  | "list-personas"
  | "status"
  | "help"
  | "version"
  | "install-browsers"
  | "ui"
  | "web";

export interface Args extends UserDefaults {
  command: CliCommand;
  url?: string;
  port?: number;
}

export interface ParsedArgs {
  command: CliCommand;
  url?: string;
  port?: number;
  overrides: Partial<UserDefaults>;
}

/** Usage/validation error from the CLI argument parser. */
export class CliError extends Error {
  readonly exitCode = 1;

  constructor(message: string) {
    super(message);
    this.name = "CliError";
  }
}

export const SOFTWARE_DEFAULTS: UserDefaults = {
  json: false,
  personaId: DEFAULT_PERSONA_ID,
  provider: DEFAULT_PROVIDER,
  model: undefined,
  maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
  maxActions: DEFAULT_MAX_ACTIONS,
  costCapUsd: DEFAULT_COST_CAP_USD,
  fullPage: false,
  device: undefined,
  repl: false,
  replOnly: false,
  allowSubmit: false,
  allowDownloads: false,
  allowCrossPageNavigation: false,
  submitDataPath: undefined,
  yes: false,
};

export const PROVIDERS: readonly Provider[] = ["anthropic", "openai", "google"];

/**
 * Parse a process.argv-style array (`argv[0]` = node, `argv[1]` = script).
 * Throws `CliError` with a user-facing message instead of exiting.
 */
export function parseArgs(argv: string[]): ParsedArgs {
  const args = argv.slice(2);
  let url: string | undefined;
  let port: number | undefined;
  const overrides: Partial<UserDefaults> = {};
  let command: CliCommand = "review";

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "-h" || a === "--help") {
      command = "help";
    } else if (a === "-v" || a === "--version") {
      command = "version";
    } else if (
      a === "install-browsers" ||
      a === "install-browser" ||
      a === "--install-browsers" ||
      a === "--install-browser"
    ) {
      command = "install-browsers";
    } else if (a === "--status") {
      command = "status";
    } else if (a === "--ui" || a === "--tui") {
      command = "ui";
    } else if (a === "--web") {
      command = "web";
    } else if (a === "--port") {
      port = parsePort(readOptionValue(args, ++i, "--port"));
    } else if (a === "--list-personas") {
      command = "list-personas";
    } else if (a === "--json") {
      overrides.json = true;
    } else if (a === "--no-json") {
      overrides.json = false;
    } else if (a === "--full-page-snapshot") {
      overrides.fullPage = true;
    } else if (a === "--no-full-page-snapshot") {
      overrides.fullPage = false;
    } else if (a === "--repl") {
      overrides.repl = true;
    } else if (a === "--no-repl") {
      overrides.repl = false;
    } else if (a === "--repl-only") {
      overrides.replOnly = true;
    } else if (a === "--no-repl-only") {
      overrides.replOnly = false;
    } else if (a === "--allow-submit") {
      overrides.allowSubmit = true;
    } else if (a === "--no-allow-submit") {
      overrides.allowSubmit = false;
    } else if (a === "--allow-downloads") {
      overrides.allowDownloads = true;
    } else if (a === "--no-allow-downloads") {
      overrides.allowDownloads = false;
    } else if (a === "--allow-cross-page-navigation") {
      overrides.allowCrossPageNavigation = true;
    } else if (a === "--no-allow-cross-page-navigation") {
      overrides.allowCrossPageNavigation = false;
    } else if (a === "--submit-data") {
      const submitDataPath = readOptionValue(args, ++i, "--submit-data");
      if (!isSubmitDataYamlPath(submitDataPath)) {
        throw new CliError(
          "--submit-data must point to a .yaml or .yml file."
        );
      }
      overrides.submitDataPath = submitDataPath;
    } else if (a === "--yes" || a === "-y") {
      overrides.yes = true;
    } else if (a === "--no-yes") {
      overrides.yes = false;
    } else if (a === "--persona") {
      overrides.personaId = readOptionValue(args, ++i, "--persona");
    } else if (a === "--provider") {
      const p = readOptionValue(args, ++i, "--provider");
      if (p !== "anthropic" && p !== "openai" && p !== "google") {
        throw new CliError(
          "--provider must be 'anthropic', 'openai', or 'google'."
        );
      }
      overrides.provider = p;
    } else if (a === "--device") {
      const d = readOptionValue(args, ++i, "--device");
      if (d !== "mobile" && d !== "desktop") {
        throw new CliError("--device must be 'mobile' or 'desktop'.");
      }
      overrides.device = d;
    } else if (a === "--model") {
      overrides.model = readOptionValue(args, ++i, "--model");
    } else if (a === "--max-tokens") {
      overrides.maxOutputTokens = parsePositiveInteger(
        readOptionValue(args, ++i, "--max-tokens"),
        "--max-tokens"
      );
    } else if (a === "--max-actions") {
      overrides.maxActions = parsePositiveInteger(
        readOptionValue(args, ++i, "--max-actions"),
        "--max-actions"
      );
    } else if (a === "--cost-cap-usd") {
      overrides.costCapUsd = parsePositiveNumber(
        readOptionValue(args, ++i, "--cost-cap-usd"),
        "--cost-cap-usd"
      );
    } else if (!a.startsWith("-")) {
      if (url) {
        throw new CliError(`Unexpected positional argument: ${a}`);
      }
      url = a;
    } else {
      throw new CliError(`Unknown flag: ${a}`);
    }
  }

  return {
    command,
    url,
    port,
    overrides,
  };
}

function readOptionValue(args: string[], index: number, flag: string): string {
  const value = args[index];
  if (!value || value.startsWith("-")) {
    throw new CliError(`${flag} requires a value.`);
  }
  return value;
}

function parsePort(value: string): number {
  const parsed = parsePositiveIntegerText(value);
  if (parsed === null || parsed > 65535) {
    throw new CliError("--port must be an integer between 1 and 65535.");
  }
  return parsed;
}

function parsePositiveInteger(value: string, flag: string): number {
  const parsed = parsePositiveIntegerText(value);
  if (parsed === null) {
    throw new CliError(`${flag} must be a positive integer.`);
  }
  return parsed;
}

function parsePositiveNumber(value: string, flag: string): number {
  const parsed = parsePositiveNumberText(value);
  if (parsed === null) {
    throw new CliError(`${flag} must be a positive number.`);
  }
  return parsed;
}

/** Resolve defaults with precedence: software < user defaults < CLI overrides. */
export function resolveArgs(
  parsed: ParsedArgs,
  userDefaults: Partial<UserDefaults>
): Args {
  return {
    command: parsed.command,
    url: parsed.url,
    port: parsed.port,
    ...SOFTWARE_DEFAULTS,
    ...userDefaults,
    ...parsed.overrides,
  };
}

/**
 * Return a user-facing conflict message if the flag combination is invalid,
 * or null when it is valid.
 */
export function validateArgConflicts(
  parsed: ParsedArgs,
  opts: Args
): string | null {
  if (parsed.command === "ui" && parsed.overrides.json) {
    return "Error: --ui cannot be combined with --json.";
  }
  if (parsed.command === "web" && parsed.overrides.json) {
    return "Error: --web cannot be combined with --json.";
  }
  if (parsed.command !== "web" && parsed.port !== undefined) {
    return "Error: --port can only be used with --web.";
  }
  if (
    parsed.command === "review" &&
    opts.json &&
    (opts.repl || opts.replOnly)
  ) {
    return "Error: --json cannot be combined with --repl or --repl-only.";
  }
  return null;
}
