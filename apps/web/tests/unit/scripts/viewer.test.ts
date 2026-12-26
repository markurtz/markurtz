// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The photo viewer: it opens on the photo pressed, steps with the buttons, the
// strip and the arrow keys, wraps at the ends, leaves out hidden photos and puts a work's film first.
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { VIEWER_STEP } from "../../../src/scripts/dom";
import { initViewer, markPictures, stripStart } from "../../../src/scripts/viewer";

const photo = (n: number, hidden = false): string =>
  `<li${hidden ? " hidden" : ""}><a href="/media/p${n}.jpg" data-lightbox><img src="/t/p${n}.jpg" alt="Photo ${n}" width="300" height="200"></a></li>`;

/** A photo with a page of its own, by its permanent number. */
const linked = (n: string, about = true): string =>
  `<li><a href="/studio/albums/a/${n}/" data-full="/media/a${n}.jpg" data-link="https://markurtz.com/studio/albums/a/${n}/"${about ? " data-about" : ""} data-lightbox><img src="/t/a${n}.jpg" alt="A ${n}"></a></li>`;

let gallery: HTMLElement;
let filmed: HTMLElement;
let dlg: HTMLDialogElement;
/** Whether the first page, which had no photos, was left without the viewer's dialog. */
let noDialogYet = false;

/** The viewer's position line, such as "2 / 3". */
const pos = (): string => dlg.querySelector("[data-pos]")?.textContent ?? "";
const press = (el: Element | null | undefined): void => {
  el?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
};
/** Presses a key on an element; false when the page took it. */
const keyOn = (el: Element | null, k: string): boolean =>
  (el as Element).dispatchEvent(
    new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }),
  );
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
  // The viewer is wired on a first page with no photos, as a tab band's first page can be; the
  // photos come with the page brought in after it.
  document.body.innerHTML = "<main><p>Just words.</p></main>";
  initViewer();
  noDialogYet = document.querySelector("dialog.pv") === null;
  document.body.innerHTML = `<ul data-gallery data-caption="Hawaii">${photo(1)}${photo(2, true)}${photo(3)}${photo(4)}</ul>
<ul data-gallery data-caption="Antarctica" data-film="/media/f.mp4" data-film-poster="/t/f.jpg">${photo(5)}${photo(6)}</ul>`;
  [gallery, filmed] = [...document.querySelectorAll<HTMLElement>("[data-gallery]")] as [
    HTMLElement,
    HTMLElement,
  ];
  // The dialog joins the page the first time the viewer opens.
  gallery
    .querySelector("a")
    ?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  dlg = document.querySelector("dialog.pv") as HTMLDialogElement;
});

// Each test starts as a page a tab band brought in does: the body holds the page's own parts and
// not the viewer's dialog, which has to join the page again when it opens.
beforeEach(() => {
  dlg.close();
  document.body.replaceChildren(gallery, filmed);
});

/** An item page's About panel, as its fetch answers, with this heading. */
const panelOf = (cap: string): string =>
  `<html><body><dialog class="about" id="about" aria-labelledby="about-h" data-about><h2 id="about-h">${cap}</h2><button data-about-close>x</button></dialog></body></html>`;

describe("the viewer after a tab band's switch", { tags: ["sanity"] }, () => {
  test("a first page with no photos has no dialog on it", () => {
    expect(noDialogYet).toBe(true);
  });

  test("a page brought in opens its photos, in one dialog that is on the page again", () => {
    expect(dlg.isConnected).toBe(false);
    press(gallery.querySelector("a"));
    expect(document.querySelectorAll("dialog.pv")).toHaveLength(1);
    expect(dlg.isConnected).toBe(true);
    expect(dlg.open).toBe(true);
    expect(pos()).toBe("1 / 3");
  });
});

describe("stripStart", { tags: ["sanity"] }, () => {
  test.each([
    [0, 3, 0],
    [2, 11, 0],
    [0, 40, 0],
    [20, 40, 15],
    [39, 40, 29],
  ])("photo %i of %i starts the strip at %i", (at, total, first) => {
    expect(stripStart(at, total)).toBe(first);
  });
});

describe("a long gallery's filmstrip", { tags: ["sanity"] }, () => {
  test("shows the photos around the current one, and keeps the keyboard in the strip", () => {
    const long = document.createElement("ul");
    long.dataset["gallery"] = "";
    long.dataset["caption"] = "Wedding";
    long.innerHTML = Array.from({ length: 40 }, (_, i) => photo(i + 1)).join("");
    document.body.append(long);
    const strip = (): number[] =>
      [...dlg.querySelectorAll<HTMLElement>(".pv-strip li")].flatMap((li, i) =>
        li.hidden ? [] : [i + 1],
      );
    press(long.querySelector("a"));
    expect(strip()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    dlg.querySelector<HTMLElement>('[data-go="0"]')?.focus();
    key("ArrowLeft");
    expect(strip()).toEqual([30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40]);
    expect((document.activeElement as HTMLElement).dataset["go"]).toBe("39");
  });
});

describe("the photo viewer", { tags: ["sanity"] }, () => {
  test("opens on the photo pressed, counting only the photos shown", () => {
    press(gallery.querySelectorAll("a")[2]);
    expect(dlg.open).toBe(true);
    expect(pos()).toBe("2 / 3");
    const on = dlg.querySelector(".pv-frame.on img");
    expect(on?.getAttribute("src")).toMatch(/\/media\/p3\.jpg$/);
    expect(on?.hasAttribute("data-src")).toBe(false);
    expect(dlg.querySelectorAll(".pv-strip li")).toHaveLength(3);
  });

  test("a photo a filter or a hidden tab holds back opens on its own, not on another", () => {
    press(gallery.querySelectorAll("a")[1]);
    expect(dlg.open).toBe(true);
    expect(pos()).toBe("1 / 1");
    expect(dlg.querySelector(".pv-frame.on img")?.getAttribute("src")).toMatch(/\/media\/p2\.jpg$/);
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

  test("a tile can be a film of its own, playing its 4K copy on a wide screen", () => {
    const g = document.createElement("ul");
    g.dataset["gallery"] = "";
    g.dataset["caption"] = "Lee";
    g.innerHTML = `<li><a href="/w/a.webp" data-lightbox data-film="/f/a-1080" data-film-big="/f/a-2160"><img src="/t/a.webp" alt="Film 1"></a></li><li><a href="/w/b.webp" data-lightbox data-film="/f/b-1080"><img src="/t/b.webp" alt="Film 2"></a></li>`;
    document.body.append(g);
    const src = (wide: boolean, n: number): string | null | undefined => {
      vi.stubGlobal("matchMedia", (q: string) => ({ matches: wide && q.includes("1921px") }));
      press(g.querySelectorAll("a")[n] as HTMLElement);
      const got = dlg.querySelectorAll("video")[n]?.getAttribute("src");
      // A film tile is one of the gallery's own, so the viewer opens on it, not the next.
      expect(dlg.querySelectorAll(".pv-frame")[n]).toHaveClass("on");
      expect(dlg.querySelectorAll("video")[n]?.getAttribute("poster")).toMatch(/\/t\/[ab]\.webp$/);
      // Each film is named by its own tile, in the player and the strip.
      expect(dlg.querySelectorAll("video")[n]?.getAttribute("aria-label")).toBe(`Film ${n + 1}`);
      expect(dlg.querySelector(`[data-go="${n}"]`)?.getAttribute("aria-label")).toBe(
        `Film ${n + 1}`,
      );
      dlg.close();
      vi.unstubAllGlobals();
      return got;
    };
    expect(src(true, 0)).toBe("/f/a-2160");
    expect(src(false, 0)).toBe("/f/a-1080");
    expect(src(true, 1)).toBe("/f/b-1080");
  });

  test("a film with a 4K copy plays it on a screen wider than 1920 px", () => {
    const big = document.createElement("ul");
    big.dataset["gallery"] = "";
    big.dataset["caption"] = "Iceland";
    big.dataset["film"] = "/media/v-1080p.mp4";
    big.dataset["filmBig"] = "/media/v-2160p.mp4";
    big.dataset["filmPoster"] = "/t/v.jpg";
    big.innerHTML = photo(8);
    document.body.append(big);
    const src = (wide: boolean): string | null | undefined => {
      vi.stubGlobal("matchMedia", (q: string) => ({ matches: wide && q.includes("1921px") }));
      press(big.querySelector("a"));
      const got = dlg.querySelector("video")?.getAttribute("src");
      dlg.close();
      vi.unstubAllGlobals();
      return got;
    };
    expect(src(true)).toBe("/media/v-2160p.mp4");
    expect(src(false)).toBe("/media/v-1080p.mp4");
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

  test("Escape with the More menu open is kept for the menu; other keys do nothing", () => {
    press(gallery.querySelector("a"));
    dlg.insertAdjacentHTML("beforeend", '<div class="tile-menu"></div>');
    const esc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    dlg.dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
    key("Enter");
    expect(pos()).toBe("1 / 3");
  });

  test("swipes step left and right; a short one or one on the film does not", () => {
    const swipe = (from: number, to: number, on: Element = dlg): void => {
      const start = new Event("touchstart", { bubbles: true });
      Object.defineProperty(start, "touches", { value: [{ clientX: from, clientY: 0 }] });
      on.dispatchEvent(start);
      const end = new Event("touchend", { bubbles: true });
      Object.defineProperty(end, "touches", { value: [] });
      Object.defineProperty(end, "changedTouches", { value: [{ clientX: to, clientY: 0 }] });
      on.dispatchEvent(end);
    };
    press(gallery.querySelector("a"));
    swipe(200, 100);
    expect(pos()).toBe("2 / 3");
    swipe(100, 200);
    expect(pos()).toBe("1 / 3");
    swipe(100, 120);
    expect(pos()).toBe("1 / 3");
    const lonely = new Event("touchend", { bubbles: true });
    Object.defineProperty(lonely, "touches", { value: [] });
    Object.defineProperty(lonely, "changedTouches", { value: [] });
    dlg.dispatchEvent(lonely);
    expect(pos()).toBe("1 / 3");
    press(filmed.querySelector("a"));
    press(dlg.querySelector('[data-go="0"]'));
    swipe(200, 100, dlg.querySelector("video") as Element);
    expect(pos()).toBe("1 / 3");
  });

  test("closing pauses the film", () => {
    press(filmed.querySelector("a"));
    const video = dlg.querySelector("video") as HTMLVideoElement;
    let paused = 0;
    video.pause = () => {
      paused++;
    };
    press(dlg.querySelector("[data-pv-close]"));
    expect(paused).toBeGreaterThan(0);
  });
});

/** A touch event on the viewer with these points (a touchend's are the fingers lifted). */
const touch = (type: string, points: { clientX: number; clientY: number }[]): void => {
  const e = new Event(type, { bubbles: true });
  Object.defineProperty(e, type === "touchend" ? "changedTouches" : "touches", { value: points });
  if (type === "touchend") Object.defineProperty(e, "touches", { value: [] });
  dlg.dispatchEvent(e);
};

describe("the viewer and the browser's own ways to open a link", { tags: ["sanity"] }, () => {
  test.each([
    ["Cmd", { metaKey: true }],
    ["Ctrl", { ctrlKey: true }],
    ["Shift", { shiftKey: true }],
    ["Alt", { altKey: true }],
    ["the middle button", { button: 1 }],
  ])("a click with %s is left to the browser, to open the photo's page in a new tab", (_, init) => {
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, ...init });
    gallery.querySelector("a")?.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);
    expect(dlg.open).toBe(false);
  });

  test("a link that goes to the photo's page shows its full-size file in the viewer", () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<ul data-gallery data-caption="Paged"><li><a href="/studio/albums/a/01/" data-full="/media/a1.jpg" data-lightbox><img src="/t/a1.jpg" alt="A"></a></li></ul>`,
    );
    press(document.querySelector('[data-caption="Paged"] a'));
    expect(dlg.querySelector(".pv-frame.on img")?.getAttribute("src")).toBe("/media/a1.jpg");
  });

  test.each([
    [true, "/media/a1-hdr.jpg"],
    [false, "/media/a1.webp"],
  ])("an HDR photo shows its HDR copy only on an HDR screen (HDR screen: %s)", (hdr, src) => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: hdr && q === "(dynamic-range: high)" }));
    try {
      document.body.insertAdjacentHTML(
        "beforeend",
        `<ul data-gallery data-caption="HDR"><li><a href="/p/" data-full="/media/a1.webp" data-full-hdr="/media/a1-hdr.jpg" data-lightbox><img src="/t/a1.jpg" alt="A"></a></li><li><a href="/q/" data-full="/media/a2.webp" data-lightbox><img src="/t/a2.jpg" alt="B"></a></li></ul>`,
      );
      press(document.querySelector('[data-caption="HDR"] a'));
      expect(dlg.querySelector(".pv-frame.on img")?.getAttribute("src")).toBe(src);
      // An SDR photo shows its WebP whatever the screen.
      key("ArrowRight");
      expect(dlg.querySelector(".pv-frame.on img")?.getAttribute("src")).toBe("/media/a2.webp");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("a photo with its own page gives the viewer its address; stepping swaps it and closing takes it back", () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<ul data-gallery data-caption="Album">${linked("07")}${linked("02")}</ul>`,
    );
    const push = vi.spyOn(history, "pushState");
    const swap = vi.spyOn(history, "replaceState");
    const back = vi.spyOn(history, "back").mockImplementation(() => undefined);
    press(document.querySelector('[data-caption="Album"] a'));
    // The address is a path on this host, so a dev or preview site keeps its own origin.
    expect(push).toHaveBeenCalledWith({ viewer: true }, "", "/studio/albums/a/07/");
    press(dlg.querySelector('[data-step="1"]'));
    expect(swap).toHaveBeenLastCalledWith({ viewer: true }, "", "/studio/albums/a/02/");
    expect(push).toHaveBeenCalledTimes(1);
    dlg.close();
    expect(back).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });

  test("Back closes the viewer without going back twice", () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<ul data-gallery data-caption="Back"><li><a href="/p/" data-link="/p/" data-lightbox><img src="/t/p.jpg" alt="P"></a></li></ul>`,
    );
    vi.spyOn(history, "pushState").mockImplementation(() => undefined);
    const back = vi.spyOn(history, "back").mockImplementation(() => undefined);
    press(document.querySelector('[data-caption="Back"] a'));
    dispatchEvent(new PopStateEvent("popstate"));
    expect(dlg.open).toBe(false);
    expect(back).not.toHaveBeenCalled();
    // Back elsewhere on the page, with the viewer shut, leaves it shut.
    dispatchEvent(new PopStateEvent("popstate"));
    expect(dlg.open).toBe(false);
    vi.restoreAllMocks();
  });

  test("a photo with no page of its own, as a client's, leaves the address alone", () => {
    const push = vi.spyOn(history, "pushState");
    press(gallery.querySelector("a"));
    expect(push).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  test("a click around the photo closes the viewer; one on the photo does not", () => {
    press(gallery.querySelector("a"));
    press(dlg.querySelector(".pv-frame.on img"));
    expect(dlg.open).toBe(true);
    press(dlg.querySelector(".pv-photo"));
    expect(dlg.open).toBe(false);
  });

  test("a pinch or an up-and-down swipe leaves the photo where it is", () => {
    press(gallery.querySelector("a"));
    touch("touchstart", [
      { clientX: 200, clientY: 100 },
      { clientX: 300, clientY: 100 },
    ]);
    touch("touchend", [{ clientX: 100, clientY: 100 }]);
    expect(pos()).toBe("1 / 3");
    touch("touchstart", [{ clientX: 200, clientY: 100 }]);
    touch("touchend", [{ clientX: 150, clientY: 400 }]);
    expect(pos()).toBe("1 / 3");
  });

  test("its labels are the page's interface strings", () => {
    press(filmed.querySelector("a"));
    expect(dlg.getAttribute("aria-label")).toBe("Photo viewer");
    expect(dlg.querySelector("[data-pv-close]")?.getAttribute("aria-label")).toBe("Close viewer");
    expect(dlg.querySelector('[data-step="-1"]')?.getAttribute("aria-label")).toBe("Previous");
    expect(dlg.querySelector('[data-step="1"]')?.getAttribute("aria-label")).toBe("Next");
    expect(dlg.querySelector("video")?.getAttribute("aria-label")).toBe("Antarctica film");
  });

  test("addresses, sizes and words with quotes and angle brackets stay inside their attributes", () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<ul data-gallery data-caption='Odd "one" <b>' data-film='/media/f.mp4"><b>x</b>' data-film-poster='/t/"><em>'><li><a href='/media/a.jpg"><u>' data-lightbox><img src='/t/a.jpg"><s>' alt='A "b"' width='3"><q>' height="2"></a></li></ul>`,
    );
    press(document.querySelector("[data-caption^='Odd'] a"));
    for (const tag of ["b", "em", "u", "s", "q"]) expect(dlg.querySelector(tag)).toBeNull();
    expect(dlg.querySelector("video")?.getAttribute("src")).toBe('/media/f.mp4"><b>x</b>');
    expect(dlg.querySelector("video")?.getAttribute("poster")).toBe('/t/"><em>');
    expect(dlg.querySelector(".pv-strip img")?.getAttribute("src")).toBe('/t/"><em>');
    press(dlg.querySelector('[data-go="1"]'));
    expect(dlg.querySelector(".pv-frame.on img")?.getAttribute("width")).toBe('3"><q>');
  });
});

const acts = (link: string): string =>
  `<div class="tile-acts"><button class="tile-link is-said" aria-expanded="true" data-copy="${link}">Copy</button></div>`;

describe("the viewer's buttons and odd markup", { tags: ["sanity"] }, () => {
  test("the photo's Copy link, Embed and More come along, reset; the film finds its own by its link", () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<ul data-gallery data-caption="With buttons" data-film="/media/g.mp4" data-film-poster="/t/g.jpg" data-film-link="https://x.test/film/"><li><a href="/media/q1.jpg" data-lightbox><img src="/t/q1.jpg" alt="Q"></a>${acts("https://x.test/1/")}</li></ul>${acts("https://x.test/film/")}`,
    );
    press(document.querySelector('[data-caption="With buttons"] a'));
    const box = dlg.querySelector("[data-pv-acts]") as HTMLElement;
    expect(box.hidden).toBe(false);
    expect(box.querySelector("[data-copy]")?.getAttribute("data-copy")).toBe("https://x.test/1/");
    expect(box.querySelector(".tile-link")?.classList.contains("is-said")).toBe(false);
    expect(box.querySelector(".tile-link")?.hasAttribute("aria-expanded")).toBe(false);
    expect(dlg.querySelector(".pv-frame.on img")?.getAttribute("width")).toBe("");
    press(dlg.querySelector('[data-go="0"]'));
    expect(box.querySelector("[data-copy]")?.getAttribute("data-copy")).toBe(
      "https://x.test/film/",
    );
  });

  test("stepping with a photo's button focused moves focus to the same button of the next photo, or to Close", () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<ul data-gallery data-caption="Two"><li><a href="/media/r1.jpg" data-lightbox><img src="/t/r1.jpg" alt="R1"></a>${acts("https://x.test/r1/")}</li><li><a href="/media/r2.jpg" data-lightbox><img src="/t/r2.jpg" alt="R2"></a>${acts("https://x.test/r2/")}</li><li><a href="/media/r3.jpg" data-lightbox><img src="/t/r3.jpg" alt="R3"></a></li></ul>`,
    );
    press(document.querySelector('[data-caption="Two"] a'));
    const box = dlg.querySelector("[data-pv-acts]") as HTMLElement;
    (box.querySelector(".tile-link") as HTMLElement).focus();
    key("ArrowRight");
    expect(document.activeElement?.getAttribute("data-copy")).toBe("https://x.test/r2/");
    key("ArrowLeft");
    expect(document.activeElement?.getAttribute("data-copy")).toBe("https://x.test/r1/");
    (dlg.querySelector('[data-go="1"]') as HTMLElement).focus();
    key("ArrowRight");
    expect(document.activeElement?.getAttribute("data-go")).toBe("1");
    (box.querySelector(".tile-link") as HTMLElement).focus();
    key("ArrowRight");
    expect(document.activeElement?.hasAttribute("data-pv-close")).toBe(true);
  });

  test("stepping tells the page, and a keyboard left in a closed menu goes to the next photo's More, or Close", () => {
    const more = `<div class="tile-acts"><button class="tile-link" data-more>More</button></div>`;
    document.body.insertAdjacentHTML(
      "beforeend",
      `<ul data-gallery data-caption="Menus"><li><a href="/media/m1.jpg" data-lightbox><img src="/t/m1.jpg" alt="M1"></a>${more}</li><li><a href="/media/m2.jpg" data-lightbox><img src="/t/m2.jpg" alt="M2"></a>${more}</li><li><a href="/media/m3.jpg" data-lightbox><img src="/t/m3.jpg" alt="M3"></a></li></ul>`,
    );
    const stepped = vi.fn<() => void>();
    document.addEventListener(VIEWER_STEP, stepped);
    press(document.querySelector('[data-caption="Menus"] a'));
    stepped.mockClear();
    // The More menu's entry has the keyboard, as when the menu is open inside the viewer.
    dlg.insertAdjacentHTML(
      "beforeend",
      `<div class="tile-menu"><button role="menuitem">Copy credit line</button></div>`,
    );
    const entry = dlg.querySelector(".tile-menu button") as HTMLElement;
    entry.focus();
    keyOn(entry, "ArrowRight");
    expect(stepped).toHaveBeenCalledOnce();
    expect(pos()).toBe("2 / 3");
    expect(document.activeElement).toBe(dlg.querySelector("[data-pv-acts] [data-more]"));
    // The next photo has no buttons of its own.
    entry.focus();
    keyOn(entry, "ArrowRight");
    expect(document.activeElement?.hasAttribute("data-pv-close")).toBe(true);
    document.removeEventListener(VIEWER_STEP, stepped);
    dlg.querySelector(".tile-menu")?.remove();
  });

  test("a film whose buttons can't be found, or with no link, has none", () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<ul data-gallery data-caption="Lost" data-film="/media/h.mp4" data-film-poster="/t/h.jpg" data-film-link="https://x.test/none/">${photo(7)}</ul>`,
    );
    press(document.querySelector('[data-caption="Lost"] a'));
    press(dlg.querySelector('[data-go="0"]'));
    expect((dlg.querySelector("[data-pv-acts]") as HTMLElement).hidden).toBe(true);
    press(filmed.querySelector("a"));
    press(dlg.querySelector('[data-go="0"]'));
    expect((dlg.querySelector("[data-pv-acts]") as HTMLElement).hidden).toBe(true);
  });

  test("a photo link outside any gallery opens on its own, with no arrows or strip", () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<a id="stray" href="/media/z.jpg" data-caption="Z" data-lightbox><img src="/t/z.jpg" alt="Zion"></a>`,
    );
    press(document.getElementById("stray"));
    expect(dlg.open).toBe(true);
    expect(pos()).toBe("1 / 1");
    expect(dlg.querySelector<HTMLElement>(".pv-l")?.hidden).toBe(true);
    expect(dlg.querySelector<HTMLElement>(".pv-r")?.hidden).toBe(true);
    expect(dlg.querySelector<HTMLElement>(".pv-strip")?.hidden).toBe(true);
    key("ArrowRight");
    expect(pos()).toBe("1 / 1");
  });

  test("a picture in an article's words opens on its own; one inside a link is left to the link", () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<div class="prose"><img id="inline" src="/t/p.jpg" alt="A bench" width="40" height="30"><a href="/x/"><img id="linked" src="/t/q.jpg" alt=""></a></div>`,
    );
    press(document.getElementById("linked"));
    expect(dlg.open).toBe(false);
    press(document.getElementById("inline"));
    expect(dlg.open).toBe(true);
    expect(dlg.querySelector("img[data-src], .pv-frame img")?.getAttribute("alt")).toBe("A bench");
    expect(dlg.querySelector<HTMLElement>(".pv-strip")?.hidden).toBe(true);
  });

  test("a picture in an article's words takes the keyboard and opens with Enter or Space", () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<div class="prose"><span class="pic"><img id="blur" class="pic-blur" src="data:," alt=""><img id="inline" src="/t/p.jpg" alt="A bench"></span><a href="/x/"><img id="linked" src="/t/q.jpg" alt=""></a><p id="words" tabindex="0">Words</p></div>`,
    );
    markPictures();
    // The blurred preview under the photo is no button of its own, and opens nothing.
    const blur = document.getElementById("blur") as HTMLImageElement;
    expect(blur.hasAttribute("role")).toBe(false);
    expect(blur.hasAttribute("tabindex")).toBe(false);
    press(blur);
    expect(dlg.open).toBe(false);
    const pic = document.getElementById("inline") as HTMLImageElement;
    expect(pic.tabIndex).toBe(0);
    expect(pic.getAttribute("role")).toBe("button");
    expect(document.getElementById("linked")?.hasAttribute("role")).toBe(false);
    expect(keyOn(pic, "a")).toBe(true);
    expect(keyOn(document.getElementById("words"), "Enter")).toBe(true);
    expect(dlg.open).toBe(false);
    expect(keyOn(pic, "Enter")).toBe(false);
    expect(dlg.open).toBe(true);
    dlg.close();
    keyOn(pic, " ");
    expect(dlg.open).toBe(true);
  });
});

const album = (a = "07", b = "02"): void => {
  document.body.insertAdjacentHTML(
    "beforeend",
    `<ul data-gallery data-caption="Album">${linked(a)}${linked(b)}</ul>`,
  );
  vi.spyOn(history, "pushState").mockImplementation(() => undefined);
  vi.spyOn(history, "replaceState").mockImplementation(() => undefined);
  vi.spyOn(history, "back").mockImplementation(() => undefined);
};

const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

describe("a photo's About in the viewer", { tags: ["sanity"] }, () => {
  const ABOUT = `<html><body><dialog class="about" id="about" data-about><button commandfor="about" command="close" data-about-close>x</button><p class="about-cap">Penguins</p></dialog></body></html>`;

  test("a photo with its own page has an About button that opens the page's panel, read once", async () => {
    album();
    const get = vi.fn<(url: string) => Promise<{ ok: boolean; text: () => Promise<string> }>>(
      async (url) => ({
        ok: true,
        text: async () => (url.includes("07") ? ABOUT : "<p>none</p>"),
      }),
    );
    vi.stubGlobal("fetch", get);
    try {
      press(document.querySelector('[data-caption="Album"] a'));
      const button = dlg.querySelector("[data-pv-about]") as HTMLButtonElement;
      expect(button.hidden).toBe(false);
      expect(button.getAttribute("aria-label")).toBeTruthy();
      press(button);
      await tick();
      await tick();
      const panel = dlg.querySelector("dialog.about") as HTMLDialogElement;
      expect(panel.open).toBe(true);
      // The panel and its close button go by an id of the viewer's own, not the page's.
      expect(panel.id).toMatch(/^pv-about-\d+$/);
      expect(panel.querySelector("[data-about-close]")?.getAttribute("commandfor")).toBe(panel.id);
      expect(panel.querySelector(".about-cap")?.textContent).toBe("Penguins");
      // Clicks and keys inside the panel stay in it: the viewer neither closes nor steps.
      press(panel.querySelector(".about-cap"));
      keyOn(panel.querySelector(".about-cap"), "ArrowRight");
      expect(dlg.open).toBe(true);
      expect(pos()).toBe("1 / 2");
      press(panel.querySelector("[data-about-close]"));
      expect(panel.open).toBe(false);
      expect(document.activeElement).toBe(button);
      press(button);
      await tick();
      await tick();
      expect(get).toHaveBeenCalledTimes(1);
      // A page with no About, or one that fails, hides the button.
      key("ArrowRight");
      press(button);
      await tick();
      await tick();
      expect(button.hidden).toBe(true);
      dlg.close();
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  test("Back with a photo's About open closes the panel with the viewer", async () => {
    album();
    vi.stubGlobal(
      "fetch",
      vi.fn<() => Promise<{ ok: boolean; text: () => Promise<string> }>>(async () => ({
        ok: true,
        text: async () => ABOUT,
      })),
    );
    vi.spyOn(history, "pushState").mockImplementation(() => undefined);
    vi.spyOn(history, "back").mockImplementation(() => undefined);
    try {
      press(document.querySelector('[data-caption="Album"] a'));
      press(dlg.querySelector("[data-pv-about]"));
      await tick();
      await tick();
      const panel = dlg.querySelector("dialog.about") as HTMLDialogElement;
      expect(panel.open).toBe(true);
      dispatchEvent(new PopStateEvent("popstate"));
      expect(dlg.open).toBe(false);
      expect(panel.open).toBe(false);
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  test("a late, repeated or failed read opens no stray panel, and each panel names itself", async () => {
    album("31", "32");
    let release: (() => void) | undefined;
    let fail = true;
    const get = vi.fn<(url: string) => Promise<{ ok: boolean; text: () => Promise<string> }>>(
      async (url) => {
        if (url.includes("31")) await new Promise<void>((done) => (release = done));
        if (url.includes("32") && fail) {
          fail = false;
          throw new Error("offline");
        }
        return { ok: true, text: async () => panelOf(url.includes("31") ? "One" : "Two") };
      },
    );
    vi.stubGlobal("fetch", get);
    const opened = vi.spyOn(HTMLDialogElement.prototype, "showModal");
    try {
      press(document.querySelector('[data-caption="Album"] a'));
      const button = dlg.querySelector("[data-pv-about]") as HTMLButtonElement;
      const panels = () => [...dlg.querySelectorAll<HTMLDialogElement>("dialog.about")];
      // Pressed twice, then the viewer moves on before the page is read: nothing opens.
      press(button);
      press(button);
      key("ArrowRight");
      release?.();
      await tick();
      await tick();
      expect(panels()).toEqual([]);
      // A read that fails hides the button for now, and the next press reads again.
      press(button);
      await tick();
      await tick();
      expect(button.hidden).toBe(true);
      button.hidden = false;
      press(button);
      await tick();
      await tick();
      expect(panels().map((p) => p.open)).toEqual([true]);
      press(panels()[0]?.querySelector("[data-about-close]"));
      // Back on the first photo, its panel opens once, though pressed twice.
      key("ArrowLeft");
      const before = opened.mock.calls.length;
      press(button);
      press(button);
      await tick();
      await tick();
      expect(opened.mock.calls.length - before).toBe(1);
      const ids = panels().map((p) => p.getAttribute("aria-labelledby"));
      expect(new Set(ids).size).toBe(2);
      for (const p of panels())
        expect(p.querySelector(`[id="${p.getAttribute("aria-labelledby")}"]`)).not.toBeNull();
      dlg.close();
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  test("a photo with no page of its own has no About; a failed read hides it", async () => {
    press(gallery.querySelector("a"));
    expect((dlg.querySelector("[data-pv-about]") as HTMLElement).hidden).toBe(true);
    dlg.close();
    // A page the build knows has no About shows no button either; a film's page that has one does.
    document.body.insertAdjacentHTML(
      "beforeend",
      `<ul data-gallery data-caption="Bare" data-film="/media/b.mp4" data-film-poster="/t/b.jpg" data-film-link="https://markurtz.com/studio/albums/b/film/" data-film-about>${linked("21", false)}</ul>`,
    );
    press(document.querySelector('[data-caption="Bare"] a'));
    const shown = (): boolean => !(dlg.querySelector("[data-pv-about]") as HTMLElement).hidden;
    expect(shown()).toBe(false);
    key("ArrowLeft");
    expect(shown()).toBe(true);
    dlg.close();
    album("11", "12");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    try {
      press(document.querySelector('[data-caption="Album"] a'));
      const button = dlg.querySelector("[data-pv-about]") as HTMLButtonElement;
      press(button);
      await tick();
      await tick();
      expect(button.hidden).toBe(true);
      dlg.close();
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({ ok: false, text: async () => "" })),
      );
      press(document.querySelectorAll('[data-caption="Album"] a')[1] as Element);
      const again = dlg.querySelector("[data-pv-about]") as HTMLButtonElement;
      press(again);
      await tick();
      await tick();
      expect(again.hidden).toBe(true);
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });
});
