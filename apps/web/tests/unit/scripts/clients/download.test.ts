// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A photo's download menu: its small and full-size JPEGs, and its print file when it has one; a
// film downloads as it is; and where the menu goes beside its button.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { menuAt } from "../../../../src/scripts/clients/download";
import { VIEWER_STEP } from "../../../../src/scripts/dom";
import { BASE, fakeWorker, GALLERY, openPortal, q } from "../../../helpers/portal";

/** The menu's choices that show: each one's words, address and file name. */
const choices = (): string[][] =>
  [...q("[data-dl-menu]").querySelectorAll<HTMLAnchorElement>("a[data-dl]:not([hidden])")].map(
    (a) => [
      a.querySelector("strong")?.textContent ?? "",
      a.querySelector("small:not([hidden])")?.textContent ?? "",
      new URL(a.href, "https://x").pathname,
      a.download,
    ],
  );

let shown: string[] = [];

beforeEach(() => {
  shown = [];
  // jsdom has no popovers yet; every browser the portal supports does.
  HTMLElement.prototype.showPopover = function (this: HTMLElement) {
    shown.push("show");
  };
  HTMLElement.prototype.hidePopover = function (this: HTMLElement) {
    shown.push("hide");
  };
});

afterEach(() => {
  // @ts-expect-error -- put back as jsdom has it, with none
  delete HTMLElement.prototype.showPopover;
  // @ts-expect-error -- as above
  delete HTMLElement.prototype.hidePopover;
});

/** The download choice that has focus. */
const on = (): string | null | undefined => document.activeElement?.getAttribute("data-dl");

/** What the browser tells the menu as it opens or closes. */
const says = (state: "open" | "closed"): void => {
  const menu = q("[data-dl-menu]");
  menu.dispatchEvent(Object.assign(new Event("beforetoggle"), { newState: state }));
  if (state === "closed")
    menu.dispatchEvent(Object.assign(new Event("toggle"), { newState: state }));
};

describe("a photo's download menu", { tags: ["sanity"] }, () => {
  test("offers its small and full-size JPEGs, and its print file only when it has one", async () => {
    const photos = GALLERY.photos.map((p) =>
      p.id === "p1"
        ? { ...p, file: "IMG_1.JPG", print: { file: "IMG_1.tif", bytes: 9 } }
        : p.id === "p3"
          ? { ...p, film: { copies: [1080 as const], duration: "0:09" } }
          : p,
    );
    await openPortal(fakeWorker({ gallery: { ...GALLERY, photos } }));
    q('[data-photo-dl][data-photo="p1"]').click();
    expect(shown).toEqual(["show"]);
    expect(choices()).toEqual([
      [
        "Share",
        "A smaller JPEG for messages and social media.",
        `${BASE}photo/p1/share`,
        "IMG_1-2048.jpg",
      ],
      [
        "Screen",
        "The full-size JPEG, for screens and print shops.",
        `${BASE}photo/p1/screen`,
        "IMG_1.jpg",
      ],
      ["Print", "A 16-bit TIFF for high-end printing.", `${BASE}photo/p1/print`, "IMG_1.tif"],
    ]);
    expect(q('[data-dl-menu] [role="menu"]').getAttribute("aria-label")).toBe("Download as");
    q('[data-dl-menu] a[data-dl="screen"]').dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(shown).toEqual(["show", "hide"]);
    q('[data-photo-dl][data-photo="p2"]').click();
    expect(choices().map((c) => c[0])).toEqual(["Share", "Screen"]);
  });

  test("an HDR photo's Share and Screen lines say it is HDR; Print and SDR photos' don't", async () => {
    const photos = GALLERY.photos.map((p) =>
      p.id === "p1" ? { ...p, hdr: true as const, print: { file: "p1.tif", bytes: 9 } } : p,
    );
    await openPortal(fakeWorker({ gallery: { ...GALLERY, photos } }));
    q('[data-photo-dl][data-photo="p1"]').click();
    expect(choices().map((c) => c[1])).toEqual([
      "A smaller JPEG for messages and social media. HDR on phones that show it.",
      "The full-size JPEG, for screens and print shops. HDR on screens that show it.",
      "A 16-bit TIFF for high-end printing.",
    ]);
    q('[data-photo-dl][data-photo="p2"]').click();
    expect(choices().map((c) => c[1])).toEqual([
      "A smaller JPEG for messages and social media.",
      "The full-size JPEG, for screens and print shops.",
    ]);
  });

  test("a film's downloads as it is, with no menu", async () => {
    const photos = GALLERY.photos.map((p) =>
      p.id === "p3"
        ? { ...p, file: "clip.mov", film: { copies: [1080 as const], duration: "0:09" } }
        : p,
    );
    await openPortal(fakeWorker({ gallery: { ...GALLERY, photos } }));
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(`${new URL(this.href, "https://x").pathname} ${this.download}`);
    });
    const button = q('[data-photo-dl][data-photo="p3"]');
    expect(button.hasAttribute("aria-haspopup")).toBe(false);
    button.click();
    expect(clicked).toEqual([`${BASE}photo/p3/original clip.mov`]);
    expect(shown).toEqual([]);
  });

  test("closed without a pick, the keyboard goes back to the button that opened it", async () => {
    await openPortal(fakeWorker());
    const button = q('[data-photo-dl][data-photo="p1"]');
    button.click();
    const menu = q("[data-dl-menu]");
    // The close leaves the keyboard nowhere: on the page's body.
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);
    // Escape, or a press elsewhere, closes the popover; the browser says so with a toggle event.
    menu.dispatchEvent(Object.assign(new Event("toggle"), { newState: "closed" }));
    expect(document.activeElement).toBe(button);
  });

  test("a press on the open menu's own button closes it, and never opens it again", async () => {
    await openPortal(fakeWorker());
    const button = q('[data-photo-dl][data-photo="p1"]');
    button.click();
    says("open");
    // By pointer: the browser closes the menu on the press, before the click comes.
    button.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    says("closed");
    button.click();
    expect(shown).toEqual(["show"]);
    // The next press opens it as ever.
    button.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    button.click();
    says("open");
    expect(shown).toEqual(["show", "show"]);
    // By keyboard, with no press for the browser to close it on, the button closes it.
    button.click();
    expect(shown).toEqual(["show", "show", "hide"]);
    says("closed");
  });

  test("open for one photo, another photo's button moves it there", async () => {
    await openPortal(fakeWorker());
    q('[data-photo-dl][data-photo="p1"]').click();
    says("open");
    q('[data-photo-dl][data-photo="p2"]').click();
    expect(shown).toEqual(["show", "hide", "show"]);
    expect(choices()[0]?.[2]).toContain("/photo/p2/");
    says("closed");
  });

  test("the viewer's next photo closes the menu open for the last one", async () => {
    await openPortal(fakeWorker());
    q('[data-photo-dl][data-photo="p1"]').click();
    document.dispatchEvent(new Event(VIEWER_STEP));
    // Not open yet, as far as the browser has said: nothing to close.
    expect(shown).toEqual(["show"]);
    says("open");
    document.dispatchEvent(new Event(VIEWER_STEP));
    expect(shown).toEqual(["show", "hide"]);
    says("closed");
  });

  test("a set's choice leads nowhere, so a new-tab or middle press on it does nothing", async () => {
    const { assign } = await openPortal(fakeWorker());
    q("[data-download-view]").click();
    const share = q('[data-dl-menu] a[data-dl="share"]');
    const modified = new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true });
    share.dispatchEvent(modified);
    expect(modified.defaultPrevented).toBe(true);
    const middle = new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 });
    share.dispatchEvent(middle);
    expect(middle.defaultPrevented).toBe(true);
    expect(shown).toEqual(["show"]);
    expect(assign).not.toHaveBeenCalled();
    // One photo's choices are real links: the middle button is the browser's own there.
    says("closed");
    q('[data-photo-dl][data-photo="p1"]').click();
    const own = new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 });
    q('[data-dl-menu] a[data-dl="share"]').dispatchEvent(own);
    expect(own.defaultPrevented).toBe(false);
    // A press on the menu's own words, off its choices, is left alone too.
    const off = new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 });
    q("[data-dl-menu]").dispatchEvent(off);
    expect(off.defaultPrevented).toBe(false);
  });

  test("a close that put the keyboard somewhere else on the page leaves it there", async () => {
    await openPortal(fakeWorker());
    q('[data-photo-dl][data-photo="p1"]').click();
    const other = q('[data-photo-dl][data-photo="p2"]');
    other.focus();
    const menu = q("[data-dl-menu]");
    menu.dispatchEvent(Object.assign(new Event("toggle"), { newState: "open" }));
    menu.dispatchEvent(Object.assign(new Event("toggle"), { newState: "closed" }));
    expect(document.activeElement).toBe(other);
  });

  test("a press on the menu outside its choices keeps it open", async () => {
    await openPortal(fakeWorker());
    q('[data-photo-dl][data-photo="p1"]').click();
    q("[data-dl-menu]").click();
    expect(shown).toEqual(["show"]);
  });

  test("opens inside the photo viewer when the press comes from there, and stays there", async () => {
    await openPortal(fakeWorker());
    const button = q('[data-photo-dl][data-photo="p1"]');
    const viewer = document.createElement("dialog");
    document.body.append(viewer);
    viewer.append(button);
    button.click();
    button.click();
    expect(q("[data-dl-menu]").parentElement).toBe(viewer);
    expect(shown).toEqual(["show", "show"]);
  });

  test("goes back to the page as the viewer closes, so the next photo's menu still opens", async () => {
    await openPortal(fakeWorker());
    const menu = q("[data-dl-menu]");
    const viewer = document.createElement("dialog");
    document.body.append(viewer);
    viewer.append(q('[data-photo-dl][data-photo="p1"]'));
    q('[data-photo-dl][data-photo="p1"]').click();
    expect(menu.parentElement).toBe(viewer);
    viewer.dispatchEvent(new Event("close"));
    // Opening the viewer again replaces what it holds.
    viewer.innerHTML = "";
    expect(menu.isConnected).toBe(true);
    q('[data-photo-dl][data-photo="p2"]').click();
    expect(shown).toEqual(["show", "show"]);
    expect(choices().map((c) => c[0])).toEqual(["Share", "Screen"]);
  });

  test("does nothing for a photo it doesn't know, or on a page with no menu", async () => {
    await openPortal(fakeWorker());
    const stray = q('[data-photo-dl][data-photo="p1"]');
    stray.dataset["photo"] = "gone";
    stray.click();
    q("[data-dl-menu]").remove();
    q('[data-photo-dl][data-photo="p2"]').click();
    expect(shown).toEqual([]);
  });

  test("does nothing for a link that can't download", async () => {
    await openPortal(fakeWorker({ download: false }));
    q('[data-photo-dl][data-photo="p2"]').click();
    expect(shown).toEqual([]);
  });

  test("the arrow keys move between its choices, round at either end", async () => {
    const photos = GALLERY.photos.map((p) =>
      p.id === "p1" ? { ...p, print: { file: "p1.tif", bytes: 9 } } : p,
    );
    await openPortal(fakeWorker({ gallery: { ...GALLERY, photos } }));
    q('[data-photo-dl][data-photo="p1"]').click();
    const menu = q("[data-dl-menu]");
    // jsdom keeps a popover's choices from the keyboard, as it can't show one.
    menu.removeAttribute("popover");
    const press = (key: string) =>
      menu.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    press("ArrowDown");
    expect(on()).toBe("screen");
    press("ArrowDown");
    press("ArrowDown");
    expect(on()).toBe("share");
    press("ArrowUp");
    expect(on()).toBe("print");
    press("Home");
    expect(on()).toBe("share");
    press("End");
    expect(on()).toBe("print");
    // Other keys are the browser's.
    expect(press("a")).toBe(true);
  });

  test("goes under its button, else over it, and stays inside the window", () => {
    const view = { width: 1000, height: 800 };
    const menu = { width: 300, height: 200 };
    expect(menuAt({ left: 600, right: 640, top: 100, bottom: 140 }, menu, view)).toEqual({
      left: 340,
      top: 148,
    });
    expect(menuAt({ left: 600, right: 640, top: 700, bottom: 740 }, menu, view)).toEqual({
      left: 340,
      top: 492,
    });
    expect(menuAt({ left: 0, right: 40, top: 10, bottom: 50 }, menu, view).left).toBe(8);
    expect(menuAt({ left: 980, right: 1100, top: 10, bottom: 50 }, menu, view).left).toBe(692);
  });
});
