// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The select rule: stars, color labels and keywords, as Lightroom keeps them.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { noFacts } from "../../../src/meta/facts.ts";
import {
  defaultRule,
  parseRating,
  passes,
  parseRule,
  ruleFor,
  ruleText,
} from "../../../src/sync/select.ts";

const photo = { ...noFacts(), rating: 4, label: "Green", what: ["Penguin"], keywords: ["ice"] };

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
    expect(passes({ keywords: ["penguin", "what|Penguin", "ICE"] }, photo)).toBe(true);
    expect(passes({ keywords: ["seal"] }, photo)).toBe(false);
    // Every level of a nested tag matches, with its group or without.
    const nested = { ...noFacts(), what: ["Animals|Birds|Penguin"] };
    expect(
      passes({ keywords: ["animals", "what|animals|birds", "Animals|Birds", "birds"] }, nested),
    ).toBe(true);
    expect(passes({ keywords: ["what|birds"] }, nested)).toBe(false);
    expect(passes({ notKeywords: ["private"] }, photo)).toBe(true);
    expect(passes({ notKeywords: ["Ice"] }, photo)).toBe(false);
  });

  test("rules from words, and back", () => {
    const rule = parseRule("3+ stars, label Green or Red, keyword penguin, not private");
    expect(rule).toEqual({
      rating: 3,
      labels: ["Green", "Red"],
      keywords: ["penguin"],
      notKeywords: ["private"],
    });
    expect(ruleText(rule)).toBe("3+ stars, label Green or Red, keyword penguin, not private");
    expect(parseRule("every file")).toEqual({});
    expect(ruleText({})).toBe("every file");
    expect(() => parseRule("lots of stars")).toThrow(/not part of a rule/);
  });
});

/** A select.yaml of its own. */
const file = (text: string): string => {
  const f = join(mkdtempSync(join(tmpdir(), "media-select-")), "select.yaml");
  writeFileSync(f, text);
  return f;
};

describe("the rule a run uses", { tags: ["sanity"] }, () => {
  test("the default rule is 3 stars or more, never private", () => {
    expect(defaultRule()).toEqual({ rating: 3, notKeywords: ["private"] });
    expect(() => defaultRule(file("# nothing\n"))).toThrow(/needs a rule/);
    expect(() => defaultRule(file("rule: 3\n"))).toThrow(/needs a rule/);
  });

  test("the run's rule first, then the folder's, the item's, then the default", () => {
    const def = file("rule: 2+ stars\n");
    const all = { run: "every file", folder: "4+ stars", item: "5+ stars" };
    expect(ruleFor(all, def)).toEqual({ rule: {}, from: "this run's rule" });
    expect(ruleFor({ ...all, run: undefined }, def)).toMatchObject({
      rule: { rating: 4 },
      from: "the folder's settings",
    });
    expect(ruleFor({ item: "5+ stars" }, def)).toMatchObject({
      rule: { rating: 5 },
      from: "the item's own rule",
    });
    expect(ruleFor({}, def)).toMatchObject({ rule: { rating: 2 } });
  });
});
