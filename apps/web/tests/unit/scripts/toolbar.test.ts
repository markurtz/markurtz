// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The toolbar's script: it keeps the search's words, the tags that are on and the sort, tells the
// page what changed, shows the active tags with a way to take each off, the count, the "No photos
// match" line and the jump line, and takes tags filled in by a page laid out in the browser.
import { beforeEach, describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import {
  initToolbar,
  type Toolbar,
  type ToolbarChange,
  type ToolbarState,
} from "../../../src/scripts/toolbar";

let bar: HTMLElement;
let toolbar: Toolbar;
let calls: [ToolbarChange, string, Record<string, string[]>, string][];

const q = <T extends HTMLElement = HTMLElement>(sel: string): T => bar.querySelector(sel) as T;
const chip = (v: string): HTMLButtonElement => q(`.cg-pop .chip[data-v="${v}"]`);
/** What the page does on a change, when a test needs it to. */
let after: (() => void) | undefined;
const record = (s: ToolbarState, what: ToolbarChange): void => {
  after?.();
  calls.push([
    what,
    s.words,
    Object.fromEntries(Object.entries(s.filters).map(([f, on]) => [f, [...on]])),
    s.sort,
  ]);
};

beforeEach(async () => {
  bar = (await mountSample("PageToolbar.astro")).querySelector("[data-toolbar]") as HTMLElement;
  calls = [];
  after = undefined;
  toolbar = initToolbar(bar, record);
});

describe("toolbar", { tags: ["sanity"] }, () => {
  test("shows itself and starts with nothing on, oldest first", () => {
    expect(bar.hidden).toBe(false);
    expect(toolbar.state.sort).toBe("oldest");
    expect(toolbar.on()).toBe(false);
  });

  test("the Filter menu closes on Escape, its button taking focus, and on a click outside", () => {
    const menu = q<HTMLDetailsElement>("[data-tb-filter]");
    menu.open = true;
    chip("Ali").click();
    expect(menu.open).toBe(true);
    // Escape is spent on the menu, so nothing under it (the cook dock) closes with it.
    const esc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    chip("Ali").dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
    expect(menu.open).toBe(false);
    expect(document.activeElement).toBe(menu.querySelector("summary"));
    // With the menu closed the key is left to the page.
    const late = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    chip("Ali").dispatchEvent(late);
    expect(late.defaultPrevented).toBe(false);
    menu.open = true;
    document.body.click();
    expect(menu.open).toBe(false);
  });

  test("search, a tag, sort and clear each tell the page", () => {
    const input = q<HTMLInputElement>("#page-q");
    input.value = "  Penguin ";
    input.dispatchEvent(new Event("input"));
    chip("Ali").click();
    const select = q<HTMLSelectElement>("[data-tb-sort]");
    select.value = "az";
    select.dispatchEvent(new Event("change"));
    expect(toolbar.on()).toBe(true);
    q("[data-tb-clear]").click();
    expect(calls).toEqual([
      ["words", "penguin", { who: [], what: [], scene: [] }, "oldest"],
      ["filter", "penguin", { who: ["Ali"], what: [], scene: [] }, "oldest"],
      ["sort", "penguin", { who: ["Ali"], what: [], scene: [] }, "az"],
      // Clear takes off the tags and the search, not the sort.
      ["clear", "", { who: [], what: [], scene: [] }, "az"],
    ]);
    expect(input.value).toBe("");
    const submit = new Event("submit", { cancelable: true });
    q("[data-tb-search]").dispatchEvent(submit);
    expect(submit.defaultPrevented).toBe(true);
  });

  test("a tag on is pressed, counted and listed, and its active chip takes it off", () => {
    chip("Sam").click();
    expect(chip("Sam").getAttribute("aria-pressed")).toBe("true");
    expect(chip("Ali").getAttribute("aria-pressed")).toBe("false");
    expect(q("[data-tb-badge]").hidden).toBe(false);
    expect(q("[data-tb-badge]").textContent).toBe("1");
    const active = q("[data-tb-active]");
    expect(active.hidden).toBe(false);
    const off = active.querySelector("button") as HTMLButtonElement;
    expect(off.textContent).toBe("Sam×");
    expect(off.getAttribute("aria-label")).toBe("Remove filter Sam");
    off.click();
    expect(active.hidden).toBe(true);
    expect(q("[data-tb-badge]").hidden).toBe(true);
    // A click on no button, or on a button that is no tag, changes nothing.
    active.click();
    q("summary").click();
    expect(calls.map((c) => c[0])).toEqual(["filter", "filter"]);
  });

  test("a tag or Clear that goes away with its own press hands the keyboard to the filters", () => {
    chip("Sam").click();
    chip("Ali").click();
    const active = q("[data-tb-active]");
    const first = active.querySelector("button") as HTMLButtonElement;
    const left = first.textContent === "Sam×" ? "Ali×" : "Sam×";
    // The first of two active tags is taken off: the one left takes the focus.
    first.focus();
    first.click();
    expect(document.activeElement).toBe(active.querySelector("button"));
    expect(document.activeElement?.textContent).toBe(left);
    // The last one is taken off: the Filter button takes it.
    (document.activeElement as HTMLButtonElement).click();
    expect(document.activeElement).toBe(q("[data-tb-filter] summary"));
    // Clear in the no-match line hides with its press, as the page shows every photo again.
    chip("Sam").click();
    toolbar.show("0 of 5 photos", 0, []);
    const clear = q("[data-tb-empty] [data-tb-clear]");
    clear.focus();
    after = () => toolbar.show("5 photos", 5, []);
    clear.click();
    expect(document.activeElement).toBe(q("[data-tb-filter] summary"));
    // A press that leaves the focus where it was, as a tag in the open menu, moves nothing.
    chip("Ali").focus();
    chip("Ali").click();
    expect(document.activeElement).toBe(chip("Ali"));
  });

  test("the count, the no-match line and the jump line from three stops", () => {
    toolbar.show("4 photos", 4, [
      { id: "day-1", label: "Day 1" },
      { id: "day-2", label: "Day 2" },
    ]);
    expect(q("[data-tb-count]").textContent).toBe("4 photos");
    expect(q("[data-tb-pop-count]").textContent).toBe("4 photos");
    expect(q("[data-tb-empty]").hidden).toBe(true);
    expect(q("[data-tb-jumps]").hidden).toBe(true);
    const three = ["day-1", "day-2", "day-3"].map((id, i) => ({ id, label: `Day ${i + 1}` }));
    toolbar.show("0 of 4 photos", 0, three);
    expect(q("[data-tb-empty]").hidden).toBe(false);
    const nav = q("[data-tb-jumps]");
    expect(nav.hidden).toBe(false);
    expect(nav.firstElementChild?.textContent).toBe("Jump to");
    expect([...nav.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual([
      "#day-1",
      "#day-2",
      "#day-3",
    ]);
  });

  test("sort comes and goes, and a toolbar without it still works", async () => {
    toolbar.sortable(false);
    expect(q("[data-tb-sort-box]").hidden).toBe(true);
    toolbar.sortable(true);
    expect(q("[data-tb-sort-box]").hidden).toBe(false);
    bar = (await mountSample("PageToolbar.astro", { sort: false })).querySelector(
      "[data-toolbar]",
    ) as HTMLElement;
    const plain = initToolbar(bar, record);
    plain.sortable(true);
    expect(plain.state.sort).toBe("oldest");
  });

  test("tags filled in by the page: a facet given tags shows them, one given none hides", () => {
    chip("Ali").click();
    chip("Sam").click();
    toolbar.setFacets({
      who: [{ value: "Ali", label: "Ali", n: 3 }],
      scene: [
        { value: "Beach", label: "Beach", n: 2 },
        { value: "Dinner", label: "Dinner", n: 1 },
      ],
    });
    const shown = [...bar.querySelectorAll<HTMLElement>("[data-facet]")].map((f) => [
      f.dataset["facet"],
      f.hidden,
    ]);
    expect(shown).toEqual([
      ["who", false],
      ["what", true],
      ["scene", false],
    ]);
    // Ali stays on; Sam is no longer offered, so it is off.
    expect([...toolbar.state.filters["who"]!]).toEqual(["Ali"]);
    expect(chip("Ali").getAttribute("aria-pressed")).toBe("true");
    expect(chip("Ali").textContent).toBe("Ali 3");
    expect(chip("Beach").dataset["f"]).toBe("scene");
    expect(q("[data-tb-badge]").textContent).toBe("1");
    expect(q("[data-tb-filter]").hidden).toBe(false);
    toolbar.setFacets({ who: [], scene: [] });
    expect(q("[data-tb-filter]").hidden).toBe(true);
  });

  test("set puts a facet's tags on and tells the page; reset takes all off quietly", () => {
    toolbar.set("who", ["Sam"]);
    expect(chip("Sam").getAttribute("aria-pressed")).toBe("true");
    expect(calls.at(-1)?.slice(0, 3)).toEqual([
      "filter",
      "",
      { who: ["Sam"], what: [], scene: [] },
    ]);
    const select = q<HTMLSelectElement>("[data-tb-sort]");
    select.value = "newest";
    select.dispatchEvent(new Event("change"));
    const input = q<HTMLInputElement>("#page-q");
    input.value = "ice";
    input.dispatchEvent(new Event("input"));
    const told = calls.length;
    toolbar.reset();
    expect(calls).toHaveLength(told);
    expect(toolbar.on()).toBe(false);
    expect(toolbar.state.sort).toBe("oldest");
    expect(select.value).toBe("oldest");
    expect(input.value).toBe("");
    expect(chip("Sam").getAttribute("aria-pressed")).toBe("false");
  });

  test("the count and jump line can live outside the toolbar", async () => {
    bar = (await mountSample("PageToolbar.astro", { line: false, sort: false })).querySelector(
      "[data-toolbar]",
    ) as HTMLElement;
    expect(bar.querySelector(".tl-row")).toBeNull();
    const own = document.createElement("div");
    own.innerHTML = "<p data-tb-count></p><nav data-tb-jumps hidden><span>Jump to</span></nav>";
    document.body.append(own);
    const away = initToolbar(bar, record, own);
    away.reset();
    away.show("3 photos", 3, [
      { id: "a", label: "Ceremony", at: "3:05 PM" },
      { id: "b", label: "Dinner" },
      { id: "c", label: "Dancing" },
    ]);
    expect(own.querySelector("[data-tb-count]")?.textContent).toBe("3 photos");
    const stops = [...own.querySelectorAll("a")];
    expect(stops.map((x) => x.textContent)).toEqual(["Ceremony 3:05 PM", "Dinner", "Dancing"]);
    expect(stops[0]?.querySelector("i")?.textContent).toBe("3:05 PM");
    expect(q("[data-tb-pop-count]").textContent).toBe("3 photos");
  });
});
