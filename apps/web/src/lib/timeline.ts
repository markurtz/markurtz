// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The priority timeline: lists whose items each have a picture of their own (Studio, Speaking, Lab's
 * lists) lay out each year in rows on a grid six units wide. An item's priority sets the widths it
 * may take: 3 is always a whole row, 2 is half or two thirds, 1 (the default) a third or half. The
 * only rows are a 3; a 2 and a 1; two 2s or two 1s; three 1s; and, last in its year only, a 2 or a
 * 1 alone. Each year is fitted on its own by comparing every set of rows and taking the cheapest:
 * widths close to what each priority wants, dates in order, no empty space, and a large item near
 * the top on a tie. Neighboring years share a heading only when one has a single item and together
 * they fill one row exactly.
 *
 * A group may also hold sub-groups (Recipes' Mains, by what they're made of): its items then come
 * in sub-group order, each sub-group is fitted in rows of its own under a smaller heading, and the
 * group never shares its heading with a neighbor.
 *
 * The same code runs at build and in the browser, where filtering fits what's left again.
 *
 * @module
 */

/** The fewest stops a jump bar shows: a list with fewer parts has none. */
export const MIN_JUMPS = 3;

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
/** The most fits kept from one search to the next. */
const KEPT_FITS = 256;
/**
 * How far down the items still to place a row may reach. Taking an item from further down would
 * move at least as many earlier ones past their dates, which costs more than any gap or width
 * saves, so leaving those rows out changes no result and keeps a long group fast.
 */
const REACH = 8;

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

/** Two items, highest priority first, equal ones in date order. */
const order2 = (ps: readonly Priority[], a: number, b: number): number[] =>
  (ps[b] as number) > (ps[a] as number) ? [b, a] : [a, b];

/** Three items, highest priority first, equal ones in date order. */
const order3 = (ps: readonly Priority[], a: number, b: number, c: number): number[] =>
  [a, b, c].toSorted((i, j) => (ps[j] as number) - (ps[i] as number) || i - j);

/** The cheapest rows for a group of at most EXACT items, newest first. */
const solveExact = (ps: readonly Priority[]): Fit => {
  const n = ps.length;
  const full = (1 << n) - 1;
  // Each set of placed items reached, as a bit mask: the cheapest cost of the rest and the next row
  // that gets it, packed as up to three 5-bit places and their count. A row takes only from the
  // first REACH items waiting, so few of the sets are ever reached: a map holds those alone, where
  // a list of every set took 12 MB for a group of EXACT items.
  const memo = new Map<number, number>();
  const next = new Map<number, number>();
  const go = (mask: number): number => {
    if (mask === full) return 0;
    const known = memo.get(mask);
    if (known !== undefined) return known;
    // A row takes only from the first REACH items still to place, so every item it passes is there.
    const near: number[] = [];
    let done = 0;
    for (let i = 0; i < n; i++)
      if ((mask >> i) & 1) done++;
      else if (near.length < REACH) near.push(i);
    let best = Infinity;
    let pick = 0;
    // One row of near[x], near[y] and near[z] (y and z -1 when the row is shorter), its items put
    // highest priority first, equal ones in date order.
    const tryRow = (a: number, b: number, c: number): void => {
      // A lone item short of a whole row can only be the last.
      if (b < 0 && (ps[a] as number) < 3 && (mask | (1 << a)) !== full) return;
      const ids = c >= 0 ? order3(ps, a, b, c) : b >= 0 ? order2(ps, a, b) : [a];
      const w = widths(ids.map((i) => ps[i] as Priority));
      let cost = 0;
      let m = mask;
      for (let k = 0; k < ids.length; k++) {
        const i = ids[k] as number;
        cost += fitOf(ps[i] as Priority, w[k] as Width);
        m |= 1 << i;
      }
      // Only the last row can be a lone item short of a whole row (checked above), and it leaves a gap.
      if (ids.length === 1 && (w[0] as number) < 6) cost += GAP;
      // The dates only add to the cost, so a row already dearer than the best stops here.
      if (cost >= best) return;
      // Every item still waiting that came before one of this row's moves one place per row past it.
      const last = Math.max(a, b, c);
      for (const j of near) {
        if (j > last) break;
        if (!((m >> j) & 1)) for (const i of ids) if (j < i) cost += DATE * (i - j);
      }
      cost += (done * (ps[ids[0] as number] as number)) / 1000;
      if (cost >= best) return;
      const total = cost + go(m);
      if (total < best) {
        best = total;
        pick = ids.reduce((packed, id, k) => packed | (id << (5 * k)), ids.length << 15);
      }
    };
    const k = near.length;
    for (let x = 0; x < k; x++) {
      const a = near[x] as number;
      tryRow(a, -1, -1);
      for (let y = x + 1; y < k; y++) {
        const b = near[y] as number;
        tryRow(a, b, -1);
        for (let z = y + 1; z < k; z++) tryRow(a, b, near[z] as number);
      }
    }
    memo.set(mask, best);
    next.set(mask, pick);
    return best;
  };
  const cost = go(0);
  const rows: Row[] = [];
  for (let mask = 0; mask !== full && rows.length < n;) {
    const packed = next.get(mask) ?? 0;
    const ids = Array.from({ length: packed >> 15 }, (_, k) => (packed >> (5 * k)) & 31);
    rows.push({ ids, widths: widths(ids.map((i) => ps[i] as Priority)) });
    for (const i of ids) mask |= 1 << i;
  }
  return { cost, rows };
};

/**
 * Fits already found, by their priorities in order. A long group's exact fit weighs megabytes and
 * every key typed in a list's search fits its groups again, mostly with the same priorities, so
 * each is solved once.
 */
const fits = new Map<string, Fit>();

/** The cheapest rows for a group of at most EXACT items, found once for each set of priorities. */
const fitExact = (ps: readonly Priority[]): Fit => {
  const key = ps.join("");
  let fit = fits.get(key);
  if (!fit) {
    if (fits.size >= KEPT_FITS) fits.clear();
    fit = solveExact(ps);
    fits.set(key, fit);
  }
  return fit;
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
    // The window's first row, chosen as if nothing followed. A lone item short of a whole row is
    // only ever last, so the first row of a window never leaves a gap.
    const row = fitExact(window.map((i) => ps[i] as Priority)).rows[0] as Row;
    const ids = row.ids.map((k) => window[k] as number);
    rows.push({ ids, widths: row.widths });
    left = left.filter((i) => !ids.includes(i));
  }
  for (const r of fitExact(left.map((i) => ps[i] as Priority)).rows)
    rows.push({ ids: r.ids.map((k) => left[k] as number), widths: r.widths });
  return rows;
};

/** An item to lay out: its year and priority, and its sub-group's place when it has one. */
export interface Placed {
  readonly year: number;
  readonly priority?: Priority | undefined;
  /** Its sub-group's place in its year: a year's items come in this order, and each run of one sub-group is fitted on its own. */
  readonly sub?: number | undefined;
}

/** One sub-group of a group: its place (none for the items without one) and its rows. */
export interface Part {
  readonly sub?: number | undefined;
  readonly rows: readonly Row[];
}

/** A group of years under one heading, its items' places in the input, and its rows. */
export interface Group {
  /** The oldest and newest year; the same for a single year. */
  readonly from: number;
  readonly to: number;
  readonly rows: readonly Row[];
  /** Its sub-groups, in order, when its items have them; `rows` then holds theirs in turn. */
  readonly parts?: readonly Part[];
}

/** The runs of items under one sub-group, in order. */
const runs = (ids: readonly number[], subOf: (i: number) => number | undefined): number[][] => {
  const out: number[][] = [];
  let last: number | undefined;
  for (const i of ids) {
    const run = out.at(-1);
    if (run && subOf(i) === last) run.push(i);
    else out.push([i]);
    last = subOf(i);
  }
  return out;
};

/**
 * Lays out a list, newest year first.
 *
 * @param items Every item, newest first, a year's items in sub-group order when they have them;
 *   `ids` in the result are places in this list.
 * @param even Every item a third of a row, three to a row, whatever its priority (Recipes).
 * @returns The groups, each with its rows.
 */
export const fitTimeline = (items: readonly Placed[], even = false): Group[] => {
  const years: { y: number; ids: number[] }[] = [];
  items.forEach((it, i) => {
    const last = years.at(-1);
    if (last?.y === it.year) last.ids.push(i);
    else years.push({ y: it.year, ids: [i] });
  });
  const pOf = (i: number): Priority => items[i]?.priority ?? 1;
  const subOf = (i: number): number | undefined => items[i]?.sub;
  const subbed = (x: { ids: readonly number[] }): boolean =>
    x.ids.some((i) => subOf(i) !== undefined);
  /** The rows for some items, as places in the input, and their cost when fitted exactly. */
  const fit = (ids: readonly number[]): { cost: number; rows: Row[] } => {
    // An even list puts three to a row, whatever their priorities.
    if (even)
      return {
        cost: 0,
        rows: Array.from({ length: Math.ceil(ids.length / 3) }, (_, r) => {
          const row = ids.slice(r * 3, r * 3 + 3);
          return { ids: row, widths: row.map((): Width => 2) };
        }),
      };
    const ps = ids.map(pOf);
    return {
      // An exact fit is found once, and fitGroup takes it from there.
      cost: ps.length <= EXACT ? fitExact(ps).cost : 0,
      rows: fitGroup(ps).map((r) => ({
        ids: r.ids.map((k) => ids[k] as number),
        widths: r.widths,
      })),
    };
  };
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
        (ids.length > 3 ||
          g.some((x) => x.ids.length > 2) ||
          !g.some((x) => x.ids.length === 1) ||
          g.some(subbed))
      )
        break;
      // A year with sub-groups fits each on its own, in order.
      const parts = subbed(g[0] as { ids: number[] })
        ? runs(ids, subOf).map((run) => {
            const { cost, rows } = fit(run);
            return { sub: subOf(run[0] as number), cost, rows };
          })
        : undefined;
      const whole = parts
        ? {
            cost: parts.reduce((a, p) => a + p.cost, 0),
            rows: parts.flatMap((p) => p.rows),
          }
        : fit(ids);
      const rows = whole.rows;
      if (j > i + 1 && (rows.length > 1 || rows[0]?.widths.reduce((a, w) => a + w, 0) !== 6))
        continue;
      const cost = whole.cost + JOIN * (j - i - 1) + (best[j] as Best).cost;
      if (cost < b.cost)
        b = {
          cost,
          groups: [
            {
              from: (g.at(-1) as { y: number }).y,
              to: (g[0] as { y: number }).y,
              rows,
              ...(parts && {
                parts: parts.map((p) =>
                  p.sub === undefined ? { rows: p.rows } : { sub: p.sub, rows: p.rows },
                ),
              }),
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
