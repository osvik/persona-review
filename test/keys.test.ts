import assert from "node:assert/strict";
import { chmodSync, existsSync, readFileSync, statSync } from "node:fs";
import { describe, it } from "node:test";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import {
  ensureUserKeysFile,
  getRequiredApiKey,
  lookupApiKey,
  writeApiKey,
} from "../src/keys.js";
import {
  createTempWorkspace,
  setEnv,
  withEnv,
} from "./helpers/index.js";

const TEST_KEY = "PERSONA_REVIEW_TEST_KEY";

describe("API key lookup", () => {
  it("prefers environment variables over the keys file and trims values", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());
    const filePath = await ws.writeFile(
      "keys.yaml",
      stringifyYaml({ [TEST_KEY]: "file-key" })
    );
    withEnv(t, { [TEST_KEY]: "  env-key  " });

    assert.deepEqual(lookupApiKey(TEST_KEY, filePath), {
      name: TEST_KEY,
      value: "env-key",
      source: "environment",
      filePath,
    });
  });

  it("falls back to the keys file and treats blank values as missing", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());
    const filePath = await ws.writeFile(
      "keys.yaml",
      stringifyYaml({ [TEST_KEY]: "  file-key  " })
    );
    withEnv(t, { [TEST_KEY]: "   " });

    const fromFile = lookupApiKey(TEST_KEY, filePath);
    assert.deepEqual(fromFile, {
      name: TEST_KEY,
      value: "file-key",
      source: "keys-file",
      filePath,
    });

    await ws.writeFile(
      "keys.yaml",
      stringifyYaml({ [TEST_KEY]: "   " })
    );
    setEnv(TEST_KEY, undefined);
    const missing = lookupApiKey(TEST_KEY, filePath);
    assert.deepEqual(missing, {
      name: TEST_KEY,
      source: "missing",
      filePath,
    });
    assert.equal(missing.value, undefined);
  });

  it("creates a missing keys file and reports missing keys", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());
    const filePath = ws.resolve("nested/config/keys.yaml");
    withEnv(t, { [TEST_KEY]: undefined });

    assert.equal(existsSync(filePath), false);
    const missing = lookupApiKey(TEST_KEY, filePath);
    assert.deepEqual(missing, {
      name: TEST_KEY,
      source: "missing",
      filePath,
    });
    assert.equal(existsSync(filePath), true);
    assert.equal(readFileSync(filePath, "utf-8"), "");
    assert.equal(existsSync(ws.resolve("nested/config/personas")), true);

    await ws.writeFile(
      "nested/config/keys.yaml",
      stringifyYaml({ [TEST_KEY]: "from-file" })
    );
    assert.deepEqual(lookupApiKey(TEST_KEY, filePath), {
      name: TEST_KEY,
      value: "from-file",
      source: "keys-file",
      filePath,
    });
  });

  it("getRequiredApiKey returns a value or throws a helpful error", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());
    const filePath = ws.resolve("keys.yaml");
    withEnv(t, { [TEST_KEY]: undefined });

    assert.throws(() => getRequiredApiKey(TEST_KEY, filePath), {
      message: `${TEST_KEY} is required. Set it as an environment variable or add it to ${filePath}.`,
    });

    setEnv(TEST_KEY, "env-key");
    assert.equal(getRequiredApiKey(TEST_KEY, filePath), "env-key");

    setEnv(TEST_KEY, undefined);
    await ws.writeFile(
      "keys.yaml",
      stringifyYaml({ [TEST_KEY]: "file-key" })
    );
    assert.equal(getRequiredApiKey(TEST_KEY, filePath), "file-key");
  });

  it("throws on malformed roots and non-string entries", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());
    withEnv(t, { [TEST_KEY]: undefined });

    for (const content of ["- one\n- two\n", "just a string\n"]) {
      const filePath = await ws.writeFile("malformed.yaml", content);
      assert.throws(() => lookupApiKey(TEST_KEY, filePath), {
        message: `${filePath} must contain a YAML object.`,
      });
    }

    const nonStringPath = await ws.writeFile(
      "non-string.yaml",
      stringifyYaml({ [TEST_KEY]: 123 })
    );
    assert.throws(() => lookupApiKey(TEST_KEY, nonStringPath), {
      message: `${TEST_KEY} in ${nonStringPath} must be a string.`,
    });
  });
});

describe("API key file writing and safety", () => {
  it("preserves other keys and adds new entries", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());
    const filePath = await ws.writeFile(
      "keys.yaml",
      stringifyYaml({ OTHER_KEY: "keep-me", [TEST_KEY]: "old" })
    );

    writeApiKey(TEST_KEY, "  new-key  ", filePath);
    assert.deepEqual(parseYaml(readFileSync(filePath, "utf-8")), {
      OTHER_KEY: "keep-me",
      [TEST_KEY]: "new-key",
    });

    writeApiKey("ADDED_KEY", "added", filePath);
    assert.deepEqual(parseYaml(readFileSync(filePath, "utf-8")), {
      OTHER_KEY: "keep-me",
      [TEST_KEY]: "new-key",
      ADDED_KEY: "added",
    });
  });

  it("removes an entry when given an empty or whitespace-only value", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());
    const filePath = await ws.writeFile(
      "keys.yaml",
      stringifyYaml({ [TEST_KEY]: "old", OTHER_KEY: "keep-me" })
    );

    writeApiKey(TEST_KEY, "   ", filePath);
    assert.deepEqual(parseYaml(readFileSync(filePath, "utf-8")), {
      OTHER_KEY: "keep-me",
    });

    writeApiKey("OTHER_KEY", "", filePath);
    assert.equal(readFileSync(filePath, "utf-8"), "");
    assert.equal(parseYaml(readFileSync(filePath, "utf-8")), null);
  });

  it("throws on malformed root values", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());

    for (const content of ["- one\n- two\n", "just a string\n"]) {
      const filePath = await ws.writeFile("malformed.yaml", content);
      assert.throws(() => writeApiKey(TEST_KEY, "value", filePath), {
        message: `${filePath} must contain a YAML object.`,
      });
    }
  });

  it("writes keys files with mode 0600 on POSIX", { skip: process.platform === "win32" }, async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());

    const newFile = ws.resolve("created/keys.yaml");
    ensureUserKeysFile(newFile);
    assert.equal(statSync(newFile).mode & 0o777, 0o600);

    const existingFile = await ws.writeFile("existing.yaml", "");
    chmodSync(existingFile, 0o644);
    writeApiKey(TEST_KEY, "value", existingFile);
    assert.equal(statSync(existingFile).mode & 0o777, 0o600);
  });
});
