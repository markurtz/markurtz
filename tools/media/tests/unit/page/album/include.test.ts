// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Include's menu as it reads a rule and writes one: every file, by rating, by color label, by
// keyword, the album's own, or a typed rule.
import { describe, expect, test } from "vitest";
import { includeOf, includeText, ruleOf } from "../../../../src/page/album/Include.tsx";
import { noteWords } from "../../../../src/page/album/Details.tsx";

describe("Include", { tags: ["smoke"] }, () => {
  test("reads each rule as its choice, and anything else as Custom", () => {
    expect(includeOf(undefined)).toEqual({ kind: "album", value: "" });
    expect(includeOf(" ")).toEqual({ kind: "album", value: "" });
    expect(includeOf("Every file")).toEqual({ kind: "every", value: "" });
    expect(includeOf("3+ stars")).toEqual({ kind: "3", value: "" });
    expect(includeOf("4+star")).toEqual({ kind: "4", value: "" });
    expect(includeOf("label green")).toEqual({ kind: "label", value: "Green" });
    expect(includeOf("label teal")).toEqual({ kind: "custom", value: "label teal" });
    expect(includeOf("keyword  birds ")).toEqual({ kind: "keyword", value: "birds" });
    expect(includeOf("keyword birds, not private")).toEqual({
      kind: "custom",
      value: "keyword birds, not private",
    });
    expect(includeOf("5+ stars")).toEqual({ kind: "custom", value: "5+ stars" });
  });

  test("writes each choice's rule, none while one more part is missing", () => {
    expect(ruleOf({ kind: "album", value: "" })).toBeUndefined();
    expect(ruleOf({ kind: "default", value: "" })).toBeUndefined();
    expect(ruleOf({ kind: "every", value: "" })).toBe("every file");
    expect(ruleOf({ kind: "4", value: "" })).toBe("4+ stars");
    expect(ruleOf({ kind: "label", value: "" })).toBeNull();
    expect(ruleOf({ kind: "label", value: "Red" })).toBe("label Red");
    expect(ruleOf({ kind: "keyword", value: " " })).toBeNull();
    expect(ruleOf({ kind: "keyword", value: "birds" })).toBe("keyword birds");
    expect(ruleOf({ kind: "custom", value: "" })).toBeNull();
    expect(ruleOf({ kind: "custom", value: " not private " })).toBe("not private");
  });

  test("says the choice in words, with its label, keyword or rule", () => {
    expect(includeText({ kind: "label", value: "Red" })).toBe("Red label");
    expect(includeText({ kind: "label", value: "" })).toBe("With a color label");
    expect(includeText({ kind: "keyword", value: "birds" })).toBe("Keyword birds");
    expect(includeText({ kind: "custom", value: "not private" })).toBe("not private");
    expect(includeText({ kind: "custom", value: "" })).toBe("Custom");
    expect(includeText({ kind: "3", value: "" })).toBe("Rated 3 stars or more");
  });
});

describe("what Save changes, in Details' words", { tags: ["sanity"] }, () => {
  test("names each field as Details does, and leaves the rest as it is", () => {
    expect(
      [
        "title: Ice",
        "moment: Kayaking with penguins",
        "desc: A bench",
        "cover 0003",
        "order by name",
        "order by time",
        "order by moon",
        "order 0002 0001",
        "select: the default rule",
        "select: 4+ stars",
        "new tags for the site: ice",
      ].map(noteWords),
    ).toEqual([
      "Title: Ice",
      "Summary: Kayaking with penguins",
      "Summary: A bench",
      "Cover: File 3",
      "Order: By name",
      "Order: By capture time",
      "Order: moon",
      "Order: By hand",
      "Include: Site default",
      "Include: Rated 4 stars or more",
      "new tags for the site: ice",
    ]);
  });
});
