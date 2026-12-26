// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What every page drawing is made of: its markup, its group's motif, the timings its motion is
// built from, and the moves that name its parts by number.
import { describe, expect, test, vi } from "vitest";
import {
  type Motion,
  type Subject,
  bump,
  drawing,
  lengthOf,
  lin,
  moves,
  ring,
  rot,
  scl,
  seg,
  sm,
} from "../../../../src/scripts/art/art-draw";
import { look, stage } from "../../../helpers/art-stage";

const still: Motion = () => undefined;
const subject = (more: Partial<Subject<null>> = {}): Subject<null> => ({
  group: "lab",
  lines: ["M0 0L9 9", "M1 1L2 2"],
  draw: () => still,
  ...more,
});

describe("drawing", { tags: ["sanity"] }, () => {
  test("writes every line in eleven marker copies, one copy after another, then the dots", () => {
    const { svg } = drawing(subject({ dots: [[12.5, 7]] }), null);
    const paths = [...svg.matchAll(/<path d="([^"]*)" transform="translate\(([^)]*)\)"\/>/g)];
    expect(paths.map((m) => m[1]).slice(0, 3)).toEqual(["M0 0L9 9", "M1 1L2 2", "M0 0L9 9"]);
    expect(paths.filter((_, i) => i % 2 === 0).map((m) => m[2])).toEqual([
      "-6.3 6.3",
      "-5.04 5.04",
      "-3.78 3.78",
      "-2.52 2.52",
      "-1.26 1.26",
      "0 0",
      "1.26 -1.26",
      "2.52 -2.52",
      "3.78 -3.78",
      "5.04 -5.04",
      "6.3 -6.3",
    ]);
    expect(svg).toContain('stroke-width="4.5"');
    expect(svg).toMatch(/<g fill="currentColor"><circle cx="12.5" cy="7" r="10.35"\/><\/g>$/);
  });

  test("a narrower marker keeps its copies and dots in proportion", () => {
    const { svg } = drawing(subject({ width: 3.08, dots: [[1, 1]] }), null);
    expect(svg).toContain('stroke-width="3.08"');
    expect(svg).toContain("translate(-4.31 4.31)");
    expect(svg).toContain("translate(0.86 -0.86)");
    expect(svg).toContain('r="7.08"');
  });

  test("a drawing with no dots has no dot group", () => {
    expect(drawing(subject(), null).svg).not.toContain('<g fill="currentColor">');
  });

  test("its group picks the motif, and its motion is made from the kit", () => {
    const draw = vi.fn<(kit: { a: number }) => Motion>(() => still);
    const kit = { a: 1 };
    const made = drawing({ group: "studio", lines: [], cfg: { max: 900 }, draw }, kit);
    expect(made).toMatchObject({ motif: "focus", cfg: { max: 900 }, mot: still });
    expect(draw).toHaveBeenCalledWith(kit);
    expect(drawing(subject(), null)).toMatchObject({ motif: "ruler", cfg: {} });
  });

  test("a drawing with no group the field knows can't be made", () => {
    expect(() => drawing(subject({ group: "nowhere" as "lab" }), null)).toThrow(
      "A drawing's group is unknown: nowhere",
    );
    expect(() => drawing(subject({ group: undefined as unknown as "lab" }), null)).toThrow(
      /group is unknown/,
    );
  });
});

describe("timings", { tags: ["sanity"] }, () => {
  test("lin, sm and seg run from 0 to 1 and hold there", () => {
    expect([0, 0.2, 0.3, 0.4, 1].map((q) => lin(q, 0.2, 0.4))).toEqual([
      0,
      0,
      expect.closeTo(0.5),
      1,
      1,
    ]);
    expect([-1, 0, 0.25, 0.5, 2].map(sm)).toEqual([0, 0, 0.15625, 0.5, 1]);
    expect(seg(0.25, 0.2, 0.4)).toBeCloseTo(sm(0.25));
  });

  test("bump goes up and comes back; ring swings both ways and dies away", () => {
    expect([0, 0.2, 0.3, 0.4, 1].map((q) => bump(q, 0.2, 0.4))).toEqual([
      0,
      0,
      expect.closeTo(1),
      0,
      0,
    ]);
    expect([ring(0.1, 0.2, 0.6, 2), ring(0.6, 0.2, 0.6, 2)]).toEqual([0, 0]);
    expect(ring(0.25, 0.2, 0.6, 2)).toBeCloseTo(0.875 ** 2);
    expect(ring(0.35, 0.2, 0.6, 2)).toBeCloseTo(-(0.625 ** 2));
  });

  test("rot and scl write a transform about a point", () => {
    expect(rot(9.123, 10, 20)).toBe("rotate(9.12 10.00 20.00)");
    expect(scl(1, 2, 3)).toBe("translate(1.00 2.00) scale(3.00 3.00) translate(-1.00 -2.00)");
    expect(scl(1, 2, 3, 0.5)).toContain("scale(3.00 0.50)");
  });
});

describe("moves", { tags: ["sanity"] }, () => {
  const { W, T, V, D, seq, rest } = moves();

  test("T and V touch only the parts they name", () => {
    const st = stage({}, {}, {});
    T(st, [0, 2], "rotate(1)");
    V(st, [1], false);
    V(st, [2], true, 0.5);
    expect([0, 1, 2].map((i) => look(st, i))).toMatchObject([
      { transform: "rotate(1)", shown: true, opacity: "" },
      { transform: null, shown: false, opacity: "" },
      { transform: "rotate(1)", shown: true, opacity: "0.5" },
    ]);
    T(st, [0]);
    V(st, [2], true);
    expect(look(st, 0).transform).toBeNull();
    expect(look(st, 2).opacity).toBe("");
  });

  test("D draws a share of the line with the dots it has reached", () => {
    const st = stage({
      dots: [
        [0, 0, 0],
        [50, 0, 0.5],
        [100, 0, 1],
      ],
    });
    D(st, 0, 0.5);
    expect(look(st, 0)).toMatchObject({
      dash: ["50 120", "50 120"],
      dots: [true, true, false],
    });
    D(st, 0, 0.001);
    expect(look(st, 0).dots).toEqual([false, false, false]);
    moves({ least: 0 }).D(st, 0, 0.001);
    expect(look(st, 0).dots).toEqual([true, false, false]);
    for (const whole of [1, -1]) {
      D(st, 0, 0.5);
      D(st, 0, whole);
      expect(look(st, 0)).toMatchObject({ dash: ["", ""], dots: [true, true, true] });
    }
  });

  test("seq draws each part in its own time", () => {
    const st = stage({}, {}, {});
    seq(st, 0.5, [
      [0, 0, 0.4],
      [1, 0.4, 0.6],
      [2, 0.6, 0.8],
    ]);
    expect([0, 1, 2].map((i) => look(st, i))).toMatchObject([
      { shown: true, dash: ["", ""] },
      { shown: true, dash: ["50 120", "50 120"] },
      { shown: false },
    ]);
  });

  test("rest puts every part back, and holds the motion's own parts until it has played", () => {
    const st = stage({}, {});
    T(st, [0, 1], "rotate(1)");
    D(st, 0, 0.5);
    rest(st, "pre", [1]);
    expect(look(st, 0)).toMatchObject({ transform: null, shown: true, dash: ["", ""] });
    expect(look(st, 1)).toMatchObject({ transform: null, shown: false });
    rest(st, "post", [1]);
    expect(look(st, 1).shown).toBe(true);
  });

  test("an order says which rigged part each number means", () => {
    const st = stage({ length: 1 }, { length: 2 });
    expect(moves({ order: [1, 0] }).W(st, 0)).toBe(st.r.parts[1]);
    expect(W(st, 0)).toBe(st.r.parts[0]);
  });

  test("a line is measured once, and one with no length counts as 1", () => {
    const st = stage({ length: 40 }, { length: 0 });
    const [a, b] = [W(st, 0), W(st, 1)];
    const measure = vi.spyOn(a.path, "getTotalLength");
    expect([lengthOf(a), lengthOf(a), lengthOf(b)]).toEqual([40, 40, 1]);
    expect(measure).toHaveBeenCalledTimes(1);
  });
});
