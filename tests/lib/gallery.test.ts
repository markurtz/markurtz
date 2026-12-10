// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Gallery photos are sized by a ratio class, never a style attribute, so the CSP needs no
// 'unsafe-inline' (site-source N-020).
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { RATIO_MAX, RATIO_MIN, RATIO_STEPS, ratioClass } from "../../src/lib/gallery";
import { csp } from "../../src/lib/layout";

const CSS = readFileSync("src/styles/site/11-studio.css", "utf8");

describe("gallery ratios", () => {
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
