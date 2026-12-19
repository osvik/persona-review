// Shared strict decimal parsing for CLI flags and TUI inputs.
//
// We intentionally accept plain decimal notation only (digits, optional
// fractional part for numbers). JavaScript's Number() also accepts "+5",
// hex ("0x10"), scientific notation ("1e3"), "Infinity", etc.; those forms
// are rejected so invalid-looking input fails loudly and predictably.

export function parsePositiveIntegerText(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed <= 0) return null;
  return parsed;
}

export function parsePositiveNumberText(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}
