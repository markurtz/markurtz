// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The priority timeline's fitter: rows, widths, order, empty space, joined years and sub-groups.
import { describe, expect, test } from "vitest";
import { content } from "../../../src/lib/content";
import { fitTimeline, spanLabel, type Priority, type Row } from "../../../src/lib/timeline";

/** The widths each priority may take. */
const ALLOWED: Record<Priority, number[]> = { 1: [2, 3], 2: [3, 4], 3: [6] };

/** The only rows there are, as their priorities, highest first, and widths. */
const ROWS = new Set(["3:6", "2,1:4,2", "2,2:3,3", "1,1:3,3", "1,1,1:2,2,2", "2:4", "1:3"]);
/** Rows with empty space. */
const GAPS = new Set(["2:4", "1:3"]);

const rowKey = (ps: readonly Priority[], r: Row): string =>
  `${r.ids.map((i) => ps[i]).join(",")}:${r.widths.join(",")}`;

/** Every mix of priorities for a group of n items. */
const mixes = (n: number): Priority[][] =>
  n === 0
    ? [[]]
    : mixes(n - 1).flatMap((m) => ([1, 2, 3] as const).map((p): Priority[] => m.concat(p)));

/** A random but repeatable mix of n priorities. */
const seeded = (n: number, seed: number): Priority[] => {
  let s = seed;
  return Array.from({ length: n }, () => {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    return ((s % 3) + 1) as Priority;
  });
};

/** The rows of one year with items of these priorities, newest first. */
const fitYear = (ps: readonly Priority[]): readonly Row[] => {
  const groups = fitTimeline(ps.map((priority) => ({ year: 2024, priority })));
  expect(groups).toHaveLength(1);
  return (groups[0] as (typeof groups)[number]).rows;
};

/** The checks every fitted group passes; true once they all have. */
const check = (ps: readonly Priority[]): boolean => {
  const rows = fitYear(ps);
  const seen = rows.flatMap((r) => r.ids);
  expect(seen.toSorted((a, b) => a - b)).toEqual(ps.map((_, i) => i));
  rows.forEach((r, k) => {
    const key = rowKey(ps, r);
    expect([...ROWS]).toContain(key);
    r.ids.forEach((id, j) => {
      expect(ALLOWED[ps[id] as Priority]).toContain(r.widths[j]);
      // No item sits right of one with a lower priority.
      if (j > 0) expect(ps[id] as number).toBeLessThanOrEqual(ps[r.ids[j - 1] as number] as number);
    });
    // A row with empty space is the last.
    if (GAPS.has(key)) expect(k).toBe(rows.length - 1);
  });
  return true;
};

describe("one group's rows", { tags: ["sanity"] }, () => {
  test("every mix of one to seven items fits into allowed rows, each item once", () => {
    for (let n = 1; n <= 7; n++) for (const ps of mixes(n)) expect(check(ps)).toBe(true);
  });

  test.each([31, 60, 120])("a group of %i passes the same checks", (n) => {
    for (const seed of [1, 2, 3]) expect(check(seeded(n, seed))).toBe(true);
  });

  test("a group of 60 fits in under half a second", () => {
    const ps = seeded(60, 7);
    // The fastest of five runs, so a busy test machine doesn't decide it. A fit takes a few
    // milliseconds, but over 100 under coverage on a shared CI runner; a search that blows up with
    // group size never finishes at all, so half a second still catches it.
    const times = [0, 1, 2, 3, 4].map(() => {
      const start = performance.now();
      fitYear(ps);
      return performance.now() - start;
    });
    expect(Math.min(...times)).toBeLessThan(500);
  });

  test("a group fitted again, as each key typed in a search does, gives the same rows of its own", () => {
    const ps = seeded(20, 3);
    const first = fitYear(ps);
    const again = fitYear(ps);
    expect(again).toEqual(first);
    expect(again).not.toBe(first);
  });

  test("equal priorities in a row keep their date order", () => {
    for (const r of fitYear([1, 1, 1])) expect(r.ids).toEqual(r.ids.toSorted((a, b) => a - b));
  });
});

describe("fitTimeline", { tags: ["sanity"] }, () => {
  test("an even list puts three to a row at a third each, whatever their priorities, and never joins", () => {
    const groups = fitTimeline(
      [
        { year: 2, priority: 3 },
        { year: 2, priority: 1 },
        { year: 2, priority: 2 },
        { year: 2 },
        { year: 1, priority: 3 },
      ],
      true,
    );
    expect(groups.map((g) => [g.from, g.to, g.rows])).toEqual([
      [
        2,
        2,
        [
          { ids: [0, 1, 2], widths: [2, 2, 2] },
          { ids: [3], widths: [2] },
        ],
      ],
      [1, 1, [{ ids: [4], widths: [2] }]],
    ]);
  });

  test("years join only when one has a single item and together they fill one row", () => {
    for (let n = 2; n <= 6; n++)
      for (const ps of mixes(n))
        for (const split of [1, 2]) {
          const items = ps.map((priority, i) => ({
            year: i < split ? 2020 : 2019,
            priority,
          }));
          for (const g of fitTimeline(items)) {
            if (g.from === g.to) continue;
            const years = new Map<number, number>();
            for (const r of g.rows)
              for (const id of r.ids)
                years.set(
                  items[id]?.year as number,
                  (years.get(items[id]?.year as number) ?? 0) + 1,
                );
            expect([...years.values()]).toContain(1);
            expect(g.rows).toHaveLength(1);
            expect(g.rows[0]?.widths.reduce((a, w) => a + w, 0)).toBe(6);
          }
        }
  });

  test("a year longer than an exact fit still gets every item once, under its own heading", () => {
    const items = seeded(31, 5).map((priority) => ({ year: 2024, priority }));
    const groups = fitTimeline(items);
    expect(groups.map((g) => [g.from, g.to])).toEqual([[2024, 2024]]);
    expect(groups[0]?.rows.flatMap((r) => r.ids).toSorted((a, b) => a - b)).toEqual(
      items.map((_, i) => i),
    );
  });

  test("a year with sub-groups fits each on its own, in order, and never joins a neighbor", () => {
    const items = [
      { year: 2020, priority: 1 as const },
      { year: 2020, priority: 2 as const, sub: 0 },
      { year: 2020, priority: 1 as const, sub: 0 },
      { year: 2020, priority: 3 as const, sub: 1 },
      { year: 2019, priority: 1 as const },
    ];
    const groups = fitTimeline(items);
    expect(groups.map((g) => [g.from, g.to])).toEqual([
      [2020, 2020],
      [2019, 2019],
    ]);
    const [subbed, plain] = groups;
    expect(subbed?.parts?.map((p) => [p.sub, p.rows.flatMap((r) => r.ids)])).toEqual([
      [undefined, [0]],
      [0, [1, 2]],
      [1, [3]],
    ]);
    expect(subbed?.rows).toEqual(subbed?.parts?.flatMap((p) => p.rows));
    expect(plain).not.toHaveProperty("parts");
    // Without sub-groups the lone 2019 item would join 2020's lone item.
    expect(
      fitTimeline([
        { year: 2020, priority: 1 },
        { year: 2019, priority: 1 },
      ]),
    ).toHaveLength(1);
    expect(
      fitTimeline([
        { year: 2020, priority: 1 },
        { year: 2019, priority: 1, sub: 0 },
      ]),
    ).toHaveLength(2);
  });

  test("Mark's priorities make the rows he chose", () => {
    const albums = content.studio.toSorted((a, b) => b.year - a.year);
    const groups = fitTimeline(albums.map((a) => ({ year: a.year, priority: a.priority })));
    const named = groups.map((g) => ({
      label: spanLabel(g.from, g.to, "{from} to {to}"),
      rows: g.rows.map((r) => r.ids.map((i) => albums[i]?.slug)),
    }));
    expect(named).toEqual([
      {
        label: "2026",
        rows: [["eclipse-cruise-2026"], ["burning-man-2026", "jordan-2026"]],
      },
      {
        label: "2025",
        rows: [
          ["egypt-2026"],
          ["mediterranean-2025", "vegas-utah-2025"],
          ["iceland-2025"],
          ["brazil-2025", "jetblue-25-for-25"],
        ],
      },
      {
        label: "2024",
        rows: [["antarctica"], ["france-2024", "argentina-2024"], ["cancun-tulum-2024"]],
      },
      {
        label: "2023",
        rows: [["italy-2023", "nordics-2023"], ["slovenia-2023"]],
      },
      {
        label: "2017 to 2022",
        rows: [["hawaii-2022", "cancun-2018", "kennebec-rafting"]],
      },
    ]);
  });
});
