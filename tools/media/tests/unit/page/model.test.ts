// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What the page works out from a folder: filters, days, rows, and where the arrow keys go.
import { describe, expect, test } from "vitest";
import {
  badgeOf,
  byDay,
  dayText,
  filtered,
  groupOf,
  label,
  lastName,
  moved,
  rowsOf,
} from "../../../src/page/model.ts";
import { stack, TRIP } from "../../helpers/page.ts";

const ids = (stacks: readonly { id: string }[]): string[] =>
  stacks.map((s) => s.id.slice(s.id.lastIndexOf("/") + 1));

describe("filters", { tags: ["smoke"] }, () => {
  test("by words, a group or status, and an item", () => {
    const all = { words: "", status: "", item: "" };
    expect(ids(filtered(TRIP.stacks, all))).toHaveLength(6);
    expect(ids(filtered(TRIP.stacks, { ...all, words: "A.JPG penguin" }))).toEqual(["a.jpg"]);
    expect(ids(filtered(TRIP.stacks, { ...all, status: "out" }))).toEqual(["b.jpg"]);
    expect(ids(filtered(TRIP.stacks, { ...all, status: "ready" }))).toEqual(["d.jpg"]);
    expect(ids(filtered(TRIP.stacks, { ...all, item: "studio/clients/lee" }))).toEqual(["b.jpg"]);
    expect(
      ids(filtered(TRIP.stacks, { ...all, item: "studio/clients/lee", status: "changed" })),
    ).toEqual([]);
    expect(ids(filtered(TRIP.stacks, { ...all, noAlt: true }))).toEqual([
      "b.jpg",
      "c.jpg",
      "d.jpg",
      "e.jpg",
      "f.jpg",
    ]);
  });

  test("badges show the most urgent standing", () => {
    expect(badgeOf(TRIP.stacks[1] as never)?.status).toBe("changed");
    expect(badgeOf(stack("x.jpg", undefined))).toBeUndefined();
    expect(groupOf("draft")).toBe("online");
    expect(label("not selected")).toBe("Not selected");
    expect(lastName("/pics/trip")).toBe("trip");
    expect(lastName("/")).toBe("/");
  });
});

describe("days and rows", { tags: ["smoke"] }, () => {
  test("group by day, no time last, and start each day's rows afresh", () => {
    const days = byDay(TRIP.stacks);
    expect(days.map((d) => [d.day, ids(d.stacks)])).toEqual([
      ["2024-12-28", ["a.jpg", "b.jpg", "c.jpg"]],
      ["2024-12-29", ["d.jpg", "e.jpg"]],
      ["", ["f.jpg"]],
    ]);
    expect(dayText("")).toBe("No time");
    expect(dayText("2024-12-28")).toContain("2024");
    expect(rowsOf(days, 2).map((r) => r.length)).toEqual([2, 1, 2, 1]);
  });

  test("arrows move through rows, keeping the column they can", () => {
    const rows = [["a", "b", "c"], ["d", "e"], ["f"]];
    expect(moved(rows, undefined, "ArrowDown")).toBe("a");
    expect(moved([], undefined, "ArrowDown")).toBeUndefined();
    expect(moved(rows, "c", "ArrowDown")).toBe("e");
    expect(moved(rows, "e", "ArrowDown")).toBe("f");
    expect(moved(rows, "f", "ArrowDown")).toBe("f");
    expect(moved(rows, "e", "ArrowUp")).toBe("b");
    expect(moved(rows, "a", "ArrowUp")).toBe("a");
    expect(moved(rows, "c", "ArrowRight")).toBe("d");
    expect(moved(rows, "f", "ArrowRight")).toBe("f");
    expect(moved(rows, "a", "ArrowLeft")).toBe("a");
    expect(moved(rows, "d", "ArrowLeft")).toBe("c");
  });
});
