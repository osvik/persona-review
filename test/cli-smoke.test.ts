import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { createTempWorkspace, type TempWorkspace } from "./helpers/index.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cliPath = path.join(repoRoot, "src", "cli.ts");

interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

function runCli(home: string, args: string[]): Promise<CliResult> {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    NO_COLOR: "1",
  };
  for (const key of [
    "ANTHROPIC_API_KEY",
    "OPENAI_API_KEY",
    "GEMINI_API_KEY",
    "CLOUD_SHELL",
    "DEVSHELL_PROJECT_ID",
    // avoid Node's NO_COLOR/FORCE_COLOR conflict warning on stderr
    "FORCE_COLOR",
    "NODE_DISABLE_COLORS",
  ]) {
    delete env[key];
  }

  return new Promise((resolve) => {
    execFile(
      process.execPath,
      ["--import", "tsx", cliPath, ...args],
      { cwd: repoRoot, env, timeout: 15_000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const code =
          error === null
            ? 0
            : typeof (error as NodeJS.ErrnoException).code === "number"
              ? ((error as NodeJS.ErrnoException).code as unknown as number)
              : 1;
        resolve({ code, stdout, stderr });
      }
    );
  });
}

async function isolatedHome(t: Pick<TestContext, "after">): Promise<TempWorkspace> {
  const workspace = await createTempWorkspace("persona-review-cli-");
  t.after(() => workspace.cleanup());
  return workspace;
}

describe("CLI subprocess smoke tests", () => {
  it("prints help with isolated user defaults path", async (t) => {
    const workspace = await isolatedHome(t);
    const result = await runCli(workspace.root, ["--help"]);

    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.ok(result.stdout.includes("Usage:"));
    assert.ok(result.stdout.includes("persona-review — AI persona feedback"));
    const defaultsPath = path.join(
      workspace.root,
      ".persona-review",
      "defaults.yaml"
    );
    assert.ok(result.stdout.includes(`creates ${defaultsPath}`));
    await stat(defaultsPath);
  });

  it("prints the package version", async (t) => {
    const workspace = await isolatedHome(t);
    const packageJson = JSON.parse(
      await readFile(path.join(repoRoot, "package.json"), "utf8")
    ) as { version: string };
    const result = await runCli(workspace.root, ["--version"]);

    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout.trim(), `persona-review ${packageJson.version}`);
  });

  it("lists built-in personas", async (t) => {
    const workspace = await isolatedHome(t);
    const result = await runCli(workspace.root, ["--list-personas"]);

    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.ok(result.stdout.includes("12 persona archetypes available:"));
    assert.ok(result.stdout.includes("time-pressed-task-completer"));
    assert.ok(
      result.stdout.includes("Default persona: newcomer-orientation-seeker")
    );
    assert.ok(result.stdout.includes("Use --persona <id> to pick one."));
  });

  it("reports provider readiness, models, and default sources", async (t) => {
    const workspace = await isolatedHome(t);
    await workspace.writeFile(
      ".persona-review/defaults.yaml",
      "provider: openai\nmax_actions: 20\n"
    );
    const result = await runCli(workspace.root, ["--status"]);

    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.ok(result.stdout.includes("Provider status:"));
    assert.ok(
      result.stdout.includes(
        "anthropic: not ready (ANTHROPIC_API_KEY missing)"
      )
    );
    assert.ok(
      result.stdout.includes("openai: not ready (OPENAI_API_KEY missing)")
    );
    assert.ok(
      result.stdout.includes("google: not ready (GEMINI_API_KEY missing)")
    );
    assert.ok(result.stdout.includes("claude-sonnet-5-5 (default)"));
    assert.ok(result.stdout.includes("gpt-6.2-sol (default)"));
    assert.ok(result.stdout.includes("gemini-4-hydrogen (default)"));
    const defaultsPath = path.join(
      workspace.root,
      ".persona-review",
      "defaults.yaml"
    );
    assert.ok(result.stdout.includes(`user defaults file: ${defaultsPath}`));
    assert.ok(result.stdout.includes("provider: openai (user)"));
    assert.ok(result.stdout.includes("model: gpt-6.2-sol (software)"));
    assert.ok(result.stdout.includes("max_actions: 20 (user)"));
    await stat(path.join(workspace.root, ".persona-review", "keys.yaml"));
  });

  it("exits non-zero with help when no URL is given", async (t) => {
    const workspace = await isolatedHome(t);
    const result = await runCli(workspace.root, []);

    assert.equal(result.code, 1);
    assert.equal(result.stderr, "");
    assert.ok(result.stdout.includes("Usage:"));
    assert.ok(result.stdout.includes("persona-review — AI persona feedback"));
  });

  it("reports a missing API key without opening a browser or network", async (t) => {
    const workspace = await isolatedHome(t);
    const keysPath = path.join(
      workspace.root,
      ".persona-review",
      "keys.yaml"
    );

    const anthropic = await runCli(workspace.root, ["https://example.org/"]);
    assert.equal(anthropic.code, 1);
    assert.equal(anthropic.stdout, "");
    assert.ok(
      anthropic.stderr.includes(
        `Error: ANTHROPIC_API_KEY is required for --provider anthropic. Set it as an environment variable or add it to ${keysPath}.`
      )
    );

    const google = await runCli(workspace.root, [
      "https://example.org/",
      "--provider",
      "google",
    ]);
    assert.equal(google.code, 1);
    assert.ok(
      google.stderr.includes(
        `Error: GEMINI_API_KEY is required for --provider google. Set it as an environment variable or add it to ${keysPath}.`
      )
    );
  });

  it("prints parser errors without a stack trace", async (t) => {
    const workspace = await isolatedHome(t);
    const result = await runCli(workspace.root, ["--bogus"]);

    assert.equal(result.code, 1);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr.trim(), "Unknown flag: --bogus");
  });
});
