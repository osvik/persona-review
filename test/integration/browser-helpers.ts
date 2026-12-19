import { existsSync } from "node:fs";
import { chromium } from "playwright";
import type { TestContext } from "node:test";
import {
  BrowserSession,
  type SessionOptions,
} from "../../src/browser.js";

export const CHROMIUM_SKIP_MESSAGE =
  "Chromium is not installed for this Playwright version. Install it with `npx playwright install chromium` (or `npm run review -- --install-browsers`) to run browser integration tests.";

export function chromiumAvailable(): boolean {
  try {
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

export function browserIntegrationSkip(): boolean | string {
  return chromiumAvailable() ? false : CHROMIUM_SKIP_MESSAGE;
}

export async function openBrowserSession(
  t: Pick<TestContext, "after">,
  url: string,
  options: SessionOptions = {}
): Promise<BrowserSession> {
  const session = new BrowserSession({
    settleDelayMs: 0,
    ...options,
  });
  t.after(async () => {
    await session.close();
  });
  await session.open(url);
  return session;
}

/**
 * Find the `[ref=eN]` Playwright assigned to an ARIA snapshot node matching
 * a role and accessible name. The snapshot format is one node per line like:
 *   - button "Accept cookies" [ref=e2]
 */
export function refFor(
  ariaSnapshot: string,
  role: string,
  name: string
): string {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `- ${role} "${escapedName}"(?: \\[[^\\]]*\\])* \\[ref=(e\\d+)\\]`
  );
  const linePattern = new RegExp(
    `^- ${role} "${escapedName}"[^\\n]*\\[ref=(e\\d+)\\]`,
    "m"
  );
  const direct = ariaSnapshot.match(linePattern);
  if (direct) return direct[1];
  const fallback = ariaSnapshot.match(pattern);
  if (fallback) return fallback[1];
  throw new Error(
    `No ref found for role=${role} name=${JSON.stringify(name)} in snapshot:\n${ariaSnapshot}`
  );
}
