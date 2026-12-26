// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The About panel's script: the info button shows and opens the panel; its close button or a click
// beside it closes it, and focus goes back to the button.
import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { initAbout } from "../../../src/scripts/about";

/** jsdom has no modal dialogs: opening and closing just set the open flag. */
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});

let open: HTMLButtonElement;
let dlg: HTMLDialogElement;

beforeEach(async () => {
  const body = await mountSample("AboutPanel.astro");
  initAbout();
  open = body.querySelector("[data-about-open]") as HTMLButtonElement;
  dlg = body.querySelector("dialog") as HTMLDialogElement;
});

describe("About panel", { tags: ["sanity"] }, () => {
  test("the button shows and opens it, and Close shuts it", () => {
    expect(open.hidden).toBe(false);
    open.click();
    expect(dlg.open).toBe(true);
    (dlg.querySelector("[data-about-close]") as HTMLButtonElement).click();
    expect(dlg.open).toBe(false);
  });

  test("a browser with command buttons opens and closes it by itself: the script adds nothing", async () => {
    // What the browser acts on is in the panel's markup.
    const close = dlg.querySelector("[data-about-close]") as HTMLButtonElement;
    expect([open.getAttribute("commandfor"), open.getAttribute("command")]).toEqual([
      dlg.id,
      "show-modal",
    ]);
    expect([close.getAttribute("commandfor"), close.getAttribute("command")]).toEqual([
      dlg.id,
      "close",
    ]);
    Object.defineProperty(HTMLButtonElement.prototype, "command", {
      configurable: true,
      value: "",
    });
    try {
      const body = await mountSample("AboutPanel.astro");
      initAbout();
      const own = body.querySelector("dialog") as HTMLDialogElement;
      const button = body.querySelector("[data-about-open]") as HTMLButtonElement;
      expect(button.hidden).toBe(false);
      // jsdom acts on neither button, so an open by the script would show as an open panel.
      button.click();
      expect(own.open).toBe(false);
      own.showModal();
      (own.querySelector("[data-about-close]") as HTMLButtonElement).click();
      expect(own.open).toBe(true);
    } finally {
      delete (HTMLButtonElement.prototype as { command?: string }).command;
    }
  });

  test("a click beside the panel closes it; one inside does not, even on its empty space", () => {
    // The panel down the right side of a 1280 by 800 window.
    dlg.getBoundingClientRect = () => new DOMRect(900, 0, 380, 800);
    const on = (type: string, clientX: number, clientY: number) =>
      dlg.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY }));
    const at = (x: number, y: number) => {
      on("pointerdown", x, y);
      on("click", x, y);
    };
    open.click();
    (dlg.querySelector(".about-cap") as HTMLElement).click();
    expect(dlg.open).toBe(true);
    at(1000, 700);
    expect(dlg.open).toBe(true);
    // Words selected in the panel, with the pointer let go beside it: the panel stays.
    on("pointerdown", 1000, 700);
    on("click", 400, 300);
    expect(dlg.open).toBe(true);
    at(400, 300);
    expect(dlg.open).toBe(false);
  });

  test("a browser with closedby leaves the click beside the panel to the panel itself", async () => {
    expect(dlg.getAttribute("closedby")).toBe("any");
    Object.defineProperty(HTMLDialogElement.prototype, "closedBy", {
      configurable: true,
      value: "",
    });
    try {
      const body = await mountSample("AboutPanel.astro");
      initAbout();
      const own = body.querySelector("dialog") as HTMLDialogElement;
      own.getBoundingClientRect = () => new DOMRect(900, 0, 380, 800);
      (body.querySelector("[data-about-open]") as HTMLButtonElement).click();
      for (const type of ["pointerdown", "click"])
        own.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 400, clientY: 300 }));
      expect(own.open).toBe(true);
    } finally {
      delete (HTMLDialogElement.prototype as { closedBy?: string }).closedBy;
    }
  });

  test("a button whose panel is missing stays hidden", () => {
    document.body.innerHTML = `<button data-about-open="gone" hidden></button>`;
    initAbout();
    expect((document.querySelector("button") as HTMLButtonElement).hidden).toBe(true);
  });
});
