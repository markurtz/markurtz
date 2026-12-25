// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The page document's schemas: shared keys, a type's own keys, the layout and its own checks.
import { describe, expect, test } from "vitest";
import { z } from "zod";
import {
  anyPageSchema,
  blockSchema,
  daySchema,
  gearBlockSchema,
  galleryPageSchema,
  idSchema,
  pageSchema,
} from "../../src/schema";
import { firstDay, lastDay, precisionOf, yearOf } from "../../src/dates";

const album = pageSchema({ region: z.string() });
/** A type whose own key narrows a layout key. */
const post = pageSchema({ flow: z.literal("written").default("written") });

/** The problems a document has, as `path: message`. */
const problems = (schema: z.ZodType, doc: unknown): string[] => {
  const r = schema.safeParse(doc);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
};

/** Whether a gallery page with one section of this rule is accepted. */
const ruleTakes = (r: Record<string, unknown>) =>
  galleryPageSchema.safeParse({ sections: [{ id: "s", rule: r }] }).success;

describe("dates", { tags: ["smoke"] }, () => {
  test("a year, month or day, as written or as YAML reads it", () => {
    expect(daySchema.parse(2019)).toBe("2019");
    expect(daySchema.parse("2017-06")).toBe("2017-06");
    expect(daySchema.parse(new Date("2024-12-23T00:00:00Z"))).toBe("2024-12-23");
    expect(daySchema.safeParse("2024-13").success).toBe(false);
    expect(daySchema.safeParse("Dec 2024").success).toBe(false);
  });

  test("a day the calendar doesn't have, or a Date that holds no time, is refused", () => {
    expect(daySchema.safeParse("2024-02-29").success).toBe(true);
    expect(daySchema.safeParse("2023-02-29").success).toBe(false);
    expect(daySchema.safeParse("2024-04-31").success).toBe(false);
    expect(daySchema.safeParse(new Date("nope")).success).toBe(false);
    expect(ruleTakes({ from: "2024-02-30" })).toBe(false);
    expect(ruleTakes({ to: "2024-06-31T10:00" })).toBe(false);
    expect(ruleTakes({ from: new Date("nope") })).toBe(false);
    expect(ruleTakes({ from: "2024-02-29T10:00" })).toBe(true);
  });

  test("how exact, its year, and the days it covers", () => {
    expect(["2019", "2017-06", "2024-12-23"].map(precisionOf)).toEqual(["year", "month", "day"]);
    expect(yearOf("2017-06")).toBe(2017);
    expect(["2019", "2017-06", "2024-12-23"].map(firstDay)).toEqual([
      "2019-01-01",
      "2017-06-01",
      "2024-12-23",
    ]);
    expect(["2019", "2024-02", "2017-06", "2024-12-23"].map(lastDay)).toEqual([
      "2019-12-31",
      "2024-02-29",
      "2017-06-30",
      "2024-12-23",
    ]);
  });
});

describe("a page document", { tags: ["smoke"] }, () => {
  test("a type's own key narrows a layout key of the same name", () => {
    expect(post.parse({ title: "A post", date: "2024" }).flow).toBe("written");
    expect(problems(post, { title: "A post", date: "2024", flow: "time" })).toHaveLength(1);
  });

  test("the shared keys, the type's own and the layout, with their defaults", () => {
    const doc = album.parse({
      title: "Antarctica",
      summary: "Kayaking with penguins.",
      date: new Date("2024-12-23T00:00:00Z"),
      until: "2025-01-03",
      region: "Polar",
      top: { layout: "behind", covers: [3, 1] },
      intro: "Ending 2024 in Antarctica…",
    });
    expect(doc).toMatchObject({
      date: "2024-12-23",
      flow: "time",
      sections: [],
      blocks: [],
      top: { covers: [3, 1] },
    });
  });

  test("refuses unknown keys, a type's missing key and an end before the start", () => {
    expect(problems(album, { title: "A", date: "2024", region: "x", color: "red" })).toEqual([
      ': Unrecognized key: "color"',
    ]);
    expect(problems(album, { title: "A", date: "2024" })).toHaveLength(1);
    expect(problems(album, { title: "A", date: "2024-05", until: "2024-04", region: "x" })).toEqual(
      ["until: until is before date"],
    );
    // Mixed precision: a span is backwards only when its last day is before its first.
    const span = (date: string, until: string) =>
      problems(album, { title: "A", date, until, region: "x" });
    expect(span("2024-06", "2024")).toEqual([]);
    expect(span("2024-06-15", "2024-06")).toEqual([]);
    expect(span("2024", "2024-03")).toEqual([]);
    expect(span("2024", "2023-12")).toEqual(["until: until is before date"]);
    expect(span("2024-06", "2023")).toEqual(["until: until is before date"]);
  });

  test("ids are short names the layout doesn't use itself", () => {
    expect(idSchema.safeParse("day-at-sea").success).toBe(true);
    for (const bad of ["Day at sea", "day-4", "part-ceremony", "lead", "rest", ""])
      expect(idSchema.safeParse(bad).success).toBe(false);
    expect(problems(idSchema, "day-4")).toEqual([
      ': "day-4" is a name the layout uses itself (day-<n>, part-<name>, lead, rest)',
    ]);
  });
});

/** A run of gear with this many groups. */
const run = (groups: number) => ({
  id: "g",
  type: "gear",
  name: "Cameras",
  summary: "What I shoot with.",
  groups: Array.from({ length: groups }, (_, i) => ({ name: `G${i}`, items: [{ name: "x" }] })),
});

describe("sections and blocks", { tags: ["sanity"] }, () => {
  const base = { title: "A", date: "2024", region: "x" };
  /** The problems of a page with one hand-added place, with no pin, drawn in this look. */
  const placed = (look: string) =>
    problems(album, {
      ...base,
      blocks: [
        { id: "p", type: "place", places: [{ name: "Port Lockroy" }], look, at: { after: 1 } },
      ],
    });

  test("a run of gear has at most five groups, as Toolkit draws them", () => {
    expect(problems(gearBlockSchema, run(5))).toEqual([]);
    expect(problems(gearBlockSchema, run(6))).toEqual([
      "groups: Too big: expected array to have <=5 items",
    ]);
  });

  test("a rule needs a part; times and days both read", () => {
    expect(
      problems(album, { ...base, sections: [{ id: "a", rule: {} }] }).map((p) =>
        p.replace(/^sections\.0\.rule: /, ""),
      ),
    ).toEqual(["a rule needs at least one part"]);
    const doc = album.parse({
      ...base,
      sections: [
        {
          id: "sea",
          title: "At sea",
          rule: { from: new Date("2024-12-24T08:00:00Z"), to: "2024-12-25", kind: "photo" },
        },
      ],
    });
    expect(doc.sections[0]?.rule).toEqual({
      from: "2024-12-24T08:00:00",
      to: "2024-12-25",
      kind: "photo",
    });
  });

  test("each block type takes its own keys, a place block looks like a line by default", () => {
    expect(
      blockSchema.parse({
        id: "p",
        type: "place",
        places: "page",
        at: { time: "2024-12-24T10:00" },
      }),
    ).toMatchObject({ look: "line" });
    expect(blockSchema.safeParse({ id: "t", type: "text", text: "x", look: "line" }).success).toBe(
      false,
    );
    expect(blockSchema.safeParse({ id: "t", type: "photo", text: "x" }).success).toBe(false);
  });

  test("ids once each, sections that exist, pins on hand-added places, at in time pages", () => {
    expect(
      problems(album, {
        ...base,
        sections: [{ id: "sea", rule: { kind: "film" } }],
        blocks: [
          { id: "sea", type: "text", text: "x", at: { start: "sea" } },
          { id: "b", type: "note", text: "x", at: { end: "land" } },
          { id: "c", type: "place", places: { section: "land" }, at: { after: 2 } },
          {
            id: "d",
            type: "place",
            places: [{ name: "Ushuaia", pin: [-54.8, -68.3] }, { name: "Port Lockroy" }],
            look: "map-card",
            at: { before: 1 },
          },
          { id: "e", type: "text", text: "x" },
          { id: "f", type: "media", items: [1], at: { after: 1 } },
          { id: "g", type: "place", places: { section: "sea" }, at: { start: "sea" } },
        ],
      }),
    ).toEqual([
      'blocks.0.id: "sea" is used twice',
      'blocks.1.at: block "b": there is no section "land"',
      'blocks.2.places: block "c": there is no section "land"',
      'blocks.3.places.1.pin: block "d": the place "Port Lockroy" needs its pin',
      "blocks.4.at: a page laid out by time places each row: under a section, or by after, before or time",
      "blocks.5.type: a run of media is for a page laid out as written; a page laid out by time shows every picture already",
    ]);
  });

  test("a place added by hand needs its pin on a map, and not in a line or a card", () => {
    for (const look of ["line", "route-line", "text-card"]) expect(placed(look)).toEqual([]);
    for (const look of ["map-card", "route-map"])
      expect(placed(look)).toEqual([
        'blocks.0.places.0.pin: block "p": the place "Port Lockroy" needs its pin',
      ]);
  });

  test("a written page refuses rules, ties to pictures and times, and a picture in two runs", () => {
    expect(
      problems(album, {
        ...base,
        flow: "written",
        sections: [{ id: "why", rule: { kind: "photo" } }],
        blocks: [
          { id: "a", type: "text", text: "x", at: { before: 1 } },
          { id: "b", type: "media", items: [1, 2] },
          { id: "c", type: "media", items: [2], at: { time: "2024-01-01T10:00" } },
        ],
      }),
    ).toEqual([
      'sections.0.rule.kind: section "why": a written page\'s sections hold what is written into them and the pictures they pick by hand (items), so they take no other rule',
      'blocks.0.at: block "a": a written page\'s blocks sit in order, or at the start or end of a section',
      'blocks.2.items: block "c": 2 is in another run of media already',
      'blocks.2.at: block "c": a written page\'s blocks sit in order, or at the start or end of a section',
    ]);
  });

  test("a time page needs each section's rule, and a rule that ends after it starts", () => {
    expect(
      problems(album, {
        ...base,
        sections: [
          { id: "a", title: "A" },
          { id: "b", rule: { from: "2024-12-25", to: "2024-12-24T23:00" } },
          { id: "c", rule: { from: "2024-12-25T10:00", to: "2024-12-25" } },
          { id: "d", rule: { from: "2024-12-25T10:00", to: "2024-12-25T09:00" } },
        ],
      }),
    ).toEqual([
      'sections.0.rule: section "a": a page laid out by time needs each section\'s rule',
      'sections.1.rule.to: section "b": its rule ends before it starts',
      'sections.3.rule.to: section "d": its rule ends before it starts',
    ]);
  });

  test("covers once each; a plain top keeps them for the card and the link preview", () => {
    expect(problems(album, { ...base, top: { layout: "plain", covers: [1, 1] } })).toEqual([
      "top.covers: a cover is named twice",
    ]);
    expect(problems(album, { ...base, top: { layout: "plain", covers: [1] } })).toEqual([]);
  });

  test("a written page's blocks with no place come before any in a section", () => {
    expect(
      problems(album, {
        ...base,
        flow: "written",
        sections: [{ id: "why" }],
        blocks: [
          { id: "a", type: "text", text: "x" },
          { id: "b", type: "text", text: "x", at: { end: "why" } },
          { id: "c", type: "text", text: "x", at: { start: "why" } },
          { id: "d", type: "text", text: "x" },
        ],
      }),
    ).toEqual([
      'blocks.3: block "d": it has no place but follows block "b" in a section, and blocks with no place lead the page: move it up, or put it at the start or end of a section',
    ]);
  });

  test("a bare day reads as that day whichever YAML reader read it", () => {
    const rule = (from: unknown, to: unknown) =>
      album.parse({ ...base, sections: [{ id: "s", rule: { from, to } }] }).sections[0]?.rule;
    expect(rule(new Date("2024-12-28T00:00:00Z"), new Date("2024-12-28T00:00:00Z"))).toEqual({
      from: "2024-12-28",
      to: "2024-12-28",
    });
    expect(rule("2024-12-28", new Date("2024-12-28T18:30:00Z"))).toEqual({
      from: "2024-12-28",
      to: "2024-12-28T18:30:00",
    });
    expect(rule(2024, "2024-12")).toEqual({ from: "2024", to: "2024-12" });
    expect(problems(album, { ...base, sections: [{ id: "s", rule: { from: "soon" } }] })).toEqual([
      "sections.0.rule.from: a day or a local time, such as 2024-12-28 or 2024-12-28T09:25",
    ]);
  });

  test("a written page's blocks need no at", () => {
    expect(
      problems(album, {
        ...base,
        flow: "written",
        blocks: [
          { id: "a", type: "text", text: "x" },
          { id: "b", type: "media", items: [1, 2], caption: "Two" },
        ],
      }),
    ).toEqual([]);
  });
});

/** A client gallery page's problems with one section of this title. */
const titled = (title: string) =>
  problems(galleryPageSchema, { sections: [{ id: "s", title, rule: { from: "2024-01-01" } }] });

describe("other readers of a page document", { tags: ["sanity"] }, () => {
  test("a client gallery's section takes no title of spaces alone", () => {
    expect(titled("Day one")).toEqual([]);
    expect(titled("   ")).toEqual([
      "sections.0.title: Too small: expected string to have >=1 characters",
    ]);
  });

  test("any page keeps its type's keys as they are, and still checks the layout", () => {
    expect(anyPageSchema.parse({ title: "A", date: "2024", region: "x" })).toMatchObject({
      region: "x",
    });
    expect(
      problems(anyPageSchema, {
        title: "A",
        date: "2024",
        blocks: [{ id: "a", type: "text", text: "x" }],
      }),
    ).toHaveLength(1);
  });

  test("a client gallery's page document has the layout alone, its photos by id", () => {
    expect(
      galleryPageSchema.parse({
        intro: "Welcome!",
        top: { covers: ["img-0412"] },
        blocks: [{ id: "toast", type: "note", text: "The toasts", at: { before: "img-0420" } }],
      }),
    ).toMatchObject({ flow: "time", sections: [] });
    expect(galleryPageSchema.safeParse({ title: "A" }).success).toBe(false);
    expect(
      problems(galleryPageSchema, { blocks: [{ id: "a", type: "note", text: "x" }] }),
    ).toHaveLength(1);
  });
});

describe("times and ids the layout checks", { tags: ["sanity"] }, () => {
  const base = { title: "A", date: "2024", region: "x" };

  test("a rule from and to the same moment, written to the minute and to the second, is no problem", () => {
    expect(
      problems(album, {
        ...base,
        sections: [
          { id: "a", rule: { from: "2024-12-25T10:00:00", to: "2024-12-25T10:00" } },
          { id: "b", rule: { from: "2024-12-25T10:00", to: "2024-12-25T10:00:00" } },
          { id: "c", rule: { from: "2024-12-25T10:00:01", to: "2024-12-25T10:00" } },
        ],
      }),
    ).toEqual(['sections.2.rule.to: section "c": its rule ends before it starts']);
  });

  test("a rule's time is one the clock and the calendar have", () => {
    const told = problems(album, {
      ...base,
      sections: [
        { id: "a", rule: { from: "2024-13-15T99:99:99" } },
        { id: "b", rule: { from: "2024-02-30T10:00" } },
      ],
    });
    expect(told.map((line) => line.split(":")[0])).toEqual([
      "sections.0.rule.from",
      "sections.1.rule.from",
    ]);
  });

  test("a section with the map look keeps its map's id for itself", () => {
    expect(
      problems(album, {
        ...base,
        sections: [{ id: "bay", look: "map", rule: { places: ["Bay"] } }],
        blocks: [{ id: "bay-map", type: "text", text: "x", at: { start: "bay" } }],
      }),
    ).toEqual(['blocks.0.id: "bay-map" is used twice']);
  });
});

describe("cards and cook blocks", { tags: ["sanity"] }, () => {
  const page = pageSchema({});
  const told = (block: Record<string, unknown>): string[] => {
    const r = page.safeParse({
      title: "T",
      date: 2024,
      flow: "written",
      blocks: [{ id: "b", ...block }],
    });
    return r.success ? [] : r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
  };

  test("cards are picked by hand or come from a kind, never both, and only a kind's take a rule", () => {
    expect(told({ type: "cards", pick: [{ path: "/studio" }] })).toEqual([]);
    expect(
      told({ type: "cards", from: "software", filters: ["lang"], where: { pin: true }, limit: 3 }),
    ).toEqual([]);
    expect(told({ type: "cards" })).not.toEqual([]);
    expect(told({ type: "cards", pick: [{ path: "/studio" }], from: "software" })).not.toEqual([]);
    for (const extra of [{ filters: ["lang"] }, { where: { pin: true } }, { limit: 3 }])
      expect([extra, told({ type: "cards", pick: [{ path: "/studio" }], ...extra })]).not.toEqual([
        extra,
        [],
      ]);
    expect(told({ type: "cards", from: "software", limit: 0 })).not.toEqual([]);
  });

  test("a cook block names one of the page's Cooklang files", () => {
    expect(told({ type: "cook", file: "recipe" })).toEqual([]);
    expect(told({ type: "cook", file: "guide" })).toEqual([]);
    expect(told({ type: "cook", file: "notes" })).not.toEqual([]);
    expect(told({ type: "cook" })).not.toEqual([]);
  });
});
