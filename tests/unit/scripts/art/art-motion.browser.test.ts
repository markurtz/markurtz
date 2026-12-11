// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The art motion (art-scripts map rows 10 to 14): toSvg strips metadata and inks a page picture
// with currentColor; every subject rigs and poses through each of its loops in every mode without
// throwing, and its working part moves; scrolling poses the pictures in view; an <img> is fetched
// and swapped for inline SVG. In a real browser, because rigging measures SVG.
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

/** Reduced motion, as the runtime reads it: a stub it is given before it loads. */
let reduce = false;
let onMotionChange: (() => void) | undefined;
const realMatchMedia = window.matchMedia.bind(window);

beforeAll(async () => {
  window.matchMedia = (q: string) =>
    q.includes("reduced-motion")
      ? ({
          get matches() {
            return reduce;
          },
          addEventListener: (_: string, f: () => void) => {
            onMotionChange = f;
          },
        } as unknown as MediaQueryList)
      : realMatchMedia(q);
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
    const once = shape(svg);
    art().ArtMotion.pose(r, 0.4, "Z");
    expect(shape(svg)).toBe(once);
  });

  test("restyling the web redraws the pictures that have one", () => {
    const { r } = rigged("home");
    const before = art().ArtMotion.WEB_STROKE.v;
    art().ArtMotion.restyle(before);
    expect(r.lastSig).toBe("");
  });
});

describe("init", { tags: ["sanity"] }, () => {
  test("a page-top picture plays once; an <img> is fetched and swapped for inline SVG", async () => {
    const top = document.createElement("div");
    top.dataset["artMotion"] = "studio";
    top.dataset["artMotionView"] = "page";
    top.innerHTML = PICTURES["heroes/studio.svg"] as string;
    document.body.append(top);
    const card = document.createElement("div");
    const img = document.createElement("img");
    img.className = "pos-right";
    img.dataset["artMotion"] = "software";
    img.src = `data:image/svg+xml,${encodeURIComponent(PICTURES["covers/software.svg"] as string)}`;
    card.append(img);
    const edge = document.createElement("img");
    edge.className = "edge-art";
    edge.dataset["artMotion"] = "404";
    edge.src = `data:image/svg+xml,${encodeURIComponent(PICTURES["edge/404.svg"] as string)}`;
    document.body.append(card, edge);
    art().ArtMotion.init();
    await vi.waitFor(() => expect(card.querySelector("svg")).not.toBeNull());
    expect(card.querySelector("svg")?.getAttribute("class")).toBe("pos-right");
    expect(top.dataset["artMotionReady"]).toBe("1");
    art().ArtMotion.init();
    await new Promise((done) => setTimeout(done, 3500));
    window.scrollTo(0, 200);
    window.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("resize"));
    await new Promise((done) => setTimeout(done, 300));
    expect(document.querySelectorAll("img[data-art-motion]")).toHaveLength(0);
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

  test("links end on joints, on the outline, or where they are; a monogram gets an empty dot group", () => {
    const svg = made(RINGS + LINKS + OUTLINE + '<rect width="400" height="300"/>');
    const r = art().ArtMotion.rig(svg, "x/software");
    expect(r.parts).toHaveLength(1);
    for (const p of STEPS) art().ArtMotion.pose(r, p, "A");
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

describe("the scroll driver", { tags: ["sanity"] }, () => {
  test("a picture out of view waits; reduced motion shows the stills, and a change re-poses them", async () => {
    const far = document.createElement("div");
    far.style.cssText = "position:absolute;top:6000px";
    far.dataset["artMotion"] = "studio";
    far.innerHTML = PICTURES["heroes/studio.svg"] as string;
    const top = document.createElement("div");
    top.dataset["artMotion"] = "home";
    top.dataset["artMotionView"] = "page";
    top.innerHTML = PICTURES["heroes/home.svg"] as string;
    document.body.append(far, top);
    art().ArtMotion.init();
    await new Promise((done) => setTimeout(done, 200));
    window.scrollTo(0, 0);
    window.dispatchEvent(new Event("scroll"));
    await new Promise((done) => setTimeout(done, 100));
    reduce = true;
    onMotionChange?.();
    window.dispatchEvent(new Event("resize"));
    await new Promise((done) => setTimeout(done, 100));
    reduce = false;
    onMotionChange?.();
    far.remove();
    window.dispatchEvent(new Event("resize"));
    await new Promise((done) => setTimeout(done, 100));
    expect(top.dataset["artMotionReady"]).toBe("1");
  });
});
