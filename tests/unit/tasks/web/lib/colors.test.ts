// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The color check and the generated token files (style pass N-090, N-091): every color from the
// tokens, and the token module resolving each theme's roles to palette colors.
// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  checkFile,
  main as colorMain,
  SOURCE,
  tokenColors,
} from "../../../../../.config/mise/tasks/web/lib/colors";
import { dark, light, palette } from "../../../../../src/lib/tokens";
import { captureConsole } from "../../../../support/console";
import { repoFile, tempRepo } from "../../../../support/fs";

const tokens = tokenColors(readFileSync("design/tokens.json", "utf8"));

describe("the color check (style-pass N-090)", { tags: ["sanity"] }, () => {
  test("a color literal in CSS fails, naming the file, line and value", () => {
    const problems = checkFile("src/styles/site/x.css", ".a {\n  color: #123456;\n}\n", tokens);
    expect(problems).toEqual([
      expect.objectContaining({ file: "src/styles/site/x.css", line: 2, value: "#123456" }),
    ]);
  });

  test.each([
    ["a token's value", "#489d99"],
    ["an rgb() literal", "rgb(72 157 153)"],
    ["a named color", "white"],
  ])("even %s is refused in CSS", (_, value) => {
    expect(checkFile("src/styles/x.css", `.a { color: ${value}; }`, tokens)).toHaveLength(1);
  });

  test("var() and color-mix() of a token pass in CSS, as do transparent and currentColor", () => {
    const css = `.a { color: var(--palette-teal-500); background: color-mix(in srgb, var(--palette-navy-950) 55%, transparent); border-color: currentColor; }`;
    expect(checkFile("src/styles/x.css", css, tokens)).toEqual([]);
  });

  test("outside CSS a token's value passes and any other color fails", () => {
    expect(checkFile("src/scripts/x.js", 'const a = "#7CCBC6";', tokens)).toEqual([]);
    expect(checkFile("src/scripts/x.js", 'const a = "#7CCBC7";', tokens)).toHaveLength(1);
    expect(checkFile("src/assets/x.svg", '<path fill="#50AFAA"/>', tokens)).toEqual([]);
    expect(checkFile("src/assets/x.svg", '<path fill="black"/>', tokens)).toHaveLength(1);
  });

  test("a token with transparency outside CSS fails: mix it from the token instead", () => {
    expect(checkFile("src/x.ts", "const a = `rgb(11 18 32 / .6)`;", tokens)).toHaveLength(1);
  });

  test("a style block in an Astro file follows the CSS rule", () => {
    const astro = "---\n---\n<style>\n  a { color: #0b1220; }\n</style>\n";
    expect(checkFile("src/components/X.astro", astro, tokens)).toEqual([
      expect.objectContaining({ line: 4, value: "#0b1220" }),
    ]);
  });

  test("prose such as a podcast number isn't read as a color", () => {
    expect(checkFile("content/talks/x.yaml", 'venue: "podcast #221"', tokens)).toEqual([]);
  });

  test("the generated token files hold their literals by design", () => {
    expect(checkFile("src/styles/tokens.css", ":root { --x: #123456; }", tokens)).toEqual([]);
  });

  test.each([
    ["a short hex in an SVG", "src/assets/x.svg", '<path fill="#f00"/>'],
    ["an 8-digit token hex with alpha", "src/x.ts", 'const a = "#7CCBC680";'],
    ["an hsl() literal", "src/x.ts", "const a = `hsl(10 20% 30%)`;"],
    ["an rgb() that isn't a token", "src/x.ts", "const a = `rgb(1, 2, 3)`;"],
    ["a percent alpha", "src/x.ts", "const a = `rgba(124, 203, 198, 50%)`;"],
  ])("%s fails", (_, file, text) => {
    expect(checkFile(file, text, tokens)).toHaveLength(1);
  });

  test("comments are skipped, and an opaque rgb() of a token passes outside CSS", () => {
    expect(checkFile("src/x.ts", "// #123456\nconst a = `rgb(124 203 198)`;", tokens)).toEqual([]);
    expect(checkFile("src/x.svg", "<!-- #123456 -->", tokens)).toEqual([]);
  });

  test("an rgb() inside a style block is left to the CSS check", () => {
    const astro = "<p />\n<style>\n  a { color: rgb(1 2 3); }\n</style>\n";
    expect(checkFile("src/X.astro", astro, tokens).map((p) => p.line)).toEqual([3]);
  });

  test("problems come in line order", () => {
    const astro = '<p fill="#f00" />\n<style>\n  a { color: #123456; }\n</style>\n';
    expect(checkFile("src/X.astro", astro, tokens).map((p) => p.line)).toEqual([1, 3]);
  });

  test("the repo passes", () => {
    const printed = captureConsole();
    expect(colorMain()).toBe(0);
    expect(printed.error).toEqual([]);
  });

  test("a repo with a stray color fails, naming its file, line and reason", () => {
    const printed = captureConsole();
    tempRepo({
      [SOURCE]: repoFile(SOURCE),
      "src/styles/a.css": "\n.a { color: #123456; }\n",
      "notes/b.css": ".b { color: #123456; }\n",
    });
    expect(colorMain()).toBe(1);
    expect(printed.error).toEqual([
      "src/styles/a.css:2: #123456: a color literal in CSS: use var(--palette-…), or color-mix() of one",
      "1 color(s) don't come from the tokens.",
    ]);
  });
});

describe("the generated token files (style-pass N-091)", { tags: ["sanity"] }, () => {
  test("the TypeScript module resolves each theme's roles to palette colors", () => {
    expect(light.bg).toBe(palette["slate-50"]);
    expect(dark.bg).toBe(palette["navy-950"]);
    expect(palette["art-glow"]).toBe("#7CCBC6");
  });
});
