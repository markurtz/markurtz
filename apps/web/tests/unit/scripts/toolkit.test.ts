// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Toolkit opened from a page's "From my toolkit" link: the gear that page used is marked, the line
// at the top says whose it is, and Clear puts the page back.
import { describe, expect, test, vi } from "vitest";
import { initToolkit } from "../../../src/scripts/toolkit";

/** A piece of gear, marked with the pages that used it. */
const item = (name: string, used?: string): string =>
  `<li${used ? ` data-used="${used}"` : ""}><span class="chip">${name}</span>${used ? `<span class="tk-used vh" hidden>Used here</span>` : ""}</li>`;

/** One kind and its chips. */
const kind = (id: string, items: string): string =>
  `<section class="tk-kind" id="${id}"><ul>${items}</ul></section>`;

/** Toolkit as a "From my toolkit" link opens it: the line for each page, and gear marked by who used it. */
const usedPage = (): void => {
  document.body.innerHTML = `<p class="tk-for" data-tk-for="studio/albums/a" tabindex="-1" hidden>Showing what I used for A <a href="../studio/albums/a/">Back to A</a><button type="button" data-tk-clear>Clear</button></p>
<p class="tk-for" data-tk-for="lab/projects/b" tabindex="-1" hidden>Showing what I used for B<button type="button" data-tk-clear>Clear</button></p>
<div class="tk-kinds">${kind("cameras", item("EOS R8", "studio/albums/a lab/projects/b") + item("EOS R5"))}${kind("lenses", item("RF24-240mm", "studio/albums/a"))}${kind("saws", item("Table saw", "lab/projects/b"))}</div>`;
};

const line = (key: string): HTMLElement =>
  document.querySelector(`[data-tk-for="${key}"]`) as HTMLElement;
const marked = (): string[] =>
  [...document.querySelectorAll(".is-used .chip")].map((b) => b.textContent ?? "");
const tags = (): number =>
  [...document.querySelectorAll<HTMLElement>(".tk-used")].filter((t) => !t.hidden).length;
const press = (selector: string): void => (document.querySelector(selector) as HTMLElement).click();

describe("initToolkit", { tags: ["sanity"] }, () => {
  test("another page is left alone", () => {
    document.body.innerHTML = "<p>Not Toolkit</p>";
    expect(() => initToolkit()).not.toThrow();
  });

  test("marks only what the page used, focuses the line and brings the first piece's kind into view", () => {
    const scroll = vi.fn<() => void>();
    Element.prototype.scrollIntoView = scroll;
    usedPage();
    history.replaceState(null, "", "?for=studio/albums/a#cameras-eos-r8");
    initToolkit();
    expect(marked()).toEqual(["EOS R8", "RF24-240mm"]);
    expect(tags()).toBe(2);
    expect(line("studio/albums/a").hidden).toBe(false);
    expect(line("lab/projects/b").hidden).toBe(true);
    expect(document.activeElement).toBe(line("studio/albums/a"));
    expect(scroll).toHaveBeenCalledTimes(1);
    expect((scroll.mock.contexts[0] as HTMLElement).id).toBe("cameras");
    // The piece's name comes off the address, so the browser doesn't jump there and take the focus.
    expect(location.hash).toBe("");
    expect(location.search).toBe("?for=studio/albums/a");
  });

  test("a link that names a piece brings that piece into view", () => {
    const scroll = vi.fn<() => void>();
    Element.prototype.scrollIntoView = scroll;
    usedPage();
    (document.querySelectorAll("#lenses li")[0] as HTMLElement).id = "lenses-rf24-240mm";
    history.replaceState(null, "", "?for=studio/albums/a#lenses-rf24-240mm");
    initToolkit();
    expect((scroll.mock.contexts[0] as HTMLElement).id).toBe("lenses-rf24-240mm");
    expect(location.hash).toBe("");
  });

  test("a link with broken escapes after # still marks the page's pieces", () => {
    const scroll = vi.fn<() => void>();
    Element.prototype.scrollIntoView = scroll;
    usedPage();
    history.replaceState(null, "", "?for=studio/albums/a#%");
    expect(() => initToolkit()).not.toThrow();
    expect(marked()).toEqual(["EOS R8", "RF24-240mm"]);
    expect((scroll.mock.contexts[0] as HTMLElement).id).toBe("cameras");
    expect(location.hash).toBe("");
  });

  test("Clear takes the marks and the line away and drops the page from the address", () => {
    usedPage();
    history.replaceState(null, "", "?for=lab/projects/b");
    initToolkit();
    expect(marked()).toEqual(["EOS R8", "Table saw"]);
    press('[data-tk-for="lab/projects/b"] [data-tk-clear]');
    expect(marked()).toEqual([]);
    expect(tags()).toBe(0);
    expect(line("lab/projects/b").hidden).toBe(true);
    expect(location.search).toBe("");
  });

  test("Clear, pressed from the keyboard, hands the keyboard to the page's heading", () => {
    usedPage();
    document.body.insertAdjacentHTML("afterbegin", "<h1>Toolkit</h1>");
    history.replaceState(null, "", "?for=lab/projects/b");
    initToolkit();
    const clear = document.querySelector<HTMLElement>(
      '[data-tk-for="lab/projects/b"] [data-tk-clear]',
    ) as HTMLElement;
    clear.focus();
    clear.click();
    expect(document.activeElement).toBe(document.querySelector("h1"));
  });

  test("while the page is still loading, it scrolls and focuses in a task after the load", () => {
    vi.useFakeTimers();
    const scroll = vi.fn<() => void>();
    Element.prototype.scrollIntoView = scroll;
    usedPage();
    history.replaceState(null, "", "?for=studio/albums/a");
    const state = vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
    initToolkit();
    expect(scroll).not.toHaveBeenCalled();
    dispatchEvent(new Event("load"));
    // Not yet: Firefox may still jump to the link's name right after the load event's handlers.
    expect(scroll).not.toHaveBeenCalled();
    vi.runOnlyPendingTimers();
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(line("studio/albums/a"));
    state.mockRestore();
    vi.useRealTimers();
  });

  test("a page Toolkit doesn't know, or one that used nothing marked, is handled quietly", () => {
    usedPage();
    history.replaceState(null, "", "?for=lab/projects/gone");
    initToolkit();
    expect(marked()).toEqual([]);
    expect(line("studio/albums/a").hidden).toBe(true);
    document.body.innerHTML = `<p data-tk-for="x" tabindex="-1" hidden>X</p><div class="tk-kinds"></div>`;
    history.replaceState(null, "", "?for=x");
    expect(() => initToolkit()).not.toThrow();
    history.replaceState(null, "", location.pathname);
  });
});
