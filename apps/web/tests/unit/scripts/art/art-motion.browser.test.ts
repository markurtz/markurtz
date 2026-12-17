// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The art motion: every subject with a loop rigs on its drawing and poses through each of its loops
// without throwing, and its working part moves; the page art drives it, so it has no driver of its
// own. In a real browser, because rigging measures SVG.
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { art, loadRuntime, loadSubjects } from "../../../helpers/art-host";

const MODES = ["combo", "none"] as const;
/** The loop in steps, with one early step for motions that start in its first few hundredths. */
const STEPS = [0.02, ...Array.from({ length: 21 }, (_, i) => i / 20)];

/** A small picture on the page, from its inner SVG. */
const made = (inner: string): SVGSVGElement => {
  const svg = new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">${inner}</svg>`,
    "image/svg+xml",
  ).documentElement as unknown as SVGSVGElement;
  const el = document.importNode(svg, true);
  document.body.append(el);
  return el;
};

/** A subject's drawing on the page, rigged as the page art rigs it. */
const rigged = (k: string) => {
  const svg = made(art().SUBJ[k] as string);
  svg.setAttribute("viewBox", "0 0 1920 660");
  return { svg, r: art().ArtMotion.rig(svg, `x/${k}`) };
};

/** Every transform and path in a picture, to tell whether a pose moved anything. */
const shape = (svg: SVGSVGElement): string =>
  [...svg.querySelectorAll("[transform], path, circle")]
    .map(
      (el) =>
        `${el.getAttribute("transform") ?? ""}${el.getAttribute("d") ?? ""}${el.getAttribute("cx") ?? ""}${el.getAttribute("style") ?? ""}`,
    )
    .join("|");

beforeAll(async () => {
  await loadSubjects();
  await loadRuntime("art-motion");
});

const RINGS =
  '<g fill="#5b6b8c"><circle cx="20" cy="20" r="2"/><circle cx="380" cy="280" r="3"/></g><g fill="#8899aa"><circle cx="200" cy="20" r="2"/></g>';
const LINKS =
  '<path stroke="#5b6b8c" stroke-opacity="0.3" d="M20 20L380 280"/><path stroke="#5b6b8c" d="M20 20L120 152M300 10L310 12"/><path stroke="#5b6b8c" d="M21 20L200 21"/>';
const OUTLINE = '<g fill="none" stroke="#0b1b3f"><path d="M100 150L300 150"/></g>';

afterEach(() => {
  vi.useRealTimers();
});

const LOOPS = (): Record<string, { id: string }[]> => art().ArtMotion.LOOPS;

describe("rig and pose", { tags: ["regression"] }, () => {
  test("every subject with a loop has a drawing, and a pick", () => {
    expect(Object.keys(LOOPS()).filter((k) => !art().SUBJ[k])).toEqual([]);
    expect(Object.keys(art().ArtMotion.PICK).toSorted()).toEqual(Object.keys(LOOPS()).toSorted());
  });

  test.each(["home", "professional", "research", "link-expired", "studio"])(
    "%s poses through every loop, and its working part moves",
    (k) => {
      const { svg, r } = rigged(k);
      const still = shape(svg);
      let moved = false;
      for (const { id } of LOOPS()[k] ?? []) {
        for (const md of MODES) {
          for (const p of STEPS) {
            r.lastSig = "";
            art().ArtMotion.pose(r, p, id, 0.6, md, false);
            if (shape(svg) !== still) moved = true;
          }
          art().ArtMotion.pose(r, 0.5, id, 0.6, md, true);
        }
      }
      expect(moved).toBe(true);
    },
  );

  test("a part's extras sit above the drawing and below anything added after rigging", () => {
    const { svg, r } = rigged("studio");
    const after = svg.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "path"));
    for (const id of ["A", "B", "C"]) for (const p of STEPS) art().ArtMotion.pose(r, p, id);
    const extras = (r as unknown as { extras: Element[] }).extras;
    expect(extras.length).toBeGreaterThan(0);
    for (const el of extras) {
      expect(el.parentNode).toBe(svg);
      expect(el.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  test("an unknown loop falls back to the subject's first; posing the same frame twice is skipped", () => {
    const { svg, r } = rigged("studio");
    art().ArtMotion.pose(r, 0.4, "Z");
    expect(r.var).toBe(art().ArtMotion.LOOPS["studio"]?.[0]?.id);
    const changes: MutationRecord[] = [];
    const watch = new MutationObserver((records) => changes.push(...records));
    watch.observe(svg, { subtree: true, attributes: true, childList: true });
    art().ArtMotion.pose(r, 0.4, "Z");
    changes.push(...watch.takeRecords());
    watch.disconnect();
    expect(changes).toEqual([]);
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
    expect("init" in art().ArtMotion).toBe(false);
  });
});

describe("odd pictures", { tags: ["regression"] }, () => {
  test("a picture with only joints and links moves its network, glowing while it moves", () => {
    const svg = made(RINGS + LINKS);
    const r = art().ArtMotion.rig(svg, "x/studio");
    const before = svg.innerHTML;
    for (const md of MODES) for (const p of STEPS) art().ArtMotion.pose(r, p, "A", 0.6, md);
    expect(svg.innerHTML).not.toBe(before);
    // a glowing joint goes back to its own fill when the glow stops
    art().ArtMotion.pose(r, 0.5, "A", 0.6, "combo");
    art().ArtMotion.pose(r, 0.5, "A", 0.6, "none");
    expect(svg.querySelector("g")?.getAttribute("fill")).toBe("#5b6b8c");
  });

  test("a picture with joints, links, an outline and a plain shape rigs to one part and poses through its loop", () => {
    const svg = made(RINGS + LINKS + OUTLINE + '<rect width="400" height="300"/>');
    const r = art().ArtMotion.rig(svg, "x/research");
    expect(r.parts).toHaveLength(1);
    expect(() => {
      for (const p of STEPS) art().ArtMotion.pose(r, p, "B");
    }).not.toThrow();
  });

  test.each(["home", "professional", "research", "link-expired", "studio"])(
    "%s with too few parts for its motion stays still without throwing",
    (k) => {
      const svg = made(OUTLINE);
      const r = art().ArtMotion.rig(svg, `x/${k}`);
      expect(() => {
        for (const { id } of art().ArtMotion.LOOPS[k] ?? [])
          for (const p of STEPS) art().ArtMotion.pose(r, p, id, 0.6, "combo");
      }).not.toThrow();
    },
  );

  test.each(["home", "studio"])("%s with no parts at all stays still", (k) => {
    const r = art().ArtMotion.rig(made(RINGS), `x/${k}`);
    for (const { id } of art().ArtMotion.LOOPS[k] ?? [])
      for (const p of STEPS) art().ArtMotion.pose(r, p, id);
    expect(r.parts).toHaveLength(0);
  });

  test("an empty picture rigs to nothing", () => {
    const r = art().ArtMotion.rig(made(""), "x/studio");
    art().ArtMotion.pose(r, 0.5, "A");
    expect(r.parts).toHaveLength(0);
  });
});
