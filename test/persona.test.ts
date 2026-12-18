import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { stringify as stringifyYaml } from "yaml";
import {
  BUILTIN_PERSONAS_DIR,
  DEFAULT_PERSONA_ID,
  PersonaSchema,
  findPersonaSource,
  listPersonas,
  loadPersonaById,
  loadPersonaFromFile,
  type Persona,
} from "../src/persona.js";
import { createTempWorkspace, samplePersona } from "./helpers/index.js";

function personaYaml(overrides: Partial<Persona> = {}): string {
  return stringifyYaml(samplePersona(overrides));
}

describe("built-in persona dataset", () => {
  it("validates every bundled persona against PersonaSchema", () => {
    const files = readdirSync(BUILTIN_PERSONAS_DIR)
      .filter((file) => file.endsWith(".yaml") || file.endsWith(".yml"))
      .sort();
    assert.ok(files.length > 0);

    const personas = files.map((file) => {
      const persona = loadPersonaFromFile(path.join(BUILTIN_PERSONAS_DIR, file));
      return PersonaSchema.parse(persona);
    });
    assert.equal(personas.length, files.length);
  });

  it("has unique persona ids and includes DEFAULT_PERSONA_ID", () => {
    const files = readdirSync(BUILTIN_PERSONAS_DIR).filter(
      (file) => file.endsWith(".yaml") || file.endsWith(".yml")
    );
    const ids = files.map(
      (file) =>
        loadPersonaFromFile(path.join(BUILTIN_PERSONAS_DIR, file)).id
    );

    assert.equal(new Set(ids).size, ids.length);
    assert.ok(ids.includes(DEFAULT_PERSONA_ID));
  });
});

describe("persona directory loading and precedence", () => {
  it("loads .yaml and .yml files from temp directories and ignores other extensions", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());

    await ws.writeFile(
      "personas/zeta.yaml",
      personaYaml({ id: "zeta", name: "Zeta" })
    );
    await ws.writeFile(
      "personas/alpha.yml",
      personaYaml({ id: "alpha", name: "Alpha" })
    );
    await ws.writeFile("personas/notes.txt", "not a persona");

    const personas = await listPersonas([ws.resolve("personas")]);
    assert.deepEqual(
      personas.map((persona) => persona.id),
      ["alpha", "zeta"]
    );
    assert.equal(personas[0].name, "Alpha");
    assert.equal(personas[1].name, "Zeta");
  });

  it("ignores missing directories", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());

    const dir = await ws.ensureDir("personas");
    await ws.writeFile(
      "personas/one.yaml",
      personaYaml({ id: "one", name: "One" })
    );
    const missing = ws.resolve("does-not-exist");

    const personas = await listPersonas([missing, dir]);
    assert.deepEqual(
      personas.map((persona) => persona.id),
      ["one"]
    );
    assert.deepEqual(await listPersonas([missing]), []);
  });

  it("surfaces malformed YAML and schema failures with clear errors", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());

    const brokenPath = await ws.writeFile(
      "broken/broken.yaml",
      "id: [unclosed\n"
    );
    assert.throws(() => loadPersonaFromFile(brokenPath), (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /line 2|unclosed/i);
      return true;
    });
    await assert.rejects(listPersonas([ws.resolve("broken")]), (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /line 2|unclosed/i);
      return true;
    });

    const invalidYaml = personaYaml({ id: "bad" }).replace(
      "cause_engagement: casual",
      "cause_engagement: extreme"
    );
    await ws.writeFile("invalid/bad.yaml", invalidYaml);
    await assert.rejects(
      listPersonas([ws.resolve("invalid")]),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.equal(err.name, "ZodError");
        assert.match(err.message, /cause_engagement/);
        return true;
      }
    );
  });

  it("lets a custom persona override a built-in persona with the same id", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());

    const customDir = await ws.ensureDir("custom-personas");
    await ws.writeFile(
      "custom-personas/override.yaml",
      personaYaml({ id: DEFAULT_PERSONA_ID, name: "Custom Override" })
    );

    const dirs = [BUILTIN_PERSONAS_DIR, customDir] as const;
    const matches = (await listPersonas(dirs)).filter(
      (persona) => persona.id === DEFAULT_PERSONA_ID
    );
    assert.equal(matches.length, 1);
    assert.equal(matches[0].name, "Custom Override");

    const loaded = await loadPersonaById(DEFAULT_PERSONA_ID, dirs);
    assert.equal(loaded.name, "Custom Override");
  });

  it("sorts listPersonas by id and loadPersonaById reports helpful errors", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());

    const dir = await ws.ensureDir("personas");
    await ws.writeFile(
      "personas/zeta.yaml",
      personaYaml({ id: "zeta", name: "Zeta" })
    );
    await ws.writeFile(
      "personas/alpha.yaml",
      personaYaml({ id: "alpha", name: "Alpha" })
    );
    await ws.writeFile(
      "personas/middle.yml",
      personaYaml({ id: "middle", name: "Middle" })
    );

    const personas = await listPersonas(dir);
    assert.deepEqual(
      personas.map((persona) => persona.id),
      ["alpha", "middle", "zeta"]
    );

    const loaded = await loadPersonaById("middle", dir);
    assert.equal(loaded.id, "middle");
    assert.equal(loaded.name, "Middle");

    await assert.rejects(loadPersonaById("missing", dir), {
      message:
        'Persona "missing" not found. Available: alpha, middle, zeta. Run with --list-personas for details.',
    });
  });
});

describe("findPersonaSource", () => {
  it("returns raw source, respects override precedence, and returns null for unknown ids", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());

    const firstDir = await ws.ensureDir("first");
    const secondDir = await ws.ensureDir("second");
    const firstRaw = personaYaml({ id: "shared", name: "First Version" });
    const secondRaw = personaYaml({ id: "shared", name: "Second Version" });
    await ws.writeFile("first/shared.yaml", firstRaw);
    await ws.writeFile("second/shared.yml", secondRaw);

    const firstOnly = await findPersonaSource("shared", [firstDir]);
    assert.ok(firstOnly);
    assert.equal(firstOnly.filePath, ws.resolve("first/shared.yaml"));
    assert.equal(firstOnly.raw, firstRaw);
    assert.equal(firstOnly.isBuiltin, false);

    const overridden = await findPersonaSource("shared", [
      firstDir,
      secondDir,
    ]);
    assert.ok(overridden);
    assert.equal(overridden.filePath, ws.resolve("second/shared.yml"));
    assert.equal(overridden.raw, secondRaw);
    assert.equal(overridden.isBuiltin, false);

    assert.equal(await findPersonaSource("unknown-id", [firstDir, secondDir]), null);

    const builtin = await findPersonaSource(DEFAULT_PERSONA_ID, [
      BUILTIN_PERSONAS_DIR,
    ]);
    assert.ok(builtin);
    assert.equal(builtin.isBuiltin, true);
    assert.match(builtin.raw, new RegExp(`^id: ${DEFAULT_PERSONA_ID}$`, "m"));
  });

  it("skips missing directories and malformed or non-object candidate files", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());

    const dir = await ws.ensureDir("personas");
    await ws.writeFile("personas/01-broken.yaml", "id: [unclosed\n");
    await ws.writeFile(
      "personas/02-list.yaml",
      "- id: target\n  name: not-an-object\n"
    );
    await ws.writeFile("personas/03-scalar.yml", "just a string\n");
    await ws.writeFile(
      "personas/04-other.yaml",
      personaYaml({ id: "other", name: "Other" })
    );
    await ws.writeFile("personas/05-ignored.txt", "id: target\n");
    const targetRaw = personaYaml({ id: "target", name: "Target" });
    await ws.writeFile("personas/06-target.yaml", targetRaw);
    await ws.writeFile("personas/07-broken-after.yaml", "id: [still-broken\n");

    const source = await findPersonaSource("target", [
      ws.resolve("missing-dir"),
      dir,
    ]);
    assert.ok(source);
    assert.equal(source.filePath, ws.resolve("personas/06-target.yaml"));
    assert.equal(source.raw, targetRaw);
    assert.equal(source.isBuiltin, false);
  });
});
