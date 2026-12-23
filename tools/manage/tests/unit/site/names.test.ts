// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { describe, expect, test } from "vitest";
import { editNames, fieldName, rowName, rowNames } from "../../../src/site/names.ts";

describe("fields by the forms' words", { tags: ["smoke"] }, () => {
  test("a page's own keys and its facts, by their labels", () => {
    expect(fieldName(undefined, ["title"])).toBe("Title");
    expect(fieldName(undefined, ["summary"])).toBe("Summary");
    expect(fieldName(undefined, ["covers"])).toBe("Pictures");
    expect(fieldName(undefined, ["date"])).toBe("Date");
    expect(fieldName("project", ["facts", "gear"])).toBe("Gear");
    expect(fieldName("talk", ["facts", "yt"])).toBe("YouTube video");
    expect(fieldName("software", ["facts", "repo"])).toBe("Repository");
    expect(fieldName("project", ["facts", "build", "link", "url"])).toBe("Web address");
    expect(fieldName(undefined, ["facts"])).toBe("Facts");
    // A key no form names reads as words.
    expect(fieldName(undefined, ["manyTrips"])).toBe("Many trips");
    expect(fieldName(undefined, [])).toBe("Page");
  });

  test("a body row by its kind", () => {
    expect(rowName({ text: "Words." })).toBe("Text");
    expect(rowName({ media: [1] })).toBe("Pictures");
    expect(rowName({ cards: "post" })).toBe("Cards");
    expect(rowName("Words.")).toBe("Text");
    expect(rowNames([{ text: "A" }, { note: "B" }, { text: "C" }])).toEqual(["Text", "Note"]);
  });

  test("the fields some edits touched: a row put in or taken out by its kind, each name once", () => {
    const body = [{ section: "Build" }, { text: "Words." }, { media: [1] }];
    expect(
      editNames("project", body, [
        { path: ["facts", "gear"] },
        { path: ["facts", "gear", 1] },
        { path: ["body", 1, "text"] },
        { path: ["body", 3], insert: [{ note: "Tip." }] },
        { path: ["body", 0], count: 2 },
        { path: ["summary"] },
      ]),
    ).toEqual(["Gear", "Text", "Note", "Section", "Summary"]);
  });
});
