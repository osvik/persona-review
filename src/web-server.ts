import { existsSync } from "node:fs";
import path from "node:path";

export interface WebServerLaunchOptions {
  /** Absolute path to the compiled `dist/server.js`. */
  serverPath: string;
  /** Explicit --port override for the web server. */
  port?: number;
  /** Base environment; defaults to `process.env`. */
  env?: NodeJS.ProcessEnv;
  /** Directory that may contain a `.env` file; defaults to cwd. */
  cwd?: string;
}

export interface WebServerLaunch {
  /** Arguments passed to `node`. */
  args: string[];
  /** Environment for the child process. */
  env: NodeJS.ProcessEnv;
}

/**
 * Build the `node` arguments and environment used to launch the web server.
 *
 * A `.env` file in `cwd` is loaded with Node's `--env-file`, which lets values
 * already present in the environment (including the --port override set here)
 * take precedence over `.env`. Without a `.env` file the server simply
 * inherits the environment.
 */
export function buildWebServerLaunch(
  options: WebServerLaunchOptions
): WebServerLaunch {
  const {
    serverPath,
    port,
    env = process.env,
    cwd = process.cwd(),
  } = options;
  const envFilePath = path.join(cwd, ".env");
  const args = existsSync(envFilePath)
    ? ["--env-file", envFilePath, serverPath]
    : [serverPath];
  const childEnv: NodeJS.ProcessEnv = { ...env };
  if (port !== undefined) {
    childEnv.PORT = String(port);
  }
  return { args, env: childEnv };
}
