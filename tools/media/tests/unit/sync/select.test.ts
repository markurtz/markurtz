// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The select rule: stars, color labels and keywords, as Lightroom keeps them.
import { describe, expect, test } from "vitest";
import { noFacts } from "../../../src/meta/facts.ts";
import { parseRating, passes, ruleFromFlags, ruleText } from "../../../src/sync/select.ts";

const photo = { ...noFacts(), rating: 4, label: "Green", subject: ["Penguin"], keywords: ["ice"] };

describe("select", { tags: ["sanity"] }, () => {
  test("ratings", () => {
    expect(parseRating("3+")).toBe(3);
    expect(parseRating("5")).toBe(5);
    expect(parseRating("6+")).toBeUndefined();
  });

  test("a file passes every part of the rule that is set", () => {
    expect(passes({}, noFacts())).toBe(true);
    expect(passes({ rating: 3 }, photo)).toBe(true);
    expect(passes({ rating: 5 }, photo)).toBe(false);
    expect(passes({ rating: 1 }, noFacts())).toBe(false);
    expect(passes({ labels: ["green", "Red"] }, photo)).toBe(true);
    expect(passes({ labels: ["Red"] }, photo)).toBe(false);
    expect(passes({ keywords: ["penguin", "subject|Penguin", "ICE"] }, photo)).toBe(true);
    expect(passes({ keywords: ["seal"] }, photo)).toBe(false);
    expect(passes({ notKeywords: ["private"] }, photo)).toBe(true);
    expect(passes({ notKeywords: ["Ice"] }, photo)).toBe(false);
  });

  test("rules from flags, and for people", () => {
    expect(ruleFromFlags({})).toBeUndefined();
    expect(ruleFromFlags({ all: true, rating: "3+" })).toBeUndefined();
    const rule = ruleFromFlags({
      rating: "3+",
      label: ["Green"],
      keyword: ["penguin"],
      "not-keyword": ["private"],
    });
    expect(rule).toEqual({
      rating: 3,
      labels: ["Green"],
      keywords: ["penguin"],
      notKeywords: ["private"],
    });
    expect(ruleText(rule ?? {})).toBe("3+ stars, label Green, keyword penguin, not private");
    expect(ruleText({})).toBe("every file");
    expect(() => ruleFromFlags({ rating: "lots" })).toThrow(/--rating/);
  });
});
