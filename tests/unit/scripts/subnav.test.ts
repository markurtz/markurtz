// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The sub-page cards (site-source N-024): pointing at or focusing a card redraws the page-top art as
// that page, and leaving the row brings the page's own art back after 0.9 s.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { initSubnav } from "../../../src/scripts/subnav";

const init = vi.fn<(root?: ParentNode) => void>();
const art = (): HTMLElement => document.querySelector(".ph .ph-art") as HTMLElement;
const card = (key: string): HTMLElement =>
  document.querySelector(`[data-sc-hand="${key}"]`) as HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  init.mockClear();
  window.PageArt = { init };
  document.body.innerHTML = `<header class="ph"><div class="ph-art page-art" data-page-art="workshop" data-page-art-label="Animated drawing for Workshop"></div></header>
<ul class="sp-handlist"><li><a href="builds/" data-sc-hand="builds">Builds</a></li><li><a href="designs/" data-sc-hand="designs">Designs</a></li></ul>
<a href="/elsewhere/" id="out">Elsewhere</a>`;
  initSubnav();
});

afterEach(() => {
  vi.useRealTimers();
  delete window.PageArt;
});

describe("sub-page cards", { tags: ["sanity"] }, () => {
  test("pointing at a card redraws the art as that page, once", () => {
    card("builds").dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(art().dataset["pageArt"]).toBe("builds");
    expect(art().dataset["scHome"]).toBe("workshop");
    expect(art().dataset["pageArtLabel"]).toBe("Animated drawing for Workshop");
    expect(art().hasAttribute("data-page-art-once")).toBe(true);
    expect(init).toHaveBeenCalledTimes(1);
    card("builds").dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(init).toHaveBeenCalledTimes(1);
  });

  test("focusing a card redraws the art too", () => {
    card("designs").dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    expect(art().dataset["pageArt"]).toBe("designs");
  });

  test("leaving the row brings the page's own art back after 0.9 s", () => {
    card("designs").dispatchEvent(new Event("pointerover", { bubbles: true }));
    card("designs").dispatchEvent(
      new MouseEvent("pointerout", {
        bubbles: true,
        relatedTarget: document.querySelector("#out"),
      }),
    );
    vi.advanceTimersByTime(800);
    expect(art().dataset["pageArt"]).toBe("designs");
    vi.advanceTimersByTime(200);
    expect(art().dataset["pageArt"]).toBe("workshop");
  });

  test("moving between cards in the row keeps the art", () => {
    card("designs").dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    card("designs").dispatchEvent(
      new FocusEvent("focusout", { bubbles: true, relatedTarget: card("builds") }),
    );
    vi.advanceTimersByTime(1000);
    expect(art().dataset["pageArt"]).toBe("designs");
  });

  test("does nothing before the page art has loaded", () => {
    delete window.PageArt;
    card("builds").dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(art().dataset["pageArt"]).toBe("workshop");
  });

  test("pointing between cards changes nothing, art with no label gets none, and a page without cards is left alone", () => {
    document
      .querySelector(".sp-handlist")
      ?.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    expect(art().dataset["pageArt"]).toBe("workshop");
    art().removeAttribute("data-page-art-label");
    card("designs").dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    expect(art().dataset["pageArt"]).toBe("designs");
    expect(art().hasAttribute("data-page-art-label")).toBe(false);
    document.body.innerHTML = "";
    expect(() => initSubnav()).not.toThrow();
  });
});
