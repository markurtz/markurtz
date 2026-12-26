// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The pulse kit: a frame gives each part its own matrix, line, opacity and teal, and at both ends
// of the motion the drawing is its still again.
import { describe, expect, test, vi } from "vitest";
import type { Part, Stage } from "../../../../src/scripts/art/art-draw";
import { pulse } from "../../../../src/scripts/art/art-kit-pulse";
import { look, stage } from "../../../helpers/art-stage";

type Kit = Parameters<Parameters<typeof pulse>[0]["draw"]>[0];
const got: Kit[] = [];
pulse({
  group: "professional",
  lines: [],
  draw: (made) => {
    got.push(made);
    return () => undefined;
  },
});
const kit = got[0] as Kit;

const line = {
  d: "M0 0L100 0",
  samples: [
    [0, 0],
    [50, 0],
    [100, 0],
  ] as const,
  dots: [
    [0, 0, 0],
    [50, 0, 0.5],
    [100, 0, 1],
  ] as const,
};
const part = (st: Stage, i = 0) => st.r.parts[i] as Part;
/** The part's drawing, as markup. */
const markup = (st: Stage) => part(st).wrap.innerHTML.replaceAll(' style=""', "");

describe("matrices", { tags: ["sanity"] }, () => {
  test("turn and scale about a point, and write themselves short", () => {
    const { Rot, Sc, T, mul, mstr } = kit;
    expect(mstr(Rot(90, [10, 0]))).toBe("matrix(0 1 -1 0 10 -10)");
    expect(mstr(Sc(2, 1, [10, 0]))).toBe("matrix(2 0 0 1 -10 0)");
    expect(mstr(mul(T(5, 0), Sc(2, 2, [0, 0])))).toBe("matrix(2 0 0 2 5 0)");
  });

  test("bump goes up and back, cl holds to 0 and 1, and loop turns 1 into 0", () => {
    expect([0, 0.5, 1].map(kit.bump)).toEqual([0, 1, expect.closeTo(0)]);
    expect([-1, 0.5, 2].map(kit.cl)).toEqual([0, 0.5, 1]);
    expect([0, 0.25, 1].map(kit.loop)).toEqual([0, 0.25, 0]);
  });
});

describe("put", { tags: ["sanity"] }, () => {
  test("drifts and glows as it works, and is the still at both ends", () => {
    const st = stage(line);
    kit.put(st, 0, {});
    const still = markup(st);
    expect(part(st).wrap.getAttribute("transform")).toBe("");
    kit.put(st, 0.25, {});
    expect(part(st).wrap.getAttribute("transform")).toBe("matrix(1 0 0 1 0 4.62)");
    expect(part(st).og.style.stroke).toContain("var(--mk)");
    kit.put(st, 1, {});
    expect(markup(st)).toBe(still);
  });

  test("a warp moves the line and its dots, cut where the points change sides", () => {
    const st = stage(line);
    kit.put(st, 0, {}, { warp: { 0: (x, y) => [x + 0.123, y, x < 60 ? 0 : 1] } });
    expect(part(st).path.getAttribute("d")).toBe("M0.12 0L50.12 0M100.12 0");
    expect(part(st).dots[1]?.el.getAttribute("cx")).toBe("50.12");
    kit.put(st, 0, {});
    expect(part(st).path.getAttribute("d")).toBe(line.d);
    expect(part(st).dots[1]?.el.getAttribute("cx")).toBe("50");
  });

  test("a line being drawn hides the dots ahead, and the newest one glows", () => {
    const st = stage(line);
    kit.put(st, 0, {}, { reveal: { 0: 0.51 } });
    expect(look(st, 0).dash).toEqual(["51 101", "51 101"]);
    expect(part(st).dots.map((n) => [n.el.style.fill !== "", n.el.style.opacity])).toEqual([
      [false, ""],
      [true, ""],
      [false, "0"],
    ]);
    kit.put(st, 0, {}, { reveal: { 0: 1 } });
    expect(part(st).dots.map((n) => n.el.style.fill + n.el.style.opacity)).toEqual(["", "", ""]);
    kit.put(st, 0, {});
    expect(look(st, 0).dash).toEqual(["", ""]);
  });

  test("a part takes its own matrix, opacity and teal", () => {
    const st = stage(line, line);
    kit.put(st, 0, { 1: kit.T(3, 4) }, { alpha: { 1: 0.4 }, tint: { 1: 1 } });
    expect(part(st, 0).wrap.style.opacity).toBe("");
    expect(part(st, 1).wrap.style.opacity).toBe("0.4");
    expect(part(st, 1).wrap.getAttribute("transform")).toBe("matrix(1 0 0 1 3 4)");
    expect(part(st, 1).dg.style.fill).toContain("85%");
  });

  test("a frame that changes no line writes none, so the browser needn't lay it out again", () => {
    const st = stage(line);
    kit.put(st, 0.2, {});
    const writes = part(st).dots.map((n) => vi.spyOn(n.el, "setAttribute"));
    const lines = part(st).copies.map((c) => vi.spyOn(c, "setAttribute"));
    kit.put(st, 0.3, {});
    for (const spy of [...writes, ...lines]) expect(spy).not.toHaveBeenCalled();
  });
});

describe("extra pieces", { tags: ["sanity"] }, () => {
  test("a piece is made once, above the drawing and below the marker, and can be hidden", () => {
    const { r } = stage(line);
    const make = vi.fn<() => SVGElement>(() => document.createElementNS(kit.NS, "path"));
    const rig = r as Parameters<Kit["extra"]>[0];
    const piece = kit.extra(rig, "flash", make);
    expect(piece.nextSibling).toBe(r.end);
    expect(r.extras).toEqual([piece]);
    kit.hideExtras(r);
    expect(piece.style.display).toBe("none");
    expect(kit.extra(rig, "flash", make)).toBe(piece);
    expect(piece.style.display).toBe("");
    expect(make).toHaveBeenCalledTimes(1);
  });
});
