// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The More menu on photos and films (site-source N-024): it opens under its button with the
// entries that apply, closes from the button, Escape or a click elsewhere, and copies the credit.
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { initMore } from "../../../src/scripts/more";

const writeText = vi.fn<(text: string) => Promise<void>>();
const press = (el: Element | null | undefined): void => {
  el?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
};
const menu = (): HTMLElement => document.querySelector(".tile-menu") as HTMLElement;
const entries = (): string[] =>
  [...menu().querySelectorAll("[role=menuitem]")].map((b) => b.textContent ?? "");
const more = (): HTMLElement => document.querySelector("#photo [data-more]") as HTMLElement;

beforeAll(() => {
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  initMore();
});

beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined);
  Reflect.deleteProperty(navigator, "share");
  document.body.innerHTML = `<div id="photo"><button type="button" data-more data-local="/studio/a/1/" data-page="https://example.test/studio/a/1/" data-credit="Photo by Mark Kurtz"><span data-say>More</span></button></div>
<dialog open><button type="button" data-more data-credit="Film by Mark Kurtz">More</button></dialog>
<p id="away">Elsewhere</p>`;
});

describe("the More menu", { tags: ["sanity"] }, () => {
  test("opens with the entries that apply and focuses the first", () => {
    press(more());
    expect(menu().hidden).toBe(false);
    expect(more().getAttribute("aria-expanded")).toBe("true");
    expect(entries()).toEqual(["Open its page", "Copy credit line"]);
    expect(document.activeElement).toBe(menu().querySelector("[role=menuitem]"));
  });

  test("offers Share where the browser can share", () => {
    Object.defineProperty(navigator, "share", {
      value: vi.fn<() => Promise<void>>(),
      configurable: true,
    });
    press(more());
    expect(entries()).toEqual(["Share…", "Open its page", "Copy credit line"]);
  });

  test("closes from its button, Escape and a click elsewhere, and returns focus", () => {
    press(more());
    press(more());
    expect(menu().hidden).toBe(true);
    expect(more().getAttribute("aria-expanded")).toBe("false");
    press(more());
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(menu().hidden).toBe(true);
    expect(document.activeElement).toBe(more());
    press(more());
    press(document.querySelector("#away"));
    expect(menu().hidden).toBe(true);
  });

  test("copies the credit line", async () => {
    press(more());
    press(menu().querySelector('[data-act="credit"]'));
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("Photo by Mark Kurtz"));
    expect(menu().hidden).toBe(true);
  });

  test("inside the viewer, opens inside the dialog and stays fixed", () => {
    press(document.querySelector("dialog [data-more]"));
    expect(menu().parentElement?.tagName).toBe("DIALOG");
    expect(menu().classList.contains("is-fixed")).toBe(true);
    expect(entries()).toEqual(["Copy credit line"]);
  });

  test("Share hands the page to the browser, and a cancelled share is quiet", async () => {
    const share = vi.fn<(data?: ShareData) => Promise<void>>(async () => {
      throw new Error("cancelled");
    });
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    press(more());
    press(menu().querySelector('[data-act="share"]'));
    expect(share).toHaveBeenCalledWith({ url: "https://example.test/studio/a/1/" });
    await expect(share.mock.results[0]?.value).rejects.toThrow("cancelled");
  });

  test("Open goes to the item's page", () => {
    more().dataset["local"] = "#photo-1";
    press(more());
    press(menu().querySelector('[data-act="open"]'));
    expect(location.hash).toBe("#photo-1");
  });

  test("another key, a click in the menu off its entries, or one once it is closed, does nothing", () => {
    press(more());
    press(menu());
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
    expect(menu().hidden).toBe(false);
    const credit = menu().querySelector('[data-act="credit"]');
    press(more());
    expect(menu().hidden).toBe(true);
    press(credit);
    expect(writeText).not.toHaveBeenCalled();
  });
});
