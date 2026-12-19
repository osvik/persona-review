import { createRequire } from "node:module";

export interface PlaywrightExecutable {
  directory: string;
  executablePath(): string | undefined;
  downloadURLs?: string[];
}

export interface PlaywrightRegistryModule {
  installBrowsersForNpmInstall(browsers: string[]): Promise<unknown>;
  registry: {
    resolveBrowsers(
      aliases: string[],
      options: { shell?: "no" | "only" | undefined }
    ): unknown[];
    installDeps(executables: unknown[], dryRun: boolean): Promise<unknown>;
    findExecutable(name: string): PlaywrightExecutable;
  };
}

interface PlaywrightCoreBundle {
  registry: PlaywrightRegistryModule;
}

const require = createRequire(import.meta.url);

// Playwright's registry lives in the exported coreBundle entry point; internal
// paths such as playwright-core/lib/server/registry/index are blocked by the
// package "exports" map.
export function loadPlaywrightRegistry(): PlaywrightRegistryModule {
  const packageJsonPath = require.resolve("playwright/package.json");
  const playwrightRequire = createRequire(packageJsonPath);
  return (playwrightRequire("playwright-core/lib/coreBundle") as PlaywrightCoreBundle)
    .registry;
}
