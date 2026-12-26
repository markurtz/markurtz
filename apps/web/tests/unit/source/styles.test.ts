// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The stylesheets: index.css imports every file of the site's styles and only files that
// exist; every fluid size has its smallest bound below its largest; and page transitions run only
// for visitors who have not asked for less motion, and every other motion takes its time from a
// token that drops to nothing for them.
// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

import { repoFile } from "@markurtz/testing/fs";

const STYLES = fileURLToPath(new URL("../../../src/styles", import.meta.url));

/** A stylesheet's rules, without its comments. */
const cssOf = (file: string): string =>
  readFileSync(join(STYLES, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Every stylesheet the site has, by its path under src/styles. */
const SHEETS = (readdirSync(STYLES, { recursive: true, encoding: "utf8" }) as string[])
  .filter((f) => f.endsWith(".css"))
  .map((f) => f.split(sep).join("/"))
  .toSorted();

describe("the stylesheets", { tags: ["sanity"] }, () => {
  test("index.css imports only files that exist, and every file of the site's styles", () => {
    const imports = [...cssOf("index.css").matchAll(/@import "\.\/([^"]+)";/g)].map(
      (m) => m[1] as string,
    );
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.filter((file) => !existsSync(join(STYLES, file)))).toEqual([]);
    const own = SHEETS.filter((f) => f.startsWith("site/"));
    expect(own.filter((f) => !imports.includes(f))).toEqual([]);
  });

  test("the viewer and a photo's own page use an HDR photo's whole headroom in both themes", () => {
    const css = cssOf("site/01-base.css");
    const rules = [...css.matchAll(/([^{}]+)\{[^}]*dynamic-range-limit:\s*([\w-]+)/g)].map(
      ([, selector, limit]) => [(selector ?? "").trim().split("\n").at(-1), limit],
    );
    expect(rules).toEqual([
      ["img", "constrained"],
      [":is(.pv-frame img, img.hdr-full)", "no-limit"],
    ]);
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
    const print = cssOf("site/18-print.css");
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

/** Each duration token a block of CSS sets, with its value. */
const durations = (css: string): [string, string][] =>
  [...css.matchAll(/(--duration-[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [
    m[1] as string,
    (m[2] as string).trim(),
  ]);

describe("fluid sizes and motion", { tags: ["sanity"] }, () => {
  test("every fluid size in the tokens grows from its smallest bound to its largest", () => {
    const sizes = remClamps(repoFile("packages/tokens/src/tokens.css"));
    expect(sizes.map((c) => c.name)).toContain("--text-small");
    expect(sizes.filter((c) => c.min > c.max).map((c) => c.name)).toEqual([]);
  });

  test("page transitions run only for visitors who have not asked for less motion", () => {
    const css = cssOf("site/01-base.css");
    const at = css.indexOf("@view-transition");
    expect(at).toBeGreaterThan(-1);
    const before = css.slice(0, at);
    const open = before.lastIndexOf("@media (prefers-reduced-motion: no-preference)");
    expect(open).toBeGreaterThan(-1);
    const between = before.slice(open);
    expect(between.split("{").length - between.split("}").length).toBe(1);
  });

  test("every transition and animation times itself with a duration token, never a number", () => {
    const literal = SHEETS.flatMap((f) =>
      [...cssOf(f).matchAll(/(?:transition|animation)(?:-duration|-delay)?\s*:([^;]+);/g)]
        .filter((m) => /(?<![\w-])(?!0m?s\b)\d*\.?\d+m?s\b/.test(m[1] as string))
        .map((m) => `${f}: ${(m[1] as string).trim()}`),
    );
    expect(literal).toEqual([]);
  });

  test("every duration token drops to nothing for visitors who asked for less motion", () => {
    const tokens = repoFile("packages/tokens/src/tokens.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const at = tokens.indexOf("@media (prefers-reduced-motion: reduce)");
    expect(at).toBeGreaterThan(-1);
    const names = [...new Set(durations(tokens.slice(0, at)).map(([name]) => name))];
    expect(names.length).toBeGreaterThan(0);
    const reduced = tokens.slice(at, tokens.indexOf("\n}", at));
    expect(durations(reduced).toSorted()).toEqual(names.toSorted().map((name) => [name, "0ms"]));
  });
});
