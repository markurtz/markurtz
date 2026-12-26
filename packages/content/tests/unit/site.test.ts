// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// site.yaml: labels, filters and weights, read.
import { describe, expect, test } from "vitest";
import { readSite, valuesOf, wordsOf } from "../../src/site";

describe("readSite", { tags: ["smoke"] }, () => {
  test("lists read as values in order, with the words a page shows where given", () => {
    const site = readSite({
      labels: {
        orgs: ["red-hat", "burst"],
        software: { kind: { library: "Libraries", tool: "Tools" }, lang: ["Python"] },
      },
      filters: {
        software: {
          role: { name: "Built at", chip: "Built at {value}" },
          lang: { name: "Language", values: ["Python", "TypeScript"] },
        },
      },
      weights: { "all-purpose flour": 120 },
    });
    expect(valuesOf(site, "orgs")).toEqual(["red-hat", "burst"]);
    expect(valuesOf(site, "software.kind")).toEqual(["library", "tool"]);
    expect(valuesOf(site, "nope")).toEqual([]);
    expect(wordsOf(site, "software.kind", "library")).toBe("Libraries");
    expect(wordsOf(site, "software.lang", "Python")).toBe("Python");
    expect(wordsOf(site, "nope", "x")).toBe("x");
    const groups = site.filters.get("software");
    expect([...(groups?.keys() ?? [])]).toEqual(["role", "lang"]);
    expect(groups?.get("role")).toEqual({
      name: "Built at",
      chip: "Built at {value}",
      values: { values: [], words: {} },
    });
    expect(groups?.get("lang")?.values.values).toEqual(["Python", "TypeScript"]);
    expect(site.weights).toEqual({ "all-purpose flour": 120 });
  });

  test("filters and weights may be left out; a wrong file throws", () => {
    const site = readSite({ labels: { orgs: ["x"] } });
    expect(site.filters.size).toBe(0);
    expect(site.weights).toEqual({});
    expect(() => readSite({ labels: { orgs: [""] } })).toThrow("labels");
    expect(() => readSite({ labels: {}, weights: { flour: "lots" } })).toThrow("weights");
    expect(() => readSite({ labels: {}, extra: 1 })).toThrow("extra");
  });
});

describe("readSite's edges", { tags: ["sanity"] }, () => {
  test("a filter's values written as value: words give each value its words", () => {
    const site = readSite({
      labels: {},
      filters: {
        recipes: { course: { name: "Course", values: { main: "Mains", side: "Sides" } } },
      },
    });
    expect(site.filters.get("recipes")?.get("course")?.values).toEqual({
      values: ["main", "side"],
      words: { main: "Mains", side: "Sides" },
    });
  });

  test("a label listed twice is refused by name", () => {
    expect(() => readSite({ labels: { orgs: ["red-hat", "burst", "red-hat"] } })).toThrow(
      String.raw`\"red-hat\" is listed twice`,
    );
    expect(() =>
      readSite({ labels: {}, filters: { software: { lang: { name: "L", values: ["a", "a"] } } } }),
    ).toThrow(String.raw`\"a\" is listed twice`);
  });

  test("a weight is more than nothing", () => {
    expect(() => readSite({ labels: {}, weights: { flour: 0 } })).toThrow("weights");
    expect(() => readSite({ labels: {}, weights: { flour: -5 } })).toThrow("weights");
  });

  test("a value named like one of an object's own members shows as itself", () => {
    const site = readSite({ labels: { software: { kind: { library: "Libraries" } } } });
    expect(wordsOf(site, "software.kind", "toString")).toBe("toString");
    expect(wordsOf(site, "software.kind", "constructor")).toBe("constructor");
  });
});
