import { mkdir, mkdtemp, rm, writeFile as writeFileOnDisk } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export interface TempWorkspace {
  /** Absolute path to the temporary workspace root. */
  readonly root: string;
  /** Resolve one or more path segments inside the workspace. */
  resolve(...segments: string[]): string;
  /** Create a directory (including nested parents) inside the workspace. */
  ensureDir(relativePath: string): Promise<string>;
  /** Write a file inside the workspace, creating parent directories as needed. */
  writeFile(relativePath: string, content: string | Uint8Array): Promise<string>;
  /** Remove the entire workspace. Safe to call more than once. */
  cleanup(): Promise<void>;
}

/**
 * Create an isolated temporary directory for filesystem tests. Register
 * `cleanup()` with `t.after()` (or call it in a `finally`) so temp files are
 * removed even when a test fails.
 */
export async function createTempWorkspace(
  prefix = "persona-review-test-"
): Promise<TempWorkspace> {
  if (!prefix || prefix.includes(path.sep)) {
    throw new Error("createTempWorkspace prefix must be a non-empty file-name prefix.");
  }
  const root = await mkdtemp(path.join(os.tmpdir(), prefix));
  let cleanedUp = false;

  const workspace: TempWorkspace = {
    root,
    resolve(...segments) {
      return path.join(root, ...segments);
    },
    async ensureDir(relativePath) {
      const target = workspace.resolve(relativePath);
      await mkdir(target, { recursive: true });
      return target;
    },
    async writeFile(relativePath, content) {
      const target = workspace.resolve(relativePath);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFileOnDisk(target, content);
      return target;
    },
    async cleanup() {
      if (cleanedUp) return;
      cleanedUp = true;
      await rm(root, { recursive: true, force: true });
    },
  };

  return workspace;
}
