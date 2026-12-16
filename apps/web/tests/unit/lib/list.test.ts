// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A list's groups, jump marks, filter counts and the data attributes its script reads.
import {
  NAME,
  OWN,
  TIME,
  filterGroups,
  groupId,
  isYear,
  itemAttrs,
  letterOf,
  sortGroups,
  sortKeys,
  sortMarks,
  sortNames,
  timelineGroups,
  viewCls,
  yearMarks,
  type ListItem,
  type SortKey,
} from "../../../src/lib/list";

/** A list item with only what these helpers read. */
const item = (
  year: number,
  facets: Record<string, string[]> = {},
  text = "An item",
  more: Partial<ListItem> = {},
): ListItem => ({ year, text, name: text, facets, ...more }) as unknown as ListItem;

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
  test("year, lower-case text, each sort's place and each facet as slugs", () => {
    expect(
      itemAttrs(item(2024, { topic: ["Model Compression", "AI"] }, "Sparse **LLMs**"), {
        new: { group: 2024, label: "2024", rank: 3 },
      }),
    ).toEqual({
      "data-item": "",
      "data-year": "2024",
      "data-text": "sparse **llms**",
      "data-k-new": "2024 3",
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

describe("letterOf and groupId", { tags: ["sanity"] }, () => {
  test.each([
    ["deepsparse", "D"],
    ["Émile's table", "E"],
    ["**Bold** title", "B"],
    ["3D printed bin", "#"],
    ["", "#"],
  ])("%s files under %s", (name, want) => {
    expect(letterOf(name)).toBe(want);
  });

  test("a year's anchor is y- and the year, any other's g- and its words", () => {
    expect([groupId("2024"), groupId("10k+ stars"), groupId("Breakfast")]).toEqual([
      "y-2024",
      "g-10k-stars",
      "g-breakfast",
    ]);
  });
});

const own = (group: number, label: string, rank: number): SortKey => ({ group, label, rank });
const mains = (rank: number): SortKey => ({ group: 9, label: "Mains", rank });

describe("sortKeys, sortGroups, sortNames and sortMarks", { tags: ["sanity"] }, () => {
  const items = [
    item(2024, {}, "speculators", { own: own(1000, "1k+", -1022) }),
    item(2024, {}, "guidellm", { own: own(1000, "1k+", -1855) }),
    item(2021, {}, "deepsparse", { own: own(1000, "1k+", -3152) }),
    item(2016, {}, "Shops", { time: { group: 0, label: "2015–2016" } }),
  ];
  const keys = sortKeys(items);

  test("time groups by year in the order given, an item's own time group where it has one", () => {
    expect(sortGroups(items, keys, TIME).map((g) => [g.label, g.items.map((i) => i.name)])).toEqual(
      [
        ["2024", ["speculators", "guidellm"]],
        ["2021", ["deepsparse"]],
        ["2015–2016", ["Shops"]],
      ],
    );
  });

  test("A to Z groups by letter, A first, each in name order", () => {
    expect(sortGroups(items, keys, NAME).map((g) => [g.label, g.items.map((i) => i.name)])).toEqual(
      [
        ["D", ["deepsparse"]],
        ["G", ["guidellm"]],
        ["S", ["Shops", "speculators"]],
      ],
    );
  });

  test("the own sort uses each item's own key; one without it has none", () => {
    expect(keys[3]).not.toHaveProperty(OWN);
    const groups = sortGroups(items.slice(0, 3), keys.slice(0, 3), OWN);
    expect(groups.map((g) => [g.id, g.items.map((i) => i.name)])).toEqual([
      ["g-1k", ["deepsparse", "guidellm", "speculators"]],
    ]);
  });

  test("names map each group's number to its heading; marks spread over the groups", () => {
    expect(sortNames(keys, TIME)).toEqual({ "2024": "2024", "2021": "2021", "0": "2015–2016" });
    const marks = sortMarks(sortGroups(items, keys, TIME));
    expect(marks.map((m) => [m.id, m.at, m.n])).toEqual([
      ["y-2024", 0, 2],
      ["y-2021", 0.5, 1],
      ["g-2015-2016", 1, 1],
    ]);
    expect(sortMarks(sortGroups(items.slice(0, 1), keys, TIME))[0]?.at).toBe(0);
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

describe("filterGroups", { tags: ["sanity"] }, () => {
  test("groups options by param in first-seen order, counts each, drops empty options and groups", () => {
    const items = [
      item(2024, { kind: ["Paper"], role: ["neural-magic"] }),
      item(2023, { kind: ["Patent"] }),
      item(2022),
    ];
    expect(
      filterGroups(
        items,
        [
          ["role", "neural-magic", "Neural Magic"],
          ["kind", "Paper", "Papers"],
          ["kind", "Patent", "Patents"],
          ["kind", "Report", "Reports"],
          ["lang", "Rust", "Rust"],
        ],
        { role: "Built at" },
        { role: "Built at {value}" },
      ),
    ).toEqual([
      {
        param: "role",
        label: "Built at",
        chip: "Built at {value}",
        options: [{ value: "neural-magic", label: "Neural Magic", n: 1 }],
      },
      {
        param: "kind",
        label: "kind",
        chip: "{value}",
        options: [
          { value: "paper", label: "Papers", n: 1 },
          { value: "patent", label: "Patents", n: 1 },
        ],
      },
    ]);
  });
});

/** An item in a sub-group. */
const sub = (year: number, label: string, rank: number, text = label): ListItem =>
  ({ ...item(year, {}, text), sub: { label, rank } }) as ListItem;

describe("timelineGroups", { tags: ["sanity"] }, () => {
  test("a list without sub-groups has no parts, its items in the sort's order", () => {
    const items = [
      item(2024, {}, "a"),
      item(2024, {}, "b"),
      item(2023, {}, "c"),
      item(2023, {}, "d"),
    ];
    const groups = timelineGroups(items, sortKeys(items), TIME, "{from} to {to}");
    expect(groups.map((g) => [g.label, g.id])).toEqual([
      ["2024", "y-2024"],
      ["2023", "y-2023"],
    ]);
    for (const g of groups) expect(g).not.toHaveProperty("parts");
  });

  test("under a sort with sub-groups, a group's items sort by sub-group, each part headed by its label, those without one first", () => {
    const items = [
      { ...sub(2020, "Beef", 1, "chili"), own: mains(0) },
      { ...sub(2021, "Chicken", 0, "thighs"), own: mains(1) },
      { ...item(2022, {}, "stew"), own: mains(2) },
      { ...sub(2023, "Beef", 1, "ribs"), own: mains(3) },
    ];
    const keys = sortKeys(items);
    const groups = timelineGroups(items, keys, OWN, "{to} · {from}", true);
    expect(groups).toHaveLength(1);
    const [g] = groups;
    expect([g?.label, g?.id]).toEqual(["Mains", "g-mains"]);
    expect(g?.parts?.map((p) => [p.label, p.items.map((i) => i.item.text)])).toEqual([
      [undefined, ["stew"]],
      ["Chicken", ["thighs"]],
      ["Beef", ["chili", "ribs"]],
    ]);
    expect(g?.items.map((i) => i.item.text)).toEqual(["stew", "thighs", "chili", "ribs"]);
    // Each part counts its own order, for the one-column layout on a phone.
    expect(g?.parts?.[2]?.items.map((i) => i.order).toSorted()).toEqual([0, 1]);
    // The same items under time have no parts.
    expect(timelineGroups(items, keys, TIME, "{from} to {to}")[0]).not.toHaveProperty("parts");
  });
});
