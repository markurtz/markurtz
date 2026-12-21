// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What a laid-out page's rail rows say: a day, the days a section spans, a part, and how many
// photos and films each shows.
import { describe, expect, test } from "vitest";
import type { Cell, Row } from "@markurtz/page-format/compose";
import { railLabel, railSub, type RailWords } from "../../../src/lib/page-rows";

const WORDS: RailWords = {
  day: "Day {n}",
  days: "Day {from}–{to}",
  undated: "Undated",
  photo: "{n} photo",
  photos: "{n} photos",
  film: "{n} film",
  films: "{n} films",
};
const item = (kind: "photo" | "film"): Cell => ({ kind: "item", item: { id: 1, kind }, width: 1 });
const section = (span: (Row & { kind: "section" })["span"], title?: string): Row => ({
  kind: "section",
  id: "s",
  section: { id: "s", ...(title && { title }) },
  span,
  cells: [],
});

describe("rail rows", { tags: ["sanity"] }, () => {
  test("a day, a part by its name, and a row of no group", () => {
    const row = (group: Extract<Row, { kind: "group" }>["group"]): Row => ({
      kind: "group",
      id: "x",
      group,
      cells: [],
    });
    expect(railLabel(row({ day: 4 }), WORDS)).toBe("Day 4");
    expect(railLabel(row({ part: "vows" }), WORDS, { vows: "The vows" })).toBe("The vows");
    expect(railLabel(row({ part: "toast" }), WORDS)).toBe("toast");
    expect(railLabel(row(null), WORDS)).toBe("Undated");
  });

  test("a section by the days or parts it spans, else its title", () => {
    expect(railLabel(section({ first: { day: 4 }, last: { day: 5 } }), WORDS)).toBe("Day 4–5");
    expect(railLabel(section({ first: { day: 4 }, last: { day: 4 } }), WORDS)).toBe("Day 4");
    expect(
      railLabel(section({ first: { part: "a" }, last: { part: "b" } }), WORDS, { a: "A", b: "B" }),
    ).toBe("A–B");
    expect(railLabel(section(null, "Later"), WORDS)).toBe("Later");
    expect(railLabel(section({ first: null, last: null }), WORDS)).toBe("Undated");
  });

  test("how many photos and films a row shows", () => {
    const row = (cells: Cell[]): Row => ({ kind: "group", id: "x", group: null, cells });
    expect(railSub(row([item("photo")]), WORDS)).toBe("1 photo");
    expect(railSub(row([item("photo"), item("photo"), item("film")]), WORDS)).toBe(
      "2 photos · 1 film",
    );
    expect(railSub(row([item("film"), item("film")]), WORDS)).toBe("2 films");
    expect(railSub(row([]), WORDS)).toBeUndefined();
  });
});
