// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { render } from "../../.config/mise/scripts/tokens";

const tokens = JSON.parse(readFileSync("design/tokens.json", "utf8")) as {
  color: { palette: Record<string, { $value: { hex: string } } | string> };
};
const palette = Object.entries(tokens.color.palette).filter(
  (e): e is [string, { $value: { hex: string } }] => !e[0].startsWith("$"),
);

// `mise run format --check` compares the whole file after formatting; these check what it holds.
describe("tokens @sanity", () => {
  test("render writes every palette color with its OKLCH comment", () => {
    const css = render(tokens as never);
    for (const [name, token] of palette) {
      expect(css).toMatch(
        new RegExp(`--palette-${name}: ${token.$value.hex.toUpperCase()}; /\\* oklch\\(`),
      );
    }
  });

  test("tokens.css holds every palette color from design/tokens.json", () => {
    const css = readFileSync("src/styles/tokens.css", "utf8").toLowerCase();
    for (const [name, token] of palette)
      expect(css).toContain(`--palette-${name}: ${token.$value.hex.toLowerCase()};`);
  });

  test("the dark theme follows the system unless the page picks light", () => {
    const css = render(tokens as never);
    expect(css).toContain(
      '@media (prefers-color-scheme: dark) {\n  :root:not([data-theme="light"]) {',
    );
    expect(css).toContain(':root[data-theme="dark"] {');
  });
});
