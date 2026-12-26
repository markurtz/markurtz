// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Where a row is on the site: its element, the scroll there and the outline that follows it.
import { act, cleanup, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  cardOf,
  Outline,
  reducedMotion,
  showOnSite,
  targetOf,
} from "../../../../src/site/panel/outline.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("a row on the site", { tags: ["smoke"] }, () => {
  test("Details is the page's title; a part is its jump link's element; else nothing", () => {
    document.body.innerHTML = `<h1 id="out">Out</h1><main><h1 id="in">In</h1></main><h2 id="gear">Gear</h2>`;
    expect(targetOf({ id: "details", kind: "details", text: "" })?.id).toBe("in");
    expect(targetOf({ id: "body.0", kind: "section", text: "Gear", anchor: "gear" })?.id).toBe(
      "gear",
    );
    expect(targetOf({ id: "pictures", kind: "pictures", text: "" })).toBeNull();
    document.body.innerHTML = `<h1 id="only">Only</h1>`;
    expect(targetOf({ id: "details", kind: "details", text: "" })?.id).toBe("only");
  });

  test("a heading stands for its section; Home's headings end in -h", () => {
    document.body.innerHTML = `<section id="s"><h2 id="built-h">Built</h2></section><p id="lone">x</p>`;
    expect(targetOf({ id: "body.1", kind: "section", text: "", anchor: "built" })?.id).toBe("s");
    expect(targetOf({ id: "body.2", kind: "text", text: "", anchor: "lone" })?.id).toBe("lone");
    expect(targetOf({ id: "body.3", kind: "text", text: "", anchor: "none" })).toBeNull();
  });

  test("an entry's card: by its slug, else by the link to its page, else nothing", () => {
    document.body.innerHTML = `<main><article id="guidellm">G</article><ul><li id="card"><a href="/blog/a/">A</a></li></ul><a id="bare" href="/blog/b">B</a></main>`;
    expect(cardOf({ folder: "professional/software/guidellm", address: "/x" })?.id).toBe(
      "guidellm",
    );
    expect(cardOf({ folder: "blog/posts/a", address: "/blog/a" })?.id).toBe("card");
    expect(cardOf({ folder: "blog/posts/b", address: "/blog/b" })?.id).toBe("bare");
    expect(cardOf({ folder: "", address: "/nowhere" })).toBeNull();
    // An address written with its closing slash is the same page; another site's page is not.
    expect(cardOf({ folder: "blog/posts/a", address: "/blog/a/" })?.id).toBe("card");
    document.body.innerHTML = `<main><a id="far" href="https://example.com/blog/c/">C</a></main>`;
    expect(cardOf({ folder: "blog/posts/c", address: "/blog/c" })).toBeNull();
  });

  test("scrolls there smoothly, or at once for less motion", () => {
    const el = document.createElement("p");
    el.scrollIntoView = vi.fn<HTMLElement["scrollIntoView"]>();
    expect(reducedMotion()).toBe(false);
    showOnSite(el);
    expect(el.scrollIntoView).toHaveBeenLastCalledWith({ block: "center", behavior: "smooth" });
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    showOnSite(el);
    expect(el.scrollIntoView).toHaveBeenLastCalledWith({ block: "center", behavior: "auto" });
  });
});

/** The frames asked for and not yet run, and the size watchers made. */
let frames: FrameRequestCallback[];
let sized: { readonly seen: Element[]; readonly tell: () => void; gone: boolean }[];

/** Stands in for the browser's frames and size watcher, each run by the test. */
const watchers = (): void => {
  frames = [];
  sized = [];
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => frames.push(f));
  vi.stubGlobal("cancelAnimationFrame", () => {
    frames = [];
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      readonly #me: (typeof sized)[number];
      constructor(tell: () => void) {
        this.#me = { seen: [], tell, gone: false };
        sized.push(this.#me);
      }
      observe(el: Element): void {
        this.#me.seen.push(el);
      }
      disconnect(): void {
        this.#me.gone = true;
      }
    },
  );
};

/** Runs the frames asked for, once each. */
const nextFrame = (): void => {
  const due = frames;
  frames = [];
  act(() => due.forEach((f) => f(0)));
};

/** An element on the page that says where it is. */
const placed = (tag: string, at: { top: number }): HTMLElement => {
  const el = document.createElement(tag);
  el.getBoundingClientRect = () => ({ top: at.top, left: 20, width: 300, height: 40 }) as DOMRect;
  document.body.append(el);
  return el;
};

describe("the outline", { tags: ["smoke"] }, () => {
  test("draws around its element, and measures again only when something moved", () => {
    watchers();
    const at = { top: 100 };
    const el = placed("h1", at);
    const view = render(createElement(Outline, { target: el }));
    const box = (): HTMLElement => view.container.querySelector(".outline") as HTMLElement;
    expect(box().style.top).toBe("96px");
    expect(box().style.width).toBe("308px");
    expect(box().getAttribute("aria-hidden")).toBe("true");
    // Nothing moved: no frame is asked for, so an open row costs nothing while idle.
    expect(frames).toHaveLength(0);
    expect(sized[0]?.seen).toEqual([el, document.documentElement]);
    // The window scrolled: one frame for however many scroll events, then the new place.
    at.top = 200;
    globalThis.dispatchEvent(new Event("scroll"));
    globalThis.dispatchEvent(new Event("scroll"));
    expect(frames).toHaveLength(1);
    nextFrame();
    expect(box().style.top).toBe("196px");
    // The window or the element changed size.
    at.top = 300;
    globalThis.dispatchEvent(new Event("resize"));
    nextFrame();
    expect(box().style.top).toBe("296px");
    at.top = 400;
    sized[0]?.tell();
    nextFrame();
    expect(box().style.top).toBe("396px");
    // Measured where nothing moved, it draws the same box.
    sized[0]?.tell();
    nextFrame();
    expect(box().style.top).toBe("396px");
    // Gone with its row: it stops watching, and a frame still due is dropped.
    globalThis.dispatchEvent(new Event("scroll"));
    view.rerender(createElement(Outline, { target: null }));
    expect(frames).toHaveLength(0);
    expect(sized[0]?.gone).toBe(true);
    expect(view.container.querySelector(".outline")).toBeNull();
    globalThis.dispatchEvent(new Event("scroll"));
    expect(frames).toHaveLength(0);
  });

  test("an element the site drew anew is found again; while none is found nothing is drawn", async () => {
    watchers();
    const el = placed("h1", { top: 100 });
    let now: HTMLElement | null = null;
    const again = vi.fn<() => HTMLElement | null>(() => now);
    const view = render(createElement(Outline, { target: el, again }));
    const box = (): HTMLElement | null => view.container.querySelector(".outline");
    expect(box()?.style.top).toBe("96px");
    // The site replaces the part: the element shown is off the page, and has no place to give.
    el.getBoundingClientRect = () => ({ top: 0, left: 0, width: 0, height: 0 }) as DOMRect;
    el.remove();
    await vi.waitFor(() => expect(frames).toHaveLength(1));
    nextFrame();
    // Never a small box at the window's corner.
    expect(box()).toBeNull();
    expect(again).toHaveBeenCalled();
    // Drawn anew: the new element is outlined, and watched for its size.
    now = placed("h1", { top: 500 });
    await vi.waitFor(() => expect(frames).toHaveLength(1));
    nextFrame();
    expect(box()?.style.top).toBe("496px");
    expect(sized[0]?.seen).toContain(now);
  });

  test("with no way to find it again, an element gone from the page draws nothing", async () => {
    watchers();
    const el = placed("h1", { top: 100 });
    const view = render(createElement(Outline, { target: el }));
    el.remove();
    await vi.waitFor(() => expect(frames).toHaveLength(1));
    nextFrame();
    expect(view.container.querySelector(".outline")).toBeNull();
  });
});
