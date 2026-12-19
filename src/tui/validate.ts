// Pure validators for numeric TextInput submits. Mirrors the CLI's
// strict decimal parsing but returns a discriminated union instead of
// calling process.exit (which would tear down the TUI).
import {
  parsePositiveIntegerText,
  parsePositiveNumberText,
} from "../numeric.js";

export type ValidationResult =
  | { ok: true; value: number }
  | { ok: false; error: string };

export function parsePositiveInteger(raw: string): ValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "Value is required." };
  const n = parsePositiveIntegerText(trimmed);
  if (n === null) {
    return { ok: false, error: "Must be a positive integer." };
  }
  return { ok: true, value: n };
}

export function parsePositiveNumber(raw: string): ValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "Value is required." };
  const n = parsePositiveNumberText(trimmed);
  if (n === null) {
    return { ok: false, error: "Must be a positive number." };
  }
  return { ok: true, value: n };
}
