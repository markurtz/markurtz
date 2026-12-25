// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// The tag rule: one intent, at most one cadence; a test that breaks it fails as it starts.
import { describe, expect, test } from "vitest";
import { checkTags, tagProblem, TAGS } from "../../src/tags";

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

  test("every tag Vitest accepts is an intent or a cadence, and the rule knows no other", () => {
    const names = TAGS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    expect(TAGS.filter((tag) => tag.description.trim() === "")).toEqual([]);
    // Alone, an intent passes and a cadence lacks its intent; beside an intent, a cadence passes.
    const intents = names.filter((name) => tagProblem([name]) === undefined);
    expect(intents).toEqual(["smoke", "sanity", "regression"]);
    const cadences = names.filter((name) => !intents.includes(name));
    expect(cadences).toEqual(["on_pr", "on_main", "on_nightly", "on_weekly"]);
    for (const cadence of cadences) {
      expect([cadence, tagProblem(["smoke", cadence])]).toEqual([cadence, undefined]);
      expect(tagProblem([cadence])).toContain("has none");
    }
  });
});
