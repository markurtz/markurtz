// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A list's groups, jump marks, filter counts and the data attributes its script reads.
import { describe, expect, test } from "vitest";
import {
  filterCounts,
  groupMarks,
  isYear,
  itemAttrs,
  timelineGroups,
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

  test("an item's sub-group as its label and rank", () => {
    const sub = { ...item(2024), sub: { label: "Beef", rank: 1 } } as ListItem;
    expect(itemAttrs(sub)).toMatchObject({
      "data-sub": "Beef",
      "data-sr": "1",
    });
    expect(itemAttrs(item(2024))).not.toHaveProperty("data-sub");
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
      {
        param: "kind",
        value: "paper",
        label: "Papers",
        n: 1,
        parent: undefined,
      },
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

describe("timelineGroups", { tags: ["sanity"] }, () => {
  /** An item in a sub-group. */
  const sub = (year: number, label: string, rank: number, text = label): ListItem =>
    ({ ...item(year, {}, text), sub: { label, rank } }) as ListItem;

  test("a list without sub-groups has no parts, its items in date order", () => {
    const groups = timelineGroups(
      [item(2024, {}, "a"), item(2024, {}, "b"), item(2023, {}, "c"), item(2023, {}, "d")],
      "{from} to {to}",
    );
    expect(groups.map((g) => g.label)).toEqual(["2024", "2023"]);
    for (const g of groups) expect(g).not.toHaveProperty("parts");
  });

  test("a group's items sort by sub-group, each part headed by its label, those without one first", () => {
    const groups = timelineGroups(
      [
        sub(100, "Beef", 1, "chili"),
        sub(100, "Chicken", 0, "thighs"),
        item(100, {}, "stew"),
        sub(100, "Beef", 1, "ribs"),
      ],
      "{to} · {from}",
      { "100": "Mains" },
    );
    expect(groups).toHaveLength(1);
    const [g] = groups;
    expect(g?.label).toBe("Mains");
    expect(g?.parts?.map((p) => [p.label, p.items.map((i) => i.item.text)])).toEqual([
      [undefined, ["stew"]],
      ["Chicken", ["thighs"]],
      ["Beef", ["chili", "ribs"]],
    ]);
    expect(g?.items.map((i) => i.item.text)).toEqual(["stew", "thighs", "chili", "ribs"]);
    // Each part counts its own date order, for the one-column layout on a phone.
    expect(g?.parts?.[2]?.items.map((i) => i.order).toSorted()).toEqual([0, 1]);
  });
});
