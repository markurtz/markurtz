// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// compose(): every sort, filter, section, anchor and width rule of the page layout.
import type { z } from "zod";
import { describe, expect, test } from "vitest";
import {
  compose,
  passes,
  placeItems,
  placeLook,
  ruleMatches,
  sectionOf,
  unmatched,
  wallTime,
  type ComposeItem,
} from "../../src/compose";
import { galleryPageSchema, type GalleryPage } from "../../src/schema";

/** A layout as written, checked. */
const layout = (doc: Record<string, unknown> = {}): GalleryPage => galleryPageSchema.parse(doc);

/** A picture taken at a local time on a day in December 2024. */
const pic = (
  id: number,
  taken: string | undefined,
  more: Partial<ComposeItem> = {},
): ComposeItem => ({
  id,
  kind: "photo",
  ...(taken && { taken: `2024-12-${taken}-03:00` }),
  ...more,
});

// Three days: 23rd (1, 2), 24th (3, 4, 5), 26th (6); 7 has no time.
const ITEMS: ComposeItem[] = [
  pic(2, "23T15:00:00", {
    name: "Gentoo",
    who: ["Birds|Penguins|Gentoo"],
    place: { town: "Ushuaia", country: "Argentina" },
  }),
  pic(1, "23T09:00:00", {
    name: "Ship",
    what: ["Ship"],
    place: { town: "Ushuaia", country: "Argentina" },
    camera: "Canon EOS R8",
  }),
  pic(3, "24T08:00:00", {
    name: "adelie",
    who: ["Birds|Penguins|Adélie"],
    scene: ["Kayak"],
    text: "adélie kayak",
  }),
  pic(4, "24T12:00:00", {
    name: "Ice",
    kind: "film",
    what: ["Ice"],
    place: { town: "Port Lockroy", country: "Antarctica" },
  }),
  pic(5, "24T18:00:00", { name: "Seal", who: ["Seals"], portrait: true, priority: 3 }),
  pic(6, "26T10:00:00", { name: "Bergs", what: ["Ice"], priority: 2 }),
  pic(7, undefined, { name: "Map" }),
];

/** A laid-out page as lines: each row's id, then its cells by item id or block id. */
const shape = (c: ReturnType<typeof compose>): string[] =>
  c.rows.map(
    (r) =>
      `${r.id}: ${r.cells.map((x) => (x.kind === "item" ? String(x.item.id) : `[${x.block.id}]`)).join(" ")}`,
  );

/** A block as a page document writes it. */
type BlockInput = NonNullable<z.input<typeof galleryPageSchema>["blocks"]>[number];

const text = (id: string, at: BlockInput["at"], width?: 1 | 2 | 3): BlockInput => ({
  id,
  type: "text",
  text: id,
  at,
  ...(width && { width }),
});

describe("days on the rail", { tags: ["smoke"] }, () => {
  test("oldest first: one row a day, numbered from the first, untimed last", () => {
    const c = compose(layout(), ITEMS);
    expect(shape(c)).toEqual(["day-1: 1 2", "day-2: 3 4 5", "day-4: 6", "rest: 7"]);
    expect(c.rows.map((r) => (r.kind === "group" ? r.group : null))).toEqual([
      { day: 1 },
      { day: 2 },
      { day: 4 },
      null,
    ]);
    expect([c.shown, c.total, c.flat]).toEqual([7, 7, false]);
  });

  test("newest first reverses the days and the pictures, untimed still last", () => {
    expect(shape(compose(layout(), ITEMS, { sort: "newest" }))).toEqual([
      "day-4: 6",
      "day-2: 5 4 3",
      "day-1: 2 1",
      "rest: 7",
    ]);
  });

  test("days keep their numbers while a filter hides some", () => {
    expect(shape(compose(layout(), ITEMS, { filters: { what: ["Ice"] } }))).toEqual([
      "day-2: 4",
      "day-4: 6",
    ]);
  });

  test("a day comes from the local wall time, whatever the offset", () => {
    expect(wallTime("2024-12-23T23:30-03:00")).toBe("2024-12-23T23:30:00");
    const c = compose(layout(), [
      { id: 1, kind: "photo", taken: "2024-12-23T23:30:00-03:00" },
      { id: 2, kind: "photo", taken: "2024-12-24T00:10:00+01:00" },
    ]);
    expect(shape(c)).toEqual(["day-1: 1", "day-2: 2"]);
  });

  test("A to Z: one flat grid of pictures and films, no sections or blocks", () => {
    const c = compose(
      layout({
        sections: [{ id: "kayak", rule: { scene: ["Kayak"] } }],
        blocks: [text("hello", { before: 1 })],
      }),
      ITEMS,
      { sort: "az" },
    );
    expect(c.flat).toBe(true);
    expect(shape(c)).toEqual(["rest: 3 6 2 4 7 5 1"]);
    expect(compose(layout(), ITEMS, { sort: "az", words: "nothing" }).rows).toEqual([]);
  });

  test("the map tab: the pictures the filters leave, no rows", () => {
    const c = compose(layout(), ITEMS, { tab: "map", filters: { place: ["Ushuaia"] } });
    expect(c.rows).toEqual([]);
    expect(c.items.map((i) => i.id)).toEqual([1, 2]);
  });
});

/** The items that pass some filters and words. */
const ids = (f: Parameters<typeof passes>[1], words?: string) =>
  ITEMS.filter((i) => passes(i, f, words)).map((i) => i.id);

/** The items a rule takes. */
const m = (rule: Parameters<typeof ruleMatches>[0]) =>
  ITEMS.filter((i) => ruleMatches(rule, i)).map((i) => i.id);

describe("filters and search", { tags: ["smoke"] }, () => {
  test("values in one facet widen, facets narrow, tag levels count", () => {
    expect(ids({ who: ["Birds|Penguins"] })).toEqual([2, 3]);
    expect(ids({ who: ["Birds|Penguins|Gentoo", "Seals"] })).toEqual([2, 5]);
    expect(ids({ who: ["Birds"], place: ["Argentina"] })).toEqual([2]);
    expect(ids({ kind: ["film"] })).toEqual([4]);
    expect(ids({ what: [] })).toHaveLength(7);
    expect(ids({}, "  Kayak  ADÉLIE ")).toEqual([3]);
    expect(ids(undefined, "")).toHaveLength(7);
  });

  test("the count reads n of N", () => {
    const c = compose(layout(), ITEMS, { filters: { place: ["Antarctica", "Ushuaia"] } });
    expect([c.shown, c.total]).toEqual([3, 7]);
  });
});

describe("widths", { tags: ["smoke"] }, () => {
  test("pictures take their priority, portraits at most two; blocks the whole row", () => {
    const alone = compose(layout(), ITEMS).rows.flatMap((row) => row.cells);
    const widths = new Map(
      alone.flatMap((cell) => (cell.kind === "item" ? [[cell.item.id, cell.width] as const] : [])),
    );
    expect(ITEMS.map((item) => widths.get(item.id))).toEqual([1, 1, 1, 1, 2, 2, 1]);
    const c = compose(
      layout({
        blocks: [text("a", { after: 1 }), text("b", { after: 1 }, 1), text("c", { after: 1 }, 2)],
      }),
      ITEMS,
    );
    const day1 = c.rows[0]?.cells ?? [];
    expect(day1.map((x) => x.width)).toEqual([1, 3, 1, 2, 1]);
  });
});

/** Some items' ids, in order. */
const refs = (items: readonly ComposeItem[]): unknown[] => items.map((i) => i.id);

describe("a place block's pictures", { tags: ["sanity"] }, () => {
  const sections = [{ id: "ice", title: "Ice", rule: { what: ["Ice"] } }];
  const block = (places: unknown): Extract<GalleryPage["blocks"][number], { type: "place" }> => {
    const [b] = layout({
      sections,
      blocks: [{ id: "b", type: "place", places, at: { before: 1 } }],
    }).blocks;
    return b as Extract<GalleryPage["blocks"][number], { type: "place" }>;
  };
  const page = layout({ sections });

  test("the page's, the row's or one section's, in the order they were taken", () => {
    // ITEMS lists 2 before 1; the one with no time goes last.
    expect(refs(placeItems(block("page"), page.sections, ITEMS))).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const near = ITEMS.filter((i) => i.id === 6 || i.id === 2);
    expect(refs(placeItems(block("nearby"), page.sections, ITEMS, near))).toEqual([2, 6]);
    // With no row given, the row is the page.
    expect(placeItems(block("nearby"), page.sections, ITEMS)).toHaveLength(ITEMS.length);
    expect(refs(placeItems(block({ section: "ice" }), page.sections, ITEMS))).toEqual([4, 6]);
  });

  test("a block that names its own places reads none from the pictures", () => {
    expect(placeItems(block([{ name: "Ushuaia" }]), page.sections, ITEMS)).toEqual([]);
  });

  test("a look says whether its places are a route and whether it carries a map", () => {
    expect(
      (["line", "text-card", "map-card", "route-line", "route-map"] as const).map((look) => {
        const { route, map } = placeLook(look);
        return `${look}:${route ? " route" : ""}${map ? " map" : ""}`;
      }),
    ).toEqual([
      "line:",
      "text-card:",
      "map-card: map",
      "route-line: route",
      "route-map: route map",
    ]);
  });
});

describe("sections", { tags: ["sanity"] }, () => {
  const sections = [
    { id: "kayak", title: "Kayaking", rule: { scene: ["Kayak"] } },
    { id: "ice", title: "Ice", rule: { what: ["Ice"] } },
    { id: "late-ice", rule: { what: ["Ice"], from: "2024-12-26" } },
  ];

  test("a picture goes to the first section that takes it, and leaves its day", () => {
    const owner = sectionOf(layout({ sections }).sections, ITEMS);
    expect([...owner]).toEqual(
      [
        [2, undefined],
        [3, "kayak"],
        [4, "ice"],
        [6, "ice"],
      ].filter(([, s]) => s) as [number, string][],
    );
    expect(shape(compose(layout({ sections }), ITEMS))).toEqual([
      "day-1: 1 2",
      "kayak: 3",
      "ice: 4 6",
      "day-2: 5",
      "rest: 7",
    ]);
  });

  test("sits by its earliest picture oldest first, by its latest newest first", () => {
    expect(shape(compose(layout({ sections }), ITEMS, { sort: "newest" }))).toEqual([
      "ice: 6 4",
      "day-2: 5",
      "kayak: 3",
      "day-1: 2 1",
      "rest: 7",
    ]);
  });

  test("its span is the days it holds pictures from", () => {
    const row = compose(layout({ sections }), ITEMS).rows.find((r) => r.id === "ice");
    expect(row?.kind === "section" && row.span).toEqual({ first: { day: 2 }, last: { day: 4 } });
  });

  test("a section with no picture left hides, with the blocks at its edges", () => {
    const c = compose(layout({ sections, blocks: [text("about-ice", { start: "ice" })] }), ITEMS, {
      filters: { who: ["Seals"] },
    });
    expect(shape(c)).toEqual(["day-2: 5"]);
    expect(unmatched(layout({ sections }), ITEMS)).toEqual(["late-ice"]);
  });

  test("blocks at a section's start and end", () => {
    const c = compose(
      layout({
        sections,
        blocks: [text("end", { end: "ice" }), text("start", { start: "ice" })],
      }),
      ITEMS,
      { sort: "newest" },
    );
    expect(shape(c)[0]).toBe("ice: [start] 6 4 [end]");
  });

  test("rules by date, time, place, camera, kind, and picked items on top", () => {
    expect(m({ from: "2024-12-24", to: "2024-12-24" })).toEqual([3, 4, 5]);
    expect(m({ from: "2024-12-24T11:00", to: "2024-12-24T18:00" })).toEqual([4, 5]);
    expect(m({ to: "2024-12" })).toEqual([2, 1, 3, 4, 5, 6]);
    expect(m({ from: "2024", places: ["Ushuaia"] })).toEqual([2, 1]);
    expect(m({ camera: ["Canon EOS R8"] })).toEqual([1]);
    expect(m({ kind: "film" })).toEqual([4]);
    expect(m({ items: [7, 1] })).toEqual([1, 7]);
    // Picks are added to what the other parts take, never narrowed by them.
    expect(m({ items: [7], from: "2024-12-26" })).toEqual([6, 7]);
    expect(m({ items: [6], what: ["Ice"] })).toEqual([4, 6]);
  });

  test("a hand pick on top of a rule takes the picture from its day", () => {
    const picked = layout({
      sections: [{ id: "best", rule: { scene: ["Kayak"], items: [1, 7] } }],
    });
    expect(shape(compose(picked, ITEMS))).toEqual([
      "best: 1 3 7",
      "day-1: 2",
      "day-2: 4 5",
      "day-4: 6",
    ]);
  });

  test("Everything else hidden: only the sections show, and timed blocks with them", () => {
    const timed = [text("t", { time: "2024-12-23T10:00" })];
    const hidden = layout({ sections, rest: "hidden", blocks: timed });
    expect(shape(compose(hidden, ITEMS))).toEqual(["kayak: 3", "ice: 4 6"]);
    expect(shape(compose(layout({ rest: "hidden", blocks: timed }), []))).toEqual([]);
  });

  test("a wide section's pictures take the whole row, portraits two columns", () => {
    const wide = layout({
      sections: [{ id: "all", rule: { from: "2024-12-24", to: "2024-12-24" }, look: "wide" }],
    });
    const row = compose(wide, ITEMS).rows.find((r) => r.id === "all");
    expect(row?.cells.map((x) => x.width)).toEqual([3, 3, 2]);
  });

  test("a map section starts with a route map of its places", () => {
    const mapped = layout({ sections: [{ id: "ice", rule: { what: ["Ice"] }, look: "map" }] });
    const row = compose(mapped, ITEMS).rows.find((r) => r.id === "ice");
    expect(row?.cells[0]).toEqual({
      kind: "block",
      width: 3,
      block: {
        id: "ice-map",
        type: "place",
        places: { section: "ice" },
        look: "route-map",
        at: { start: "ice" },
      },
    });
    expect(shape(compose(mapped, ITEMS))).toContain("ice: [ice-map] 4 6");
  });
});

describe("blocks", { tags: ["sanity"] }, () => {
  test("before and after a picture, flipped newest first so they stay between the same two", () => {
    const doc = layout({ blocks: [text("b", { before: 4 }), text("a", { after: 4 })] });
    expect(shape(compose(doc, ITEMS))[1]).toBe("day-2: 3 [b] 4 [a] 5");
    expect(shape(compose(doc, ITEMS, { sort: "newest" }))[1]).toBe("day-2: 5 [a] 4 [b] 3");
  });

  test("a block tied to a picture hides with it", () => {
    const doc = layout({ blocks: [text("b", { before: 4 })] });
    expect(shape(compose(doc, ITEMS, { filters: { kind: ["photo"] } }))[1]).toBe("day-2: 3 5");
  });

  test("a block at a time sits among its day's pictures and stays while the day shows any", () => {
    const doc = layout({
      blocks: [
        text("noon", { time: "2024-12-24T12:00" }),
        text("dawn", { time: "2024-12-23T05:00" }),
        text("later", { time: "2024-12-25T09:00" }),
      ],
    });
    expect(shape(compose(doc, ITEMS))).toEqual([
      "day-1: [dawn] 1 2",
      "day-2: 3 4 [noon] 5 [later]",
      "day-4: 6",
      "rest: 7",
    ]);
    expect(shape(compose(doc, ITEMS, { filters: { who: ["Seals"] } }))).toEqual([
      "day-2: [noon] 5 [later]",
    ]);
    expect(shape(compose(doc, ITEMS, { filters: { what: ["Ship"] } }))).toEqual([
      "day-1: [dawn] 1",
    ]);
  });

  test("a block before its day's first picture stays in its own day", () => {
    const doc = layout({ blocks: [text("early", { time: "2024-12-24T07:00" })] });
    expect(shape(compose(doc, ITEMS))[1]).toBe("day-2: [early] 3 4 5");
    expect(shape(compose(doc, ITEMS, { filters: { who: ["Seals"] } }))).toEqual([
      "day-2: [early] 5",
    ]);
  });

  test("a time page with only blocks at times: a row per day, until a filter is on", () => {
    const doc = layout({
      blocks: [
        text("second", { time: "2024-12-26T08:00" }),
        text("first", { time: "2024-12-24T07:00" }),
        text("also", { time: "2024-12-24T09:00" }),
        text("tied", { after: 3 }),
      ],
    });
    expect(shape(compose(doc, []))).toEqual(["day-1: [first] [also]", "day-3: [second]"]);
    expect(shape(compose(doc, [], { sort: "newest" }))).toEqual([
      "day-3: [second]",
      "day-1: [also] [first]",
    ]);
    expect(compose(doc, [], { words: "x" }).rows).toEqual([]);
    expect(compose(doc, [], { filters: { kind: ["film"] } }).rows).toEqual([]);
    expect(compose(layout(), [], { filters: { kind: [] } }).rows).toEqual([]);
  });
});

/** A client photo taken at a time on the wedding day, in a part. */
const part = (
  id: string,
  time: string,
  p?: string,
  more: Partial<ComposeItem> = {},
): ComposeItem => ({
  id,
  kind: "photo",
  taken: `2026-06-06T${time}`,
  ...(p && { part: p }),
  ...more,
});

describe("a client gallery's parts", { tags: ["sanity"] }, () => {
  const photos = [
    part("a1", "10:00:00", "prep"),
    part("a2", "11:00:00", "prep"),
    part("b1", "14:00:00", "ceremony", { scene: ["Vows"] }),
    part("b2", "14:30:00", "ceremony"),
    part("c1", "19:00:00", "reception"),
    part("c2", "21:00:00", "reception", { scene: ["Toasts"] }),
    part("z1", "22:00:00"),
  ];
  const rail = { parts: ["prep", "ceremony", "reception"] };

  test("rows by part in the gallery's order, sections between them by time", () => {
    const doc = layout({
      sections: [
        { id: "vows", rule: { scene: ["Vows"] } },
        { id: "toasts", rule: { scene: ["Toasts"] } },
      ],
    });
    expect(shape(compose(doc, photos, { rail }))).toEqual([
      "part-prep: a1 a2",
      "vows: b1",
      "part-ceremony: b2",
      "part-reception: c1",
      "toasts: c2",
      "rest: z1",
    ]);
    expect(shape(compose(doc, photos, { rail, sort: "newest" }))).toEqual([
      "toasts: c2",
      "part-reception: c1",
      "part-ceremony: b2",
      "vows: b1",
      "part-prep: a2 a1",
      "rest: z1",
    ]);
    const vows = compose(doc, photos, { rail }).rows[1];
    expect(vows?.kind === "section" && vows.span).toEqual({
      first: { part: "ceremony" },
      last: { part: "ceremony" },
    });
  });

  test("newest first, a section of no time still comes after the parts and the timed sections", () => {
    const doc = layout({
      sections: [
        { id: "vows", rule: { scene: ["Vows"] } },
        { id: "loose", rule: { scene: ["Loose"] } },
      ],
    });
    const untimed: ComposeItem = { id: "u1", kind: "photo", scene: ["Loose"] };
    expect(shape(compose(doc, [...photos, untimed], { rail, sort: "newest" }))).toEqual([
      "part-reception: c2 c1",
      "part-ceremony: b2",
      "vows: b1",
      "part-prep: a2 a1",
      "loose: u1",
      "rest: z1",
    ]);
  });

  test("only keeps what an outside filter leaves, and counts as a filter", () => {
    const doc = layout({ sections: [{ id: "vows", rule: { scene: ["Vows"] } }] });
    const c = compose(doc, photos, { rail, only: new Set(["a2", "b1"]) });
    expect(shape(c)).toEqual(["part-prep: a2", "vows: b1"]);
    expect([c.shown, c.total]).toEqual([2, photos.length]);
    const timed = layout({
      blocks: [{ id: "hello", type: "note", text: "Hi", at: { time: "2026-06-14T09:00" } }],
    });
    expect(compose(timed, [], { only: new Set() }).rows).toEqual([]);
    expect(compose(timed, []).rows).toHaveLength(1);
  });

  test("a section of untimed photos follows the parts", () => {
    const doc = layout({ sections: [{ id: "misc", rule: { items: ["u1"] } }] });
    expect(
      shape(
        compose(doc, [...photos.slice(0, 2), { id: "u1", kind: "photo", part: "prep" }], { rail }),
      ),
    ).toEqual(["part-prep: a1 a2", "misc: u1"]);
  });
});

describe("a written page", { tags: ["sanity"] }, () => {
  const doc = layout({
    flow: "written",
    sections: [
      { id: "why", title: "Why" },
      { id: "empty" },
      { id: "words-only", text: "Just words." },
    ],
    blocks: [
      { id: "opening", type: "text", text: "Hi" },
      { id: "chart", type: "media", items: [1, 2] },
      { id: "why-words", type: "text", text: "Because", at: { end: "why" } },
      { id: "why-first", type: "note", text: "First", at: { start: "why" } },
      { id: "why-second", type: "text", text: "Second", at: { start: "why" } },
      { id: "why-pics", type: "media", items: [3, 9], width: 2, at: { end: "why" } },
    ],
  });

  test("blocks before the first section, then each section's starts and ends, each as written; the rest at the end", () => {
    const c = compose(doc, ITEMS);
    expect(shape(c)).toEqual([
      "lead: [opening] 1 2",
      "why: [why-first] [why-second] [why-words] 3",
      "words-only: ",
      "rest: 4 5 6 7",
    ]);
    expect(unmatched(doc, ITEMS)).toEqual([]);
    expect(c.rows[1]?.kind === "section" && c.rows[1].span).toBe(null);
    expect(c.rows[1]?.cells.at(-1)?.width).toBe(2);
    const tall = compose(
      layout({ flow: "written", blocks: [{ id: "m", type: "media", items: [5, 1], width: 3 }] }),
      ITEMS,
    );
    expect(tall.rows[0]?.cells.map((x) => x.width)).toEqual([2, 3]);
  });

  test("filters thin its runs of media; newest first turns the rest around", () => {
    expect(
      shape(compose(doc, ITEMS, { sort: "newest", filters: { what: ["Ice", "Ship"] } })),
    ).toEqual([
      "lead: [opening] 1",
      "why: [why-first] [why-second] [why-words]",
      "words-only: ",
      "rest: 6 4",
    ]);
    expect(shape(compose(layout({ flow: "written" }), []))).toEqual([]);
  });

  test("a section's hand picks follow what is written in it, by time; a wide one spans the row", () => {
    const picks = layout({
      flow: "written",
      sections: [
        { id: "why", title: "Why", rule: { items: [6, 3, 1] }, look: "wide" },
        { id: "where", title: "Where", look: "map" },
      ],
      blocks: [
        { id: "chart", type: "media", items: [1], at: { end: "why" } },
        { id: "w", type: "text", text: "Words", at: { end: "why" } },
      ],
    });
    const c = compose(picks, ITEMS);
    expect(shape(c)).toEqual(["why: 1 [w] 3 6", "where: [where-map]", "rest: 2 4 5 7"]);
    expect(c.rows[0]?.cells.map((x) => x.width)).toEqual([3, 3, 3, 3]);
    expect(shape(compose(picks, ITEMS, { sort: "newest" }))[0]).toBe("why: 1 [w] 6 3");
    expect(shape(compose({ ...picks, rest: "hidden" }, ITEMS))).toEqual([
      "why: 1 [w] 3 6",
      "where: [where-map]",
    ]);
  });
});

describe("newest first keeps pictures with no time last", { tags: ["sanity"] }, () => {
  test("the pictures a view leaves, in its order, end with the untimed ones", () => {
    const c = compose(layout(), ITEMS, { sort: "newest" });
    expect(c.items.map((i) => i.id)).toEqual([6, 5, 4, 3, 2, 1, 7]);
    expect(compose(layout(), ITEMS).items.map((i) => i.id)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  test("a section that mixes timed and untimed pictures keeps the untimed ones last", () => {
    const mixed = layout({ sections: [{ id: "s", rule: { items: [1, 2, 7] } }] });
    expect(shape(compose(mixed, ITEMS, { sort: "newest" }))).toContain("s: 2 1 7");
    expect(shape(compose(mixed, ITEMS))).toContain("s: 1 2 7");
  });

  test("a written page's picks and its rest keep the untimed ones last", () => {
    const doc = layout({
      flow: "written",
      sections: [{ id: "picks", rule: { items: [7, 1, 2] } }],
    });
    expect(shape(compose(doc, ITEMS, { sort: "newest" }))).toEqual([
      "picks: 2 1 7",
      "rest: 6 5 4 3",
    ]);
    const rest = layout({ flow: "written" });
    expect(shape(compose(rest, ITEMS, { sort: "newest" }))).toEqual(["rest: 6 5 4 3 2 1 7"]);
  });
});
