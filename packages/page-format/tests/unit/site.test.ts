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
