// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The kit of the page tops that drift a little and glow while they work: each part takes a matrix
 * of its own, and a pulse of teal runs through the whole drawing.
 *
 * @module
 */
import {
  type Drawing,
  type Point,
  type Rig,
  type Stage,
  type Subject,
  drawing,
  lin as seg,
  sm as ease,
} from "./art-draw";

const NS = "http://www.w3.org/2000/svg";

/** An SVG transform's matrix. */
type Matrix = readonly [number, number, number, number, number, number];

/** What one frame does to each part, by its number, besides its matrix. */
interface Looks {
  /** Moves points; the third number says which side of a cut the point is on. */
  readonly warp?: Readonly<
    Record<number, (x: number, y: number) => readonly [number, number, number]>
  > | null;
  /** How much of the line shows. */
  readonly reveal?: Readonly<Record<number, number>> | null;
  readonly alpha?: Readonly<Record<number, number>>;
  /** How teal the part is. */
  readonly tint?: Readonly<Record<number, number>>;
}

/** A number to two decimals, and one held to 0 and 1. */
const f2 = (v: number): number => Math.round(v * 100) / 100;
const cl = (x: number): number => Math.min(1, Math.max(0, x));

/** Up from 0 to 1 and back again as x goes from 0 to 1. */
const bump = (x: number): number => Math.sin(Math.PI * cl(x)) ** 2;

/** One matrix after another. */
const mul = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/** Matrices: moved, turned about a point, and scaled about a point. */
const T = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
const Rot = (deg: number, c: Point): Matrix => {
  const a = (deg * Math.PI) / 180;
  const co = Math.cos(a);
  const si = Math.sin(a);
  return mul(T(c[0], c[1]), mul([co, si, -si, co, 0, 0], T(-c[0], -c[1])));
};
const Sc = (sx: number, sy: number, c: Point): Matrix =>
  mul(T(c[0], c[1]), mul([sx, 0, 0, sy, 0, 0], T(-c[0], -c[1])));

/** A matrix as text. */
const mstr = (m: Matrix): string => `matrix(${m.map((v) => Number(v.toFixed(4))).join(" ")})`;

/** Whether a matrix leaves everything where it is. */
const still = ([a, b, c, d, x, y]: Matrix): boolean =>
  Math.abs(a - 1) + Math.abs(b) + Math.abs(c) + Math.abs(d - 1) + Math.abs(x) + Math.abs(y) < 1e-4;

/** Ink mixed with a share of the marker's teal. */
const teal = (share: number): string =>
  `color-mix(in srgb, var(--mk) ${Math.round(share)}%, currentColor)`;

/** A line redrawn through moved points, cut where they change sides. */
const warped = (
  samples: readonly Point[],
  warp: (x: number, y: number) => readonly [number, number, number],
): string => {
  let side: number | null = null;
  return samples
    .map(([x, y]) => {
      const [qx, qy, s] = warp(x, y);
      const move = s !== side;
      side = s;
      return `${move ? "M" : "L"}${f2(qx)} ${f2(qy)}`;
    })
    .join("");
};

/** Writes an attribute that has changed: one written anew each frame is laid out anew. */
const write = (el: SVGElement, name: string, value: string): void => {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
};

/**
 * Draws one frame. At p 0 and 1 it is the still; between them the drawing drifts a little and one
 * pulse of teal runs through it.
 *
 * @param st The drawing on the page.
 * @param p How far the motion has played, 0 to 1.
 * @param ms Each moved part's matrix.
 * @param looks What else changes in each part.
 */
const put = (
  st: Stage,
  p: number,
  ms: Readonly<Record<number, Matrix>>,
  looks: Looks = {},
): void => {
  const drift = T(0, 0.5 * Math.sin(2 * Math.PI * p) * st.r.S * 0.11 * 0.6 * 0.4 * 0.35);
  const pulse = Math.exp(-((4 * p - 1.5) ** 2) / 1.4) * Math.sin(Math.PI * p) ** 0.5;
  for (const [j, part] of st.r.parts.entries()) {
    const own = ms[j];
    const m = own ? mul(drift, own) : drift;
    const warp = looks.warp?.[j];
    const reveal = looks.reveal?.[j];
    const alpha = looks.alpha?.[j] ?? 1;
    const glow = Math.max(pulse, looks.tint?.[j] ?? 0);
    const ink = glow > 0.02 ? teal(glow * 85) : "";
    part.wrap.setAttribute("transform", still(m) ? "" : mstr(m));
    part.wrap.style.opacity = alpha < 0.999 ? String(Math.max(0, alpha)) : "";
    part.og.style.stroke = ink;
    part.dg.style.fill = ink;
    const d = warp ? warped(part.samples, warp) : part.d0;
    if (part.path.getAttribute("d") !== d) part.setD(d);
    const L = reveal === undefined ? 0 : (part.L ??= part.path.getTotalLength());
    const dash = reveal === undefined ? "" : `${f2(reveal * L)} ${f2(L + 1)}`;
    for (const c of part.copies) c.style.strokeDasharray = dash;
    for (const n of part.dots) {
      const [x, y] = warp ? warp(n.x, n.y) : [n.x, n.y];
      write(n.el, "cx", String(warp ? f2(x) : x));
      write(n.el, "cy", String(warp ? f2(y) : y));
      // Along a line being drawn, the dots ahead are hidden and the newest glow.
      const ahead = reveal !== undefined && n.t > reveal + 0.004;
      const fresh =
        reveal === undefined || ahead || reveal >= 1 ? 0 : Math.max(0, 1 - (reveal - n.t) / 0.07);
      n.el.style.fill = fresh > 0.01 ? teal(fresh * 100) : "";
      n.el.style.opacity = ahead ? "0" : "";
    }
  }
};

/** A rig, with the pieces its motion made for it, by name. */
type Made = Rig & Record<string, SVGElement | undefined>;

/** A piece a motion adds (a flash, a lid's line): made once, and shown. */
const extra = (r: Made, key: string, make: () => SVGElement): SVGElement => {
  let piece = r[key];
  if (!piece) {
    piece = make();
    r.svg.insertBefore(piece, r.end);
    r.extras.push(piece);
    r[key] = piece;
  }
  piece.style.display = "";
  return piece;
};

/** Hides every piece the motion added. */
const hideExtras = (r: Rig): void => {
  for (const x of r.extras) x.style.display = "none";
};

/** The motion's end is its start: 1 becomes 0. */
const loop = (p: number): number => ((p % 1) + 1) % 1;

/** The pulse drawings' helpers. */
const KIT = {
  NS,
  f2,
  cl,
  seg,
  ease,
  bump,
  loop,
  mul,
  T,
  Rot,
  Sc,
  mstr,
  put,
  extra,
  hideExtras,
} as const;

/**
 * A page top that drifts and glows while it works.
 *
 * @param subject The drawing.
 */
export const pulse = (subject: Subject<typeof KIT>): Drawing => drawing(subject, KIT);
