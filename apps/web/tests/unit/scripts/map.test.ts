// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Studio's map in the browser: pins too close to tell apart share one, which zooms in when
// tapped or pressed; Zoom back out returns; the pins take one Tab stop and the arrows move between them.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { initMaps, MAP_REDRAW, teardownMap } from "../../../src/scripts/map";
import { resetStrings } from "../../../src/scripts/strings";
import { addClientStrings } from "../../helpers/page";

const pin = (x: number, y: number, albums: string): string =>
  `<a class="smap-pin" href="#" data-x="${x}" data-y="${y}" data-albums="${albums}"><circle r="10"/><text>1</text></a>`;

let reduce = true;

beforeEach(() => {
  reduce = true;
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: reduce && q.includes("reduce") }));
  resetStrings();
  addClientStrings();
  document.body.innerHTML = `<figure data-map data-view="0 0 1000 500">
  <svg viewBox="0 0 1000 500"><g data-map-marker><use data-t="1.5"/></g>
  <g class="smap-pins">${pin(100, 100, "a b")}${pin(115, 100, "b c")}${pin(500, 300, "d")}</g></svg>
  <button type="button" data-map-out hidden>Zoom back out</button></figure>`;
  initMaps();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const svg = (): SVGSVGElement => document.querySelector("svg") as SVGSVGElement;
const group = (): SVGGElement | null => document.querySelector(".smap-group");
const out = (): HTMLButtonElement => document.querySelector("[data-map-out]") as HTMLButtonElement;
const stops = (): SVGElement[] => [
  ...document.querySelectorAll<SVGElement>(".smap-pin:not([display])"),
];
const pins = (): SVGElement[] => [...document.querySelectorAll<SVGElement>(".smap-pin")];

describe("the map", { tags: ["sanity"] }, () => {
  test("close pins share one, counting their albums once, and the far pin stands alone", () => {
    const g = group() as SVGGElement;
    expect(g.getAttribute("aria-label")).toBe("2 places close together. Zoom in.");
    expect(g.textContent).toBe("3");
    expect(pins().filter((p) => p.getAttribute("display") === "none")).toHaveLength(2);
    expect(pins()[2]?.getAttribute("transform")).toMatch(/^translate\(500 300\) scale/);
    expect(document.querySelector("use")?.getAttribute("transform")).toMatch(/^translate\(/);
    expect(out().hidden).toBe(true);
  });

  test("a pin with no album adds none to the count its close neighbor shows", () => {
    document.body.innerHTML = `<figure data-map data-view="0 0 1000 500">
  <svg viewBox="0 0 1000 500"><g class="smap-pins">${pin(100, 100, "a b")}${pin(115, 100, "")}</g></svg>
  <button type="button" data-map-out hidden>Zoom back out</button></figure>`;
    initMaps();
    expect(group()?.textContent).toBe("2");
  });

  test("tapping a shared pin zooms in until they part, and Zoom back out returns", () => {
    group()?.dispatchEvent(new MouseEvent("click"));
    expect(svg().getAttribute("viewBox")).not.toBe("0 0 1000 500");
    expect(group()).toBeNull();
    expect(out().hidden).toBe(false);
    out().click();
    expect(svg().getAttribute("viewBox")).toBe("0 0 1000 500");
    expect(group()).not.toBeNull();
  });

  test("Enter or Space on a shared pin zooms in; other keys don't", () => {
    group()?.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
    expect(out().hidden).toBe(true);
    group()?.dispatchEvent(new KeyboardEvent("keydown", { key: " " }));
    expect(out().hidden).toBe(false);
    out().click();
    group()?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(out().hidden).toBe(false);
  });

  test("without a wish for less motion, the zoom eases there over frames", () => {
    reduce = false;
    let now = 0;
    vi.stubGlobal("performance", { now: () => now });
    vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => {
      now += 200;
      f(now);
      return 0;
    });
    group()?.dispatchEvent(new MouseEvent("click"));
    expect(out().hidden).toBe(false);
    expect(group()).toBeNull();
  });

  test("one Tab stop, and the arrow keys move between the pins", () => {
    const [first, second] = stops() as [SVGElement, SVGElement];
    expect(stops().map((p) => p.getAttribute("tabindex"))).toEqual(["0", "-1"]);
    const layer = document.querySelector(".smap-pins") as SVGGElement;
    layer.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(document.activeElement).not.toBe(second);
    first.focus();
    layer.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
    layer.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(document.activeElement).toBe(second);
    expect(second.getAttribute("tabindex")).toBe("0");
    layer.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(document.activeElement).toBe(first);
  });

  test("the focus stays on the map through a zoom in and back out", () => {
    const g = group() as SVGGElement;
    g.focus();
    g.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    // The shared pin is gone; the focus is on the nearest of the pins it split into.
    expect(stops()).toContain(document.activeElement);
    expect((document.activeElement as SVGElement).getAttribute("tabindex")).toBe("0");
    out().focus();
    out().click();
    expect(out().hidden).toBe(true);
    expect(stops()).toContain(document.activeElement);
  });

  test("from Zoom back out, the focus returns to the pin nearest the one last focused", () => {
    const g = group() as SVGGElement;
    g.focus();
    g.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    const near = [...stops()].find((p) => p.dataset["x"] === "115") as SVGElement;
    near.focus();
    out().focus();
    out().click();
    // The two pins share one again; it, not the far pin, takes the focus.
    expect(document.activeElement).toBe(group());
  });

  test("a redraw while Zoom back out still shows leaves the focus on it", () => {
    const g = group() as SVGGElement;
    g.focus();
    g.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    out().focus();
    // A new size redraws the map at the same view.
    dispatchEvent(new Event("resize"));
    expect(out().hidden).toBe(false);
    expect(document.activeElement).toBe(out());
  });

  test("a new zoom takes over from one still easing there", () => {
    reduce = false;
    const frames: FrameRequestCallback[] = [];
    const cancel = vi.fn<(id: number) => void>();
    vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => frames.push(f));
    vi.stubGlobal("cancelAnimationFrame", cancel);
    group()?.dispatchEvent(new MouseEvent("click"));
    out().click();
    expect(cancel).toHaveBeenLastCalledWith(1);
  });

  test("a map a tab band takes away stops listening for new sizes", () => {
    let seen: (() => void) | undefined;
    const disconnect = vi.fn<() => void>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(fn: () => void) {
          seen = fn;
        }
        observe(): void {}
        disconnect = disconnect;
      },
    );
    document.body.innerHTML = `<figure data-map data-view="0 0 1000 500"><svg><g class="smap-pins">${pin(0, 0, "a")}</g></svg></figure>`;
    initMaps();
    // Wiring the same page again leaves its map wired once.
    initMaps();
    document.body.innerHTML = "";
    seen?.();
    expect(disconnect).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });

  test("a map torn down stops its zoom, its size watcher and its page listener", () => {
    const disconnect = vi.fn<() => void>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe(): void {}
        disconnect = disconnect;
      },
    );
    reduce = false;
    const cancel = vi.fn<(id: number) => void>();
    vi.stubGlobal("requestAnimationFrame", () => 7);
    vi.stubGlobal("cancelAnimationFrame", cancel);
    document.body.innerHTML = `<figure data-map data-view="0 0 1000 500"><svg><g class="smap-pins">${pin(700, 100, "a")}${pin(700, 115, "b")}</g></svg></figure>`;
    initMaps();
    const fig = document.querySelector("figure") as HTMLElement;
    document.querySelector(".smap-group")?.dispatchEvent(new MouseEvent("click"));
    cancel.mockClear();
    teardownMap(fig);
    expect(cancel).toHaveBeenCalledWith(7);
    expect(disconnect).toHaveBeenCalledOnce();
    // A figure that was never wired has nothing to stop.
    expect(() => teardownMap(document.createElement("figure"))).not.toThrow();
    vi.unstubAllGlobals();
  });

  test("a pin the page's filters turned off joins no group and is no keyboard stop", () => {
    document.body.innerHTML = `<figure data-map data-view="0 0 1000 500"><svg><g class="smap-pins">${pin(700, 100, "a")}${pin(700, 101, "b")}${pin(100, 100, "c")}</g></svg></figure>`;
    initMaps();
    expect(document.querySelectorAll(".smap-group")).toHaveLength(1);
    const [a, b, c] = [...document.querySelectorAll<SVGElement>(".smap-pin:not(.smap-group)")];
    b?.classList.add("is-off");
    document.querySelector("figure")?.dispatchEvent(new Event(MAP_REDRAW));
    // The pin left on stands alone again, and the keyboard steps over the one turned off.
    expect(document.querySelectorAll(".smap-group")).toHaveLength(0);
    expect(a?.hasAttribute("display")).toBe(false);
    expect([a, c].map((p) => p?.getAttribute("tabindex"))).toEqual(["0", "-1"]);
    a?.focus();
    a?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(document.activeElement).toBe(c);
  });

  test("a tall cluster zooms to its height", () => {
    document.body.innerHTML = `<figure data-map data-view="0 0 1000 500"><svg><g class="smap-pins">${pin(700, 100, "a")}${pin(700, 115, "b")}</g></svg></figure>`;
    initMaps();
    document.querySelector(".smap-group")?.dispatchEvent(new MouseEvent("click"));
    const [, , w, h] = (svg().getAttribute("viewBox") ?? "").split(" ").map(Number);
    expect(h).toBeCloseTo(33);
    expect((w as number) / (h as number)).toBeCloseTo(2);
  });

  test("a map with no view of its own and no button still draws", () => {
    document.body.innerHTML = `<figure data-map><svg><g class="smap-pins">${pin(0, 0, "a")}</g></svg></figure>`;
    initMaps();
    dispatchEvent(new Event("resize"));
    expect(svg().getAttribute("viewBox")).toBe("0 0 1 1");
  });

  test("a map that changes size, as when its hidden tab shows, is drawn again", () => {
    let seen: (() => void) | undefined;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(fn: () => void) {
          seen = fn;
        }
        observe(): void {}
      },
    );
    document.body.innerHTML = `<figure data-map data-view="0 0 1000 500"><svg><g class="smap-pins">${pin(0, 0, "a")}</g></svg></figure>`;
    initMaps();
    svg().setAttribute("viewBox", "1 2 3 4");
    seen?.();
    expect(svg().getAttribute("viewBox")).toBe("0 0 1000 500");
    vi.unstubAllGlobals();
  });
});
