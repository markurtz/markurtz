// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Toolkit's cards: every list starts closed, each button opens its own, Open all and Close all
// work on every card, and a link to a card opens it.
import { describe, expect, test, vi } from "vitest";
import { initToolkit } from "../../../src/scripts/toolkit";

const card = (id: string): string =>
  `<article class="card tk-card" id="${id}"><button class="tk-toggle" type="button" aria-expanded="true" aria-controls="tk-${id}">${id}</button><ul id="tk-${id}"><li>A tool</li></ul></article>`;

const page = (): void => {
  document.body.innerHTML = `<div data-toolkit-all hidden><button type="button" data-open-all>Open all</button><button type="button" data-close-all>Close all</button></div>
<div data-toolkit>${card("cameras")}${card("lenses")}<article class="card tk-card" id="odd"><button class="tk-toggle" type="button" aria-controls="none">Odd</button></article></div>`;
};

const open = (id: string): boolean =>
  !(document.getElementById(`tk-${id}`) as HTMLElement).hidden &&
  document.querySelector(`[aria-controls="tk-${id}"]`)?.getAttribute("aria-expanded") === "true";
const press = (selector: string): void => (document.querySelector(selector) as HTMLElement).click();

describe("initToolkit", { tags: ["sanity"] }, () => {
  test("another page is left alone", () => {
    document.body.innerHTML = "<p>Not Toolkit</p>";
    expect(() => initToolkit()).not.toThrow();
  });

  test("closes every list, shows Open all and Close all, and each button opens its own", () => {
    page();
    initToolkit();
    expect([open("cameras"), open("lenses")]).toEqual([false, false]);
    expect((document.querySelector("[data-toolkit-all]") as HTMLElement).hidden).toBe(false);
    press('[aria-controls="tk-lenses"]');
    expect([open("cameras"), open("lenses")]).toEqual([false, true]);
    press('[aria-controls="tk-lenses"]');
    expect(open("lenses")).toBe(false);
    press("[data-open-all]");
    expect([open("cameras"), open("lenses")]).toEqual([true, true]);
    press("[data-close-all]");
    expect([open("cameras"), open("lenses")]).toEqual([false, false]);
  });

  test("a link to a card opens it and brings it into view, on load and when the hash changes", () => {
    const scroll = vi.fn<() => void>();
    Element.prototype.scrollIntoView = scroll;
    page();
    history.replaceState(null, "", "#lenses");
    initToolkit();
    expect(open("lenses")).toBe(true);
    expect(scroll).toHaveBeenCalledTimes(1);
    history.replaceState(null, "", "#cameras");
    dispatchEvent(new HashChangeEvent("hashchange"));
    expect(open("cameras")).toBe(true);
    // A hash that names no card opens nothing.
    const before = scroll.mock.calls.length;
    history.replaceState(null, "", "#nothing");
    dispatchEvent(new HashChangeEvent("hashchange"));
    expect(scroll).toHaveBeenCalledTimes(before);
    history.replaceState(null, "", location.pathname);
  });

  test("without its buttons it still wires the cards", () => {
    document.body.innerHTML = `<div data-toolkit>${card("cameras")}</div>`;
    initToolkit();
    press('[aria-controls="tk-cameras"]');
    expect(open("cameras")).toBe(true);
  });
});

/** A piece of gear, marked with the pages that used it. */
const item = (name: string, used?: string): string =>
  `<li${used ? ` data-used="${used}"` : ""}><b>${name}</b>${used ? `<span class="tk-used" hidden>Used here</span>` : ""}</li>`;

/** A card and its list. */
const panel = (id: string, items: string): string =>
  `<article class="card tk-card" id="${id}"><button class="tk-toggle" type="button" aria-expanded="true" aria-controls="tk-${id}">${id}</button></article><section id="tk-${id}" data-card="${id}"><ul>${items}</ul></section>`;

/** Toolkit as a "From my toolkit" link opens it: the line for each page, and gear marked by who used it. */
const usedPage = (): void => {
  document.body.innerHTML = `<p class="tk-for" data-tk-for="studio/albums/a" tabindex="-1" hidden>Showing what I used for A <a href="../studio/albums/a/">Back to A</a><button type="button" data-tk-clear>Clear</button></p>
<p class="tk-for" data-tk-for="lab/projects/b" tabindex="-1" hidden>Showing what I used for B<button type="button" data-tk-clear>Clear</button></p>
<div data-toolkit>${panel("cameras", item("EOS R8", "studio/albums/a lab/projects/b") + item("EOS R5"))}${panel("lenses", item("RF24-240mm", "studio/albums/a"))}${panel("saws", item("Table saw", "lab/projects/b"))}</div>`;
};

const line = (key: string): HTMLElement =>
  document.querySelector(`[data-tk-for="${key}"]`) as HTMLElement;
const marked = (): string[] =>
  [...document.querySelectorAll(".is-used b")].map((b) => b.textContent ?? "");
const tags = (): number =>
  [...document.querySelectorAll<HTMLElement>(".tk-used")].filter((t) => !t.hidden).length;

describe("Toolkit opened from a page's gear", { tags: ["sanity"] }, () => {
  test("opens only the cards with a match, marks only the matches and focuses the line at the top", () => {
    const scroll = vi.fn<() => void>();
    Element.prototype.scrollIntoView = scroll;
    usedPage();
    history.replaceState(null, "", "?for=studio/albums/a#cameras");
    initToolkit();
    expect([open("cameras"), open("lenses"), open("saws")]).toEqual([true, true, false]);
    expect(marked()).toEqual(["EOS R8", "RF24-240mm"]);
    expect(tags()).toBe(2);
    expect(line("studio/albums/a").hidden).toBe(false);
    expect(line("lab/projects/b").hidden).toBe(true);
    expect(document.activeElement).toBe(line("studio/albums/a"));
    expect(scroll).toHaveBeenCalledTimes(1);
    expect((scroll.mock.contexts[0] as HTMLElement).id).toBe("cameras");
    // The card's name comes off the address, so the browser doesn't jump there and take the focus.
    expect(location.hash).toBe("");
    expect(location.search).toBe("?for=studio/albums/a");
  });

  test("Clear takes the marks and the line away, closes the cards and drops the page from the address", () => {
    usedPage();
    history.replaceState(null, "", "?for=lab/projects/b#cameras");
    initToolkit();
    expect(marked()).toEqual(["EOS R8", "Table saw"]);
    expect([open("cameras"), open("lenses"), open("saws")]).toEqual([true, false, true]);
    press('[data-tk-for="lab/projects/b"] [data-tk-clear]');
    expect(marked()).toEqual([]);
    expect(tags()).toBe(0);
    expect(line("lab/projects/b").hidden).toBe(true);
    expect([open("cameras"), open("saws")]).toEqual([false, false]);
    expect(location.search).toBe("");
  });

  test("while the page is still loading, it waits for the load to scroll and focus", () => {
    const scroll = vi.fn<() => void>();
    Element.prototype.scrollIntoView = scroll;
    usedPage();
    history.replaceState(null, "", "?for=studio/albums/a");
    const state = vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
    initToolkit();
    expect(scroll).not.toHaveBeenCalled();
    dispatchEvent(new Event("load"));
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(line("studio/albums/a"));
    state.mockRestore();
  });

  test("a page Toolkit doesn't know is ignored, and the hash opens its card as usual", () => {
    usedPage();
    history.replaceState(null, "", "?for=lab/projects/gone#saws");
    initToolkit();
    expect([open("cameras"), open("saws")]).toEqual([false, true]);
    expect(marked()).toEqual([]);
    history.replaceState(null, "", location.pathname);
  });
});
