// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A section's screen, in its parts that need no page drawn: what a typed From or To may be, and
// the rows that name a section by its id when its title changes.
import { describe, expect, test } from "vitest";
import type { PageView } from "../../../../../src/site/panel/api.ts";
import {
  renamedRefs,
  spanProblem,
} from "../../../../../src/site/panel/structure/SectionScreen.tsx";
import { sectionsOf } from "../../../../../src/site/panel/structure/sections.ts";

const view = (body: readonly unknown[]): PageView =>
  ({
    address: "/studio/albums/antarctica/",
    folder: "studio/albums/antarctica",
    stamp: "s",
    title: "T",
    summary: "",
    rows: [],
    kind: "album",
    doc: { body },
  }) as unknown as PageView;

describe("a section's span of time", { tags: ["sanity"] }, () => {
  test("takes a day, a month, a year or a time, each a real one", () => {
    expect(spanProblem("2024-12-24", "2024-12-25")).toBeUndefined();
    expect(spanProblem("2024-12", "")).toBeUndefined();
    expect(spanProblem("", "2024")).toBeUndefined();
    expect(spanProblem("2024-12-24T18:00", "2024-12-24T19:30")).toBeUndefined();
    expect(spanProblem("", "")).toBeUndefined();
    expect(spanProblem("Christmas", "")).toMatch(/^Give a day or a time/);
    expect(spanProblem("2024-02-31", "")).toMatch(/^Give a day or a time/);
    expect(spanProblem("2024-12-24", "24/12/2024")).toMatch(/^Give a day or a time/);
  });

  test("refuses an end before its start, a day's end being its last second", () => {
    expect(spanProblem("2024-12-25", "2024-12-24")).toBe("To is before From.");
    expect(spanProblem("2024-12-24T18:00", "2024-12-24T09:00")).toBe("To is before From.");
    // The same day, and a time inside the day it ends on, are in order.
    expect(spanProblem("2024-12-24", "2024-12-24")).toBeUndefined();
    expect(spanProblem("2024-12-24T18:00", "2024-12-24")).toBeUndefined();
    expect(spanProblem("2024-12", "2024-12-01")).toBeUndefined();
    expect(spanProblem("2025", "2024-12")).toBe("To is before From.");
  });
});

describe("a section's new title", { tags: ["sanity"] }, () => {
  test("takes the rows placed by its id along, in the same write", () => {
    const start = view([{ section: "The Drake" }]);
    const was = sectionsOf(start)[0]?.id;
    const next = sectionsOf(view([{ section: "Open sea" }]))[0]?.id;
    expect(was).toBeDefined();
    expect(next).not.toBe(was);
    const page = view([
      { section: "The Drake" },
      { text: "Swells.", place: { section: was } },
      { section: "Lockroy" },
      { note: "Huts.", place: { section: sectionsOf(view([{ section: "Lockroy" }]))[0]?.id } },
      { look: "route-map", place: { section: was } },
    ]);
    expect(renamedRefs(page, 0, "Open sea")).toEqual([
      { path: ["body", 1, "place", "section"], value: next },
      { path: ["body", 4, "place", "section"], value: next },
    ]);
  });

  test("leaves them when its id stays, and for a row that is no section", () => {
    const was = sectionsOf(view([{ section: "The Drake" }]))[0]?.id;
    const page = view([{ section: "The Drake" }, { text: "Swells.", place: { section: was } }]);
    expect(renamedRefs(page, 0, "The Drake")).toEqual([]);
    expect(renamedRefs(page, 1, "Open sea")).toEqual([]);
    expect(renamedRefs(page, 7, "Open sea")).toEqual([]);
  });
});
