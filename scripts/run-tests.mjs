#!/usr/bin/env node
// Cross-platform test launcher for Node 22+: expands the test file set in
// JavaScript instead of relying on shell globbing or Node 21+ glob support.
import { readdirSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const browser = args.includes("--browser");
const nodeArgs = args.filter((arg) => arg !== "--browser");

function collectTestFiles(dir, recursive) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name)
  )) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (recursive) files.push(...collectTestFiles(fullPath, true));
    } else if (entry.isFile() && entry.name.endsWith(".test.ts")) {
      files.push(fullPath);
    }
  }
  return files;
}

const testDir = browser
  ? path.join(root, "test", "integration")
  : path.join(root, "test");
const files = collectTestFiles(testDir, browser);

if (files.length === 0) {
  console.error(`No test files found under ${path.relative(root, testDir)}`);
  process.exit(1);
}

const child = spawn(
  process.execPath,
  ["--import", "tsx", "--test", ...nodeArgs, ...files],
  { cwd: root, stdio: "inherit" }
);
child.on("error", (error) => {
  console.error(`Failed to start test runner: ${error.message}`);
  process.exit(1);
});
child.on("exit", (code, signal) => {
  if (signal) {
    console.error(`Test runner terminated by signal ${signal}`);
    process.exit(1);
  }
  process.exit(code ?? 1);
});
