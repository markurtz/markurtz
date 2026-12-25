// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The words editor's parts that need no page: a held mark's words, as its buttons name it.
import { describe, expect, test } from "vitest";
import { type Held, heldWords, marked } from "../../../../../src/site/panel/structure/editors.tsx";

const held = (guess: boolean, kept: string, text: string): Held => ({
  start: 0,
  end: text.length,
  text,
  kept,
  guess,
});

describe("a held mark's words", { tags: ["sanity"] }, () => {
  test("a guess reads as the words it holds, a note to confirm as what it asks", () => {
    expect(heldWords(held(true, "maybe", "⟦maybe⟧"))).toBe("maybe");
    expect(heldWords(held(false, "", "[confirm the year]"))).toBe("the year");
    expect(heldWords(held(false, "", "[confirm: 2020 or 2021]"))).toBe("2020 or 2021");
    // A mark with nothing after its first word still has a name.
    expect(heldWords(held(false, "", "[confirm]"))).toBe("[confirm]");
  });

  test("a list made at the very start of the words starts there", () => {
    expect(marked("Milk\nEggs", 0, 9, "list").words.startsWith("- Milk")).toBe(true);
  });
});
