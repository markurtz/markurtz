// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What the page works out for a write: edits from a form and shared values.
import { describe, expect, test } from "vitest";
import type { Stack } from "../../../src/page/api.ts";
import {
  factEdits,
  named,
  shared,
  tagChanges,
  tagPath,
  tagsOn,
  textOf,
} from "../../../src/page/edit.ts";
import { stack } from "../../helpers/page.ts";

/** A stack with more facts. */
const at = (name: string, facts: Partial<Stack["facts"]>, camera?: string): Stack => {
  const s = stack(name, facts.taken);
  return { ...s, facts: { ...s.facts, ...facts }, ...(camera ? { camera } : {}) };
};

describe("forms", { tags: ["smoke"] }, () => {
  test("show what the pictures share, and edit only what changed", () => {
    const a = at("a.jpg", { title: "Ice", what: ["Ice", "Sea"] });
    const b = at("b.jpg", { title: "Seal", caption: "x" }, "R8");
    expect(textOf(a, "what")).toBe("Ice; Sea");
    expect(textOf(a, "caption")).toBe("");
    expect(textOf(b, "taken")).toBe("");
    expect(shared([a, b], "title")).toBeUndefined();
    expect(shared([a, b], "headline")).toBe("");
    expect(named([a])).toBe("a.jpg");
    expect(named([a, b])).toBe("2 pictures");
    // A field left as it was, or left blank where they differ, stays.
    expect(factEdits([a, b], { headline: "" }, { title: "", headline: " " })).toEqual([]);
    expect(
      factEdits([a, b], { caption: "x", alt: "" }, { title: "Both", caption: "", alt: "" }),
    ).toEqual([
      { files: ["/pics/trip/a.jpg"], set: { title: "Both" }, clear: ["caption"] },
      { files: ["/pics/trip/b.jpg"], set: { title: "Both" }, clear: ["caption"] },
    ]);
    expect(factEdits([a], { caption: "x" }, { caption: "" })).toEqual([
      { files: ["/pics/trip/a.jpg"], clear: ["caption"] },
    ]);
  });

  test("add and take off tags", () => {
    const a = at("a.jpg", { what: ["Ice", "Sea"], keywords: ["blue"] });
    const b = at("b.jpg", { what: ["Ice"] });
    expect(tagPath("what", "Animals|Seal")).toBe("what|Animals|Seal");
    expect(tagPath("keywords", "blue")).toBe("blue");
    expect(tagsOn([a, b], "what")).toEqual([
      ["Ice", 2],
      ["Sea", 1],
    ]);
    expect(tagChanges([a], [], [])).toEqual([]);
    expect(tagChanges([a], ["what|x"], [])).toEqual([
      { files: ["/pics/trip/a.jpg"], add: ["what|x"] },
    ]);
    expect(tagChanges([a], [], ["blue"])).toEqual([
      { files: ["/pics/trip/a.jpg"], remove: ["blue"] },
    ]);
  });
});
