import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadPlaywrightRegistry } from "../src/playwright-registry.js";

describe("Playwright registry loader", () => {
  it("loads the registry through Playwright's exported coreBundle", () => {
    const playwright = loadPlaywrightRegistry();

    assert.equal(typeof playwright.installBrowsersForNpmInstall, "function");
    assert.equal(typeof playwright.registry.resolveBrowsers, "function");
    assert.equal(typeof playwright.registry.installDeps, "function");
    assert.equal(typeof playwright.registry.findExecutable, "function");

    const executable = playwright.registry.findExecutable("chromium-headless-shell");
    assert.ok(executable, "chromium-headless-shell executable should exist");
    assert.equal(typeof executable.directory, "string");
    assert.ok(executable.directory.length > 0);
    assert.equal(typeof executable.executablePath, "function");
    assert.ok(
      Array.isArray(executable.downloadURLs) && executable.downloadURLs.length > 0,
      "chromium-headless-shell should have download URLs"
    );
  });
});
