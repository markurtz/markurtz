// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What goes with an item on its page: shared tags first, then the next closest way, then the rest,
// newest first in each.
// @vitest-environment node
import { describe, expect, test } from "vitest";
import { relatedTo } from "../../../src/lib/related";

interface Item {
  slug: string;
  year: number;
  tags: string[];
  course: string;
}

const item = (slug: string, year: number, tags: string[], course = "main"): Item => ({
  slug,
  year,
  tags,
  course,
});

const ALL = [
  item("stew", 2026, ["beef"]),
  item("salad", 2025, ["quick"], "side"),
  item("chili", 2024, ["beef", "spicy"]),
  item("tacos", 2026, ["spicy"]),
  item("bread", 2023, [], "side"),
  item("roast", 2022, ["beef"]),
];
const WAYS = [(i: Item) => i.tags, (i: Item) => [i.course]];
const slugs = (of: string, n?: number): string[] =>
  relatedTo(ALL.find((i) => i.slug === of) as Item, ALL, WAYS, n).map((i) => i.slug);

describe("relatedTo", { tags: ["sanity"] }, () => {
  test("items that share a tag come first, newest first, and the page's own item is left out", () => {
    expect(slugs("chili")).toEqual(["stew", "tacos", "roast"]);
  });

  test("with too few sharing a tag, the next closest way fills in, then the rest", () => {
    expect(slugs("salad")).toEqual(["bread", "stew", "tacos"]);
    expect(slugs("bread", 5)).toEqual(["salad", "stew", "tacos", "chili", "roast"]);
  });

  test("two pages of one kind no longer show the same three", () => {
    expect(slugs("chili")).not.toEqual(slugs("salad"));
  });

  test("equal ones keep the list's order, and a short list gives what it has", () => {
    expect(slugs("roast")).toEqual(["stew", "chili", "tacos"]);
    expect(relatedTo(ALL[0] as Item, ALL.slice(0, 2), WAYS).map((i) => i.slug)).toEqual(["salad"]);
  });
});
