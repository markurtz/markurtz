// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The cards' kit: each frame starts from the still, parts pop, drop, hop and squash about their
// own boxes, and a straight-edged line's corners carry their dots.
import { describe, expect, test, vi } from "vitest";
import type { Stage } from "../../../../src/scripts/art/art-draw";
import { card } from "../../../../src/scripts/art/art-kit-cards";
import { look, stage } from "../../../helpers/art-stage";

type Draw = Parameters<typeof card>[0]["draw"];
type Kit = Parameters<Draw>[0];

/** The kit, as a drawing gets it. */
const kitOf = (order?: readonly number[]): Kit => {
  const got: Kit[] = [];
  card({
    group: "lab",
    lines: [],
    ...(order && { order }),
    draw: (kit) => {
      got.push(kit);
      return () => undefined;
    },
  });
  return got[0] as Kit;
};
const kit = kitOf();
const transform = (st: Stage, i = 0) => look(st, i).transform;

describe("card", { tags: ["sanity"] }, () => {
  test("every frame starts from the still, so a frame never keeps what an earlier one did", () => {
    const st = stage({}, {});
    const mot = kit.def([1], (on, q) => {
      if (q < 0.5) kit.T(on, [0], kit.tr(1, 2));
      else kit.V(on, [1], false);
    });
    mot(st, "pre", 0, 0);
    expect([transform(st), look(st, 1).shown]).toEqual([null, false]);
    mot(st, "fn", 0.1, 0);
    expect([transform(st), look(st, 1).shown]).toEqual(["translate(2.80 5.60)", true]);
    mot(st, "fn", 0.9, 0);
    expect([transform(st), look(st, 1).shown]).toEqual([null, false]);
    mot(st, "post", 1, 0);
    expect(look(st, 1).shown).toBe(true);
  });

  test("a part's box is measured once, and several parts share one box", () => {
    const st = stage({ bb: [0, 10, 20, 30] }, { bb: [10, 0, 60, 20] });
    const measure = vi.spyOn(st.r.parts[0]?.path as SVGPathElement, "getBBox");
    expect(kit.B(st, 0)).toEqual({ x: 0, y: 10, r: 20, b: 30, w: 20, h: 20, cx: 10, cy: 20 });
    expect(kit.BU(st, [0, 1])).toEqual({ x: 0, y: 0, r: 60, b: 30, w: 60, h: 30, cx: 30, cy: 15 });
    expect(measure).toHaveBeenCalledTimes(1);
  });

  test("POP hides a part until its time, then grows it past full size and settles", () => {
    const st = stage({ bb: [0, 0, 20, 10] });
    kit.POP(st, [0], 0.1, 0.2, 0.4);
    expect(look(st, 0).shown).toBe(false);
    kit.POP(st, [0], 0.31, 0.2, 0.4);
    expect(transform(st)).toBe("translate(10.00 5.00) scale(1.18 1.18) translate(-10.00 -5.00)");
    kit.POP(st, [0], 1, 0.2, 0.4, { cx: 1, cy: 2 });
    expect(transform(st)).toBe("translate(1.00 2.00) scale(1.00 1.00) translate(-1.00 -2.00)");
  });

  test("drop falls from above and bounces; hop goes up and lands", () => {
    const st = stage({});
    kit.drop(st, [0], 0.1, 0.2, 0.4, 10);
    expect(look(st, 0)).toMatchObject({ shown: false, transform: "translate(0.00 -28.00)" });
    kit.drop(st, [0], 0.37, 0.2, 0.4, 10);
    expect(transform(st)).toBe("translate(0.00 -3.36)");
    kit.drop(st, [0], 1, 0.2, 0.4, 10);
    expect(look(st, 0)).toMatchObject({ shown: true, transform: "translate(0.00 0.00)" });
    kit.hop(st, [0], 0.3, 0.2, 0.4, 10);
    expect(transform(st)).toBe("translate(0.00 -28.00)");
  });

  test("sq squashes a part onto its base", () => {
    const st = stage({ bb: [0, 0, 20, 10] });
    kit.sq(st, 0, 0.3, 0.2, 0.4, 0.5);
    expect(transform(st)).toBe("translate(10.00 10.00) scale(1.30 0.50) translate(-10.00 -10.00)");
  });

  test("REW moves a line's corners and the dot on each, and the still puts them back", () => {
    const d = "M0.00 0.00L10.00 0.00L10.00 10.00Z";
    const st = stage({ d, dots: [[10, 10, 1]] }, { d: "M0 0L5 5", dots: [[0, 0, 0]] });
    const mot = kit.def([], (on) => kit.REW(on, 0, ([x, y]) => [x * 2, y + 1]), [0]);
    const [part, open] = st.r.parts;
    mot(st, "fn", 0.5, 0);
    expect(part?.copies.map((c) => c.getAttribute("d"))).toEqual(
      Array(2).fill("M0.00 1.00L20.00 1.00L20.00 11.00Z"),
    );
    expect(part?.dots[0]?.el.getAttribute("cx")).toBe("20.00");
    expect(part?.dots[0]?.el.getAttribute("cy")).toBe("11.00");
    mot(st, "post", 1, 0);
    expect(part?.path.getAttribute("d")).toBe(d);
    kit.REW(st, 1, ([x, y]) => [x, y]);
    expect(open?.path.getAttribute("d")).toBe("M0.00 0.00L5.00 5.00");
  });

  test("a drawing's own order names its parts", () => {
    const st = stage({}, {});
    const { T, X, Y } = kitOf([1, 0]);
    T(st, [0], `at ${X(160)} ${Y(96)}`);
    expect([transform(st, 0), transform(st, 1)]).toEqual([null, "at 1390 330"]);
  });
});
