// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Gallery photos are sized by a ratio class, never a style attribute, so the CSP needs no
// 'unsafe-inline'.
import { readFileSync } from "node:fs";
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  creditLine,
  embedFrame,
  filmAttrs,
  RATIO_MAX,
  RATIO_MIN,
  RATIO_STEPS,
  gridClass,
  gridSizes,
  ratioClass,
} from "../../../src/lib/gallery";
import { csp } from "../../../src/lib/layout";

const CSS = readFileSync("src/styles/site/11-studio.css", "utf8");

describe("gallery ratios", { tags: ["sanity"] }, () => {
  test("a ratio becomes the nearest class, held between the narrowest and widest", () => {
    expect(ratioClass(1.5)).toBe("r-30");
    expect(ratioClass(4 / 3)).toBe("r-27");
    expect(ratioClass(0.1)).toBe(`r-${RATIO_MIN}`);
    expect(ratioClass(9)).toBe(`r-${RATIO_MAX}`);
  });

  test("every ratio class has its rule in the stylesheet", () => {
    const missing = Array.from(
      { length: RATIO_MAX - RATIO_MIN + 1 },
      (_, i) => RATIO_MIN + i,
    ).filter((n) => !CSS.includes(`.gallery .r-${n} {\n  --r: ${n / RATIO_STEPS};\n}`));
    expect(missing).toEqual([]);
  });

  test("the page CSP allows no inline styles", () => {
    expect(csp()).toMatch(/style-src 'self';/);
    expect(csp()).not.toContain("unsafe-inline");
  });
});

describe("embedFrame and creditLine", { tags: ["sanity"] }, () => {
  test("the embed code keeps the item's shape and a plain title", () => {
    const frame = embedFrame("https://x.test/embed/a/1/", "**Ice**", 1.5);
    expect(frame).toMatch(
      /^<iframe src="https:\/\/x\.test\/embed\/a\/1\/" width="(\d+)" height="(\d+)"/,
    );
    const [, w, h] = /width="(\d+)" height="(\d+)"/.exec(frame) ?? [];
    expect(Number(w) / Number(h)).toBeCloseTo(1.5, 2);
    expect(frame).not.toContain("**");
  });

  test("a title or address with quotes and angle brackets round-trips through the copied markup (fast-check)", () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (title, path) => {
        const embed = `https://x.test/${path}`;
        const doc = new DOMParser().parseFromString(embedFrame(embed, title, 1.5), "text/html");
        const frames = doc.body.querySelectorAll("iframe");
        expect(frames).toHaveLength(1);
        expect(frames[0]?.getAttribute("src")).toBe(embed);
        expect(frames[0]?.getAttribute("title")).toContain(title.replace(/\*\*/g, ""));
      }),
    );
    const frame = embedFrame('https://x.test/"><script>', 'A "quoted" <b>title</b>', 1.5);
    expect(frame).not.toContain("<script>");
    expect(frame).not.toContain("<b>");
  });

  test.each([
    [false, /photo/i],
    [true, /film/i],
  ])("a credit for a film %s names it", (film, kind) => {
    const line = creditLine("**Ice**", film, "https://x.test/a/");
    expect(line).toMatch(kind);
    expect(line).toContain("Ice");
    expect(line).toContain("https://x.test/a/");
  });

  test("names Mark and the public license unless the record names someone and something else", () => {
    expect(creditLine("Ice", false, "https://x.test/a/")).toBe(
      "Ice. Photo by Mark Kurtz, CC BY-NC 4.0. https://x.test/a/",
    );
    expect(
      creditLine("Ice", false, "https://x.test/a/", { creator: "Jane Doe", license: "CC BY 4.0" }),
    ).toBe("Ice. Photo by Jane Doe, CC BY 4.0. https://x.test/a/");
    expect(embedFrame("https://x.test/e/", "Ice", 1.5)).toContain('title="Ice by Mark Kurtz"');
    expect(embedFrame("https://x.test/e/", "Ice", 1.5, { creator: "Jane Doe" })).toContain(
      'title="Ice by Jane Doe"',
    );
  });
});

describe("gridClass", { tags: ["sanity"] }, () => {
  test("priority sets the columns and shape the rows; a portrait photo is at most two wide", () => {
    expect(gridClass(1.5)).toBe("pg-1 pg-l");
    expect(gridClass(1.5, 3)).toBe("pg-3 pg-l");
    expect(gridClass(2 / 3, 2)).toBe("pg-2 pg-p");
    expect(gridClass(2 / 3, 3)).toBe("pg-2 pg-p");
    expect(gridClass(1, 0)).toBe("pg-1 pg-l");
  });

  test("every class it gives has a rule in the stylesheet", () => {
    const css = readFileSync("src/styles/site/11-studio.css", "utf8");
    for (const c of ["pg-2", "pg-3", "pg-p", "pg-l"]) expect(css).toContain(`.${c}`);
  });
  test("a grid photo asks for the width of the columns it spans", () => {
    expect(gridSizes(1.5)).toBe("(max-width: 600px) 50vw, (min-width: 1200px) 379px, 34vw");
    expect(gridSizes(2 / 3, 2)).toBe("(max-width: 600px) 100vw, (min-width: 1200px) 757px, 67vw");
    expect(gridSizes(1.5, 3)).toBe("(max-width: 600px) 100vw, (min-width: 1200px) 1136px, 100vw");
  });
});

describe("filmAttrs", { tags: ["sanity"] }, () => {
  test("a film's copies, poster and page become the gallery's data, and no film gives none", () => {
    const f = { src: "f-1080.mp4", big: "f-2160.mp4", poster: "f.jpg" };
    expect(filmAttrs(f, "studio/x/film/")).toEqual({
      "data-film": "f-1080.mp4",
      "data-film-big": "f-2160.mp4",
      "data-film-poster": "f.jpg",
      "data-film-link": "studio/x/film/",
    });
    expect(filmAttrs({ ...f, big: null })).toEqual({
      "data-film": "f-1080.mp4",
      "data-film-poster": "f.jpg",
    });
    expect(filmAttrs({ ...f, src: null }, "p/")).toEqual({});
    expect(filmAttrs(null)).toEqual({});
  });
});
