// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Where the gallery puts its groups, headings and rows, and how the keys and a box find tiles.
import { describe, expect, test } from "vitest";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import {
  GAP,
  groupsOf,
  HEAD,
  hitsOf,
  type Line,
  layoutOf,
  leafOf,
  lineOf,
  orderOf,
  stepOf,
} from "../../../../../src/page/views/gallery/layout.ts";

/** A picture taken on a day, with scenes. */
const pic = (id: string, day?: string, scene: string[] = []): Picture => ({
  id,
  where: "local",
  facts: { who: [], what: [], scene, keywords: [] },
  ...(day ? { day } : {}),
});

/** Every picture is 2:1, so rows are easy to work out. */
const wide = (): number => 2;

describe("groups", { tags: ["sanity"] }, () => {
  const pictures = [
    pic("a", "2024-12-28", ["Antarctica|Paradise Bay", "Antarctica|Ice"]),
    pic("b", "2024-12-28", ["Antarctica|Ice", "Antarctica|Ship"]),
    pic("c", "2024-12-29", ["Antarctica|Ship"]),
    pic("d", "2024-12-29"),
    pic("e"),
  ];

  test("by day: a heading per day, its first scene and how many more", () => {
    const groups = groupsOf(pictures, "day");
    expect(groups.map((g) => [g.key, g.scene, g.more, g.pictures.length])).toEqual([
      ["day:2024-12-28", "Paradise Bay", 2, 2],
      ["day:2024-12-29", "Ship", undefined, 2],
      ["day:", undefined, undefined, 1],
    ]);
    expect(groups[2]?.title).toBe("No time");
  });

  test("by scene: each picture under its first scene, the rest under No scene", () => {
    expect(groupsOf(pictures, "scene").map((g) => [g.title, g.pictures.map((p) => p.id)])).toEqual([
      ["Paradise Bay", ["a"]],
      ["Ice", ["b"]],
      ["Ship", ["c"]],
      ["No scene", ["d", "e"]],
    ]);
  });

  test("none: one run with no heading, or nothing for no pictures", () => {
    expect(groupsOf(pictures, "none")).toEqual([{ key: "all", pictures }]);
    expect(groupsOf([], "none")).toEqual([]);
  });

  test("a tag's last part", () => {
    expect(leafOf("Antarctica|Paradise Bay")).toBe("Paradise Bay");
    expect(leafOf("Ice")).toBe("Ice");
  });
});

describe("layout", { tags: ["sanity"] }, () => {
  const pictures = ["a", "b", "c", "d", "e"].map((id) => pic(id, "2024-12-28"));

  test("rows fill the width and keep each shape; a group's last row keeps the target height", () => {
    const { lines, height } = layoutOf(groupsOf(pictures, "day"), wide, 408, 100);
    // 2:1 at 100 tall is 200 wide: two fit 408 with the gap, so each row is 100 tall.
    expect(lines.map((l) => [l.kind, l.y, l.height])).toEqual([
      ["head", 0, HEAD],
      ["row", HEAD, 100],
      ["row", HEAD + 100 + GAP, 100],
      ["row", HEAD + 2 * (100 + GAP), 100],
    ]);
    const first = lines[1] as Extract<Line, { kind: "row" }>;
    expect(first.cells).toEqual([
      { id: "a", x: 0, width: 200 },
      { id: "b", x: 208, width: 200 },
    ]);
    expect(height).toBe(HEAD + 3 * 100 + 2 * GAP);
    expect(orderOf(lines)).toEqual(["a", "b", "c", "d", "e"]);
  });

  test("a picture too wide for a row gets one of its own, as tall as the width allows", () => {
    const { lines } = layoutOf(groupsOf([pic("p")], "none"), () => 10, 500, 100);
    expect(lines).toEqual([
      expect.objectContaining({
        kind: "row",
        y: 0,
        height: 50,
        cells: [{ id: "p", x: 0, width: 500 }],
      }),
    ]);
  });

  test("nothing to lay out is no height", () => {
    expect(layoutOf([], wide, 400, 100)).toEqual({ lines: [], height: 0 });
  });
});

describe("keys and boxes", { tags: ["sanity"] }, () => {
  // Rows: [a b] [c d] [e], then a heading, then [f].
  const pictures = [
    ...["a", "b", "c", "d", "e"].map((id) => pic(id, "2024-12-28")),
    pic("f", "2024-12-29"),
  ];
  const { lines } = layoutOf(groupsOf(pictures, "day"), wide, 408, 100);

  test("left and right go in order and stop at the ends", () => {
    expect(stepOf(lines, undefined, "ArrowRight")).toBe("a");
    expect(stepOf(lines, "gone", "ArrowDown")).toBe("a");
    expect(stepOf(lines, "a", "ArrowLeft")).toBe("a");
    expect(stepOf(lines, "a", "ArrowRight")).toBe("b");
    expect(stepOf(lines, "f", "ArrowRight")).toBe("f");
    expect(stepOf(lines, "c", "ArrowLeft")).toBe("b");
  });

  test("up and down go to the nearest tile a row away, over headings, and stop at the ends", () => {
    expect(stepOf(lines, "b", "ArrowDown")).toBe("d");
    expect(stepOf(lines, "d", "ArrowDown")).toBe("e");
    expect(stepOf(lines, "e", "ArrowDown")).toBe("f");
    expect(stepOf(lines, "f", "ArrowDown")).toBe("f");
    expect(stepOf(lines, "a", "ArrowUp")).toBe("a");
    expect(stepOf(lines, "d", "ArrowUp")).toBe("b");
  });

  test("a box finds the tiles it touches", () => {
    expect(hitsOf(lines, { left: 150, top: 60, right: 260, bottom: 160 })).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
    expect(hitsOf(lines, { left: 0, top: 0, right: 400, bottom: 10 })).toEqual([]);
    expect(lineOf(lines, "c")).toBe(2);
    expect(lineOf(lines, "gone")).toBe(-1);
  });
});
