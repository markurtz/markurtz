// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// The tag rule: one intent, at most one cadence; a test that breaks it fails as it starts.
import { describe, expect, test } from "vitest";
import { CADENCES, checkTags, INTENTS, tagProblem, TAGS } from "../../src/tags";

describe("tags", { tags: ["sanity"] }, () => {
  test.each([
    [["sanity"], undefined],
    [["regression", "on_nightly"], undefined],
    [["smoke", "live"], undefined],
    [[], "needs exactly one intent tag (smoke, sanity, regression), has none"],
    [
      ["smoke", "sanity"],
      "needs exactly one intent tag (smoke, sanity, regression), has smoke, sanity",
    ],
    [["smoke", "on_pr", "on_main"], "has more than one cadence tag: on_pr, on_main"],
  ])("%j → %s", (tags, problem) => {
    expect(tagProblem(tags)).toBe(problem);
  });

  test("checkTags names the test, and counts a repeated tag once", () => {
    expect(() => checkTags({ name: "t", tags: ["smoke", "smoke"] })).not.toThrow();
    expect(() => checkTags({ name: "t" })).toThrow('"t" needs exactly one intent tag');
  });

  test("every intent and cadence is a tag Vitest accepts", () => {
    const names = TAGS.map((t) => t.name);
    expect(names).toEqual([...INTENTS, ...CADENCES]);
    expect(new Set(names).size).toBe(names.length);
    expect(TAGS.filter((tag) => tag.description.trim() === "")).toEqual([]);
  });
});
