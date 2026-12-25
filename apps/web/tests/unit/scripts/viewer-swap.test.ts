// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The photo viewer through a tab band's switch, which replaces the page's body: a viewer wired on
// a first page with no photos opens the photos of the page brought in, and opens again after the
// next switch has taken its dialog off the page.
import { beforeAll, describe, expect, test } from "vitest";
import { initPage } from "../../../src/scripts/site";
import { initViewer } from "../../../src/scripts/viewer";

const GALLERY = `<main><ul data-gallery data-caption="Hawaii"><li><a href="/media/p1.jpg" data-lightbox><img src="/t/p1.jpg" alt="Photo 1" width="300" height="200"></a></li></ul></main>`;
const WORDS = `<main><div class="prose"><img id="inline" src="/t/p.jpg" alt="A bench"></div></main>`;

/** What a tab band's switch does to the page: a new body, then each page set-up again. */
const swapIn = (html: string): void => {
  document.body.innerHTML = html;
  initPage();
};
const viewer = (): HTMLDialogElement | null => document.querySelector("dialog.pv");
const press = (el: Element | null): void => {
  el?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
};

/** jsdom has no modal dialogs: opening and closing just set the open flag. */
function showModal(this: HTMLDialogElement): void {
  this.open = true;
}
function close(this: HTMLDialogElement): void {
  this.open = false;
  this.dispatchEvent(new Event("close"));
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = showModal;
  HTMLDialogElement.prototype.close = close;
  document.body.innerHTML = "<main><p>Just words.</p></main>";
  initViewer();
});

describe("the viewer after a tab band's switch", { tags: ["sanity"] }, () => {
  test("a first page with no photos has no dialog on it", () => {
    expect(viewer()).toBeNull();
  });

  test("a page brought in opens its photos, though the first page had none", () => {
    swapIn(GALLERY);
    press(document.querySelector("[data-lightbox]"));
    expect(viewer()?.open).toBe(true);
    expect(viewer()?.isConnected).toBe(true);
    expect(viewer()?.querySelector("[data-pos]")?.textContent).toBe("1 / 1");
    viewer()?.close();
  });

  test("the next page opens them too, after the switch took the dialog off the page", () => {
    swapIn(GALLERY);
    expect(viewer()).toBeNull();
    press(document.querySelector("[data-lightbox]"));
    expect(document.querySelectorAll("dialog.pv")).toHaveLength(1);
    expect(viewer()?.open).toBe(true);
    viewer()?.close();
  });

  test("a picture in the words of a page brought in takes the keyboard and opens", () => {
    swapIn(WORDS);
    const pic = document.getElementById("inline") as HTMLImageElement;
    expect(pic.getAttribute("role")).toBe("button");
    expect(pic.tabIndex).toBe(0);
    pic.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    expect(viewer()?.open).toBe(true);
    viewer()?.close();
  });
});
