// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A picture's stars are drawn from whatever rating its file holds: Lightroom's -1 for a rejected
// photo, a rating past five and a fraction among them.
import { cleanup, render } from "@testing-library/react";
import { createElement as h } from "react";
import { afterEach, describe, expect, test } from "vitest";
import { Stars, starsOf } from "../../../../../src/site/panel/pictures/parts.tsx";

afterEach(cleanup);

describe("stars", { tags: ["smoke"] }, () => {
  test("a rating a file can hold is whole stars from none to five", () => {
    expect([undefined, -1, 0, 0.4, 2.5, 3, 5, 7, Number.NaN, Infinity].map(starsOf)).toEqual([
      0, 0, 0, 0, 3, 3, 5, 5, 0, 0,
    ]);
  });

  test("a rejected photo and one with no rating draw nothing; a rating past five draws five", () => {
    for (const n of [-1, 0, undefined])
      expect(render(h(Stars, { n })).container.textContent).toBe("");
    const five = render(h(Stars, { n: 9 })).container;
    expect(five.querySelector(".pw-stars")?.getAttribute("title")).toBe("5 stars");
    expect(five.querySelector(".pw-stars-off")?.textContent).toBe("");
    cleanup();
    const two = render(h(Stars, { n: 2 })).container;
    expect(two.querySelector(".pw-stars")?.firstChild?.textContent).toBe("\u2605\u2605");
    expect(two.querySelector(".pw-stars-off")?.textContent).toBe("\u2605\u2605\u2605");
    expect(two.querySelector(".vh")?.textContent).toBe("2 stars");
  });
});
