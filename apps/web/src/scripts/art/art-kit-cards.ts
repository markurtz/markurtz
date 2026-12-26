// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The kit of the card drawings. Before each frame of its motion a card's drawing is put back to
 * its still, so a motion says only what differs from it.
 *
 * @module
 */
import {
  type Drawing,
  type Motion,
  PI,
  type Part,
  type Point,
  S,
  type Stage,
  type Subject,
  bump,
  drawing,
  f,
  lin,
  moves,
  ring,
  rot,
  scl,
  sm,
} from "./art-draw";

/** A box, with its right and bottom edges and its center. */
interface Box {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly b: number;
  readonly w: number;
  readonly h: number;
  readonly cx: number;
  readonly cy: number;
}

/** A straight-edged line's corners, and the corner each of its dots sits on. */
interface Corners {
  readonly points: readonly Point[];
  readonly closed: boolean;
  readonly dots: readonly number[];
}

/** The box between two corners. */
const box = (x: number, y: number, r: number, b: number): Box => {
  return { x, y, r, b, w: r - x, h: b - y, cx: (x + r) / 2, cy: (y + b) / 2 };
};

/** Moved by x and y, in the units the cards were first drawn in. */
const tr = (x: number, y = 0): string => `translate(${f(2.8 * x)} ${f(2.8 * y)})`;

/** Grows from 0, a little past full size, and settles at 1. */
const pop = (q: number, a: number, b: number): number => {
  const u = lin(q, a, b);
  if (u <= 0) return 0;
  return u < 0.55 ? 1.18 * sm(u / 0.55) : 1.18 - 0.18 * sm((u - 0.55) / 0.45);
};

/** A point in the units the cards were first drawn in, as a place in the picture. */
const X = (x: number): number => 940 + 2.8125 * x;
const Y = (y: number): number => 60 + 2.8125 * y;

/** A hop up by h and back down between a and b. */
const hopT = (q: number, a: number, b: number, h: number): string => tr(0, -h * bump(q, a, b));

/** Each part's box and corners, measured once. */
const boxes = new WeakMap<Part, Box>();
const corners = new WeakMap<Part, Corners>();

/** A line's corners, and the corner each of its dots sits nearest. */
const cornersOf = (p: Part): Corners => {
  const known = corners.get(p);
  if (known) return known;
  const points = [...p.d0.matchAll(/(-?[\d.]+)[ ,](-?[\d.]+)/g)].map((m): Point => [
    Number(m[1]),
    Number(m[2]),
  ]);
  const nearest = (x: number, y: number): number => {
    const far = points.map((c) => Math.hypot(c[0] - x, c[1] - y));
    return far.indexOf(Math.min(...far));
  };
  const made = {
    points,
    closed: /Z\s*$/.test(p.d0),
    dots: p.dots.map((n) => nearest(n.x, n.y)),
  };
  corners.set(p, made);
  return made;
};

/** The cards' helpers, for a drawing whose parts are named in a given order. */
const kit = (order?: readonly number[]) => {
  const { W, T, V, D, seq, rest } = moves({ order });
  /** A part's box. */
  const B = (st: Stage, i: number): Box => {
    const p = W(st, i);
    const known = boxes.get(p);
    if (known) return known;
    const { x, y, width, height } = p.path.getBBox();
    const made = box(x, y, x + width, y + height);
    boxes.set(p, made);
    return made;
  };
  /** The box around several parts. */
  const BU = (st: Stage, is: readonly number[]): Box => {
    const all = is.map((i) => B(st, i));
    return box(
      Math.min(...all.map((b) => b.x)),
      Math.min(...all.map((b) => b.y)),
      Math.max(...all.map((b) => b.r)),
      Math.max(...all.map((b) => b.b)),
    );
  };
  /** Moves a straight-edged line's corners, and the dots on them. */
  const REW = (st: Stage, i: number, map: (corner: Point) => Point): void => {
    const p = W(st, i);
    const { points, closed, dots } = cornersOf(p);
    const moved = points.map((c) => map(c));
    p.setD(`M${moved.map(([x, y]) => `${f(x)} ${f(y)}`).join("L")}${closed ? "Z" : ""}`);
    for (const [k, n] of p.dots.entries()) {
      const [x, y] = moved[dots[k] as number] as Point;
      n.el.setAttribute("cx", f(x));
      n.el.setAttribute("cy", f(y));
    }
  };
  /** Parts appear, growing a little past full size, each about its own center or a given one. */
  const POP = (
    st: Stage,
    is: readonly number[],
    q: number,
    a: number,
    b: number,
    center?: Pick<Box, "cx" | "cy">,
  ): void => {
    V(st, is, q >= a);
    for (const i of is) {
      const { cx, cy } = center ?? B(st, i);
      T(st, [i], scl(cx, cy, Math.max(0.001, pop(q, a, b))));
    }
  };
  /** Parts drop in from h above, with a small bounce. */
  const drop = (
    st: Stage,
    is: readonly number[],
    q: number,
    a: number,
    b: number,
    h: number,
  ): void => {
    const u = lin(q, a, b);
    V(st, is, q >= a);
    T(st, is, tr(0, u < 0.7 ? -h * (1 - sm(u / 0.7)) : -h * 0.12 * bump(u, 0.7, 1)));
  };
  /** Parts hop up by h and land. */
  const hop = (
    st: Stage,
    is: readonly number[],
    q: number,
    a: number,
    b: number,
    h: number,
  ): void => T(st, is, hopT(q, a, b, h));
  /** A part is squashed onto its base and springs back. */
  const sq = (st: Stage, i: number, q: number, a: number, b: number, amt: number): void => {
    const e = bump(q, a, b);
    T(st, [i], scl(B(st, i).cx, B(st, i).b, 1 + amt * 0.6 * e, 1 - amt * e));
  };
  /**
   * The motion of a card: its still, then each frame from the still.
   *
   * @param skip The parts left to the motion.
   * @param fn One frame, at q from 0 to 1.
   * @param rew The parts whose corners it moves (REW), which the still puts back.
   */
  const def =
    (
      skip: readonly number[],
      fn: (st: Stage, q: number) => void,
      rew: readonly number[] = [],
    ): Motion =>
    (st, ph, q) => {
      rest(st, ph, skip);
      for (const i of rew) REW(st, i, (c) => c);
      if (ph === "fn") fn(st, q);
    };
  return {
    S,
    PI,
    f,
    lin,
    sm,
    bump,
    ring,
    pop,
    rot,
    scl,
    tr,
    hopT,
    X,
    Y,
    T,
    V,
    D,
    seq,
    B,
    BU,
    REW,
    POP,
    drop,
    hop,
    sq,
    def,
  };
};

/** A card's drawing. */
interface Card extends Subject<ReturnType<typeof kit>> {
  /** The rigged part each of the motion's numbers means, when they aren't in the rig's order. */
  readonly order?: readonly number[];
}

/**
 * A drawing for a card.
 *
 * @param subject The drawing.
 */
export const card = (subject: Card): Drawing => drawing(subject, kit(subject.order));
