// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A top's cover slideshow: each other cover fades in over the first in turn, then the first comes
// back and it stops; it holds while the pointer or focus is on it; nothing moves with reduced
// motion or while the page is out of sight.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SLIDE_MS, initSlides } from "../../../src/scripts/slides";

const on = (): string[] =>
  [...document.querySelectorAll(".dv-slide")].map((s) =>
    s.classList.contains("is-on") ? "on" : "-",
  );
let stops: (() => void)[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = `<header data-slides><img class="dv-cover"><img class="dv-cover dv-slide"><img class="dv-cover dv-slide"></header>`;
});

afterEach(() => {
  for (const stop of stops) stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const start = (reduce = false): void => {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: reduce && q.includes("reduce") }));
  stops = initSlides();
};

describe("cover slideshow", { tags: ["sanity"] }, () => {
  test("each other cover in turn, then back to the first, where it stops", () => {
    start();
    expect(on()).toEqual(["-", "-"]);
    vi.advanceTimersByTime(SLIDE_MS);
    expect(on()).toEqual(["on", "-"]);
    vi.advanceTimersByTime(SLIDE_MS);
    expect(on()).toEqual(["-", "on"]);
    vi.advanceTimersByTime(SLIDE_MS);
    expect(on()).toEqual(["-", "-"]);
    vi.advanceTimersByTime(SLIDE_MS * 3);
    expect(on()).toEqual(["-", "-"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  test("it holds while the pointer or focus is on the top", () => {
    start();
    const top = document.querySelector("[data-slides]") as HTMLElement;
    top.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(SLIDE_MS * 2);
    expect(on()).toEqual(["-", "-"]);
    top.dispatchEvent(new Event("pointerleave"));
    vi.advanceTimersByTime(SLIDE_MS);
    expect(on()).toEqual(["on", "-"]);
    top.dispatchEvent(new Event("focusin"));
    vi.advanceTimersByTime(SLIDE_MS);
    expect(on()).toEqual(["on", "-"]);
    top.dispatchEvent(new Event("focusout"));
    vi.advanceTimersByTime(SLIDE_MS);
    expect(on()).toEqual(["-", "on"]);
  });

  test("it waits while the page is hidden", () => {
    start();
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    vi.advanceTimersByTime(SLIDE_MS * 2);
    expect(on()).toEqual(["-", "-"]);
  });

  test("nothing moves with reduced motion", () => {
    start(true);
    expect(stops).toEqual([]);
    vi.advanceTimersByTime(SLIDE_MS);
    expect(on()).toEqual(["-", "-"]);
  });
});
