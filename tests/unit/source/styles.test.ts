// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The stylesheets (style pass N-093): no refinements layer, and index.css imports only files that
// exist; every fluid size has its smallest bound below its largest; and page transitions run only
// for visitors who have not asked for less motion.
// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

describe("the stylesheets (style-pass N-093)", { tags: ["sanity"] }, () => {
  test("there is no refinements layer, and index.css imports only files that exist", () => {
    expect(existsSync("src/styles/site/19-refinements.css")).toBe(false);
    const imports = [
      ...readFileSync("src/styles/index.css", "utf8").matchAll(/@import "\.\/([^"]+)";/g),
    ].map((m) => m[1] as string);
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.filter((file) => !existsSync(`src/styles/${file}`))).toEqual([]);
  });
});

/** Each `clamp(min, preferred, max)` in a stylesheet whose bounds are both in rem. */
const remClamps = (css: string): { name: string; min: number; max: number }[] =>
  [...css.matchAll(/(--[\w-]+):\s*clamp\(([\d.]+)rem,[^,]+,\s*([\d.]+)rem\)/g)].map((m) => ({
    name: m[1] as string,
    min: Number(m[2]),
    max: Number(m[3]),
  }));

describe("fluid sizes and motion", { tags: ["sanity"] }, () => {
  test("every fluid size in the tokens grows from its smallest bound to its largest", () => {
    const sizes = remClamps(readFileSync("src/styles/tokens.css", "utf8"));
    expect(sizes.map((c) => c.name)).toContain("--text-small");
    expect(sizes.filter((c) => c.min > c.max).map((c) => c.name)).toEqual([]);
  });

  test("page transitions run only for visitors who have not asked for less motion", () => {
    const css = readFileSync("src/styles/site/01-base.css", "utf8");
    const at = css.indexOf("@view-transition");
    expect(at).toBeGreaterThan(-1);
    const before = css.slice(0, at);
    const open = before.lastIndexOf("@media (prefers-reduced-motion: no-preference)");
    expect(open).toBeGreaterThan(-1);
    const between = before.slice(open);
    expect(between.split("{").length - between.split("}").length).toBe(1);
  });
});
