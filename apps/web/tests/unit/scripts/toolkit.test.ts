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
