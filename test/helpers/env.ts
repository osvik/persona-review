import type { TestContext } from "node:test";

export type EnvChanges = Record<string, string | undefined>;
export type EnvSnapshot = Map<string, string | undefined>;

/** Capture the current values of the given environment variables. */
export function snapshotEnv(keys: Iterable<string>): EnvSnapshot {
  const snapshot: EnvSnapshot = new Map();
  for (const key of keys) {
    snapshot.set(key, process.env[key]);
  }
  return snapshot;
}

/** Restore environment variables captured by `snapshotEnv`. */
export function restoreEnv(snapshot: EnvSnapshot): void {
  for (const [key, value] of snapshot) {
    setEnv(key, value);
  }
}

/** Set an environment variable, or delete it when `value` is undefined. */
export function setEnv(key: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
}

/** Delete one or more environment variables. */
export function unsetEnv(...keys: string[]): void {
  for (const key of keys) {
    delete process.env[key];
  }
}

/**
 * Apply environment changes for the duration of a test and restore the
 * previous values via `t.after()`, including when the test fails. Passing
 * `undefined` for a key unsets it.
 */
export function withEnv(
  t: Pick<TestContext, "after">,
  changes: EnvChanges
): EnvSnapshot {
  const snapshot = snapshotEnv(Object.keys(changes));
  try {
    for (const [key, value] of Object.entries(changes)) {
      setEnv(key, value);
    }
  } catch (err) {
    restoreEnv(snapshot);
    throw err;
  }
  t.after(() => restoreEnv(snapshot));
  return snapshot;
}
