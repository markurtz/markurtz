// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The photo viewer: always dark, a filmstrip of the photos around the current one, arrow keys and
 * swipe; a work's film is in the set. Any picture opens it on the page it is on: a gallery's photo
 * with the rest of its gallery, a lone `data-lightbox` link or a picture in an article's words on
 * its own, with no arrows or filmstrip. Without JavaScript each photo links to its own page; the
 * viewer shows the full-size file its link names in `data-full`, or on an HDR screen the HDR copy in
 * `data-full-hdr`, where the photo has one. A click the browser handles itself (a new tab) is left
 * alone.
 *
 * A photo with a page of its own (`data-link`) gives the viewer its address: opening adds it to the
 * history, stepping swaps it, and Back or closing returns to the album where the visitor was. A
 * client's photos have no page, so the address never changes and a private photo never gets one
 * that could be copied by accident.
 *
 * @module
 */

import { wireAbout } from "./about";
import { $, $$, closest, esc, ownClick, VIEWER_STEP } from "./dom";
import { uiText } from "./strings";

/** The screens a film's 4K copy is for: wider than its 1080p copy (BIG_SCREEN in lib/html.ts). */
const BIG_SCREEN = "(min-width: 1921px)";

/** The screens an HDR photo's HDR copy is for, as the large views' picture sources ask. */
const HDR_SCREEN = "(dynamic-range: high)";

interface ViewItem {
  readonly kind: "photo" | "film";
  readonly src: string;
  readonly thumb: string;
  readonly alt?: string;
  readonly w?: string | null;
  readonly h?: string | null;
  readonly acts: Element | null;
  /** The item's own page, as a path on this site, when it has one. */
  readonly page?: string | undefined;
  /** Whether that page has an About panel to show over the viewer. */
  readonly about?: boolean;
}

/** A page's address as a path on this site, so a dev or preview host keeps its own origin. */
const pathOf = (url: string | undefined): string | undefined => {
  if (!url) return undefined;
  const u = new URL(url, location.href);
  return `${u.pathname}${u.search}`;
};

const svg = (d: string, size = 20, fill = "none"): string =>
  `<svg class="icon" viewBox="0 0 24 24" width="${size}" height="${size}" fill="${fill}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

/** The most thumbnails the filmstrip shows at once, so it stays one row however long the gallery. */
const STRIP = 11;

/** The first of the thumbnails to show: the current photo in the middle, or as near as the ends allow. */
export const stripStart = (at: number, total: number): number =>
  Math.max(0, Math.min(at - Math.floor(STRIP / 2), total - STRIP));

/** How far a finger moves sideways, in px, before a swipe steps the photos. */
const SWIPE_PX = 40;

/** The photos a gallery shows right now (filters can hide some). */
const visible = (gallery: HTMLElement): HTMLAnchorElement[] =>
  $$<HTMLAnchorElement>("[data-lightbox]", gallery).filter((a) => !a.closest("[hidden]"));

/** A viewer link's photo as the viewer shows it. */
const itemOf = (a: HTMLAnchorElement): ViewItem => {
  // Every viewer link wraps its photo (Gallery and PhotoTimeline write both).
  const im = $<HTMLImageElement>("img:not(.pic-blur)", a) as HTMLImageElement;
  // A client gallery's film is one of its tiles, with its poster as the tile's picture.
  const film = a.dataset["film"];
  const big = a.dataset["filmBig"];
  return {
    kind: film ? "film" : "photo",
    src: film
      ? big && matchMedia(BIG_SCREEN).matches
        ? big
        : film
      : a.dataset["fullHdr"] && matchMedia(HDR_SCREEN).matches
        ? a.dataset["fullHdr"]
        : (a.dataset["full"] ?? a.href),
    thumb: im.currentSrc || im.src,
    alt: im.alt,
    w: im.getAttribute("width"),
    h: im.getAttribute("height"),
    acts: (a.parentElement as HTMLElement).querySelector(":scope > .tile-acts"),
    page: pathOf(a.dataset["link"]),
    about: a.dataset["about"] !== undefined,
  };
};

/** A gallery's set: its film first, if it has one, then the photos it shows now. */
const setOf = (gallery: HTMLElement): ViewItem[] => {
  const set = visible(gallery).map(itemOf);
  const film = gallery.dataset["film"];
  if (film) {
    const link = gallery.dataset["filmLink"];
    const acts = link
      ? ($$(".tile-acts").find((t) => $<HTMLElement>("[data-copy]", t)?.dataset["copy"] === link) ??
        null)
      : null;
    // A film with a 4K copy plays it on screens wider than 1920 px, as the page's player does.
    const big = gallery.dataset["filmBig"];
    // A gallery with a film always names its poster.
    set.unshift({
      kind: "film",
      src: big && matchMedia(BIG_SCREEN).matches ? big : film,
      thumb: gallery.dataset["filmPoster"] as string,
      acts,
      page: pathOf(link),
      about: gallery.dataset["filmAbout"] !== undefined,
    });
  }
  return set;
};

/** A picture in an article's words: never the blurred preview drawn under a photo while it loads. */
const PROSE_PIC = ".prose img:not(.pic-blur)";

/** Has each picture in an article's words that isn't already a link take the keyboard, as a button. */
export const markPictures = (root: ParentNode = document): void => {
  for (const pic of $$<HTMLImageElement>(PROSE_PIC, root))
    if (!pic.closest("a")) {
      pic.tabIndex = 0;
      pic.setAttribute("role", "button");
      pic.dataset["pvPic"] = "";
    }
};

/**
 * Wires the viewer once, for this page and every page a tab band brings in: its listeners are on
 * the document, and its dialog joins the page each time it opens, since a page brought in replaces
 * the body the dialog was in.
 */
export const initViewer = (): void => {
  const dlg = document.createElement("dialog");
  dlg.className = "pv";
  let frames: HTMLElement[] = [];
  let thumbs: HTMLElement[] = [];
  let items: ViewItem[] = [];
  let at = 0;
  /** Whether the viewer added an address to the history, which closing takes back. */
  let pushed = false;
  /**
   * Each item page's About panel, read from the page once. A page that has none is remembered; a
   * read that fails is not, so the next press tries again.
   */
  const abouts = new Map<string, Promise<HTMLDialogElement | undefined>>();
  let panels = 0;
  const aboutOf = (page: string): Promise<HTMLDialogElement | undefined> => {
    let found = abouts.get(page);
    if (!found) {
      found = fetch(page)
        .then((r) => {
          if (!r.ok) throw new Error(`${page} answered ${r.status}`);
          return r.text();
        })
        .then((html) => {
          const theirs = new DOMParser()
            .parseFromString(html, "text/html")
            .querySelector("dialog[data-about]");
          if (!theirs) return undefined;
          const mine = document.importNode(theirs, true) as HTMLDialogElement;
          // Each panel, its heading and its close button go by an id of the viewer's own, as
          // several can be in the viewer, beside the page's own panel.
          const heading = mine.getAttribute("aria-labelledby");
          const named = $$("[id]", mine).find((el) => el.id === heading);
          mine.id = `pv-about-${(panels += 1)}`;
          for (const b of $$("[commandfor]", mine)) b.setAttribute("commandfor", mine.id);
          if (named) {
            named.id = `${mine.id}-h`;
            mine.setAttribute("aria-labelledby", named.id);
          }
          wireAbout(mine);
          return mine;
        })
        .catch(() => {
          abouts.delete(page);
          return undefined;
        });
      abouts.set(page, found);
    }
    return found;
  };
  /**
   * Opens the current item's About over the viewer; its button hides when it has none. A panel
   * that comes once the viewer has closed, moved to another item or opened it already stays shut.
   */
  const openAbout = async (button: HTMLElement): Promise<void> => {
    const page = items[at]?.page as string;
    const panel = await aboutOf(page);
    if (!dlg.open || items[at]?.page !== page) return;
    if (!panel) {
      button.hidden = true;
      return;
    }
    if (panel.open) return;
    dlg.append(panel);
    panel.showModal();
    panel.addEventListener("close", () => button.focus(), { once: true });
  };

  const show = (i: number): void => {
    at = (i + frames.length) % frames.length;
    // A menu open for the last photo's buttons closes: its entries were for that photo.
    const inMenu = Boolean(document.activeElement?.closest(".tile-menu, [data-dl-menu]"));
    document.dispatchEvent(new Event(VIEWER_STEP));
    for (const m of $$<HTMLVideoElement>("video", dlg)) m.pause();
    frames.forEach((f, j) => f.classList.toggle("on", j === at));
    const first = stripStart(at, thumbs.length);
    const onThumb = document.activeElement?.closest(".pv-strip li");
    thumbs.forEach((f, j) => {
      f.classList.toggle("on", j === at);
      f.hidden = j < first || j >= first + STRIP;
    });
    // A thumbnail that had the keyboard may have left the strip: the current photo's takes over.
    if (onThumb && (onThumb as HTMLElement).hidden) $("button", thumbs[at] as HTMLElement)?.focus();
    // A viewer opens only from a photo shown, so it always has a frame at `at`.
    const img = $<HTMLImageElement>("img[data-src]", frames[at] as HTMLElement);
    if (img?.dataset["src"]) {
      img.src = img.dataset["src"];
      img.removeAttribute("data-src");
    }
    // The viewer's own markup (written by open below) has the position line and the buttons' box.
    ($("[data-pos]", dlg) as HTMLElement).textContent = `${at + 1} / ${frames.length}`;
    // The same buttons as the photo's own tile: Copy link, Embed and More on the site, Share and
    // Download in a client gallery.
    const box = $("[data-pv-acts]", dlg) as HTMLElement;
    // The button the visitor is on goes with its photo, so the keyboard stays in the viewer.
    const was = $$(".tile-link", box).indexOf(document.activeElement as HTMLElement);
    box.replaceChildren();
    const it = items[at] as ViewItem;
    if (it.acts) {
      const copy = it.acts.cloneNode(true) as Element;
      for (const b of $$(".tile-link", copy)) {
        b.classList.remove("is-said");
        b.removeAttribute("aria-expanded");
      }
      box.append(...copy.childNodes);
      box.dataset["src"] = it.src;
    }
    box.hidden = !box.children.length;
    ($("[data-pv-about]", dlg) as HTMLElement).hidden = !(it.page && it.about);
    if (was >= 0)
      ($$(".tile-link", box)[was] ?? ($("[data-pv-close]", dlg) as HTMLElement)).focus();
    // The keyboard was in a menu that has closed: it goes on from the new photo's More button.
    else if (inMenu) ($("[data-more]", box) ?? ($("[data-pv-close]", dlg) as HTMLElement)).focus();
    // Stepping swaps the address rather than adding one, so Back leaves the viewer at once.
    if (pushed && it.page) history.replaceState({ viewer: true }, "", it.page);
  };

  /** Opens on `set[start]`; `offset` is how many items come before the gallery's own tiles. */
  const open = (set: ViewItem[], start: number, caption: string, offset = 0): void => {
    items = set;
    const one = items.length === 1;
    const cap = esc(caption);
    const frame = (it: ViewItem): string =>
      it.kind === "film"
        ? `<video controls playsinline preload="none" poster="${esc(it.thumb)}" src="${esc(it.src)}" aria-label="${esc(it.alt || uiText("viewer.filmOf", { caption }))}"></video>`
        : `<img data-src="${esc(it.src)}" alt="${esc(it.alt as string)}" width="${esc(it.w ?? "")}" height="${esc(it.h ?? "")}">`;
    const name = (it: ViewItem, i: number): string =>
      // A client gallery's films are numbered tiles, each named by its own alt text.
      it.kind === "film"
        ? it.alt || uiText("viewer.film")
        : uiText("viewer.photo", { n: i + 1 - offset });
    const thumb = (it: ViewItem, i: number): string =>
      `<li><button type="button" data-go="${i}" aria-label="${esc(name(it, i))}"><img src="${esc(it.thumb)}" alt="" width="60" height="40" loading="lazy">${
        it.kind === "film"
          ? `<span class="pv-strip-play">${svg('<path d="M7 4v16l13-8Z"/>', 14, "currentColor")}</span>`
          : ""
      }</button></li>`;
    if (!dlg.isConnected) document.body.append(dlg);
    dlg.setAttribute("aria-label", uiText("viewer.label"));
    dlg.innerHTML = `<div class="pv-photo">${items.map((it) => `<span class="pv-frame">${frame(it)}</span>`).join("")}</div>
<div class="tile-acts pv-acts" data-pv-acts></div>
<button class="pv-ic pv-i" type="button" data-pv-about hidden aria-label="${esc(uiText("about.open"))}">${svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>')}</button>
<button class="pv-ic pv-x" type="button" data-pv-close aria-label="${esc(uiText("viewer.close"))}">${svg('<path d="M18 6 6 18M6 6l12 12"/>')}</button>
<button class="pv-ic pv-l" type="button" data-step="-1"${one ? " hidden" : ""} aria-label="${esc(uiText("viewer.prev"))}">${svg('<path d="M19 12H5M12 19l-7-7 7-7"/>')}</button>
<button class="pv-ic pv-r" type="button" data-step="1"${one ? " hidden" : ""} aria-label="${esc(uiText("viewer.next"))}">${svg('<path d="M5 12h14M12 5l7 7-7 7"/>')}</button>
<div class="pv-foot"><span class="pv-cap">${cap} <i data-pos></i></span><ul class="pv-strip" role="list"${one ? " hidden" : ""}>${items.map(thumb).join("")}</ul></div>`;
    frames = $$(".pv-frame", dlg);
    thumbs = $$(".pv-strip li", dlg);
    const page = items[start]?.page;
    if (page) {
      history.pushState({ viewer: true }, "", page);
      pushed = true;
    }
    show(start);
    dlg.showModal();
  };

  /** Opens a picture in an article's words on its own. */
  const openPic = (pic: HTMLImageElement): void => {
    const src = pic.currentSrc || pic.src;
    const w = pic.getAttribute("width");
    const h = pic.getAttribute("height");
    open([{ kind: "photo", src, thumb: src, alt: pic.alt, w, h, acts: null }], 0, pic.alt);
  };
  document.addEventListener("click", (e) => {
    if (ownClick(e)) return;
    const a = closest<HTMLAnchorElement>(e, "[data-lightbox]");
    const gallery = a?.closest<HTMLElement>("[data-gallery]");
    // A picture in an article's words, not already a link: on its own.
    const pic = a ? null : closest<HTMLImageElement>(e, PROSE_PIC);
    // A gallery's link that shows (one a filter or a hidden tab holds back opens on its own).
    const place = a && gallery ? visible(gallery).indexOf(a) : -1;
    if (a && gallery && place >= 0) {
      // Only a gallery's own film comes before its tiles; a film tile is one of them.
      const offset = gallery.dataset["film"] ? 1 : 0;
      e.preventDefault();
      open(setOf(gallery), place + offset, gallery.dataset["caption"] as string, offset);
    } else if (a) {
      e.preventDefault();
      open([itemOf(a)], 0, a.dataset["caption"] ?? "");
    } else if (pic && !pic.closest("a")) openPic(pic);
  });
  // A picture in an article's words opens from the keyboard too.
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const pic = closest<HTMLImageElement>(e, ".prose img[data-pv-pic]");
    if (!pic) return;
    e.preventDefault();
    openPic(pic);
  });
  dlg.addEventListener("click", (e) => {
    // The About panel over the viewer keeps its clicks.
    if (closest(e, ".about")) return;
    const about = closest(e, "[data-pv-about]");
    if (about) void openAbout(about);
    // The close button, or a click anywhere around the photo, closes the viewer.
    const around = e.target === dlg || (e.target as Element).matches(".pv-photo, .pv-frame");
    if (closest(e, "[data-pv-close]") || around) dlg.close();
    const step = closest(e, "[data-step]");
    const go = closest(e, "[data-go]");
    if (step) show(at + Number(step.dataset["step"]));
    if (go) show(Number(go.dataset["go"]));
  });
  // Escape with the More menu open closes just the menu.
  dlg.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && $(".tile-menu:not([hidden])", dlg)) e.preventDefault();
    },
    true,
  );
  dlg.addEventListener("keydown", (e) => {
    // the film's own controls use the arrow keys, and the About panel its own
    if (closest(e, "video, .about")) return;
    if (e.key === "ArrowRight") {
      show(at + 1);
      e.preventDefault();
    }
    if (e.key === "ArrowLeft") {
      show(at - 1);
      e.preventDefault();
    }
  });
  dlg.addEventListener("close", () => {
    for (const m of $$<HTMLVideoElement>("video", dlg)) m.pause();
    // A photo's About panel opened from here closes too, as when Back closes the viewer under it.
    for (const panel of $$<HTMLDialogElement>("dialog[open]", dlg)) panel.close();
    // Closing takes back the address the viewer added, leaving the album where it was.
    if (pushed) {
      pushed = false;
      history.back();
    }
  });
  // Back while the viewer is open closes it; its address has already gone.
  addEventListener("popstate", () => {
    if (!dlg.open) return;
    pushed = false;
    dlg.close();
  });
  // One finger moving mostly sideways steps; a pinch (two fingers) or a scroll up or down does not.
  let start: { x: number; y: number } | null = null;
  dlg.addEventListener(
    "touchstart",
    (e) => {
      const t = e.touches.length === 1 ? e.touches[0] : undefined;
      start = t ? { x: t.clientX, y: t.clientY } : null;
    },
    { passive: true },
  );
  dlg.addEventListener("touchend", (e) => {
    const end = e.changedTouches[0];
    const from = start;
    start = null;
    if (!from || !end || e.touches.length > 0) return;
    const dx = end.clientX - from.x;
    const dy = end.clientY - from.y;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy) && !closest(e, "video"))
      show(at + (dx < 0 ? 1 : -1));
  });
};
