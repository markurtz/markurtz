// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A list's groups, jump marks, filter counts and the data attributes its script reads.
import { describe, expect, test } from "vitest";
import {
  filterCounts,
  groupMarks,
  isYear,
  itemAttrs,
  viewCls,
  yearGroups,
  yearMarks,
  yearsOf,
  type ListItem,
} from "../../../src/lib/list";

/** A list item with only what these helpers read. */
const item = (year: number, facets: Record<string, string[]> = {}, text = "An item"): ListItem =>
  ({ year, text, facets }) as unknown as ListItem;

describe("yearMarks", { tags: ["sanity"] }, () => {
  test("marks sit on the span of years, newest at the start", () => {
    expect(
      yearMarks([
        { id: "a", year: 2024, n: 2 },
        { id: "b", year: 2022, n: 1 },
        { id: "c", year: 2020, n: 4 },
      ]).map((m) => m.at),
    ).toEqual([0, 0.5, 1]);
  });

  test("a single year sits at the start", () => {
    expect(yearMarks([{ id: "a", year: 2024, n: 1 }])).toEqual([
      { id: "a", label: "2024", n: 1, at: 0 },
    ]);
  });
});

describe("isYear and viewCls", { tags: ["sanity"] }, () => {
  test.each([
    ["2024", true],
    ["Pinned", false],
    ["20245", false],
  ])("%s is a year: %s", (label, want) => {
    expect(isYear(label)).toBe(want);
  });

  test("the one-column view has its own class", () => {
    expect([viewCls("rc"), viewCls("grid")]).toEqual(["view rc-one", "view view--grid"]);
  });
});

describe("itemAttrs", { tags: ["sanity"] }, () => {
  test("year, lower-case text and each facet as slugs", () => {
    expect(
      itemAttrs(item(2024, { topic: ["Model Compression", "AI"] }, "Sparse **LLMs**")),
    ).toEqual({
      "data-item": "",
      "data-year": "2024",
      "data-text": "sparse **llms**",
      "data-f-topic": "model-compression ai",
    });
  });
});

describe("yearsOf and yearGroups", { tags: ["sanity"] }, () => {
  test("distinct years, newest first, with no year left out", () => {
    const items = [item(2020), item(2024), item(2020), item(0)];
    expect(yearsOf(items)).toEqual([2024, 2020]);
    const groups = yearGroups(items);
    expect(groups.map(([label]) => label)).toEqual(["2024", "2020"]);
    expect(items.filter(groups[1]?.[1] ?? (() => false))).toHaveLength(2);
  });
});

describe("filterCounts", { tags: ["sanity"] }, () => {
  test("counts items per option, drops empty options, and an item with no such facet counts for none", () => {
    const items = [item(2024, { kind: ["Paper"] }), item(2023, { kind: ["Patent"] }), item(2022)];
    expect(
      filterCounts(items, [
        ["kind", "Paper", "Papers", undefined],
        ["kind", "Patent", "Patents", "ip"],
        ["kind", "Report", "Reports", undefined],
      ] as Parameters<typeof filterCounts>[1]),
    ).toEqual([
      { param: "kind", value: "paper", label: "Papers", n: 1, parent: undefined },
      { param: "kind", value: "patent", label: "Patents", n: 1, parent: "ip" },
    ]);
  });
});

describe("groupMarks", { tags: ["sanity"] }, () => {
  test("only year groups with items get a mark", () => {
    const items = [item(2024), item(2024), item(2020)];
    const groups = [
      ["Pinned", () => true],
      ...yearGroups(items),
      ["2019", (i: ListItem) => i.year === 2019],
    ] as Parameters<typeof groupMarks>[1];
    expect(groupMarks(items, groups)).toEqual([
      { id: "y-2024", label: "2024", n: 2, at: 0 },
      { id: "y-2020", label: "2020", n: 1, at: 1 },
    ]);
  });
});
