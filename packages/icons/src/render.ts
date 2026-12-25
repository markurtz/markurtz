// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The renderer, the same drawing rules for every glyph: each glyph is the monogram's chisel
 * marker stroke in one color, leaning 10 degrees, with ink dots at every corner and line end.
 *
 * @module
 */

import { ALIASES } from "./aliases.ts";
import * as SOURCES_BY_NAME from "./glyphs/index.ts";
import type { Drawn, IconSize, Source } from "./types.ts";

/** A glyph's own name. */
export type GlyphName = keyof typeof SOURCES_BY_NAME;
/** Every glyph's source, by name. */
export const SOURCES: Readonly<Record<GlyphName, Source>> = { ...SOURCES_BY_NAME };

/** Whether a name is a glyph's own: a key of the set itself, never one every object has. */
export const isGlyph = (name: string): name is GlyphName => Object.hasOwn(SOURCES, name);

/** A drawn glyph with the lean applied: its forms and free dots. */
interface Leaned {
  readonly p: readonly string[];
  readonly d?: string;
}

/** A point on the 24-unit grid. */
type Point = [number, number];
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
 * @returns The glyph's name; an unknown name comes back as it is, `toString` and the like too.
 */
export const resolve = (name: string): string =>
  Object.hasOwn(ALIASES, name) ? ALIASES[name as keyof typeof ALIASES] : name;

/** How far every form leans, like the monogram's handwriting. */
const SLANT_DEG = 10;
const SLANT = Math.tan((SLANT_DEG * Math.PI) / 180);
const leanLine = (s: string): string =>
  s.replace(
    /(-?[\d.]+),(-?[\d.]+)/g,
    (_, x: string, y: string) => `${+(+x - (+y - 12) * SLANT).toFixed(2)},${y}`,
  );

/** The drawn glyphs with the monogram's lean applied; brands keep their outlines. */
const LEANED: Record<string, Leaned> = Object.fromEntries(
  Object.entries(SOURCES)
    .filter((entry): entry is [string, Drawn] => entry[1].brand === undefined)
    .map(([k, g]) => [k, { p: g.p.map(leanLine), ...(g.d ? { d: leanLine(g.d) } : {}) }]),
);

const pts = (s: string): Point[] =>
  s
    .trim()
    .split(/\s+/)
    .map((q) => q.split(",").map(Number) as Point);
const r2 = (v: number): number => +v.toFixed(2);

/** Line thickness options, as multiples of the base width. */
export const WEIGHTS = { hairline: 1, light: 1.5, medium: 2, bold: 2.5 } as const;
/** The line thickness every icon uses. */
const DEFAULT_WEIGHT: keyof typeof WEIGHTS = "medium";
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
const runsOf = (line: string): Run[] => {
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
    fine.push(p2);
  }
  return [{ d: d + (closed ? "Z" : ""), fine, closed }];
};

/**
 * The joints of one glyph: a dot on every line end and free dot, each place once.
 *
 * @param g The leaned glyph.
 * @param runs Its runs, already read.
 */
const jointsOf = (g: Leaned, runs: readonly Run[]): Point[] => {
  const out: Point[] = [];
  const add = (p: Point): void => {
    if (out.some((q) => dist(p, q) < 0.6)) return;
    out.push([r2(p[0]), r2(p[1])]);
  };
  for (const run of runs)
    if (!run.closed) {
      add(at0(run.fine, 0));
      add(at0(run.fine, run.fine.length - 1));
    }
  if (g.d) for (const p of pts(g.d)) add(p);
  return out;
};

/**
 * The inner SVG of one glyph: one chisel marker stroke in the text's color (currentColor), like
 * the monogram, with ink dots at every corner and line end. The page's CSS picks the color, so no
 * caller's text ever lands in its attributes.
 *
 * @param name Glyph or alias name; `iconName` checks one read from content or data.
 * @param size Detail level.
 * @param weight Line thickness option.
 * @returns The SVG group markup.
 * @throws On a name the library does not have, however it got past its type.
 */
export const glyph = (
  name: GlyphName | keyof typeof ALIASES,
  size: IconSize = "sm",
  weight: keyof typeof WEIGHTS = DEFAULT_WEIGHT,
): string => {
  const key = resolve(name);
  if (!isGlyph(key)) throw new Error(`Unknown icon: ${name}`);
  const { brand } = SOURCES[key];
  if (brand)
    return `<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${brand}</g>`;
  const g = LEANED[key] as Leaned;
  const runs = g.p.flatMap(runsOf);
  const d = runs.map((run) => run.d).join("");
  const k = WEIGHTS[weight] / 2;
  const [nibBase, thinBase, n] = MARKER_NIB[size];
  const nib = nibBase * k;
  const thin = thinBase * k;
  let copies = "";
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1) - 0.5) * nib;
    copies += `<path d="${d}" transform="translate(${r2(t * 0.7)} ${r2(-t * 0.7)})"/>`;
  }
  const joints = jointsOf(g, runs);
  return (
    `<g class="icon-lines" fill="none" stroke="currentColor" stroke-width="${r2(thin)}" stroke-linecap="round" stroke-linejoin="round">${copies}</g>` +
    `<g class="icon-dots" fill="currentColor" stroke="none">${joints.map((p) => `<circle class="n" cx="${p[0]}" cy="${p[1]}" r="${r2(nib * 0.8)}"/>`).join("")}</g>`
  );
};
