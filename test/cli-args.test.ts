import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CliError,
  SOFTWARE_DEFAULTS,
  parseArgs,
  resolveArgs,
  validateArgConflicts,
  type ParsedArgs,
} from "../src/cli-args.js";
import { DEFAULT_PERSONA_ID } from "../src/persona.js";

function parse(...args: string[]): ParsedArgs {
  return parseArgs(["node", "persona-review", ...args]);
}

function parseError(...args: string[]): CliError {
  let caught: unknown;
  assert.throws(() => parse(...args), (err) => {
    caught = err;
    return err instanceof CliError;
  });
  return caught as CliError;
}

describe("parseArgs commands and aliases", () => {
  it("defaults to a review command with no url or overrides", () => {
    assert.deepEqual(parse(), {
      command: "review",
      url: undefined,
      port: undefined,
      overrides: {},
    });
  });

  it("recognises command aliases", () => {
    for (const flag of ["-h", "--help"]) {
      assert.equal(parse(flag).command, "help", flag);
    }
    for (const flag of ["-v", "--version"]) {
      assert.equal(parse(flag).command, "version", flag);
    }
    for (const flag of [
      "install-browsers",
      "install-browser",
      "--install-browsers",
      "--install-browser",
    ]) {
      assert.equal(parse(flag).command, "install-browsers", flag);
    }
    assert.equal(parse("--status").command, "status");
    for (const flag of ["--ui", "--tui"]) {
      assert.equal(parse(flag).command, "ui", flag);
    }
    assert.equal(parse("--web").command, "web");
    assert.equal(parse("--list-personas").command, "list-personas");
  });

  it("parses --port for the web server", () => {
    assert.equal(parse("--web", "--port", "4100").port, 4100);
    assert.equal(parse("--port", "4100", "--web").port, 4100);
    assert.equal(parse("--web", "--port", " 65535 ").port, 65535);
    assert.equal(parse("--web", "--port", "1").port, 1);
    assert.equal(parse("--web").port, undefined);
  });

  it("captures a positional URL alongside options", () => {
    const parsed = parse("https://example.org/page", "--json");
    assert.equal(parsed.command, "review");
    assert.equal(parsed.url, "https://example.org/page");
    assert.equal(parsed.overrides.json, true);
  });
});

describe("parseArgs boolean flags", () => {
  it("parses every boolean enable flag including aliases", () => {
    const parsed = parse(
      "--json",
      "--full-page-snapshot",
      "--repl",
      "--repl-only",
      "--allow-submit",
      "--allow-downloads",
      "--allow-cross-page-navigation",
      "--yes"
    );
    assert.deepEqual(parsed.overrides, {
      json: true,
      fullPage: true,
      repl: true,
      replOnly: true,
      allowSubmit: true,
      allowDownloads: true,
      allowCrossPageNavigation: true,
      yes: true,
    });

    assert.equal(parse("-y").overrides.yes, true);
  });

  it("parses --no-* negations", () => {
    const parsed = parse(
      "--no-json",
      "--no-full-page-snapshot",
      "--no-repl",
      "--no-repl-only",
      "--no-allow-submit",
      "--no-allow-downloads",
      "--no-allow-cross-page-navigation",
      "--no-yes"
    );
    assert.deepEqual(parsed.overrides, {
      json: false,
      fullPage: false,
      repl: false,
      replOnly: false,
      allowSubmit: false,
      allowDownloads: false,
      allowCrossPageNavigation: false,
      yes: false,
    });
  });

  it("lets a later negation win over an earlier enable flag", () => {
    const parsed = parse("--json", "--no-json", "--repl", "--no-repl");
    assert.equal(parsed.overrides.json, false);
    assert.equal(parsed.overrides.repl, false);
  });
});

describe("parseArgs value flags and validation", () => {
  it("parses persona, provider, device, model, and submit-data values", () => {
    const parsed = parse(
      "--persona",
      "custom-persona",
      "--provider",
      "google",
      "--device",
      "mobile",
      "--model",
      "gemini-4-neon",
      "--submit-data",
      "fixtures/identity.yml"
    );
    assert.deepEqual(parsed.overrides, {
      personaId: "custom-persona",
      provider: "google",
      device: "mobile",
      model: "gemini-4-neon",
      submitDataPath: "fixtures/identity.yml",
    });
  });

  it("parses numeric flags as positive integers/numbers", () => {
    const parsed = parse(
      "--max-tokens",
      "2048",
      "--max-actions",
      "7",
      "--cost-cap-usd",
      "0.25"
    );
    assert.deepEqual(parsed.overrides, {
      maxOutputTokens: 2048,
      maxActions: 7,
      costCapUsd: 0.25,
    });

    assert.equal(
      parse("--max-tokens", " 42 ").overrides.maxOutputTokens,
      42
    );
  });

  it("rejects missing values for every value-taking flag", () => {
    const flags = [
      "--port",
      "--submit-data",
      "--persona",
      "--provider",
      "--device",
      "--model",
      "--max-tokens",
      "--max-actions",
      "--cost-cap-usd",
    ];
    for (const flag of flags) {
      const err = parseError(flag);
      assert.equal(err.message, `${flag} requires a value.`, flag);
      const errDash = parseError(flag, "--json");
      assert.equal(errDash.message, `${flag} requires a value.`, flag);
    }
  });

  it("rejects invalid providers and devices", () => {
    assert.equal(
      parseError("--provider", "mistral").message,
      "--provider must be 'anthropic', 'openai', or 'google'."
    );
    assert.equal(
      parseError("--device", "tablet").message,
      "--device must be 'mobile' or 'desktop'."
    );
  });

  it("rejects invalid numeric values including non-decimal forms", () => {
    for (const flag of ["--max-tokens", "--max-actions"]) {
      for (const value of ["0", "1.5", "abc", "+5", "1e3", "0x10", "Infinity"]) {
        assert.equal(
          parseError(flag, value).message,
          `${flag} must be a positive integer.`,
          `${flag} ${value}`
        );
      }
    }
    for (const value of ["0", "abc", "+2", "1e3", "0x10", "Infinity", "NaN"]) {
      assert.equal(
        parseError("--cost-cap-usd", value).message,
        "--cost-cap-usd must be a positive number.",
        value
      );
    }
  });

  it("rejects invalid port values", () => {
    for (const value of [
      "0",
      "65536",
      "1.5",
      "abc",
      "+5",
      "1e3",
      "0x10",
      "Infinity",
    ]) {
      assert.equal(
        parseError("--web", "--port", value).message,
        "--port must be an integer between 1 and 65535.",
        value
      );
    }
  });

  it("validates --submit-data extensions", () => {
    assert.equal(
      parse("--submit-data", "data.yaml").overrides.submitDataPath,
      "data.yaml"
    );
    assert.equal(
      parse("--submit-data", "DATA.YML").overrides.submitDataPath,
      "DATA.YML"
    );
    for (const path of ["data.txt", "data.json", "data"]) {
      assert.equal(
        parseError("--submit-data", path).message,
        "--submit-data must point to a .yaml or .yml file."
      );
    }
  });

  it("rejects unknown flags and duplicate positional URLs", () => {
    assert.equal(parseError("--bogus").message, "Unknown flag: --bogus");
    assert.equal(
      parseError("https://example.org/one", "https://example.org/two").message,
      "Unexpected positional argument: https://example.org/two"
    );
  });
});

describe("resolveArgs", () => {
  it("uses software defaults when no user or CLI options are present", () => {
    const opts = resolveArgs(parse(), {});
    assert.equal(opts.command, "review");
    assert.equal(opts.url, undefined);
    assert.equal(opts.json, SOFTWARE_DEFAULTS.json);
    assert.equal(opts.personaId, DEFAULT_PERSONA_ID);
    assert.equal(opts.provider, "anthropic");
    assert.equal(opts.model, undefined);
    assert.equal(opts.maxOutputTokens, 4096);
    assert.equal(opts.maxActions, 15);
    assert.equal(opts.costCapUsd, 1);
    assert.equal(opts.fullPage, false);
    assert.equal(opts.device, undefined);
    assert.equal(opts.repl, false);
    assert.equal(opts.replOnly, false);
    assert.equal(opts.allowSubmit, false);
    assert.equal(opts.allowDownloads, false);
    assert.equal(opts.allowCrossPageNavigation, false);
    assert.equal(opts.submitDataPath, undefined);
    assert.equal(opts.yes, false);
    assert.equal(opts.port, undefined);
  });

  it("applies precedence software defaults < user defaults < CLI overrides", () => {
    const parsed = parse(
      "https://example.org/",
      "--persona",
      "cli-persona",
      "--no-json",
      "--max-actions",
      "3"
    );
    const opts = resolveArgs(parsed, {
      personaId: "user-persona",
      provider: "openai",
      model: "gpt-6.2-sol",
      device: "mobile",
      json: true,
      maxActions: 9,
      costCapUsd: 2.5,
      allowDownloads: true,
      submitDataPath: "user.yaml",
    });

    assert.equal(opts.url, "https://example.org/");
    // CLI wins over user defaults
    assert.equal(opts.personaId, "cli-persona");
    assert.equal(opts.json, false);
    assert.equal(opts.maxActions, 3);
    // User defaults win over software defaults
    assert.equal(opts.provider, "openai");
    assert.equal(opts.model, "gpt-6.2-sol");
    assert.equal(opts.device, "mobile");
    assert.equal(opts.costCapUsd, 2.5);
    assert.equal(opts.allowDownloads, true);
    assert.equal(opts.submitDataPath, "user.yaml");
    // Software defaults remain for unspecified fields
    assert.equal(opts.maxOutputTokens, 4096);
    assert.equal(opts.fullPage, false);
    assert.equal(opts.yes, false);
  });

  it("carries --port into resolved args", () => {
    const opts = resolveArgs(parse("--web", "--port", "4100"), {});
    assert.equal(opts.port, 4100);
  });
});

describe("validateArgConflicts", () => {
  function conflict(args: string[], userDefaults = {}): string | null {
    const parsed = parse(...args);
    return validateArgConflicts(parsed, resolveArgs(parsed, userDefaults));
  }

  it("rejects --json combined with --repl or --repl-only", () => {
    const message =
      "Error: --json cannot be combined with --repl or --repl-only.";
    assert.equal(conflict(["--json", "--repl"]), message);
    assert.equal(conflict(["--json", "--repl-only"]), message);
    assert.equal(conflict(["--repl", "--json"]), message);
    assert.equal(
      conflict(["--json"], { repl: true }),
      message,
      "conflict also applies to user defaults"
    );
  });

  it("rejects explicit --json combined with --ui or --web", () => {
    assert.equal(
      conflict(["--ui", "--json"]),
      "Error: --ui cannot be combined with --json."
    );
    assert.equal(
      conflict(["--web", "--json"]),
      "Error: --web cannot be combined with --json."
    );
  });

  it("restricts --port to --web", () => {
    assert.equal(
      conflict(["--port", "4100"]),
      "Error: --port can only be used with --web."
    );
    assert.equal(
      conflict(["--ui", "--port", "4100"]),
      "Error: --port can only be used with --web."
    );
    assert.equal(conflict(["--web", "--port", "4100"]), null);
  });

  it("allows valid flag combinations", () => {
    assert.equal(conflict(["--ui"]), null);
    assert.equal(conflict(["--web"]), null);
    assert.equal(conflict(["--json"]), null);
    assert.equal(conflict(["--repl"]), null);
    assert.equal(
      conflict(["--ui"], { json: true }),
      null,
      "user default json does not block --ui"
    );
  });
});
