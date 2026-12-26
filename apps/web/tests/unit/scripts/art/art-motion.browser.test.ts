// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The rig: every subject splits into one wrapper per part, each holding its marker copies and its
// own ink dots, with a slot for what a motion adds above the drawing; the page art drives it, so it
// has no driver of its own. In a real browser, because rigging measures SVG.
import { beforeAll, describe, expect, test, vi } from "vitest";
import { SUBJECTS, art, loadRuntime, loadSubjects } from "../../../helpers/art-host";

const SVGNS = "http://www.w3.org/2000/svg";

/** A subject's drawing on the page, rigged as the page art rigs it. */
const rigged = (k: string) => {
  const svg = document.createElementNS(SVGNS, "svg");
  svg.setAttribute("viewBox", "0 0 1920 660");
  svg.innerHTML = art().ART_DRAWINGS[k]?.svg ?? "";
  document.body.append(svg);
  return { svg, r: art().ArtMotion.rig(svg) };
};

beforeAll(async () => {
  await loadSubjects();
  await loadRuntime("art-motion");
});

describe("rig", { tags: ["regression"] }, () => {
  test.each(SUBJECTS)("%s rigs into parts, each with its copies and its own dots", (k) => {
    const { svg, r } = rigged(k);
    const copies = svg.querySelectorAll("path").length;
    const dots = svg.querySelectorAll("circle").length;
    expect(r.parts.length).toBeGreaterThan(0);
    expect(r.parts.reduce((n, p) => n + p.copies.length, 0)).toBe(copies);
    expect(r.parts.reduce((n, p) => n + p.dots.length, 0)).toBe(dots);
    for (const p of r.parts) {
      expect(p.wrap.parentNode).toBe(svg);
      for (const c of p.copies) expect(c.getAttribute("d")).toBe(p.path.getAttribute("d"));
      for (const n of p.dots) {
        expect(p.wrap.contains(n.el)).toBe(true);
        expect(n.t).toBeGreaterThanOrEqual(0);
        expect(n.t).toBeLessThanOrEqual(1);
      }
    }
    expect(r.S).toBeGreaterThan(0);
    svg.remove();
  });

  test("the monogram, which has no ink dots, rigs like the others", () => {
    const { r } = rigged("home");
    expect(r.parts[0]?.dots).toEqual([]);
    expect(r.dotR).toBe(2);
  });

  test("what a motion adds sits above the drawing and below anything added after rigging", () => {
    const { svg, r } = rigged("studio");
    const after = svg.appendChild(document.createElementNS(SVGNS, "path"));
    const added = svg.insertBefore(document.createElementNS(SVGNS, "circle"), r.end);
    const last = r.parts.at(-1)?.wrap as SVGGElement;
    expect(last.compareDocumentPosition(added) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(added.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("no driver of its own", { tags: ["sanity"] }, () => {
  test("loading it adds no scroll or resize listener and sets up nothing on the page", async () => {
    const added = vi.spyOn(window, "addEventListener");
    await import(
      /* @vite-ignore */ `../../../../src/scripts/art/art-motion.js?fresh=${Date.now()}`
    );
    const kinds = added.mock.calls.map(([kind]) => kind);
    added.mockRestore();
    expect(kinds).not.toContain("scroll");
    expect(kinds).not.toContain("resize");
    expect(Object.keys(art().ArtMotion)).toEqual(["rig"]);
  });
});
