import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  parsePositiveInteger,
  parsePositiveNumber,
} from "../src/tui/validate.js";

describe("parsePositiveInteger", () => {
  it("accepts positive integers, including trimmed input", () => {
    assert.deepEqual(parsePositiveInteger("15"), { ok: true, value: 15 });
    assert.deepEqual(parsePositiveInteger("  42 "), { ok: true, value: 42 });
  });

  it("rejects empty, zero, negative, fractional and non-numeric input", () => {
    for (const raw of ["", "   ", "0", "-3", "1.5", "abc", "Infinity", "NaN"]) {
      assert.equal(parsePositiveInteger(raw).ok, false, `expected ${JSON.stringify(raw)} to fail`);
    }
  });

  it("rejects leading plus signs, scientific notation, and hex strings", () => {
    for (const raw of ["+5", "1e3", "0x10"]) {
      assert.equal(parsePositiveInteger(raw).ok, false, `expected ${JSON.stringify(raw)} to fail`);
    }
  });

  it("reports the expected error messages", () => {
    assert.deepEqual(parsePositiveInteger(""), {
      ok: false,
      error: "Value is required.",
    });
    assert.deepEqual(parsePositiveInteger("0"), {
      ok: false,
      error: "Must be a positive integer.",
    });
  });
});

describe("parsePositiveNumber", () => {
  it("accepts positive finite numbers, including decimals and trimming", () => {
    assert.deepEqual(parsePositiveNumber("1.5"), { ok: true, value: 1.5 });
    assert.deepEqual(parsePositiveNumber(" 0.25 "), { ok: true, value: 0.25 });
  });

  it("rejects empty, zero, negative, infinite and non-numeric input", () => {
    for (const raw of ["", "  ", "0", "-2", "Infinity", "-Infinity", "abc", "NaN"]) {
      assert.equal(parsePositiveNumber(raw).ok, false, `expected ${JSON.stringify(raw)} to fail`);
    }
  });

  it("rejects leading plus signs, scientific notation, and hex strings", () => {
    for (const raw of ["+1.5", "1e3", "0x10"]) {
      assert.equal(parsePositiveNumber(raw).ok, false, `expected ${JSON.stringify(raw)} to fail`);
    }
  });

  it("reports the expected error messages", () => {
    assert.deepEqual(parsePositiveNumber(""), {
      ok: false,
      error: "Value is required.",
    });
    assert.deepEqual(parsePositiveNumber("-1"), {
      ok: false,
      error: "Must be a positive number.",
    });
  });
});
