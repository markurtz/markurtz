// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The priority timeline: lists whose items each have a picture of their own (Studio, Speaking, Lab's
 * lists) lay out each year in rows on a grid six units wide. An item's priority sets the widths it
 * may take: 3 is always a whole row, 2 is half or two thirds, 1 (the default) a third or half. The
 * only rows are a 3; a 2 and a 1; two 2s or two 1s; three 1s; and, last in its year only, a 2 or a
 * 1 alone. Each year is fitted on its own by comparing every set of rows and taking the cheapest:
 * widths close to what each priority wants, dates in order, no empty space, and a large item near
 * the top on a tie. Neighbouring years share a heading only when one has a single item and together
 * they fill one row exactly.
 *
 * The same code runs at build and in the browser, where filtering fits what's left again.
 *
 * @module
 */

/** An item's priority: 1 (the default), 2 or 3. */
export type Priority = 1 | 2 | 3;

/** A width on the six-unit grid: a third, half, two thirds or whole. */
export type Width = 2 | 3 | 4 | 6;

/** How far each width is from what a priority wants: 1 bends easily, 2 a little, 3 not at all. */
const FIT: Record<Priority, Partial<Record<Width, number>>> = {
  1: { 2: 0, 3: 1 },
  2: { 3: 1, 4: 0 },
  3: { 6: 0 },
};
/** What an item moving one place from its date costs. */
const DATE = 0.6;
/** What joining one more year costs. */
const JOIN = 0.5;
/** A row with empty space. */
const GAP = 8;
/** Groups up to this size are fitted exactly; a longer one through a window. */
export const EXACT = 20;
/** The window a long group is fitted through, one row at a time. */
const WINDOW = 12;

const fitOf = (p: Priority, w: Width): number => FIT[p][w] ?? 1e6;

/** The widths of a row, highest priority first. */
const widths = (ps: readonly Priority[]): Width[] => {
  if (ps.length === 1) return [([0, 3, 4, 6] as const)[ps[0] as Priority] as Width];
  if (ps.length === 2) return ps[0] === ps[1] ? [3, 3] : [4, 2];
  return [2, 2, 2];
};

/** One row: the items' places in their group (newest first), left to right, and their widths. */
export interface Row {
  readonly ids: readonly number[];
  readonly widths: readonly Width[];
}

interface Fit {
  readonly cost: number;
  readonly rows: readonly Row[];
}

/** The cheapest rows for a group of at most EXACT items, newest first. */
const fitExact = (ps: readonly Priority[]): Fit => {
  const n = ps.length;
  const full = (1 << n) - 1;
  const memo = new Map<number, Fit>();
  const go = (mask: number): Fit => {
    if (mask === full) return { cost: 0, rows: [] };
    const known = memo.get(mask);
    if (known) return known;
    const left: number[] = [];
    for (let i = 0; i < n; i++) if (!((mask >> i) & 1)) left.push(i);
    let best: Fit = { cost: Infinity, rows: [] };
    const tryRow = (ids: number[]): void => {
      ids.sort((a, b) => (ps[b] as number) - (ps[a] as number) || a - b);
      const w = widths(ids.map((i) => ps[i] as Priority));
      let cost = 0;
      let m = mask;
      ids.forEach((i, k) => {
        cost += fitOf(ps[i] as Priority, w[k] as Width);
        m |= 1 << i;
      });
      if (ids.length === 1 && (w[0] as number) < 6) {
        if (m !== full) return;
        cost += GAP;
      }
      for (const i of ids)
        for (const j of left) if (j < i && !((m >> j) & 1)) cost += DATE * (i - j);
      cost += ((n - left.length) * (ps[ids[0] as number] as number)) / 1000;
      if (cost >= best.cost) return;
      const rest = go(m);
      if (cost + rest.cost < best.cost)
        best = { cost: cost + rest.cost, rows: [{ ids: [...ids], widths: w }, ...rest.rows] };
    };
    left.forEach((a, x) => {
      tryRow([a]);
      left.slice(x + 1).forEach((b, y) => {
        tryRow([a, b]);
        for (const d of left.slice(x + y + 2)) tryRow([a, b, d]);
      });
    });
    memo.set(mask, best);
    return best;
  };
  return go(0);
};

/**
 * The rows for one group, newest first. A long group is fitted through a window: the window's
 * first row is kept, the window moves past it, and the rest is fitted again, so empty space still
 * comes only at the end.
 *
 * @param ps The items' priorities, newest first.
 * @returns The rows, top to bottom.
 */
export const fitGroup = (ps: readonly Priority[]): Row[] => {
  if (ps.length <= EXACT) return [...fitExact(ps).rows];
  const rows: Row[] = [];
  let left = ps.map((_, i) => i);
  while (left.length > EXACT) {
    const window = left.slice(0, WINDOW);
    // The window's first row, chosen as if nothing followed; a lone item can't start a long group.
    const first = fitExact(window.map((i) => ps[i] as Priority)).rows[0] as Row;
    const row =
      first.ids.length === 1 && (first.widths[0] as number) < 6
        ? (fitExact(window.slice(0, 3).map((i) => ps[i] as Priority)).rows[0] as Row)
        : first;
    const ids = row.ids.map((k) => window[k] as number);
    rows.push({ ids, widths: row.widths });
    left = left.filter((i) => !ids.includes(i));
  }
  for (const r of fitExact(left.map((i) => ps[i] as Priority)).rows)
    rows.push({ ids: r.ids.map((k) => left[k] as number), widths: r.widths });
  return rows;
};

/** An item to lay out: its year and priority. */
export interface Placed {
  readonly year: number;
  readonly priority?: Priority | undefined;
}

/** A group of years under one heading, its items' places in the input, and its rows. */
export interface Group {
  /** The oldest and newest year; the same for a single year. */
  readonly from: number;
  readonly to: number;
  readonly rows: readonly Row[];
}

/**
 * Lays out a list, newest year first.
 *
 * @param items Every item, newest first; `ids` in the result are places in this list.
 * @returns The groups, each with its rows.
 */
export const fitTimeline = (items: readonly Placed[]): Group[] => {
  const years: { y: number; ids: number[] }[] = [];
  items.forEach((it, i) => {
    const last = years.at(-1);
    if (last?.y === it.year) last.ids.push(i);
    else years.push({ y: it.year, ids: [i] });
  });
  const pOf = (i: number): Priority => items[i]?.priority ?? 1;
  type Best = { cost: number; groups: Group[] };
  const best: Best[] = [];
  best[years.length] = { cost: 0, groups: [] };
  for (let i = years.length - 1; i >= 0; i--) {
    let b: Best = { cost: Infinity, groups: [] };
    for (let j = i + 1; j <= years.length; j++) {
      const g = years.slice(i, j);
      const ids = g.flatMap((x) => x.ids);
      if (
        j > i + 1 &&
        (ids.length > 3 || g.some((x) => x.ids.length > 2) || !g.some((x) => x.ids.length === 1))
      )
        break;
      const ps = ids.map(pOf);
      const exact = ps.length <= EXACT;
      const rows = fitGroup(ps);
      if (j > i + 1 && (rows.length > 1 || rows[0]?.widths.reduce((a, w) => a + w, 0) !== 6))
        continue;
      const cost = (exact ? fitExact(ps).cost : 0) + JOIN * (j - i - 1) + (best[j] as Best).cost;
      if (cost < b.cost)
        b = {
          cost,
          groups: [
            {
              from: (g.at(-1) as { y: number }).y,
              to: (g[0] as { y: number }).y,
              rows: rows.map((r) => ({
                ids: r.ids.map((k) => ids[k] as number),
                widths: r.widths,
              })),
            },
            ...(best[j] as Best).groups,
          ],
        };
    }
    best[i] = b;
  }
  return (best[0] as Best).groups;
};

/**
 * The heading of a group of years: one year, or the oldest to the newest.
 *
 * @param joined The words for joined years, with `{from}` and `{to}`.
 */
export const spanLabel = (
  from: number,
  to: number,
  joined: string,
  names?: Readonly<Record<string, string>>,
): string => {
  const name = (y: number): string => names?.[String(y)] ?? String(y);
  return from === to ? name(to) : joined.replace("{from}", name(from)).replace("{to}", name(to));
};
