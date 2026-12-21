// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The page document's schemas: shared keys, a type's own keys, the layout and its own checks.
import { describe, expect, test } from "vitest";
import { z } from "zod";
import {
  anyPageSchema,
  blockSchema,
  galleryPageSchema,
  idSchema,
  pageSchema,
} from "../../src/schema";
import { daySchema, firstDay, lastDay, precisionOf, yearOf } from "../../src/dates";

const album = pageSchema({ region: z.string() });

/** The problems a document has, as `path: message`. */
const problems = (schema: z.ZodType, doc: unknown): string[] => {
  const r = schema.safeParse(doc);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
};

describe("dates", { tags: ["smoke"] }, () => {
  test("a year, month or day, as written or as YAML reads it", () => {
    expect(daySchema.parse(2019)).toBe("2019");
    expect(daySchema.parse("2017-06")).toBe("2017-06");
    expect(daySchema.parse(new Date("2024-12-23T00:00:00Z"))).toBe("2024-12-23");
    expect(daySchema.safeParse("2024-13").success).toBe(false);
    expect(daySchema.safeParse("Dec 2024").success).toBe(false);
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
  });

  test("ids are short names the layout doesn't use itself", () => {
    expect(idSchema.safeParse("day-at-sea").success).toBe(true);
    for (const bad of ["Day at sea", "day-4", "part-ceremony", "rest", ""])
      expect(idSchema.safeParse(bad).success).toBe(false);
    expect(problems(idSchema, "day-4")).toEqual([
      ': "day-4" is a name the layout uses itself (day-<n>, part-<name>, rest)',
    ]);
  });
});

describe("sections and blocks", { tags: ["sanity"] }, () => {
  const base = { title: "A", date: "2024", region: "x" };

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
      'blocks.4.at: block "e": a page laid out by time needs each block\'s at',
      'blocks.5.type: block "f": runs of media are for written pages; a page laid out by time shows every picture already',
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

describe("other readers of a page document", { tags: ["sanity"] }, () => {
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
