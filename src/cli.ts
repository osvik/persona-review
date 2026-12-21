#!/usr/bin/env node
import { createWriteStream, existsSync, readFileSync } from "node:fs";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { listPersonas, loadPersonaById, type Persona } from "./persona.js";
import {
  openConversation,
  runReviewLoop,
  runFollowUpTurn,
  closeConversation,
  PROVIDER_ENV_VARS,
  type PersonaConversation,
} from "./agent.js";
import { formatUsd } from "./cost.js";
import {
  ensureUserDefaultsFile,
  loadUserDefaults,
  type UserDefaults,
} from "./defaults.js";
import { loadSubmitData, type SubmitData } from "./submit-data.js";
import { lookupApiKey, USER_KEYS_PATH, type ApiKeyLookup } from "./keys.js";
import type { Provider } from "./llm/types.js";
import {
  cloudShellPersistentBrowserPath,
  configurePlaywrightEnvironment,
  shouldUseManagedCloudShellBrowserPath,
} from "./playwright-env.js";
import {
  loadPlaywrightRegistry,
  type PlaywrightRegistryModule,
} from "./playwright-registry.js";
import {
  CliError,
  PROVIDERS,
  parseArgs,
  resolveArgs,
  validateArgConflicts,
  type ParsedArgs,
} from "./cli-args.js";
import {
  formatFollowUpUsage,
  formatHelp,
  formatPersonaList,
  formatProse,
  formatReviewUsage,
  formatStatusReport,
  formatSubmitConsentBanner,
} from "./cli-format.js";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildWebServerLaunch } from "./web-server.js";

function getPackageVersion(): string {
  const packageJson = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8")
  ) as { version?: unknown };

  return typeof packageJson.version === "string" ? packageJson.version : "unknown";
}

function printVersion() {
  console.log(`persona-review ${getPackageVersion()}`);
}

function playwrightRegistry(): PlaywrightRegistryModule {
  configurePlaywrightEnvironment();
  return loadPlaywrightRegistry();
}

async function installBrowsers(): Promise<void> {
  if (shouldUseManagedCloudShellBrowserPath()) {
    await installCloudShellBrowsers();
    return;
  }

  const playwright = playwrightRegistry();

  if (process.platform === "linux") {
    console.error("Installing Linux host dependencies for Chromium...");
    const executables = playwright.registry.resolveBrowsers(["chromium"], {
      shell: "only",
    });
    await playwright.registry.installDeps(executables, false);
  }

  console.error(
    "Installing Chromium for the Playwright version bundled with persona-review..."
  );
  if (process.platform === "win32") {
    // Windows: Playwright's bundled zip extractor stalls partway through
    // unpacking the full Chromium build (the download reaches 100%, then it
    // hangs and never writes chrome.exe — closing the terminal leaves an
    // incomplete install). Download the archive ourselves and extract it with
    // a system tool instead, the same workaround used for Cloud Shell below.
    // The headed `chromium` build is required because launch() uses
    // `channel: "chromium"` on Windows (see browser.ts).
    await installBrowserViaSelfExtraction(playwright, "chromium");
  } else {
    await playwright.installBrowsersForNpmInstall(["chromium-headless-shell"]);
  }
}

// Google Cloud Shell runs inside a gVisor sandbox where Playwright's bundled
// zip extractor hangs partway through extraction: the download completes, then
// it stalls on the first large file and never finishes. We therefore download
// the browser archive ourselves and extract it with the system `unzip`, which
// is unaffected. We also write straight to the persistent ext4 $HOME cache
// (the only filesystem that survives Cloud Shell restarts), so there is no
// temp-dir staging or copy step.
async function installCloudShellBrowsers(): Promise<void> {
  if (!process.env.PLAYWRIGHT_BROWSERS_PATH) {
    process.env.PLAYWRIGHT_BROWSERS_PATH = cloudShellPersistentBrowserPath();
  }
  const playwright = loadPlaywrightRegistry();

  console.error("Installing Linux host dependencies for Chromium...");
  const depExecutables = playwright.registry.resolveBrowsers(["chromium"], {
    shell: "only",
  });
  await playwright.registry.installDeps(depExecutables, false);

  console.error(
    "Installing Chromium for the Playwright version bundled with persona-review..."
  );
  await installBrowserViaSelfExtraction(playwright, "chromium-headless-shell");
}

async function installBrowserViaSelfExtraction(
  playwright: PlaywrightRegistryModule,
  browserName: string
): Promise<void> {
  const executable = playwright.registry.findExecutable(browserName);
  const { directory } = executable;
  const markerPath = path.join(directory, "INSTALLATION_COMPLETE");

  if (existsSync(markerPath)) {
    console.error(`Chromium is already installed at ${directory}.`);
    return;
  }

  const downloadURLs = executable.downloadURLs ?? [];
  if (downloadURLs.length === 0) {
    throw new Error(
      `No download URL is available for ${browserName} in this Playwright build.`
    );
  }

  const tmpDir = await mkdtemp(
    path.join(os.tmpdir(), "persona-review-chromium-")
  );
  const zipPath = path.join(tmpDir, "chromium.zip");
  try {
    await downloadArchive(downloadURLs, zipPath);
    await rm(directory, { recursive: true, force: true });
    await mkdir(directory, { recursive: true });
    console.error("Extracting Chromium...");
    await extractArchive(zipPath, directory);
    const binary = executable.executablePath();
    if (binary) {
      await chmod(binary, 0o755);
    }
    await writeFile(markerPath, "");
    console.error(`Chromium installed at ${directory}.`);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}

async function downloadArchive(
  urls: string[],
  destination: string
): Promise<void> {
  let lastError: unknown;
  for (const url of urls) {
    try {
      console.error(`Downloading Chromium from ${url}...`);
      await downloadFile(url, destination);
      return;
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`  download failed: ${message}`);
      await rm(destination, { force: true }).catch(() => {});
    }
  }
  const message =
    lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(`Could not download Chromium from any mirror: ${message}`);
}

// Inside Cloud Shell's gVisor sandbox, Node's fetch (HTTP/2 via undici)
// stalls against storage.googleapis.com and eventually fails with
// "terminated", and Node's HTTP/1.1 client is still an order of
// magnitude slower than system tools. Use curl or wget when available, and
// keep Node's fetch as a fallback for minimal environments.
async function downloadFile(
  url: string,
  destination: string
): Promise<void> {
  let lastError: unknown;
  const downloaders: Array<{ command: string; args: string[] }> = [
    {
      command: "curl",
      args: [
        "-fLsS",
        "--retry",
        "3",
        "--retry-delay",
        "2",
        "-o",
        destination,
        url,
      ],
    },
    {
      command: "wget",
      args: ["-q", "-O", destination, url],
    },
  ];

  for (const { command, args } of downloaders) {
    try {
      if ((await runDownloader(command, args)) === "ok") {
        return;
      }
    } catch (error) {
      lastError = error;
      await rm(destination, { force: true }).catch(() => {});
    }
  }

  try {
    const response = await fetch(url);
    if (!response.ok || !response.body) {
      throw new Error(`server returned HTTP ${response.status}`);
    }
    await pipeline(
      Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
      createWriteStream(destination)
    );
    return;
  } catch (error) {
    throw lastError instanceof Error && lastError.message
      ? new Error(
          `${lastError.message}; fetch failed: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      : error;
  }
}

function runDownloader(
  command: string,
  args: string[]
): Promise<"ok" | "unavailable"> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ["ignore", "inherit", "inherit"],
    });
    let failedToSpawn = false;
    child.on("error", (error: NodeJS.ErrnoException) => {
      failedToSpawn = true;
      if (error.code === "ENOENT") {
        resolve("unavailable");
      } else {
        reject(error);
      }
    });
    child.on("close", (code, signal) => {
      if (failedToSpawn) return;
      if (code === 0) {
        resolve("ok");
      } else {
        reject(
          new Error(
            signal
              ? `${command} was terminated by ${signal}`
              : `${command} exited with code ${code ?? "unknown"}`
          )
        );
      }
    });
  });
}

function extractArchive(zipPath: string, destination: string): Promise<void> {
  if (process.platform === "win32") {
    return extractWithWindowsTools(zipPath, destination);
  }
  return extractWithSystemUnzip(zipPath, destination);
}

function extractWithSystemUnzip(
  zipPath: string,
  destination: string
): Promise<void> {
  return runProcess(
    "unzip",
    ["-q", "-o", zipPath, "-d", destination],
    "Could not run 'unzip' (install it with 'sudo apt-get install -y unzip')"
  );
}

// Windows ships bsdtar as `tar.exe` since Windows 10 1803, and it unpacks zip
// archives via libarchive — much faster and more reliable than Playwright's
// bundled JS extractor (and than PowerShell's Expand-Archive). Fall back to
// Expand-Archive on the rare host without `tar` on PATH.
async function extractWithWindowsTools(
  zipPath: string,
  destination: string
): Promise<void> {
  try {
    await runProcess(
      "tar",
      ["-xf", zipPath, "-C", destination],
      "Could not run 'tar'"
    );
    return;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(
      `  tar extraction failed (${message}); falling back to PowerShell Expand-Archive...`
    );
  }
  await runProcess(
    "powershell",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `Expand-Archive -LiteralPath ${powerShellQuote(zipPath)} -DestinationPath ${powerShellQuote(destination)} -Force`,
    ],
    "Could not run PowerShell Expand-Archive"
  );
}

function powerShellQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function runProcess(
  command: string,
  args: string[],
  spawnErrorHint: string
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.on("error", (error) => {
      reject(new Error(`${spawnErrorHint}: ${error.message}`));
    });
    child.on("exit", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`${command} exited with code ${code ?? "unknown"}`));
      }
    });
  });
}

function isMissingPlaywrightBrowserError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (
    message.includes("Looks like Playwright was just installed or updated") ||
    (message.includes("Executable doesn't exist") &&
      message.includes("playwright install"))
  );
}

function printMissingPlaywrightBrowserHelp() {
  console.error(
    [
      "Error: Chromium is not installed for persona-review's Playwright version.",
      "",
      "If you installed via npm/npx, install it with:",
      "  npx persona-review --install-browsers",
      "",
      "If you are in a development checkout, install it with:",
      "  npm run review -- --install-browsers",
      "",
      "Then retry your review command.",
      "",
      "Do not use plain `npx playwright install chromium` for the npm install path;",
      "that can install a browser for a different Playwright package.",
    ].join("\n")
  );
}

async function main() {
  let parsed: ParsedArgs;
  try {
    parsed = parseArgs(process.argv);
  } catch (e) {
    if (e instanceof CliError) {
      console.error(e.message);
      process.exit(1);
    }
    throw e;
  }

  if (parsed.command === "version") {
    printVersion();
    return;
  }

  if (parsed.command === "install-browsers") {
    try {
      await installBrowsers();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(`Error installing Playwright browsers: ${msg}`);
      process.exit(1);
    }
    return;
  }

  let defaultsPath: string;
  try {
    defaultsPath = ensureUserDefaultsFile();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`Error creating user defaults file: ${msg}`);
    process.exit(1);
  }

  if (parsed.command === "help") {
    console.log(formatHelp(defaultsPath));
    return;
  }

  if (parsed.command === "list-personas") {
    console.log(formatPersonaList(await listPersonas()));
    return;
  }

  let userDefaults: Partial<UserDefaults>;
  try {
    userDefaults = loadUserDefaults(defaultsPath);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`Error loading user defaults: ${msg}`);
    process.exit(1);
  }

  if (parsed.command === "status") {
    printStatus(defaultsPath, userDefaults);
    return;
  }

  const opts = resolveArgs(parsed, userDefaults);
  const conflict = validateArgConflicts(parsed, opts);
  if (conflict) {
    console.error(conflict);
    process.exit(1);
  }

  if (parsed.command === "ui") {
    const { runTui } = await import("./tui/index.js");
    try {
      await runTui({ userDefaults });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(`persona-review TUI failed: ${msg}`);
      process.exit(1);
    }
    return;
  }

  if (parsed.command === "web") {
    console.error("Starting web server...");
    const serverPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "..",
      "dist",
      "server.js"
    );
    const { args: serverArgs, env: serverEnv } = buildWebServerLaunch({
      serverPath,
      port: opts.port,
    });
    const child = spawn("node", serverArgs, {
      stdio: "inherit",
      env: serverEnv,
    });
    child.on("error", (err) => {
      console.error(`Web server failed to start: ${err.message}`);
      process.exit(1);
    });
    child.on("exit", (code) => {
      process.exit(code ?? 0);
    });
    return;
  }

  if (!opts.url) {
    console.log(formatHelp(defaultsPath));
    process.exit(1);
  }

  const requiredKey = PROVIDER_ENV_VARS[opts.provider];
  let apiKeyReady = false;
  try {
    apiKeyReady = Boolean(lookupApiKey(requiredKey).value);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`Error loading API key: ${msg}`);
    process.exit(1);
  }
  if (!apiKeyReady) {
    console.error(
      `Error: ${requiredKey} is required for --provider ${opts.provider}. Set it as an environment variable or add it to ${USER_KEYS_PATH}.`
    );
    process.exit(1);
  }

  const persona = await loadPersonaById(opts.personaId);

  let submitData: SubmitData | undefined;
  if (opts.allowSubmit) {
    try {
      submitData = loadSubmitData(opts.submitDataPath);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(`Error loading submit-data: ${msg}`);
      process.exit(1);
    }
    const consented = await confirmSubmit({
      persona,
      url: opts.url!,
      submitData,
      submitDataPath: opts.submitDataPath,
      autoYes: opts.yes,
    });
    if (!consented) {
      console.error("Aborted: form submission consent not granted.");
      process.exit(1);
    }
  }

  const onStatus = (msg: string) => {
    if (!opts.json) console.error(msg);
  };

  let conv: PersonaConversation;
  try {
    conv = await openConversation(persona, opts.url!, {
      provider: opts.provider,
      model: opts.model,
      maxOutputTokens: opts.maxOutputTokens,
      maxActions: opts.maxActions,
      costCapUsd: opts.costCapUsd,
      fullPage: opts.fullPage,
      device: opts.device,
      onStatus,
      allowSubmit: opts.allowSubmit,
      allowDownloads: opts.allowDownloads,
      allowCrossPageNavigation: opts.allowCrossPageNavigation,
      submitData,
    });
  } catch (e) {
    if (isMissingPlaywrightBrowserError(e)) {
      printMissingPlaywrightBrowserHelp();
    } else {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(`Error opening browser: ${msg}`);
    }
    process.exit(1);
  }

  let sigintHandled = false;
  const sigintHandler = () => {
    if (sigintHandled) return;
    sigintHandled = true;
    closeConversation(conv).finally(() => process.exit(130));
  };
  process.on("SIGINT", sigintHandler);

  try {
    if (!opts.replOnly) {
      const review = await runReviewLoop(conv);
      if (opts.json) {
        process.stdout.write(JSON.stringify(review.feedback, null, 2) + "\n");
      } else {
        console.log(formatProse(persona, review.feedback));
        console.error("");
        console.error(formatReviewUsage(review));
      }
    }

    if (opts.repl || opts.replOnly) {
      await replLoop(conv, persona);
    }
  } finally {
    process.off("SIGINT", sigintHandler);
    await closeConversation(conv);
  }
}

async function confirmSubmit(args: {
  persona: Persona;
  url: string;
  submitData: SubmitData;
  submitDataPath: string | undefined;
  autoYes: boolean;
}): Promise<boolean> {
  const { persona, url, submitData, submitDataPath, autoYes } = args;
  console.error(
    formatSubmitConsentBanner({ persona, url, submitData, submitDataPath })
  );

  if (autoYes) {
    console.error(`[--yes flag set — proceeding without prompt]`);
    return true;
  }

  if (!stdin.isTTY) {
    console.error(
      `Error: --allow-submit requires interactive confirmation, but stdin is not a TTY.\n` +
        `Re-run with --yes to skip the prompt for automated runs.`
    );
    return false;
  }

  const rl = readline.createInterface({ input: stdin, output: stdout });
  try {
    const answer = (await rl.question(`Continue and submit the form? [y/N] `))
      .trim()
      .toLowerCase();
    return answer === "y" || answer === "yes";
  } catch {
    return false;
  } finally {
    rl.close();
  }
}

async function replLoop(conv: PersonaConversation, persona: Persona) {
  const rl = readline.createInterface({ input: stdin, output: stdout });
  console.error("");
  console.error(
    `[follow-up REPL — ask ${persona.name} a question. Type "exit" or press Ctrl-D to leave. Cost cap shared with the review: ${formatUsd(conv.costTracker.remaining())} of ${formatUsd(conv.costCapUsd)} remaining.]`
  );

  try {
    while (true) {
      if (conv.costTracker.remaining() <= 0) {
        console.error(`[cost cap reached — closing REPL]`);
        break;
      }
      let raw: string;
      try {
        raw = await rl.question(`\n> Ask ${persona.name}: `);
      } catch {
        // EOF / abort
        break;
      }
      const question = raw.trim();
      if (!question) continue;
      if (question === "exit" || question === "quit") break;

      try {
        const result = await runFollowUpTurn(conv, question);
        console.log("");
        console.log(`${persona.name}: ${result.answer}`);
        console.error(formatFollowUpUsage(result));
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error(`[error: ${msg}]`);
        if (msg.toLowerCase().includes("cost cap")) break;
      }
    }
  } finally {
    rl.close();
  }
}

function printStatus(defaultsPath: string, userDefaults: Partial<UserDefaults>) {
  const lookups = {} as Record<Provider, ApiKeyLookup>;
  for (const provider of PROVIDERS) {
    lookups[provider] = lookupApiKey(PROVIDER_ENV_VARS[provider]);
  }
  console.log(formatStatusReport(defaultsPath, userDefaults, lookups));
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`persona-review failed: ${msg}`);
  process.exit(1);
});
