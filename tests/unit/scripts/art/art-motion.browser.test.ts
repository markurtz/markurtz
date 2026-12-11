// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The art motion (art-scripts map rows 10 to 14): toSvg strips metadata and inks a page picture
// with currentColor; every subject rigs and poses through each of its loops in every mode without
// throwing, and its working part moves; the page art drives it, so it has no driver of its own. In
// a real browser, because rigging measures SVG.
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { PICTURES, art, loadRuntime } from "../../../helpers/art-host";

const MODES = ["combo", "parts", "signal", "drift", "apart", "none"] as const;
const STEPS = Array.from({ length: 21 }, (_, i) => i / 20);

/** The picture a subject rigs on: its hero, or its edge picture. */
const pictureOf = (k: string): string =>
  (PICTURES[`heroes/${k}.svg`] ?? PICTURES[`edge/${k}.svg`]) as string;

/** A subject's picture on the page, rigged. */
const rigged = (k: string, view = "page") => {
  const svg = art().ArtMotion.toSvg(pictureOf(k), view);
  document.body.append(svg);
  return { svg, r: art().ArtMotion.rig(svg, `x/${k}`) };
};

/** Every transform and path in a picture, to tell whether a pose moved anything. */
const shape = (svg: SVGSVGElement): string =>
  [...svg.querySelectorAll("[transform], path, circle")]
    .map(
      (el) =>
        `${el.getAttribute("transform") ?? ""}${el.getAttribute("d") ?? ""}${el.getAttribute("cx") ?? ""}`,
    )
    .join("|");

beforeAll(async () => {
  await loadRuntime("art-motion");
});

/** A small made-up picture: optional joint rings, network links and a subject outline. */
const made = (inner: string): SVGSVGElement => {
  const svg = new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">${inner}</svg>`,
    "image/svg+xml",
  ).documentElement as unknown as SVGSVGElement;
  const el = document.importNode(svg, true);
  document.body.append(el);
  return el;
};
const RINGS =
  '<g fill="#5b6b8c"><circle cx="20" cy="20" r="2"/><circle cx="380" cy="280" r="3"/></g><g fill="#8899aa"><circle cx="200" cy="20" r="2"/></g>';
const LINKS =
  '<path stroke="#5b6b8c" stroke-opacity="0.3" d="M20 20L380 280"/><path stroke="#5b6b8c" d="M20 20L120 152M300 10L310 12"/>';
const OUTLINE = '<g fill="none" stroke="#0b1b3f"><path d="M100 150L300 150"/></g>';
/** An outline wider than its frame, so the web's frame grows to hold it. */
const WIDE = '<g fill="none" stroke="#0b1b3f"><path d="M0 0L400 300"/></g>';

afterEach(() => {
  vi.useRealTimers();
});

describe("toSvg", { tags: ["sanity"] }, () => {
  test("a page picture loses its metadata, plate and scrim, and takes currentColor", () => {
    const svg = art().ArtMotion.toSvg(PICTURES["heroes/studio.svg"] as string, "page");
    expect(svg.querySelector("metadata")).toBeNull();
    expect(svg.querySelector("defs")).toBeNull();
    expect(svg.querySelector("rect")).toBeNull();
    expect(svg.outerHTML).toContain("currentColor");
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.dataset["view"]).toBe("page");
    expect(svg.hasAttribute("width")).toBe(false);
  });

  test("a card picture keeps its plate but drops the scrim; a door crops to its frame", () => {
    const tile = art().ArtMotion.toSvg(PICTURES["covers/software.svg"] as string, "tile");
    expect(tile.querySelector("defs")).toBeNull();
    expect(tile.outerHTML).not.toContain("url(#scrim)");
    const door = art().ArtMotion.toSvg(PICTURES["heroes/home.svg"] as string, "door");
    expect(door.getAttribute("viewBox")).toBe("900 10 1000 625");
  });
});

const LOOPS = (): Record<string, { id: string }[]> => art().ArtMotion.LOOPS;

describe("rig and pose", { tags: ["regression"] }, () => {
  test("every subject with a loop has a picture to rig", () => {
    expect(Object.keys(LOOPS()).filter((k) => !pictureOf(k))).toEqual([]);
  });

  test.each([
    "home",
    "professional",
    "software",
    "code",
    "research",
    "builds",
    "designs",
    "link-expired",
    "clients-sign-in",
    "404",
    "workshop",
    "studio",
    "blog",
    "about",
    "speaking",
  ])("%s poses through every loop and mode, and its working part moves", (k) => {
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
  });

  test.each(["software", "home", "studio"])("%s rigs on its card and door pictures too", (k) => {
    expect(() => {
      for (const view of ["tile", "door"]) {
        const text = PICTURES[`covers/${k}.svg`] ?? pictureOf(k);
        const svg = art().ArtMotion.toSvg(text, view);
        document.body.append(svg);
        const r = art().ArtMotion.rig(svg, `x/${k}`);
        for (const p of STEPS) art().ArtMotion.pose(r, p, art().ArtMotion.PICK[k] ?? "A");
      }
    }).not.toThrow();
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

  test("restyling the web clears each picture's last drawing, so its next pose redraws it", () => {
    const { r } = rigged("home");
    const before = art().ArtMotion.WEB_STROKE.v;
    art().ArtMotion.restyle(before);
    expect(r.lastSig).toBe("");
  });
});

describe("no driver of its own", { tags: ["sanity"] }, () => {
  test("loading it adds no scroll or resize listener and sets up nothing on the page", async () => {
    const top = document.createElement("div");
    top.dataset["artMotion"] = "studio";
    top.innerHTML = PICTURES["heroes/studio.svg"] as string;
    document.body.append(top);
    const added = vi.spyOn(window, "addEventListener");
    await import(
      /* @vite-ignore */ `../../../../src/scripts/art/art-motion.js?fresh=${Date.now()}`
    );
    const kinds = added.mock.calls.map(([kind]) => kind);
    added.mockRestore();
    expect(kinds).not.toContain("scroll");
    expect(kinds).not.toContain("resize");
    expect("init" in art().ArtMotion).toBe(false);
    expect(top.dataset["artMotionReady"]).toBeUndefined();
    top.remove();
  });
});

describe("odd pictures", { tags: ["regression"] }, () => {
  test("a picture with only joints and links moves its network, glowing in the signal modes", () => {
    const svg = made(RINGS + LINKS);
    const r = art().ArtMotion.rig(svg, "x/studio");
    const before = svg.innerHTML;
    for (const md of MODES) for (const p of STEPS) art().ArtMotion.pose(r, p, "A", 0.6, md);
    expect(svg.innerHTML).not.toBe(before);
    // a glowing joint goes back to its own fill when the glow stops
    art().ArtMotion.pose(r, 0.5, "A", 0.6, "combo");
    art().ArtMotion.pose(r, 0.5, "A", 0.6, "parts");
    expect(svg.querySelector("g")?.getAttribute("fill")).toBe("#5b6b8c");
  });

  test("a picture with joints, links, an outline and a plain shape rigs to one part and poses through its loop", () => {
    const svg = made(RINGS + LINKS + OUTLINE + '<rect width="400" height="300"/>');
    const r = art().ArtMotion.rig(svg, "x/software");
    expect(r.parts).toHaveLength(1);
    expect(() => {
      for (const p of STEPS) art().ArtMotion.pose(r, p, "A");
    }).not.toThrow();
  });

  test.each(
    Object.keys({
      home: 0,
      professional: 0,
      software: 0,
      code: 0,
      research: 0,
      builds: 0,
      designs: 0,
      "link-expired": 0,
      "clients-sign-in": 0,
      "404": 0,
      workshop: 0,
      studio: 0,
      blog: 0,
      about: 0,
      speaking: 0,
    }),
  )("%s with too few parts for its motion stays still without throwing", (k) => {
    const svg = made(OUTLINE);
    const r = art().ArtMotion.rig(svg, `x/${k}`);
    expect(() => {
      for (const { id } of art().ArtMotion.LOOPS[k] ?? [])
        for (const p of STEPS) art().ArtMotion.pose(r, p, id, 0.6, "combo");
    }).not.toThrow();
  });

  test.each(Object.keys({ home: 0, speaking: 0, studio: 0 }))(
    "%s with no parts at all stays still",
    (k) => {
      const r = art().ArtMotion.rig(made(RINGS), `x/${k}`);
      for (const { id } of art().ArtMotion.LOOPS[k] ?? [])
        for (const p of STEPS) art().ArtMotion.pose(r, p, id);
      expect(r.parts).toHaveLength(0);
    },
  );

  test("an outline wider than its card's frame grows the web's frame", () => {
    const svg = made(WIDE);
    svg.dataset["view"] = "tile";
    const r = art().ArtMotion.rig(svg, "x/software");
    art().ArtMotion.pose(r, 0.5, "A");
    expect(svg.getAttribute("preserveAspectRatio")).toBe("xMidYMid slice");
    expect(r.parts).toHaveLength(1);
  });

  test("an empty picture rigs to nothing", () => {
    const r = art().ArtMotion.rig(made(""), "x/studio");
    art().ArtMotion.pose(r, 0.5, "A");
    expect(r.parts).toHaveLength(0);
  });

  test("the swing and twice shapes drive a loop", () => {
    const loops = art().ArtMotion.LOOPS["builds"] as { id: string; shape?: string }[];
    loops.push({ id: "T1", shape: "swing" }, { id: "T2", shape: "twice" });
    const { svg, r } = rigged("builds");
    const still = shape(svg);
    let moved = 0;
    for (const id of ["T1", "T2"])
      for (const p of STEPS) {
        art().ArtMotion.pose(r, p, id);
        if (shape(svg) !== still) moved++;
      }
    loops.splice(-2);
    expect(moved).toBeGreaterThan(0);
  });

  test("the web redraws in each style, one after another on the same picture", () => {
    const { svg, r } = rigged("studio");
    for (const style of ["marker", "pencil", "sketch", "marker"]) {
      art().ArtMotion.restyle(style);
      r.lastSig = "";
      art().ArtMotion.pose(r, 0.3, "A");
    }
    expect(svg.querySelectorAll("use").length).toBeGreaterThan(0);
    art().ArtMotion.restyle("sketch");
  });

  test.each(["blog", "builds", "code", "designs", "research", "software", "speaking"])(
    "%s rigs on each of its covers",
    (k) => {
      expect(() => {
        for (const n of ["", "-1", "-2", "-3"]) {
          const svg = art().ArtMotion.toSvg(PICTURES[`covers/${k}${n}.svg`] as string, "tile");
          document.body.append(svg);
          const r = art().ArtMotion.rig(svg, `x/${k}${n}`);
          for (const p of STEPS) art().ArtMotion.pose(r, p, art().ArtMotion.PICK[k] ?? "A");
        }
      }).not.toThrow();
    },
  );
});
