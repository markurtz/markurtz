// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Gallery photos are sized by a ratio class, never a style attribute, so the CSP needs no
// 'unsafe-inline' (site-source N-020).
import { readFileSync } from "node:fs";
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  creditLine,
  embedFrame,
  RATIO_MAX,
  RATIO_MIN,
  RATIO_STEPS,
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
});
