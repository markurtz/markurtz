// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The color check and the generated token files: every color from the
// tokens, and the token module resolving each theme's roles to palette colors.
// @vitest-environment node
import { describe, expect, test } from "vitest";
import { main as colorMain } from "../../../.mise/lib/colors";
import { dark, light, palette } from "@markurtz/tokens";
import { captureConsole } from "@markurtz/testing/console";
import { REPO, repoFile, tempRepo } from "@markurtz/testing/fs";

/** The token file. */
const SOURCE = "packages/tokens/tokens.json";

/**
 * What the check says of one file, in a repo of its own with the real tokens: a site file by its
 * path in apps/web/, or a package's.
 */
const problemsIn = (
  file: string,
  text: string,
): { file: string; line: number; value: string; reason: string }[] => {
  const at = file.startsWith("packages/") ? file : `apps/web/${file}`;
  const printed = captureConsole();
  tempRepo({ [SOURCE]: repoFile(SOURCE), [at]: text });
  const code = colorMain();
  const found = printed.error.flatMap((line) => {
    const [, name = "", row = "", value = "", reason = ""] =
      /^(\S+):(\d+): (.+?): (.+)$/.exec(line) ?? [];
    return name ? [{ file: name, line: Number(row), value, reason }] : [];
  });
  // Each problem has its line, then one line counts them.
  expect(printed.error).toHaveLength(found.length > 0 ? found.length + 1 : 0);
  expect(code).toBe(found.length > 0 ? 1 : 0);
  return found;
};

/** A data URI holding an SVG with one hex color. */
const uri = (hex: string): string => `url("data:image/svg+xml,%3Csvg stroke='%23${hex}'/%3E")`;

/** An SVG file with a style block. */
const svg = (css: string): string => `<svg>\n<style>${css}</style>\n</svg>`;

describe("the color check", { tags: ["sanity"] }, () => {
  test("a color literal in CSS fails, naming the file, line and value", () => {
    const problems = problemsIn("src/styles/site/x.css", ".a {\n  color: #123456;\n}\n");
    expect(problems).toEqual([
      expect.objectContaining({
        file: "apps/web/src/styles/site/x.css",
        line: 2,
        value: "#123456",
      }),
    ]);
  });

  test.each([
    ["a token's value", "#489d99"],
    ["an rgb() literal", "rgb(72 157 153)"],
    ["a named color", "white"],
  ])("even %s is refused in CSS", (_, value) => {
    expect(problemsIn("src/styles/x.css", `.a { color: ${value}; }`)).toHaveLength(1);
  });

  test("var() and color-mix() of a token pass in CSS, as do transparent and currentColor", () => {
    const css = `.a { color: var(--palette-teal-500); background: color-mix(in srgb, var(--palette-navy-950) 55%, transparent); border-color: currentColor; }`;
    expect(problemsIn("src/styles/x.css", css)).toEqual([]);
  });

  test("outside CSS a token's value passes and any other color fails", () => {
    expect(problemsIn("src/scripts/x.js", 'const a = "#7CCBC6";')).toEqual([]);
    expect(problemsIn("src/scripts/x.js", 'const a = "#7CCBC7";')).toHaveLength(1);
    expect(problemsIn("src/assets/x.svg", '<path fill="#50AFAA"/>')).toEqual([]);
    expect(problemsIn("src/assets/x.svg", '<path fill="black"/>')).toHaveLength(1);
  });

  test("a token with transparency outside CSS fails: mix it from the token instead", () => {
    expect(problemsIn("src/x.ts", "const a = `rgb(11 18 32 / .6)`;")).toHaveLength(1);
  });

  test("a style block in an Astro file follows the CSS rule", () => {
    const astro = "---\n---\n<style>\n  a { color: #0b1220; }\n</style>\n";
    expect(problemsIn("src/components/X.astro", astro)).toEqual([
      expect.objectContaining({ line: 4, value: "#0b1220" }),
    ]);
  });

  test("a named color in a custom property or a background image fails", () => {
    const css = ".a {\n  --mk: white;\n  background-image: linear-gradient(red, blue);\n}\n";
    expect(problemsIn("src/styles/x.css", css).map((p) => [p.line, p.value])).toEqual([
      [2, "white"],
      [3, "red"],
      [3, "blue"],
    ]);
    const fine = ".a { --ease: linear; --mk: var(--palette-white); --gap: 4px; }";
    expect(problemsIn("src/styles/x.css", fine)).toEqual([]);
  });

  test("a color() literal fails in CSS", () => {
    const css = ".a { color: color(display-p3 1 0 0); }";
    expect(problemsIn("src/styles/x.css", css)).toEqual([
      expect.objectContaining({ value: "color(display-p3 1 0 0)" }),
    ]);
    expect(problemsIn("src/x.ts", "const c = color(a, b);")).toEqual([]);
  });

  test("a hex color inside a data URI fails in CSS, and must be a token elsewhere", () => {
    expect(problemsIn("src/styles/x.css", `.a { background-image: ${uri("64748B")}; }`)).toEqual([
      expect.objectContaining({ value: "%2364748B" }),
    ]);
    expect(problemsIn("src/x.ts", `const a = \`${uri("50AFAA")}\`;`)).toEqual([]);
    expect(problemsIn("src/x.ts", `const a = \`${uri("50AFAB")}\`;`)).toHaveLength(1);
  });

  test("a style block in an SVG file keeps token colors and refuses named ones", () => {
    expect(problemsIn("src/assets/x.svg", svg("path { fill: #50AFAA; }"))).toEqual([]);
    expect(problemsIn("src/assets/x.svg", svg("path { fill: #50AFAB; }"))).toHaveLength(1);
    expect(problemsIn("src/assets/x.svg", svg("path { fill: white; }"))).toEqual([
      expect.objectContaining({ line: 2, value: "white" }),
    ]);
    const commented = "<svg><!-- <style>path { fill: white; }</style> --></svg>";
    expect(problemsIn("src/assets/x.svg", commented)).toEqual([]);
  });

  test("prose such as a podcast number isn't read as a color", () => {
    expect(problemsIn("src/content/talks/x.yaml", 'venue: "podcast #221"')).toEqual([]);
  });

  test("the generated token files hold their literals by design", () => {
    expect(problemsIn("packages/tokens/src/tokens.css", ":root { --x: #123456; }")).toEqual([]);
  });

  test.each([
    ["a short hex in an SVG", "src/assets/x.svg", '<path fill="#f00"/>'],
    ["an 8-digit token hex with alpha", "src/x.ts", 'const a = "#7CCBC680";'],
    ["an hsl() literal", "src/x.ts", "const a = `hsl(10 20% 30%)`;"],
    ["an rgb() that isn't a token", "src/x.ts", "const a = `rgb(1, 2, 3)`;"],
    ["a percent alpha", "src/x.ts", "const a = `rgba(124, 203, 198, 50%)`;"],
  ])("%s fails", (_, file, text) => {
    expect(problemsIn(file, text)).toHaveLength(1);
  });

  test("comments are skipped, and an opaque rgb() of a token passes outside CSS", () => {
    expect(problemsIn("src/x.ts", "// #123456\nconst a = `rgb(124 203 198)`;")).toEqual([]);
    expect(problemsIn("src/x.svg", "<!-- #123456 -->")).toEqual([]);
  });

  test("an rgb() inside a style block is left to the CSS check", () => {
    const astro = "<p />\n<style>\n  a { color: rgb(1 2 3); }\n</style>\n";
    expect(problemsIn("src/X.astro", astro).map((p) => p.line)).toEqual([3]);
  });

  test("problems come in line order", () => {
    const astro = '<p fill="#f00" />\n<style>\n  a { color: #123456; }\n</style>\n';
    expect(problemsIn("src/X.astro", astro).map((p) => p.line)).toEqual([1, 3]);
  });

  test("the repo passes", () => {
    const printed = captureConsole();
    expect(colorMain(REPO)).toBe(0);
    expect(printed.error).toEqual([]);
  });

  test("a repo with a stray color fails, naming its file, line and reason; other projects' logos keep theirs", () => {
    const printed = captureConsole();
    tempRepo({
      [SOURCE]: repoFile(SOURCE),
      "apps/web/src/styles/a.css": "\n.a { color: #123456; }\n",
      "notes/b.css": ".b { color: #123456; }\n",
      "apps/web/src/assets/logos/vllm.svg": '<svg><path fill="#30A2FF"/></svg>\n',
    });
    expect(colorMain()).toBe(1);
    expect(printed.error).toEqual([
      "apps/web/src/styles/a.css:2: #123456: a color literal in CSS: use var(--palette-…), or color-mix() of one",
      "1 color(s) don't come from the tokens.",
    ]);
  });
});

describe("the generated token files", { tags: ["sanity"] }, () => {
  test("the TypeScript module resolves each theme's roles to palette colors", () => {
    expect(light.bg).toBe(palette["slate-50"]);
    expect(dark.bg).toBe(palette["navy-950"]);
    expect(palette["art-glow"]).toBe("#7CCBC6");
  });
});
