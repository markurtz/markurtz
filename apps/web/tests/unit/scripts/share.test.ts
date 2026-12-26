// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Share button and its menu: it shows once the script runs, opens and closes by click and key,
// one menu at a time, and a pick copies its text and has the button say what it copied for a
// moment.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { initShare } from "../../../src/scripts/share";

const share = (id: string): string =>
  `<div class="share" data-share hidden><button class="share-btn" type="button" aria-expanded="false" aria-controls="${id}"><span data-share-say>Share</span></button><div class="share-menu" id="${id}" role="menu" hidden><button type="button" role="menuitem" data-share-copy="https://x/${id}/" data-done="Link copied">Copy link</button><button type="button" role="menuitem" data-share-copy="Credit ${id}" data-done="Credit line copied">Copy credit line</button></div><span class="vh" aria-live="polite" data-share-live></span></div>`;

const root = (id: string): HTMLElement =>
  (document.getElementById(id) as HTMLElement).closest("[data-share]") as HTMLElement;
const button = (id: string): HTMLButtonElement =>
  root(id).querySelector(".share-btn") as HTMLButtonElement;
const menu = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
const picks = (id: string): HTMLElement[] => [
  ...menu(id).querySelectorAll<HTMLElement>("[role=menuitem]"),
];
const isOpen = (id: string): boolean =>
  button(id).getAttribute("aria-expanded") === "true" && !menu(id).hidden;
const key = (el: Element, k: string): void => {
  el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
};

let writeText: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>;

beforeEach(() => {
  writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  document.body.innerHTML = `${share("a")}${share("b")}<p id="away">Away</p>`;
  initShare();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("initShare", { tags: ["sanity"] }, () => {
  test("shows the button, which opens its menu on the first pick and closes the other", () => {
    expect(root("a").hidden).toBe(false);
    button("a").click();
    expect(isOpen("a")).toBe(true);
    expect(document.activeElement).toBe(picks("a")[0]);
    button("b").click();
    expect(isOpen("b")).toBe(true);
    expect(isOpen("a")).toBe(false);
    button("b").click();
    expect(isOpen("b")).toBe(false);
  });

  test("the keys move through the menu; Escape closes it to the button, Tab closes it", () => {
    button("a").click();
    key(picks("a")[0] as HTMLElement, "ArrowDown");
    expect(document.activeElement).toBe(picks("a")[1]);
    key(picks("a")[1] as HTMLElement, "x");
    expect(document.activeElement).toBe(picks("a")[1]);
    // Escape is spent on the menu, so nothing under it (the cook dock) closes with it.
    const esc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    (picks("a")[1] as HTMLElement).dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
    expect(isOpen("a")).toBe(false);
    expect(document.activeElement).toBe(button("a"));
    // Keys on a closed menu do nothing, and are left to the page.
    const late = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    button("a").dispatchEvent(late);
    expect(late.defaultPrevented).toBe(false);
    expect(isOpen("a")).toBe(false);
    button("a").click();
    key(picks("a")[0] as HTMLElement, "Tab");
    expect(isOpen("a")).toBe(false);
  });

  test("a page brought in ends the last page's watch for clicks elsewhere", () => {
    const heard = vi.spyOn(document, "addEventListener");
    document.body.innerHTML = `${share("c")}<p id="away">Away</p>`;
    initShare();
    const first = (heard.mock.calls[0]?.[2] as AddEventListenerOptions | undefined)?.signal;
    expect(first?.aborted).toBe(false);
    document.body.innerHTML = `${share("d")}<p id="away">Away</p>`;
    initShare();
    expect(first?.aborted).toBe(true);
    heard.mockRestore();
    button("d").click();
    (document.getElementById("away") as HTMLElement).click();
    expect(isOpen("d")).toBe(false);
  });

  test("a click elsewhere closes the menu; a click inside it that isn't a pick doesn't", () => {
    button("a").click();
    menu("a").click();
    expect(isOpen("a")).toBe(true);
    (document.getElementById("away") as HTMLElement).click();
    expect(isOpen("a")).toBe(false);
  });

  test("a pick copies its text and the button says so for a moment, then its own word again", async () => {
    vi.useFakeTimers();
    button("a").click();
    (picks("a")[1] as HTMLElement).click();
    await vi.waitFor(() => expect(button("a").classList.contains("is-said")).toBe(true));
    expect(writeText).toHaveBeenCalledWith("Credit a");
    expect(isOpen("a")).toBe(false);
    const say = button("a").querySelector("[data-share-say]") as HTMLElement;
    expect(say.textContent).toBe("Credit line copied");
    // Heard too, since the button's own name stays the same.
    expect(button("a").parentElement?.querySelector("[data-share-live]")?.textContent).toBe(
      "Credit line copied",
    );
    // A second pick while it speaks keeps the button's own word to come back to.
    button("a").click();
    (picks("a")[0] as HTMLElement).click();
    await vi.waitFor(() => expect(say.textContent).toBe("Link copied"));
    vi.advanceTimersByTime(2000);
    expect(say.textContent).toBe("Share");
    expect(button("a").classList.contains("is-said")).toBe(false);
    // Emptied, so the same copy again is news to a screen reader.
    expect(button("a").parentElement?.querySelector("[data-share-live]")?.textContent).toBe("");
  });

  test("a copy the browser refuses says it failed", async () => {
    writeText.mockRejectedValueOnce(new Error("no"));
    button("b").click();
    (picks("b")[0] as HTMLElement).click();
    const say = button("b").querySelector("[data-share-say]") as HTMLElement;
    await vi.waitFor(() => expect(say.textContent).not.toBe("Share"));
    expect(say.textContent).not.toBe("Link copied");
  });
});
