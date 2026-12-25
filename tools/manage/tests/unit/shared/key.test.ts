// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The launch key's compare: yes only for the same secret, and a no, never a fault, for anything else.
import { describe, expect, test } from "vitest";
import { sameSecret } from "../../../src/shared/key.ts";

describe("comparing secrets", { tags: ["smoke"] }, () => {
  test("says yes for the same, no for another of any length", () => {
    expect(sameSecret("launch-key", "launch-key")).toBe(true);
    expect(sameSecret("launch-key", "launch-kex")).toBe(false);
    expect(sameSecret("launch-key", "launch")).toBe(false);
    expect(sameSecret("", "launch-key")).toBe(false);
  });

  test("says no for one as long in characters and longer in bytes", () => {
    expect(sameSecret("é".repeat(16), "a".repeat(16))).toBe(false);
    expect(sameSecret("é".repeat(16), "é".repeat(16))).toBe(true);
  });
});
