// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The parts of one thing as tabs: one part shows at a time, the address names it so a link opens
// it, and the arrow keys, Home and End move between the tabs.
import { beforeEach, describe, expect, test, vi } from "vitest";
import { initDetailTabs, tabFor } from "../../../src/scripts/detail-tabs";

const PAGE = `<div data-detail-tabs><ul>${["overview", "guide", "downloads"]
  .map(
    (id, i) =>
      `<li><a href="#${id}" id="${id}-tab" aria-controls="${id}" aria-selected="${i === 0}" data-tab>${id}</a></li>`,
  )
  .join(
    "",
  )}</ul></div><section id="overview">O</section><section id="guide">G</section><section id="downloads">D</section>`;

const tab = (id: string): HTMLAnchorElement =>
  document.getElementById(`${id}-tab`) as HTMLAnchorElement;
const shown = (): string[] =>
  [...document.querySelectorAll("section")].filter((s) => !s.hidden).map((s) => s.id);

beforeEach(() => {
  history.replaceState(null, "", "/lab/projects/x/");
  document.body.innerHTML = PAGE;
});

describe("tabFor", { tags: ["sanity"] }, () => {
  test("left and right wrap, Home and End go to the ends, other keys do nothing", () => {
    expect(tabFor("ArrowRight", 2, 3)).toBe(0);
    expect(tabFor("ArrowLeft", 0, 3)).toBe(2);
    expect(tabFor("Home", 2, 3)).toBe(0);
    expect(tabFor("End", 0, 3)).toBe(2);
    expect(tabFor("x", 0, 3)).toBeUndefined();
  });
});

describe("initDetailTabs", { tags: ["sanity"] }, () => {
  test("shows the first part, with the roles of tabs and their panels", () => {
    initDetailTabs();
    expect(shown()).toEqual(["overview"]);
    expect(document.querySelector("ul")?.getAttribute("role")).toBe("tablist");
    expect(tab("guide").getAttribute("role")).toBe("tab");
    expect(tab("guide").tabIndex).toBe(-1);
    expect(document.getElementById("guide")?.getAttribute("aria-labelledby")).toBe("guide-tab");
  });

  test("opens the part the address names", () => {
    history.replaceState(null, "", "#downloads");
    initDetailTabs();
    expect(shown()).toEqual(["downloads"]);
    expect(tab("downloads").getAttribute("aria-selected")).toBe("true");
  });

  test("opens the part that holds what the address names, such as the map's place list", () => {
    document.getElementById("guide")?.insertAdjacentHTML("beforeend", `<ul id="places"></ul>`);
    history.replaceState(null, "", "#places");
    initDetailTabs();
    expect(shown()).toEqual(["guide"]);
    history.replaceState(null, "", "#nothing-here");
    document.body.innerHTML = PAGE;
    initDetailTabs();
    expect(shown()).toEqual(["overview"]);
  });

  test("an address with broken escapes opens the first part, and the tabs still work", () => {
    history.replaceState(null, "", "#%E0%A4%A");
    expect(() => initDetailTabs()).not.toThrow();
    expect(shown()).toEqual(["overview"]);
    tab("guide").click();
    expect(shown()).toEqual(["guide"]);
  });

  test("a click shows its part and names it in the address", () => {
    initDetailTabs();
    tab("guide").click();
    expect(shown()).toEqual(["guide"]);
    expect(location.hash).toBe("#guide");
  });

  test("a click for a new tab or window is left to the browser", () => {
    initDetailTabs();
    for (const held of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }]) {
      const click = new MouseEvent("click", { bubbles: true, cancelable: true, ...held });
      tab("guide").dispatchEvent(click);
      expect(click.defaultPrevented).toBe(false);
    }
    expect(shown()).toEqual(["overview"]);
  });

  test("a link on the page into a hidden part shows that part", () => {
    document.getElementById("downloads")?.insertAdjacentHTML("beforeend", `<p id="files">F</p>`);
    const seen = vi.fn<() => void>();
    (document.getElementById("files") as HTMLElement).scrollIntoView = seen;
    initDetailTabs();
    history.replaceState(null, "", "#files");
    dispatchEvent(new HashChangeEvent("hashchange"));
    expect(shown()).toEqual(["downloads"]);
    expect(seen).toHaveBeenCalledTimes(1);
    // A link to something in the part already showing moves nothing.
    dispatchEvent(new HashChangeEvent("hashchange"));
    expect(seen).toHaveBeenCalledTimes(1);
  });

  test("the keys move between the tabs and take focus along; other keys do nothing", () => {
    initDetailTabs();
    tab("overview").dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
    );
    expect(shown()).toEqual(["downloads"]);
    expect(document.activeElement).toBe(tab("downloads"));
    expect(location.hash).toBe("#downloads");
    tab("downloads").dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
    expect(shown()).toEqual(["downloads"]);
  });

  test("a set with no tabs, or a tab with no panel, is left alone", () => {
    document.body.innerHTML = `<div data-detail-tabs></div><div data-detail-tabs><ul><li><a id="x-tab" data-tab>X</a></li></ul></div>`;
    expect(() => initDetailTabs()).not.toThrow();
    expect(document.getElementById("x-tab")?.getAttribute("aria-selected")).toBe("true");
  });
});
