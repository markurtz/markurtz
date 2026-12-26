// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A drawing on a page without a browser: parts with set lengths, boxes and dots, for the motions'
// helpers. The real drawings are measured and played in the browser tests.
import type { Part, Point, Stage } from "../../src/scripts/art/art-draw";

const SVGNS = "http://www.w3.org/2000/svg";

/** What a test says of a part. */
interface PartOptions {
  readonly d?: string;
  readonly length?: number;
  readonly bb?: readonly [number, number, number, number];
  readonly samples?: readonly Point[];
  /** Each dot's place, and how far along the line it sits. */
  readonly dots?: readonly (readonly [x: number, y: number, t: number])[];
}

/** A new SVG element. */
const make = <K extends "g" | "path" | "circle">(name: K) => document.createElementNS(SVGNS, name);

/** One part: two marker copies, and its dots. */
const part = (options: PartOptions): Part => {
  const { d = "M0 0L100 0", length = 100, bb = [0, 0, 100, 0], samples = [], dots = [] } = options;
  const [wrap, og, dg] = [make("g"), make("g"), make("g")];
  const copies = [make("path"), make("path")];
  for (const c of copies) c.setAttribute("d", d);
  const path = copies[0] as SVGPathElement;
  path.getTotalLength = () => length;
  path.getBBox = () => new DOMRect(bb[0], bb[1], bb[2] - bb[0], bb[3] - bb[1]);
  og.append(...copies);
  wrap.append(og, dg);
  return {
    path,
    copies,
    samples,
    bb,
    d0: d,
    wrap,
    og,
    dg,
    c: [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2],
    dots: dots.map(([x, y, t]) => {
      const el = make("circle");
      el.setAttribute("cx", String(x));
      el.setAttribute("cy", String(y));
      dg.append(el);
      return { el, x, y, t };
    }),
    setD: (next) => {
      for (const c of copies) c.setAttribute("d", next);
    },
  };
};

/** A drawing of the given parts, on the page. */
export const stage = (...parts: PartOptions[]): Stage => {
  const svg = document.createElementNS(SVGNS, "svg");
  const made = parts.map(part);
  const end = document.createComment("");
  svg.append(...made.map((p) => p.wrap), end);
  return { r: { svg, parts: made, S: 1000, extras: [], end } };
};

/** A part's own look: its transform, and whether and how it shows. */
export const look = (st: Stage, i: number) => {
  const { wrap, copies, dots } = st.r.parts[i] as Part;
  return {
    transform: wrap.getAttribute("transform"),
    shown: wrap.style.visibility !== "hidden",
    opacity: wrap.style.opacity,
    dash: copies.map((c) => c.style.strokeDasharray),
    dots: dots.map((n) => n.el.style.visibility !== "hidden"),
  };
};
