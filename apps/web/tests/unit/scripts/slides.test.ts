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
  // The hidden page of one test is put back for the next.
  vi.restoreAllMocks();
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

  test("its listeners on the top go when it stops or ends", () => {
    const top = document.querySelector("[data-slides]") as HTMLElement;
    const heard = vi.spyOn(top, "addEventListener");
    start();
    const signals = heard.mock.calls.map((call) => (call[2] as AddEventListenerOptions).signal);
    expect(signals).toHaveLength(4);
    expect(signals.every((signal) => signal?.aborted === false)).toBe(true);
    for (const stop of stops) stop();
    expect(signals.every((signal) => signal?.aborted)).toBe(true);
    start();
    const again = (heard.mock.calls.at(-1)?.[2] as AddEventListenerOptions | undefined)?.signal;
    vi.advanceTimersByTime(SLIDE_MS * 3);
    expect(again?.aborted).toBe(true);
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
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(SLIDE_MS);
    expect(on()).toEqual(["-", "-"]);
  });

  test("the pointer leaving doesn't start it again while the keyboard is still in the top", () => {
    start();
    const top = document.querySelector("[data-slides]") as HTMLElement;
    top.dispatchEvent(new Event("pointerenter"));
    top.dispatchEvent(new Event("focusin"));
    top.dispatchEvent(new Event("pointerleave"));
    vi.advanceTimersByTime(SLIDE_MS * 2);
    expect(on()).toEqual(["-", "-"]);
    top.dispatchEvent(new Event("focusout"));
    vi.advanceTimersByTime(SLIDE_MS);
    expect(on()).toEqual(["on", "-"]);
  });

  test("it waits while its part of the page is put away, and ends when the top leaves the page", () => {
    start();
    const top = document.querySelector("[data-slides]") as HTMLElement;
    const view = document.createElement("section");
    document.body.append(view);
    view.append(top);
    view.hidden = true;
    vi.advanceTimersByTime(SLIDE_MS * 2);
    expect(on()).toEqual(["-", "-"]);
    view.hidden = false;
    vi.advanceTimersByTime(SLIDE_MS);
    expect(on()).toEqual(["on", "-"]);
    view.remove();
    vi.advanceTimersByTime(SLIDE_MS);
    expect(top.querySelectorAll(".dv-slide.is-on")).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
