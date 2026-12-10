// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The photo viewer (site-source N-024): it opens on the photo pressed, steps with the buttons, the
// strip and the arrow keys, wraps at the ends, leaves out hidden photos and puts a work's film first.
import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { initViewer } from "../../src/scripts/viewer";

const photo = (n: number, hidden = false): string =>
  `<li${hidden ? " hidden" : ""}><a href="/media/p${n}.jpg" data-lightbox><img src="/t/p${n}.jpg" alt="Photo ${n}" width="300" height="200"></a></li>`;

let gallery: HTMLElement;
let filmed: HTMLElement;
let dlg: HTMLDialogElement;

/** The viewer's position line, such as "2 / 3". */
const pos = (): string => dlg.querySelector("[data-pos]")?.textContent ?? "";
const press = (el: Element | null | undefined): void => {
  el?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
};
const key = (k: string): void => {
  dlg.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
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
  document.body.innerHTML = `<ul data-gallery data-caption="Hawaii">${photo(1)}${photo(2, true)}${photo(3)}${photo(4)}</ul>
<ul data-gallery data-caption="Antarctica" data-film="/media/f.mp4" data-film-poster="/t/f.jpg">${photo(5)}${photo(6)}</ul>`;
  [gallery, filmed] = [...document.querySelectorAll<HTMLElement>("[data-gallery]")] as [
    HTMLElement,
    HTMLElement,
  ];
  initViewer();
  dlg = document.querySelector("dialog.pv") as HTMLDialogElement;
});

beforeEach(() => {
  dlg.close();
  document.body.replaceChildren(gallery, filmed, dlg);
});

describe("the photo viewer", () => {
  test("opens on the photo pressed, counting only the photos shown", () => {
    press(gallery.querySelectorAll("a")[2]);
    expect(dlg.open).toBe(true);
    expect(pos()).toBe("2 / 3");
    const on = dlg.querySelector(".pv-frame.on img");
    expect(on?.getAttribute("src")).toMatch(/\/media\/p3\.jpg$/);
    expect(on?.hasAttribute("data-src")).toBe(false);
    expect(dlg.querySelectorAll(".pv-strip li")).toHaveLength(3);
  });

  test("steps with the arrow keys and wraps at both ends", () => {
    press(gallery.querySelector("a"));
    key("ArrowRight");
    expect(pos()).toBe("2 / 3");
    key("ArrowRight");
    key("ArrowRight");
    expect(pos()).toBe("1 / 3");
    key("ArrowLeft");
    expect(pos()).toBe("3 / 3");
  });

  test("steps with its buttons and jumps from the strip", () => {
    press(gallery.querySelector("a"));
    press(dlg.querySelector('[data-step="1"]'));
    expect(pos()).toBe("2 / 3");
    press(dlg.querySelector('[data-step="-1"]'));
    expect(pos()).toBe("1 / 3");
    press(dlg.querySelector('[data-go="2"]'));
    expect(pos()).toBe("3 / 3");
  });

  test("closes from its close button", () => {
    press(gallery.querySelector("a"));
    press(dlg.querySelector("[data-pv-close]"));
    expect(dlg.open).toBe(false);
  });

  test("puts a work's film first, before its photos", () => {
    press(filmed.querySelector("a"));
    expect(pos()).toBe("2 / 3");
    expect(dlg.querySelector(".pv-frame video")?.getAttribute("src")).toBe("/media/f.mp4");
    expect(dlg.querySelector('[data-go="0"]')?.getAttribute("aria-label")).toBe("Film");
    expect(dlg.querySelector('[data-go="1"]')?.getAttribute("aria-label")).toBe("Photo 1");
  });

  test("leaves the arrow keys to the film's own controls", () => {
    press(filmed.querySelector("a"));
    press(dlg.querySelector('[data-go="0"]'));
    dlg
      .querySelector("video")
      ?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(pos()).toBe("1 / 3");
  });
});
