// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The site beside the docked panel: its width rules ask the page's root, not the window.
import { describe, expect, test } from "vitest";
import { toContainer } from "../../../src/site/docked.ts";

describe("the site's width rules in the Site manager", { tags: ["smoke"] }, () => {
  test("a rule that asks only about width asks the page's root", () => {
    expect(toContainer("@media (min-width: 900px) { a { b: c } }")).toBe(
      "@container (min-width: 900px) { a { b: c } }",
    );
    expect(toContainer("@media (width <= 40rem) and (min-width: 20rem){x{y:z}}")).toBe(
      "@container (width <= 40rem) and (min-width: 20rem) {x{y:z}}",
    );
  });

  test("any other media query is left as it is", () => {
    for (const css of [
      "@media print { a { b: c } }",
      "@media (hover: hover) { a { b: c } }",
      "@media (min-width: 900px) and (prefers-color-scheme: dark) { a { b: c } }",
    ])
      expect(toContainer(css)).toBe(css);
  });

  test("a window width becomes the root's width; words that hold vw do not", () => {
    expect(toContainer("a { width: 50vw; margin: .5vw; }")).toBe(
      "a { width: 50cqw; margin: .5cqw; }",
    );
    expect(toContainer("a { --nvw: 1; b: 10vwx; }")).toBe("a { --nvw: 1; b: 10vwx; }");
  });
});
