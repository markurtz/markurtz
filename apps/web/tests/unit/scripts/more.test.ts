// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The More menu on photos and films: it opens under its button with the
// entries that apply, closes from the button, Escape or a click elsewhere, and copies the credit.
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { fakeClipboard, type WriteText } from "../../helpers/stand-ins";
import { CLIENT_STRINGS_ID } from "../../../src/i18n/ui";
import { initMore } from "../../../src/scripts/more";
import { VIEWER_STEP } from "../../../src/scripts/dom";
import { resetStrings } from "../../../src/scripts/strings";
import { clientStrings } from "../../helpers/page";

const writeText: WriteText = vi.fn<(text: string) => Promise<void>>();
const press = (el: Element | null | undefined): void => {
  el?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
};
const menu = (): HTMLElement => document.querySelector(".tile-menu") as HTMLElement;
const entries = (): string[] =>
  [...menu().querySelectorAll("[role=menuitem]")].map((b) => b.textContent ?? "");
const more = (): HTMLElement => document.querySelector("#photo [data-more]") as HTMLElement;

beforeAll(() => {
  fakeClipboard(writeText);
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

  test("closes from its button and Escape, which return focus, and on a click elsewhere, which keeps it", () => {
    press(more());
    press(more());
    expect(menu().hidden).toBe(true);
    expect(more().getAttribute("aria-expanded")).toBe("false");
    press(more());
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(menu().hidden).toBe(true);
    expect(document.activeElement).toBe(more());
    press(more());
    // A press elsewhere closes it and leaves the focus where the press put it.
    const away = document.querySelector("#away") as HTMLElement;
    away.tabIndex = 0;
    away.focus();
    press(away);
    expect(menu().hidden).toBe(true);
    expect(document.activeElement).toBe(away);
  });

  test("the viewer's next photo closes a menu open for the last one, without taking the focus", () => {
    press(more());
    const item = document.activeElement;
    document.dispatchEvent(new Event(VIEWER_STEP));
    expect(menu().hidden).toBe(true);
    expect(more().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).not.toBe(more());
    expect(menu().contains(item)).toBe(true);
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

const keyDown = (k: string, shiftKey = false): KeyboardEvent => {
  const e = new KeyboardEvent("keydown", { key: k, shiftKey, bubbles: true, cancelable: true });
  (document.activeElement ?? document.body).dispatchEvent(e);
  return e;
};

describe("the More menu by keyboard and on screen", { tags: ["sanity"] }, () => {
  test("the arrow keys move through its entries and wrap; Home and End go to the ends", () => {
    press(more());
    const items = [...menu().querySelectorAll<HTMLElement>("[role=menuitem]")];
    expect(keyDown("ArrowDown").defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(items[1]);
    keyDown("ArrowDown");
    expect(document.activeElement).toBe(items[0]);
    keyDown("ArrowUp");
    expect(document.activeElement).toBe(items[1]);
    keyDown("Home");
    expect(document.activeElement).toBe(items[0]);
    keyDown("End");
    expect(document.activeElement).toBe(items[1]);
  });

  test("Tab out of it closes it, and its button keeps the focus to move on from", () => {
    press(more());
    expect(keyDown("Tab").defaultPrevented).toBe(false);
    expect(menu().hidden).toBe(true);
    expect(document.activeElement).toBe(more());
  });

  test("closing the viewer closes a menu open inside it, and the menu goes back to the page", () => {
    const dialog = document.querySelector("dialog") as HTMLDialogElement;
    const button = dialog.querySelector("[data-more]") as HTMLElement;
    press(button);
    expect(menu().parentElement).toBe(dialog);
    dialog.dispatchEvent(new Event("close"));
    expect(menu().hidden).toBe(true);
    expect(menu().parentElement).toBe(document.body);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    press(more());
    document.querySelector("#away")?.dispatchEvent(new Event("close"));
    expect(menu().hidden).toBe(false);
  });

  test("near the bottom of the window it opens above its button, and never off the top", () => {
    const below = { top: innerHeight - 40, bottom: innerHeight - 10, left: 100, right: 140 };
    more().getBoundingClientRect = () => ({ ...below }) as DOMRect;
    press(more());
    press(more());
    Object.defineProperty(menu(), "offsetHeight", { value: 120, configurable: true });
    press(more());
    expect(parseFloat(menu().style.top) - scrollY).toBe(below.top - 6 - 120);
    press(more());
    Object.defineProperty(menu(), "offsetHeight", { value: innerHeight * 2, configurable: true });
    press(more());
    expect(parseFloat(menu().style.top) - scrollY).toBe(8);
    Reflect.deleteProperty(menu(), "offsetHeight");
  });

  test("its words are escaped, and it has a name", () => {
    const block = document.getElementById(CLIENT_STRINGS_ID) as HTMLElement;
    block.textContent = JSON.stringify({
      ...clientStrings(),
      "more.credit": 'Copy <b>"credit"</b>',
    });
    resetStrings();
    press(more());
    expect(menu().querySelector("b")).toBeNull();
    expect(entries()).toContain('Copy <b>"credit"</b>');
    expect(menu().getAttribute("aria-label")).toBe(clientStrings()["more.label"]);
  });
});
