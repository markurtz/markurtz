// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// hello-agentic:demo-file: `mise run hello-agentic:strip` removes this file.
import { describe, expect, test } from "vitest";

import { analyze } from "../src/lib/stats";

describe("analyze", () => {
  test("counts words, characters and lines", () => {
    expect(analyze("One two\ntwo three three three\n")).toEqual({
      words: 6,
      chars: 30,
      lines: 2,
      topWords: [
        ["three", 3],
        ["two", 2],
        ["one", 1],
      ],
    });
  });

  test("ranks ties alphabetically and keeps the top words", () => {
    expect(analyze("b a c a b", 2).topWords).toEqual([
      ["a", 2],
      ["b", 2],
    ]);
  });

  test("splits lines like Python's str.splitlines", () => {
    expect(analyze("a\r\nb\rc\u2028d").lines).toBe(4);
    expect(analyze("a\n\n").lines).toBe(2);
    expect(analyze("").lines).toBe(0);
  });

  test("counts code points, not UTF-16 units", () => {
    expect(analyze("Zürich 🚀").chars).toBe(8);
  });

  test("handles zero top and rejects negative or non-integer top", () => {
    expect(analyze("a b a", 0).topWords).toEqual([]);
    expect(() => analyze("a", -1)).toThrow(RangeError);
    expect(() => analyze("a", 1.5)).toThrow(RangeError);
  });
});
