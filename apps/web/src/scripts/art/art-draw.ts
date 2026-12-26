// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What every page drawing is made of: its group, its lines and dots, and its motion.
 *
 * A drawing (subj/art-<subject>.js) hands one of the four kits its group, its paths and a
 * `draw(kit)`, which returns the motion. The kit holds the helpers that kind of drawing moves with;
 * the ones they share are here.
 *
 * - art-kit-cards: a card's drawing, set back to rest before each frame of its motion.
 * - art-kit-works: the coming-soon drawings of albums, films and project plans.
 * - art-kit-scenes: page tops and post cards that play a small scene.
 * - art-kit-pulse: page tops that drift a little while a pulse of teal runs through them.
 *
 * @module
 */

/** A point, in the drawing's own units. */
export type Point = readonly [x: number, y: number];

/** One ink dot: where it sits, and how far along its part's line (0 to 1). */
export interface Dot {
  readonly el: SVGCircleElement;
  readonly x: number;
  readonly y: number;
  readonly t: number;
}

/** One part of a rigged drawing: a line, with its marker copies and its ink dots. */
export interface Part {
  /** The first marker copy, which the line is measured on. */
  readonly path: SVGPathElement;
  readonly copies: readonly SVGPathElement[];
  readonly dots: readonly Dot[];
  /** Points along the line. */
  readonly samples: readonly Point[];
  /** The line's box: left, top, right, bottom. */
  readonly bb: readonly [number, number, number, number];
  /** The box's center. */
  readonly c: Point;
  /** The line as drawn. */
  readonly d0: string;
  /** Redraws every copy of the line. */
  readonly setD: (d: string) => void;
  /** The part's group, which holds the group of its line and the group of its dots. */
  readonly wrap: SVGGElement;
  readonly og: SVGGElement;
  readonly dg: SVGGElement;
  /** The line's length, once measured. */
  L?: number;
}

/** A rigged drawing, as art-motion.js makes it. */
export interface Rig {
  readonly svg: SVGSVGElement;
  readonly parts: readonly Part[];
  /** The larger side of the drawing's box. */
  readonly S: number;
  /** What a motion added; the page art hides it while the motion rests. */
  readonly extras: SVGElement[];
  /** What a motion adds goes before this marker: above the drawing, below the marker line. */
  readonly end: Comment;
}

/** A drawing on the page (what a motion reads of it). */
export interface Stage {
  readonly r: Rig;
}

/** Where a drawing's motion is: before it plays, playing, or finished. */
export type Phase = "pre" | "fn" | "post";

/**
 * A drawing's motion. It plays once, builds to one peak and settles.
 *
 * @param st The drawing on the page.
 * @param ph Its phase.
 * @param q How far the motion has played, 0 to 1.
 * @param e How much of the drawing has been undrawn, 0 to 1.
 */
export type Motion = (st: Stage, ph: Phase, q: number, e: number) => void;

/** How the page art plays a drawing. */
export interface Settings {
  /** The parts the marker leaves to the motion. */
  readonly skip?: readonly number[];
  /** How long the motion may run, in milliseconds. */
  readonly max?: number;
  /** Points the drawing reaches while it moves, so the field's rows stop around them. */
  readonly env?: readonly Point[];
  /** Where the marker comes in, and where it leaves. */
  readonly jin?: Point;
  readonly jout?: Point;
  /** The marker comes in and leaves at the first part's two ends. */
  readonly ends?: boolean;
}

/** The field motif behind each group's drawings (art-field2.js). */
export const MOTIFS = {
  professional: "gantt",
  lab: "ruler",
  studio: "focus",
  general: "dashdot",
} as const;

/** The part of the site a drawing belongs to. */
export type Group = keyof typeof MOTIFS;

/** What a drawing's script hands its kit. */
export interface Subject<Kit> {
  readonly group: Group;
  /** Each line's path. */
  readonly lines: readonly string[];
  /** Each ink dot's center. The monogram has none. */
  readonly dots?: readonly Point[];
  /** The marker's width, when it isn't the usual one. */
  readonly width?: number;
  readonly cfg?: Settings;
  /** Makes the motion from the kit's helpers. */
  readonly draw: (kit: Kit) => Motion;
}

/** A drawing, ready for the page art. */
export interface Drawing {
  /** The picture's markup. */
  readonly svg: string;
  readonly motif: (typeof MOTIFS)[Group];
  readonly cfg: Settings;
  readonly mot: Motion;
}

/** The marker's usual width. */
const WIDTH = 4.5;
/** A marker line is this many copies of its path either side of it. */
const COPIES = 5;
/** How far apart the copies sit, and an ink dot's radius, as shares of the marker's width. */
const STEP = 0.28;
const DOT = 2.3;

/** A number as the markup writes it, to two decimals. */
const short = (v: number): string => String(Math.round(v * 100) / 100);

/** The picture's markup: every line in each marker copy, then the ink dots. */
const markup = (lines: readonly string[], dots: readonly Point[], width: number): string => {
  const copies = Array.from({ length: 2 * COPIES + 1 }, (_, i) => (i - COPIES) * STEP * width);
  const paths = copies.flatMap((o) =>
    lines.map((d) => `<path d="${d}" transform="translate(${short(o)} ${short(-o)})"/>`),
  );
  const circles = dots.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${short(DOT * width)}"/>`);
  const ink = circles.length > 0 ? `<g fill="currentColor">${circles.join("")}</g>` : "";
  return `<g fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${paths.join("")}</g>${ink}`;
};

/**
 * Makes a drawing from what its script says and the kit it moves with.
 *
 * @param subject The drawing's group, lines, dots, settings and motion.
 * @param kit The helpers its motion uses.
 * @throws {Error} If the drawing names no group the field has a motif for.
 */
export const drawing = <Kit>(subject: Subject<Kit>, kit: Kit): Drawing => {
  const { group, lines, dots = [], width = WIDTH, cfg = {}, draw } = subject;
  if (!Object.hasOwn(MOTIFS, group)) throw new Error(`A drawing's group is unknown: ${group}`);
  return { svg: markup(lines, dots, width), motif: MOTIFS[group], cfg, mot: draw(kit) };
};

export const S = Math.sin;
export const PI = Math.PI;

/** A number as a motion writes it into the page. */
export const f = (v: number): string => v.toFixed(2);

/** How far q is from a to b, held to 0 and 1. */
export const lin = (q: number, a: number, b: number): number =>
  Math.max(0, Math.min(1, (q - a) / (b - a)));

/** Eases 0 to 1 at both ends. */
export const sm = (v: number): number => {
  const x = Math.max(0, Math.min(1, v));
  return x * x * (3 - 2 * x);
};

/** How far q is from a to b, eased. */
export const seg = (q: number, a: number, b: number): number => sm((q - a) / (b - a));

/** Up from 0 to 1 and back again between a and b. */
export const bump = (q: number, a: number, b: number): number => {
  const x = (q - a) / (b - a);
  return x <= 0 || x >= 1 ? 0 : S(PI * x);
};

/** A damped wobble: n swings that start at a and are gone by b. */
export const ring = (q: number, a: number, b: number, n: number): number => {
  if (q < a || q >= b) return 0;
  const x = (q - a) / (b - a);
  return S(2 * PI * n * x) * (1 - x) * (1 - x);
};

/** Transforms, as text: turned about a point, and scaled about a point. */
export const rot = (a: number, cx: number, cy: number): string =>
  `rotate(${f(a)} ${f(cx)} ${f(cy)})`;
export const scl = (cx: number, cy: number, sx: number, sy = sx): string =>
  `translate(${f(cx)} ${f(cy)}) scale(${f(sx)} ${f(sy)}) translate(${f(-cx)} ${f(-cy)})`;

/** A part's length, measured once. */
export const lengthOf = (p: Part): number => (p.L ??= p.path.getTotalLength() || 1);

/** How {@link moves} finds parts and draws their lines. */
interface MoveOptions {
  /** The rigged part each of the motion's numbers means, when they aren't in the rig's order. */
  readonly order?: readonly number[] | undefined;
  /** The share of a line that has to be drawn before its first dot shows. */
  readonly least?: number;
}

/** The moves that name parts by number, which the cards, works and scenes kits share. */
export interface Moves {
  /** One part. */
  readonly W: (st: Stage, i: number) => Part;
  /** Transforms parts; with no transform, puts them back. */
  readonly T: (st: Stage, is: readonly number[], transform?: string) => void;
  /** Shows or hides parts, at a given opacity while they fade. */
  readonly V: (st: Stage, is: readonly number[], shown: boolean, opacity?: number) => void;
  /** Draws the first share g of a part's line, with the dots it has reached; -1 is the whole line. */
  readonly D: (st: Stage, i: number, g: number) => void;
  /** Draws parts in turn, each between its own start and end. */
  readonly seq: (
    st: Stage,
    q: number,
    list: readonly (readonly [part: number, from: number, to: number])[],
  ) => void;
  /** The still: parts in place with whole lines, and those left to the motion hidden before it. */
  readonly rest: (st: Stage, ph: Phase, skip?: readonly number[]) => void;
}

/** Every part's number. */
const all = (st: Stage): number[] => st.r.parts.map((_, i) => i);

/** Makes the moves that name parts by number. */
export const moves = ({ order, least = 0.002 }: MoveOptions = {}): Moves => {
  const W: Moves["W"] = (st, i) => st.r.parts[order?.[i] ?? i] as Part;
  const T: Moves["T"] = (st, is, transform) => {
    for (const i of is) {
      const { wrap } = W(st, i);
      if (transform) wrap.setAttribute("transform", transform);
      else wrap.removeAttribute("transform");
    }
  };
  const V: Moves["V"] = (st, is, shown, opacity = 1) => {
    for (const i of is) {
      const { style } = W(st, i).wrap;
      style.visibility = shown ? "" : "hidden";
      style.opacity = shown && opacity < 0.999 ? f(Math.max(0, opacity)) : "";
    }
  };
  const D: Moves["D"] = (st, i, g) => {
    const p = W(st, i);
    const L = lengthOf(p);
    const whole = g < 0 || g >= 1;
    for (const c of p.copies)
      c.style.strokeDasharray = whole ? "" : `${f(L * Math.max(0, g))} ${f(L + 20)}`;
    for (const n of p.dots)
      n.el.style.visibility = whole || (g > least && n.t <= g + 0.02) ? "" : "hidden";
  };
  const seq: Moves["seq"] = (st, q, list) => {
    for (const [i, a, b] of list) {
      V(st, [i], q >= a);
      D(st, i, q >= b ? 1 : Math.max(0.003, lin(q, a, b)));
    }
  };
  const rest: Moves["rest"] = (st, ph, skip = []) => {
    T(st, all(st));
    for (const i of all(st)) D(st, i, -1);
    V(st, skip, ph !== "pre");
  };
  return { W, T, V, D, seq, rest };
};
