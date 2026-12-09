// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The renderer, the same drawing rules for every glyph (ported unchanged from the site's
 * src/lib/icons.ts): each glyph is the monogram's chisel marker stroke in one color, leaning 10
 * degrees, with ink dots at every corner and line end (option J1, 2026-11-23).
 *
 * @module
 */

import { ALIASES } from "./aliases.ts";
import * as SOURCES_BY_NAME from "./glyphs/index.ts";
import type { IconSize, Source } from "./types.ts";

/** Every glyph's source, by name. */
export const SOURCES: Readonly<Record<string, Source>> = { ...SOURCES_BY_NAME };

/** A drawn glyph with the lean applied: its forms and free dots. */
interface Leaned {
  readonly p: readonly string[];
  readonly d?: string;
}

/** A point on the 24-unit grid. */
type Point = [number, number];
/** A dot; `node` marks a corner, line end or free dot. */
type Dot = Point & { node?: boolean };
/** A stretch of a form between two corners. */
interface Run {
  readonly d: string;
  readonly fine: Point[];
  readonly closed: boolean;
}

/**
 * A glyph's own name, from its name or an alias.
 *
 * @param name A glyph name or an alias.
 * @returns The glyph's name; an unknown name comes back as it is.
 */
export const resolve = (name: string): string =>
  (ALIASES as Readonly<Record<string, string>>)[name] ?? name;

/** How far every form leans, like the monogram's handwriting (option D, 2026-11-22). */
export const SLANT_DEG = 10;
const SLANT = Math.tan((SLANT_DEG * Math.PI) / 180);
const leanLine = (s: string): string =>
  s.replace(
    /(-?[\d.]+),(-?[\d.]+)/g,
    (_, x: string, y: string) => `${+(+x - (+y - 12) * SLANT).toFixed(2)},${y}`,
  );

/** The drawn glyphs with the monogram's lean applied; brands keep their outlines. */
const LEANED: Record<string, Leaned> = Object.fromEntries(
  Object.entries(SOURCES)
    .filter(([, g]) => !g.brand)
    .map(([k, g]) => [
      k,
      { p: (g.p ?? []).map(leanLine), ...(g.d ? { d: leanLine(g.d) } : {}) },
    ]),
);

const pts = (s: string | undefined): Point[] =>
  s
    ? s
        .trim()
        .split(/\s+/)
        .map((q) => q.split(",").map(Number) as Point)
    : [];
const r2 = (v: number): number => +v.toFixed(2);

/** Dot spacing, dot radius and base line width for each detail level, in grid units. */
const DETAIL: Record<IconSize, { gap: number; r: number; w: number }> = {
  sm: { gap: 5.0, r: 1.45, w: 0.8 },
  md: { gap: 4.6, r: 1.3, w: 0.7 },
  lg: { gap: 4.2, r: 1.15, w: 0.6 },
};
/** Line thickness options, as multiples of the base width. */
export const WEIGHTS = { hairline: 1, light: 1.5, medium: 2, bold: 2.5 } as const;
/** The line thickness every icon uses. */
export const DEFAULT_WEIGHT: keyof typeof WEIGHTS = "medium";
/** Marker nib per detail level: [nib length, copy width, copies]. Smaller icons get a bolder nib. */
const MARKER_NIB: Record<IconSize, [number, number, number]> = {
  sm: [1.9, 0.9, 7],
  md: [1.8, 0.8, 8],
  lg: [1.7, 0.7, 9],
};

const dist = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Reads a point that the loop bounds guarantee is there. */
const at0 = <T>(list: readonly T[], i: number): T => list[i] as T;

/**
 * Turns one line of glyph data into runs. A line starting with "~" is a smooth curve through its
 * points and makes one run; any other line makes one run per edge.
 */
export const runsOf = (line: string): Run[] => {
  const smooth = line.trim().startsWith("~");
  const closed = line.trim().endsWith("z");
  const v = pts(line.replace(/^\s*~/, "").replace(/z\s*$/, ""));
  if (!smooth) {
    const w = closed ? [...v, at0(v, 0)] : v;
    return w.slice(0, -1).map((p, i) => {
      const q = at0(w, i + 1);
      return { d: `M${p[0]} ${p[1]}L${q[0]} ${q[1]}`, fine: [p, q], closed: false };
    });
  }
  const n = v.length;
  const at = (i: number): Point =>
    at0(v, closed ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i)));
  const first = at0(v, 0);
  let d = `M${first[0]} ${first[1]}`;
  const fine: Point[] = [first];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const c1: Point = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: Point = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${r2(c1[0])} ${r2(c1[1])} ${r2(c2[0])} ${r2(c2[1])} ${p2[0]} ${p2[1]}`;
    for (let s = 1; s <= 16; s++) {
      const t = s / 16;
      const u = 1 - t;
      const point = (k: 0 | 1): number =>
        u * u * u * p1[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t * t * t * p2[k];
      fine.push([point(0), point(1)]);
    }
  }
  return [{ d: d + (closed ? "Z" : ""), fine, closed }];
};

/** Points at even steps along a closely sampled line. */
const evenly = (fine: Point[], count: number, closed: boolean): { out: Point[]; total: number } => {
  const len = [0];
  for (let i = 1; i < fine.length; i++)
    len.push(at0(len, i - 1) + dist(at0(fine, i - 1), at0(fine, i)));
  const total = at0(len, len.length - 1);
  const out: Point[] = [];
  const steps = closed ? count : count + 1;
  for (let j = 0; j < steps; j++) {
    const target = (total * j) / count;
    let i = 1;
    while (i < len.length - 1 && at0(len, i) < target) i++;
    const t = (target - at0(len, i - 1)) / (at0(len, i) - at0(len, i - 1) || 1);
    const a = at0(fine, i - 1);
    const b = at0(fine, i);
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return { out, total };
};

/** The dots of one glyph: one on every corner and line end, and evenly spaced dots between. */
export const dotsOf = (g: Leaned, size: IconSize = "sm"): Dot[] => {
  const { gap, r } = DETAIL[size];
  const out: Dot[] = [];
  const add = (p: Point, force: boolean): void => {
    if (out.some((q) => dist(p, q) < (force ? 0.6 : 2 * r + 0.9))) return;
    const dot: Dot = [r2(p[0]), r2(p[1])];
    if (force) dot.node = true;
    out.push(dot);
  };
  const runs = g.p.flatMap(runsOf);
  for (const run of runs) {
    if (!run.closed) {
      add(at0(run.fine, 0), true);
      add(at0(run.fine, run.fine.length - 1), true);
    }
  }
  if (g.d) for (const p of pts(g.d)) add(p, true);
  for (const run of runs) {
    const total = evenly(run.fine, 1, false).total;
    const count = Math.max(run.closed ? 3 : 1, Math.round(total / gap));
    const { out: spots } = evenly(run.fine, count, run.closed);
    for (const p of run.closed ? spots : spots.slice(1, -1)) add(p, false);
  }
  return out;
};

/**
 * The inner SVG of one glyph: one chisel marker stroke in a single color, like the monogram, with
 * ink dots at every corner and line end.
 *
 * @param name Glyph or alias name.
 * @param size Detail level.
 * @param ink Stroke and dot color.
 * @param weight Line thickness option.
 * @returns The SVG group markup.
 */
export const glyph = (
  name: string,
  size: IconSize = "sm",
  ink = "currentColor",
  weight: keyof typeof WEIGHTS = DEFAULT_WEIGHT,
): string => {
  const key = resolve(name);
  const brand = SOURCES[key]?.brand;
  if (brand)
    return `<g fill="none" stroke="${ink}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${brand}</g>`;
  const g = LEANED[key];
  if (!g) throw new Error(`Unknown icon: ${name}`);
  const d = g.p
    .flatMap(runsOf)
    .map((run) => run.d)
    .join("");
  const k = WEIGHTS[weight] / 2;
  const [nibBase, thinBase, n] = MARKER_NIB[size];
  const nib = nibBase * k;
  const thin = thinBase * k;
  let copies = "";
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1) - 0.5) * nib;
    copies += `<path d="${d}" transform="translate(${r2(t * 0.7)} ${r2(-t * 0.7)})"/>`;
  }
  const joints = dotsOf(g, size).filter((p) => p.node);
  return (
    `<g class="icon-lines" fill="none" stroke="${ink}" stroke-width="${r2(thin)}" stroke-linecap="round" stroke-linejoin="round">${copies}</g>` +
    `<g class="icon-dots" fill="${ink}" stroke="none">${joints.map((p) => `<circle class="n" cx="${p[0]}" cy="${p[1]}" r="${r2(nib * 0.8)}"/>`).join("")}</g>`
  );
};
