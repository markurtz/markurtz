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

describe("the outline", { tags: ["smoke"] }, () => {
  test("draws around its element and follows it each frame, until it goes", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => frames.push(f));
    const cancel = vi.fn<(frame: number) => void>();
    vi.stubGlobal("cancelAnimationFrame", cancel);
    const el = document.createElement("h1");
    let top = 100;
    el.getBoundingClientRect = () => ({ top, left: 20, width: 300, height: 40 }) as DOMRect;
    const view = render(createElement(Outline, { target: el }));
    const box = (): HTMLElement => view.container.querySelector(".outline") as HTMLElement;
    expect(box().style.top).toBe("96px");
    expect(box().getAttribute("aria-hidden")).toBe("true");
    act(() => frames.at(-1)?.(0));
    top = 200;
    act(() => frames.at(-1)?.(0));
    expect(box().style.top).toBe("196px");
    expect(box().style.width).toBe("308px");
    view.rerender(createElement(Outline, { target: null }));
    expect(cancel).toHaveBeenCalled();
    expect(view.container.querySelector(".outline")).toBeNull();
  });
});
