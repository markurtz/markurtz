// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The style pass's checks (style pass N-090 to N-093): every color from the tokens, the generated
// token files fresh, no unused class, and no refinements layer.
// @vitest-environment node
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { checkFile, tokenColors } from "../../.config/mise/tasks/web/lib/colors";
import { selectorClasses } from "../../.config/mise/tasks/web/lib/dead-styles";
import { dark, light, palette } from "../../src/lib/tokens";

const tokens = tokenColors(readFileSync("design/tokens.json", "utf8"));

describe("the color check (N-090)", () => {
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

  test("the repo passes", () => {
    const run = spawnSync("node", [".config/mise/tasks/web/lib/colors.ts"], { encoding: "utf8" });
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
  });
});

describe("the generated token files (N-091)", () => {
  test("tokens --check passes when both files are fresh", () => {
    const run = spawnSync("node", [".config/mise/tasks/repo/lib/tokens.ts", "--check"], {
      encoding: "utf8",
    });
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
  });

  test("the TypeScript module resolves each theme's roles to palette colors", () => {
    expect(light.bg).toBe(palette["slate-50"]);
    expect(dark.bg).toBe(palette["navy-950"]);
    expect(palette["art-glow"]).toBe("#7CCBC6");
  });
});

describe("the dead-style check (N-092)", () => {
  test("it reads the classes in selectors, not in declarations or at-rule preludes", () => {
    const css =
      "/* .note */\n.a .b:not(.c) { width: 0.5em; }\n@media (min-width: 1.5em) {\n  .d { color: red; }\n}\n";
    expect([...selectorClasses(css).keys()]).toEqual(["a", "b", "c", "d"]);
    expect(selectorClasses(css).get("d")).toBe(4);
  });
});

describe("the stylesheets (N-093)", () => {
  test("there is no refinements layer, and index.css imports only files that exist", () => {
    expect(existsSync("src/styles/site/19-refinements.css")).toBe(false);
    const imports = [
      ...readFileSync("src/styles/index.css", "utf8").matchAll(/@import "\.\/([^"]+)";/g),
    ].map((m) => m[1] as string);
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.filter((file) => !existsSync(`src/styles/${file}`))).toEqual([]);
  });
});
