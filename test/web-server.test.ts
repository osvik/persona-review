import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";
import { buildWebServerLaunch } from "../src/web-server.js";
import { createTempWorkspace, type TempWorkspace } from "./helpers/index.js";

async function workspaceFor(t: Pick<TestContext, "after">): Promise<TempWorkspace> {
  const workspace = await createTempWorkspace("persona-review-web-");
  t.after(() => workspace.cleanup());
  return workspace;
}

function envWithoutPort(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.PORT;
  return env;
}

describe("buildWebServerLaunch", () => {
  it("starts the server directly when there is no .env file", async (t) => {
    const workspace = await workspaceFor(t);
    const serverPath = workspace.resolve("server.js");
    const launch = buildWebServerLaunch({
      serverPath,
      env: { ...envWithoutPort(), PORT: "3500" },
      cwd: workspace.root,
    });

    assert.deepEqual(launch.args, [serverPath]);
    assert.equal(launch.env.PORT, "3500");
  });

  it("loads .env when present", async (t) => {
    const workspace = await workspaceFor(t);
    await workspace.writeFile(".env", "PORT=3500\n");
    const serverPath = workspace.resolve("server.js");
    const launch = buildWebServerLaunch({
      serverPath,
      env: envWithoutPort(),
      cwd: workspace.root,
    });

    assert.deepEqual(launch.args, [
      "--env-file",
      path.join(workspace.root, ".env"),
      serverPath,
    ]);
  });

  it("overrides PORT from both the environment and .env with --port", async (t) => {
    const workspace = await workspaceFor(t);
    await workspace.writeFile(".env", "PORT=3500\n");
    await workspace.writeFile(
      "show-port.js",
      'process.stdout.write(process.env.PORT ?? "");'
    );
    const scriptPath = workspace.resolve("show-port.js");
    const baseEnv = { ...envWithoutPort(), PORT: "3600" };

    const fromEnvFile = buildWebServerLaunch({
      serverPath: scriptPath,
      env: envWithoutPort(),
      cwd: workspace.root,
    });
    assert.equal(
      execFileSync(process.execPath, fromEnvFile.args, {
        env: fromEnvFile.env,
        encoding: "utf8",
      }),
      "3500"
    );

    const withPort = buildWebServerLaunch({
      serverPath: scriptPath,
      port: 4100,
      env: baseEnv,
      cwd: workspace.root,
    });
    assert.equal(withPort.env.PORT, "4100");
    assert.equal(baseEnv.PORT, "3600", "base environment is not mutated");
    assert.equal(
      execFileSync(process.execPath, withPort.args, {
        env: withPort.env,
        encoding: "utf8",
      }),
      "4100"
    );
  });
});
