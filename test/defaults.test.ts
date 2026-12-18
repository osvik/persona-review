import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { parse as parseYaml } from "yaml";
import {
  ensureUserDefaultsFile,
  loadUserDefaults,
  writeUserDefaults,
  type UserDefaults,
} from "../src/defaults.js";
import { createTempWorkspace } from "./helpers/index.js";

interface AliasCase {
  aliases: string[];
  yamlValue: string;
  expectedKey: keyof UserDefaults;
  expectedValue: string | number | boolean;
}

const ALIAS_CASES: AliasCase[] = [
  {
    aliases: ["persona", "persona-id", "persona_id", "personaId"],
    yamlValue: JSON.stringify("custom-persona"),
    expectedKey: "personaId",
    expectedValue: "custom-persona",
  },
  {
    aliases: ["provider"],
    yamlValue: JSON.stringify("openai"),
    expectedKey: "provider",
    expectedValue: "openai",
  },
  {
    aliases: ["model"],
    yamlValue: JSON.stringify("custom-model"),
    expectedKey: "model",
    expectedValue: "custom-model",
  },
  {
    aliases: [
      "max-tokens",
      "max_tokens",
      "maxTokens",
      "max-output-tokens",
      "max_output_tokens",
      "maxOutputTokens",
    ],
    yamlValue: "1234",
    expectedKey: "maxOutputTokens",
    expectedValue: 1234,
  },
  {
    aliases: ["max-actions", "max_actions", "maxActions"],
    yamlValue: "7",
    expectedKey: "maxActions",
    expectedValue: 7,
  },
  {
    aliases: ["cost-cap-usd", "cost_cap_usd", "costCapUsd"],
    yamlValue: "2.5",
    expectedKey: "costCapUsd",
    expectedValue: 2.5,
  },
  {
    aliases: [
      "full-page-snapshot",
      "full_page_snapshot",
      "fullPageSnapshot",
      "full-page",
      "full_page",
      "fullPage",
    ],
    yamlValue: "true",
    expectedKey: "fullPage",
    expectedValue: true,
  },
  {
    aliases: ["device"],
    yamlValue: JSON.stringify("mobile"),
    expectedKey: "device",
    expectedValue: "mobile",
  },
  {
    aliases: ["json"],
    yamlValue: "true",
    expectedKey: "json",
    expectedValue: true,
  },
  {
    aliases: ["repl"],
    yamlValue: "true",
    expectedKey: "repl",
    expectedValue: true,
  },
  {
    aliases: ["repl-only", "repl_only", "replOnly"],
    yamlValue: "true",
    expectedKey: "replOnly",
    expectedValue: true,
  },
  {
    aliases: ["allow-submit", "allow_submit", "allowSubmit"],
    yamlValue: "true",
    expectedKey: "allowSubmit",
    expectedValue: true,
  },
  {
    aliases: ["allow-downloads", "allow_downloads", "allowDownloads"],
    yamlValue: "true",
    expectedKey: "allowDownloads",
    expectedValue: true,
  },
  {
    aliases: [
      "allow-cross-page-navigation",
      "allow_cross_page_navigation",
      "allowCrossPageNavigation",
    ],
    yamlValue: "true",
    expectedKey: "allowCrossPageNavigation",
    expectedValue: true,
  },
  {
    aliases: [
      "submit-data",
      "submit_data",
      "submit-data-path",
      "submit_data_path",
      "submitData",
      "submitDataPath",
    ],
    yamlValue: JSON.stringify("custom.yaml"),
    expectedKey: "submitDataPath",
    expectedValue: "custom.yaml",
  },
  {
    aliases: ["yes"],
    yamlValue: "true",
    expectedKey: "yes",
    expectedValue: true,
  },
];

describe("loading user defaults", () => {
  it("returns an empty object for empty, comment-only, or null YAML", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());

    for (const content of ["", "# comment only\n", "null\n", "~\n"]) {
      const filePath = await ws.writeFile("defaults.yaml", content);
      assert.deepEqual(loadUserDefaults(filePath), {});
    }
  });

  it("maps all documented aliases to internal fields", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());
    const filePath = ws.resolve("defaults.yaml");

    for (const testCase of ALIAS_CASES) {
      for (const alias of testCase.aliases) {
        await ws.writeFile("defaults.yaml", `${alias}: ${testCase.yamlValue}\n`);
        assert.deepEqual(
          loadUserDefaults(filePath),
          { [testCase.expectedKey]: testCase.expectedValue },
          alias
        );
      }
    }
  });

  it("accepts .yaml and .yml submit_data paths and rejects other extensions", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());
    const filePath = ws.resolve("defaults.yaml");

    for (const submitDataPath of ["data.yaml", "data.yml", "data.YAML"]) {
      await ws.writeFile(
        "defaults.yaml",
        `submit_data: ${JSON.stringify(submitDataPath)}\n`
      );
      assert.equal(loadUserDefaults(filePath).submitDataPath, submitDataPath);
    }

    await ws.writeFile("defaults.yaml", 'submit_data: "data.json"\n');
    assert.throws(() => loadUserDefaults(filePath), {
      message: `submit_data in ${filePath} must point to a .yaml or .yml file.`,
    });
  });

  it("rejects unknown keys, non-object roots, and invalid value types with clear errors", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());
    const filePath = ws.resolve("defaults.yaml");

    await ws.writeFile("defaults.yaml", "bogus: true\n");
    assert.throws(() => loadUserDefaults(filePath), (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.ok(err.message.includes(`Unknown option "bogus" in ${filePath}.`));
      assert.match(err.message, /Supported keys: /);
      assert.ok(err.message.includes("allow_submit"));
      return true;
    });

    for (const content of ["- one\n- two\n", "just a string\n", "42\n"]) {
      await ws.writeFile("defaults.yaml", content);
      assert.throws(() => loadUserDefaults(filePath), {
        message: `${filePath} must contain a YAML object.`,
      });
    }

    const invalidCases: Array<{ yaml: string; message: string }> = [
      {
        yaml: 'persona: "   "\n',
        message: `persona in ${filePath} must be a non-empty string.`,
      },
      {
        yaml: 'provider: "cohere"\n',
        message: `provider in ${filePath} must be 'anthropic', 'openai', or 'google'.`,
      },
      {
        yaml: 'device: "tablet"\n',
        message: `device in ${filePath} must be 'mobile' or 'desktop'.`,
      },
      {
        yaml: 'submit_data: "data.json"\n',
        message: `submit_data in ${filePath} must point to a .yaml or .yml file.`,
      },
      {
        yaml: "max_tokens: 0\n",
        message: `max_tokens in ${filePath} must be a positive integer.`,
      },
      {
        yaml: "max-actions: 1.5\n",
        message: `max-actions in ${filePath} must be a positive integer.`,
      },
      {
        yaml: 'maxActions: "5"\n',
        message: `maxActions in ${filePath} must be a positive integer.`,
      },
      {
        yaml: "cost_cap_usd: 0\n",
        message: `cost_cap_usd in ${filePath} must be a positive number.`,
      },
      {
        yaml: 'costCapUsd: "2"\n',
        message: `costCapUsd in ${filePath} must be a positive number.`,
      },
      {
        yaml: 'allow_submit: "yes"\n',
        message: `allow_submit in ${filePath} must be true or false.`,
      },
    ];

    for (const { yaml, message } of invalidCases) {
      await ws.writeFile("defaults.yaml", yaml);
      assert.throws(() => loadUserDefaults(filePath), { message }, yaml);
    }
  });
});

describe("writing user defaults", () => {
  it("writes canonical snake_case keys and skips undefined values", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());
    const filePath = ws.resolve("config/defaults.yaml");

    writeUserDefaults(
      {
        personaId: "custom-persona",
        provider: "openai",
        model: undefined,
        maxOutputTokens: 2048,
        maxActions: 9,
        costCapUsd: 2.5,
        fullPage: true,
        device: "mobile",
        json: true,
        repl: true,
        replOnly: true,
        allowSubmit: true,
        allowDownloads: true,
        allowCrossPageNavigation: true,
        submitDataPath: undefined,
        yes: true,
      },
      filePath
    );

    assert.equal(existsSync(filePath), true);
    const parsed = parseYaml(readFileSync(filePath, "utf-8")) as Record<
      string,
      unknown
    >;
    assert.deepEqual(parsed, {
      persona: "custom-persona",
      provider: "openai",
      max_tokens: 2048,
      max_actions: 9,
      cost_cap_usd: 2.5,
      full_page_snapshot: true,
      device: "mobile",
      json: true,
      repl: true,
      repl_only: true,
      allow_submit: true,
      allow_downloads: true,
      allow_cross_page_navigation: true,
      yes: true,
    });
    assert.equal("model" in parsed, false);
    assert.equal("submit_data" in parsed, false);
    assert.equal("personaId" in parsed, false);
  });

  it("round-trips values through writeUserDefaults and loadUserDefaults", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());
    const filePath = ws.resolve("defaults.yaml");
    const values: Partial<UserDefaults> = {
      personaId: "evidence-and-accountability-checker",
      provider: "google",
      model: "gemini-4-neon",
      maxOutputTokens: 3000,
      maxActions: 12,
      costCapUsd: 3.5,
      fullPage: true,
      device: "desktop",
      json: false,
      repl: false,
      replOnly: true,
      allowSubmit: false,
      allowDownloads: true,
      allowCrossPageNavigation: true,
      submitDataPath: "custom-submit.yml",
      yes: false,
    };

    writeUserDefaults(values, filePath);
    assert.deepEqual(loadUserDefaults(filePath), values);
  });

  it("ensureUserDefaultsFile creates an empty defaults file and preserves existing content", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());
    const filePath = ws.resolve("nested/config/defaults.yaml");

    assert.equal(existsSync(filePath), false);
    assert.equal(ensureUserDefaultsFile(filePath), filePath);
    assert.equal(existsSync(filePath), true);
    assert.equal(readFileSync(filePath, "utf-8"), "");
    assert.equal(existsSync(ws.resolve("nested/config/personas")), true);

    await ws.writeFile("nested/config/defaults.yaml", "provider: google\n");
    assert.equal(ensureUserDefaultsFile(filePath), filePath);
    assert.equal(readFileSync(filePath, "utf-8"), "provider: google\n");
  });
});
