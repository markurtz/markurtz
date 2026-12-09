// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
import { describe, expect, test } from "vitest";
import { findHeld, markHeld, unmark } from "../../src/lib/held";

describe("held marks @sanity", () => {
  test("unmark keeps a guess's words and drops a missing fact", () => {
    expect(unmark("Built from ⟦raw lumber⟧ in ⟦2022⟧.")).toBe("Built from raw lumber in 2022.");
    expect(unmark("Six years [confirm: dates] at Neural Magic")).toBe("Six years at Neural Magic");
  });

  test("markHeld shows both marks in text and plain words in attributes and the title", () => {
    const html = markHeld(
      '<title>⟦Mark⟧</title><img alt="⟦A boat⟧"><p>⟦Guess⟧ and [confirm year]</p>',
    );
    expect(html).toContain("<title>Mark</title>");
    expect(html).toContain('alt="A boat"');
    expect(html).toContain('<span class="tbd" title="Placeholder: held for launch">Guess</span>');
    expect(html).toContain('<span class="tbd tbd--ask">[confirm year]</span>');
  });

  test("findHeld names the line and kind of every mark", () => {
    expect(findHeld("a.yaml", "x: ⟦one⟧\ny: fine\nz: [confirm two] ⟦three⟧")).toEqual([
      { file: "a.yaml", line: 1, text: "⟦one⟧", kind: "guess" },
      { file: "a.yaml", line: 3, text: "[confirm two]", kind: "confirm" },
      { file: "a.yaml", line: 3, text: "⟦three⟧", kind: "guess" },
    ]);
  });
});
