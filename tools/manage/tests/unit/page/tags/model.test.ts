// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Tag changes as fast tagging makes them: what they replace, and how opposite ones cancel.
import { describe, expect, test } from "vitest";
import type { Change } from "../../../../src/page/api.ts";
import { cancelOut, rawOf, tagChange, withTags } from "../../../../src/page/tags/model.ts";
import { picture, stack } from "../../../helpers/page.ts";

const plain = picture(stack("a.jpg", "2024-12-28 09:00:00"));
const A = { ...plain, facts: { ...plain.facts, who: ["Ana"] } };
const B = picture(stack("b.jpg", "2024-12-28 10:00:00"));

describe("tag changes", { tags: ["smoke"] }, () => {
  test("replace what the files have, not what the changes collected show", () => {
    const ben = tagChange([A, B], ["who|Ben"]) as Change;
    const shown = withTags([A, B], [ben]);
    expect(rawOf(shown[0] as never)).toBe(A);
    expect(rawOf(A)).toBe(A);
    // Adding Cy on top of the collected Ben: what Cy replaces is Ana only, as the file has it.
    const cy = tagChange(shown, ["who|Cy"]) as Change;
    expect(cy.targets.map((t) => t.was)).toEqual([{ who: ["Ana"] }, { who: [] }]);
  });

  test("a change taking back another cancels it, on the pictures both are for", () => {
    const on = tagChange([A, B], ["who|Ben"]) as Change;
    const off = tagChange(withTags([A], [on]), [], ["who|Ben"]) as Change;
    const out = cancelOut([on], off);
    expect(out.made).toBeUndefined();
    expect(out.smaller).toHaveLength(1);
    expect(out.smaller[0]?.title).toBe("Who: add Ben (1 picture)");
    expect(out.smaller[0]?.targets.map((t) => t.ref.files[0])).toEqual([B.stack?.files[0]?.file]);
    // Partly met: what is left of the new change goes on, retitled.
    const offBoth = tagChange(withTags([A, B], [on]), [], ["who|Ben"]) as Change;
    const part = cancelOut([out.smaller[0] as Change], offBoth);
    expect(part.made?.title).toBe("Who: take off Ben (1 picture)");
    expect(part.smaller[0]?.targets).toEqual([]);
    // Changes that aren't opposite, or share no picture, are left alone.
    const other = tagChange([B], ["who|Cy"]) as Change;
    expect(cancelOut([other, { ...on, source: "suggestion" }], off)).toEqual({
      smaller: [],
      made: off,
    });
    const elsewhere = tagChange([B], ["who|Ben"]) as Change;
    const offA = tagChange(withTags([A], [tagChange([A], ["who|Ben"]) as Change]), [], ["who|Ben"]);
    expect(cancelOut([elsewhere], offA as Change).made).toBe(offA);
  });
});
