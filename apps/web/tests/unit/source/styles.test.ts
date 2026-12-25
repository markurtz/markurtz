// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The stylesheets: no refinements layer, and index.css imports only files that
// exist; every fluid size has its smallest bound below its largest; and page transitions run only
// for visitors who have not asked for less motion, and every other motion takes its time from a
// token that drops to nothing for them.
// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

import { repoFile } from "@markurtz/testing/fs";

describe("the stylesheets", { tags: ["sanity"] }, () => {
  test("there is no refinements layer, and index.css imports only files that exist", () => {
    expect(existsSync("src/styles/site/19-refinements.css")).toBe(false);
    const imports = [
      ...readFileSync("src/styles/index.css", "utf8").matchAll(/@import "\.\/([^"]+)";/g),
    ].map((m) => m[1] as string);
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.filter((file) => !existsSync(`src/styles/${file}`))).toEqual([]);
  });
});

/** The color roles a block of CSS sets, by name. */
const rolesIn = (css: string): string[] =>
  [...css.matchAll(/(--color-[\w-]+)\s*:/g)].map((m) => m[1] as string);

describe("print", { tags: ["sanity"] }, () => {
  test("paper gets a light value for every color role the tokens have, so none prints in its dark shade", () => {
    const tokens = repoFile("packages/tokens/src/tokens.css");
    const roles = [...new Set(rolesIn(tokens))];
    expect(roles).toContain("--color-warning");
    const print = readFileSync("src/styles/site/18-print.css", "utf8");
    const reset = print.slice(print.indexOf("@media print"), print.indexOf("color-scheme: light"));
    expect(rolesIn(reset).toSorted()).toEqual(roles.toSorted());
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
    const sizes = remClamps(repoFile("packages/tokens/src/tokens.css"));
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
  test("every transition and animation times itself with a duration token, never a number", () => {
    const dir = "src/styles/site";
    const literal = readdirSync(dir)
      .filter((f) => f.endsWith(".css"))
      .flatMap((f) =>
        [
          ...readFileSync(`${dir}/${f}`, "utf8").matchAll(
            /(?:transition|animation)(?:-duration|-delay)?\s*:([^;]+);/g,
          ),
        ]
          .filter((m) => /(?<![\w-])(?!0m?s\b)\d*\.?\d+m?s\b/.test(m[1] as string))
          .map((m) => `${f}: ${(m[1] as string).trim()}`),
      );
    expect(literal).toEqual([]);
  });
});
