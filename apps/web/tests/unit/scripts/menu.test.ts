// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The header's page lists: an arrow opens its list on a click, one list at a time, and Escape, a
// click elsewhere or focus leaving close it.
import { beforeEach, describe, expect, test, vi } from "vitest";
import { initMenu } from "../../../src/scripts/menu";

const item = (id: string): string =>
  `<li class="nav-item"><a href="/${id}/">${id}</a><button class="nav-arrow" type="button" aria-expanded="false" aria-controls="nav-${id}">More</button><ul id="nav-${id}" hidden><li><a href="/${id}/a/">A</a></li></ul></li>`;

const arrow = (id: string): HTMLButtonElement =>
  document.querySelector(`[aria-controls="nav-${id}"]`) as HTMLButtonElement;
const list = (id: string): HTMLElement => document.getElementById(`nav-${id}`) as HTMLElement;
const isOpen = (id: string): boolean =>
  arrow(id).getAttribute("aria-expanded") === "true" && !list(id).hidden;

beforeEach(() => {
  document.body.innerHTML = `<nav><ul>${item("blog")}${item("studio")}</ul></nav><main><p id="away">Away</p></main>`;
  initMenu();
});

describe("initMenu", { tags: ["sanity"] }, () => {
  test("a page with no arrows is left alone", () => {
    document.body.innerHTML = "<p>No menu</p>";
    expect(() => initMenu()).not.toThrow();
  });

  test("an arrow opens its list and closes the other; a second click closes it", () => {
    arrow("blog").click();
    expect(isOpen("blog")).toBe(true);
    arrow("studio").click();
    expect(isOpen("studio")).toBe(true);
    expect(isOpen("blog")).toBe(false);
    arrow("studio").click();
    expect(isOpen("studio")).toBe(false);
  });

  test("Escape closes the open list and puts focus back on its arrow; other keys don't", () => {
    arrow("blog").click();
    const link = list("blog").querySelector("a") as HTMLAnchorElement;
    link.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
    expect(isOpen("blog")).toBe(true);
    const esc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    link.dispatchEvent(esc);
    // The key is spent closing the list, so nothing under the header closes with it.
    expect(esc.defaultPrevented).toBe(true);
    expect(isOpen("blog")).toBe(false);
    expect(document.activeElement).toBe(arrow("blog"));
    // Escape with nothing open does nothing.
    link.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(isOpen("blog")).toBe(false);
  });

  test("a click elsewhere closes it, and one inside its item does not", () => {
    arrow("blog").click();
    (list("blog").querySelector("li") as HTMLElement).click();
    expect(isOpen("blog")).toBe(true);
    (document.getElementById("away") as HTMLElement).click();
    expect(isOpen("blog")).toBe(false);
  });

  test("focus leaving the item closes it; focus moving inside keeps it open", () => {
    arrow("blog").click();
    const li = arrow("blog").closest("li") as HTMLElement;
    const link = list("blog").querySelector("a") as HTMLAnchorElement;
    li.dispatchEvent(new FocusEvent("focusout", { relatedTarget: link }));
    expect(isOpen("blog")).toBe(true);
    li.dispatchEvent(new FocusEvent("focusout", { relatedTarget: null }));
    expect(isOpen("blog")).toBe(false);
  });

  test("a press on a page in the list keeps it open in Safari, which focuses no link", () => {
    vi.useFakeTimers();
    arrow("blog").click();
    const li = arrow("blog").closest("li") as HTMLElement;
    const link = list("blog").querySelector("a") as HTMLAnchorElement;
    link.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    li.dispatchEvent(new FocusEvent("focusout", { relatedTarget: null }));
    expect(isOpen("blog")).toBe(true);
    // Once let go, focus leaving for nothing closes it again.
    link.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    vi.runAllTimers();
    li.dispatchEvent(new FocusEvent("focusout", { relatedTarget: null }));
    expect(isOpen("blog")).toBe(false);
    vi.useRealTimers();
  });

  test("an arrow whose list is missing still says it's open", () => {
    const lone = document.createElement("li");
    lone.className = "nav-item";
    lone.innerHTML = `<button class="nav-arrow" type="button" aria-expanded="false" aria-controls="nav-gone">More</button>`;
    document.querySelector("nav ul")?.append(lone);
    document.body.innerHTML = `<nav><ul>${lone.outerHTML}</ul></nav>`;
    initMenu();
    const b = document.querySelector("[aria-controls='nav-gone']") as HTMLButtonElement;
    b.click();
    expect(b.getAttribute("aria-expanded")).toBe("true");
  });
});
