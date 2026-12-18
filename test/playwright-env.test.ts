import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";
import {
  cloudShellPersistentBrowserPath,
  configurePlaywrightEnvironment,
  isGoogleCloudShell,
  shouldUseManagedCloudShellBrowserPath,
} from "../src/playwright-env.js";
import { setEnv, withEnv } from "./helpers/index.js";

const originalPlatform = Object.getOwnPropertyDescriptor(process, "platform");

function stubPlatform(t: Pick<TestContext, "after">, value: NodeJS.Platform): void {
  Object.defineProperty(process, "platform", { value, configurable: true });
  t.after(() => {
    if (originalPlatform) {
      Object.defineProperty(process, "platform", originalPlatform);
    }
  });
}

describe("environment test helper", () => {
  it("restores environment variables when withEnv cleanup runs", async (t) => {
    const key = "PERSONA_REVIEW_ENV_HELPER_TEST";
    const original = process.env[key];
    t.after(() => setEnv(key, original));

    await t.test("inner scope modifies env", (inner) => {
      withEnv(inner, { [key]: "changed" });
      assert.equal(process.env[key], "changed");
    });

    assert.equal(process.env[key], original);
  });
});

describe("isGoogleCloudShell", () => {
  it("detects CLOUD_SHELL=true", (t) => {
    withEnv(t, { CLOUD_SHELL: "true", DEVSHELL_PROJECT_ID: undefined });
    assert.equal(isGoogleCloudShell(), true);
  });

  it("detects a non-empty DEVSHELL_PROJECT_ID", (t) => {
    withEnv(t, { CLOUD_SHELL: undefined, DEVSHELL_PROJECT_ID: "my-project" });
    assert.equal(isGoogleCloudShell(), true);
  });

  it("is false without Cloud Shell markers", (t) => {
    withEnv(t, { CLOUD_SHELL: undefined, DEVSHELL_PROJECT_ID: undefined });
    assert.equal(isGoogleCloudShell(), false);
  });

  it("only treats exact true CLOUD_SHELL and non-empty DEVSHELL_PROJECT_ID as markers", (t) => {
    withEnv(t, { CLOUD_SHELL: "false", DEVSHELL_PROJECT_ID: "" });
    assert.equal(isGoogleCloudShell(), false);

    setEnv("CLOUD_SHELL", "1");
    assert.equal(isGoogleCloudShell(), false);

    setEnv("CLOUD_SHELL", undefined);
    setEnv("DEVSHELL_PROJECT_ID", "project-id");
    assert.equal(isGoogleCloudShell(), true);
  });
});

describe("Playwright browser path configuration", () => {
  it("uses the home cache path for Cloud Shell persistent browsers", () => {
    assert.equal(
      cloudShellPersistentBrowserPath(),
      path.join(os.homedir(), ".cache", "persona-review-ms-playwright")
    );
  });

  it("sets the managed path on Linux Cloud Shell when no path is configured", (t) => {
    stubPlatform(t, "linux");
    withEnv(t, {
      CLOUD_SHELL: "true",
      DEVSHELL_PROJECT_ID: undefined,
      PLAYWRIGHT_BROWSERS_PATH: undefined,
    });

    assert.equal(shouldUseManagedCloudShellBrowserPath(), true);
    configurePlaywrightEnvironment();
    assert.equal(
      process.env.PLAYWRIGHT_BROWSERS_PATH,
      cloudShellPersistentBrowserPath()
    );
  });

  it("preserves an explicitly configured browser path", (t) => {
    stubPlatform(t, "linux");
    withEnv(t, {
      CLOUD_SHELL: "true",
      DEVSHELL_PROJECT_ID: undefined,
      PLAYWRIGHT_BROWSERS_PATH: "/custom/browsers",
    });

    configurePlaywrightEnvironment();
    assert.equal(process.env.PLAYWRIGHT_BROWSERS_PATH, "/custom/browsers");
  });

  it("does not set the managed path outside Cloud Shell", (t) => {
    stubPlatform(t, "linux");
    withEnv(t, {
      CLOUD_SHELL: undefined,
      DEVSHELL_PROJECT_ID: undefined,
      PLAYWRIGHT_BROWSERS_PATH: undefined,
    });

    assert.equal(shouldUseManagedCloudShellBrowserPath(), false);
    configurePlaywrightEnvironment();
    assert.equal(process.env.PLAYWRIGHT_BROWSERS_PATH, undefined);
  });

  it("does not set the managed path on non-Linux platforms", (t) => {
    stubPlatform(t, "darwin");
    withEnv(t, {
      CLOUD_SHELL: "true",
      DEVSHELL_PROJECT_ID: undefined,
      PLAYWRIGHT_BROWSERS_PATH: undefined,
    });

    assert.equal(shouldUseManagedCloudShellBrowserPath(), false);
    configurePlaywrightEnvironment();
    assert.equal(process.env.PLAYWRIGHT_BROWSERS_PATH, undefined);
  });
});
