// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A picture's stars are drawn from whatever rating its file holds: Lightroom's -1 for a rejected
// photo, a rating past five and a fraction among them.
import { cleanup, fireEvent, render } from "@testing-library/react";
import { createElement as h } from "react";
import { afterEach, describe, expect, test } from "vitest";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import { Stars, Thumb, Thumbnail } from "../../../../../src/site/panel/pictures/parts.tsx";

afterEach(cleanup);

describe("stars", { tags: ["smoke"] }, () => {
  test("a rating a file can hold is whole stars from none to five", () => {
    const drawn = [undefined, -1, 0, 0.4, 2.5, 3, 5, 7, Number.NaN, Infinity].map((n) => {
      const { container, unmount } = render(h(Stars, { n }));
      const said = container.querySelector(".vh")?.textContent;
      unmount();
      return said;
    });
    const [three, five] = ["3 stars", "5 stars"];
    const none = undefined;
    expect(drawn).toEqual([none, none, none, none, three, three, five, five, none, none]);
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

/** A picture whose first file is this one. */
const of = (file: string): Picture =>
  ({ id: file, facts: {}, stack: { files: [{ file, name: file }] } }) as unknown as Picture;

/** The thumbnail that opens it. */
const draw = (file: string) =>
  h(Thumbnail, { picture: of(file), selected: false, onOpen: () => undefined, className: "t" });

describe("a thumbnail that failed", { tags: ["sanity"] }, () => {
  test("stays away for that address only: a new one is tried", () => {
    const view = render(h(Thumb, { picture: of("/f/a.jpg"), className: "t" }));
    fireEvent.error(view.container.querySelector("img") as Element);
    expect(view.container.querySelector("img")).toBeNull();
    // The same address again draws nothing; another (a drive back, another file) is tried.
    view.rerender(h(Thumb, { picture: of("/f/a.jpg"), className: "t" }));
    expect(view.container.querySelector("img")).toBeNull();
    view.rerender(h(Thumb, { picture: of("/g/a.jpg"), className: "t" }));
    expect(view.container.querySelector("img")).not.toBeNull();
  });

  test("the same for the one that opens its picture", () => {
    const view = render(draw("/f/a.jpg"));
    fireEvent.error(view.container.querySelector("img") as Element);
    expect(view.container.querySelector("img")).toBeNull();
    view.rerender(draw("/g/a.jpg"));
    expect(view.container.querySelector("img")).not.toBeNull();
  });
});
