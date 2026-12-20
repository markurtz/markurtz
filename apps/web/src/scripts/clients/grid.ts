// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A gallery on its timeline: the hero, one rail section per part of the day with its photos, the
 * "Jump to" line that stays in view with how far through the photos the page is, and every count
 * kept in step with the filters and the selection.
 *
 * @module
 */

import { HDR_SIZE, type Gallery, type Part, type Photo } from "@markurtz/media-contract/gallery";
import { gridClass, ratioClass } from "../../lib/ratio";
import { MIN_JUMPS } from "../../lib/timeline";
import { $, $$ } from "../dom";
import { anyOn, drawActive, drawMenu, shown } from "./filter";
import { shortDay } from "../../lib/dates";
import { clock, image, type Portal } from "./page";
import { photoUrl, type Session } from "./session";

/** Wiggle room, in px, between the sticky line and the part it marks as in view. */
const IN_VIEW_PX = 60;
/** The gap, in px, left under the sticky line after a jump. */
const JUMP_GAP_PX = 12;

/** The gallery view. */
export interface Grid {
  /** Lays out the open gallery, then renders it. */
  layOut(s: Session): void;
  /** Brings every count, tile, tag and button in step with the filters and the selection. */
  render(): void;
  /** Scrolls to a part of the day, by its section's id. */
  jump(section: string): void;
}

/** One photo's tile, the nth of its gallery. */
const tile = (p: Portal, s: Session, photo: Photo, n: number): HTMLElement => {
  const { title } = s.gallery;
  const li = p.tpl("tile");
  li.className = `${ratioClass(photo.w / photo.h)} ${gridClass(photo.w / photo.h)}`;
  li.dataset["photo"] = photo.id;
  const a = $<HTMLAnchorElement>("a[data-lightbox]", li) as HTMLAnchorElement;
  a.href = photoUrl(s, photo.id, "web");
  a.dataset["full"] = photoUrl(s, photo.id, "web");
  // The viewer shows an HDR photo's HDR copy on an HDR screen; the grid stays SDR.
  if (photo.hdr) a.dataset["fullHdr"] = photoUrl(s, photo.id, HDR_SIZE);
  a.dataset["caption"] = title;
  const { film } = photo;
  if (film) {
    // The viewer plays it: the 1080p copy, or the 4K one on a wide screen.
    a.dataset["film"] = photoUrl(s, photo.id, "film-1080");
    if (film.copies.includes(2160)) a.dataset["filmBig"] = photoUrl(s, photo.id, "film-2160");
    const play = $<HTMLElement>(".cg-play", li) as HTMLElement;
    play.hidden = false;
    ($("span", play) as HTMLElement).textContent = film.duration;
  }
  const img = image(photoUrl(s, photo.id, "thumb"), p.t(film ? "altFilm" : "alt", { n, title }));
  img.width = photo.w;
  img.height = photo.h;
  a.append(img);
  const pick = $<HTMLButtonElement>(".pick", li) as HTMLButtonElement;
  pick.hidden = p.isShare && !p.canDownload();
  pick.setAttribute("aria-label", p.t(film ? "pickFilm" : "pick", { n }));
  const share = $<HTMLButtonElement>("[data-photo-share]", li) as HTMLButtonElement;
  share.hidden = p.isShare;
  share.dataset["photo"] = photo.id;
  share.setAttribute("aria-label", p.t(film ? "shareFilm" : "sharePhoto"));
  // A photo's opens its menu of downloads; a film's downloads it as it is.
  const download = $<HTMLButtonElement>("[data-photo-dl]", li) as HTMLButtonElement;
  download.hidden = !p.canDownload();
  download.dataset["photo"] = photo.id;
  download.setAttribute("aria-label", p.t(film ? "downloadFilm" : "downloadPhoto"));
  if (film) download.removeAttribute("aria-haspopup");
  ($(".cg-num", li) as HTMLElement).textContent = String(n).padStart(2, "0");
  ($(".cg-time", li) as HTMLElement).textContent = clock(photo.taken);
  return li;
};

/** One part of the day's rail section, with its heading, its hours and its tiles. */
const railSection = (
  p: Portal,
  part: Part,
  photos: readonly Photo[],
  tiles: readonly HTMLElement[],
): HTMLElement => {
  const section = document.createElement("section");
  section.className = "rail ptl-m";
  section.id = `part-${part.id}`;
  section.dataset["part"] = part.id;
  section.setAttribute("aria-label", part.title);
  const from = clock((photos[0] as Photo).taken);
  const to = clock((photos.at(-1) as Photo).taken);
  const hours = document.createElement("small");
  hours.textContent = photos.length === 1 ? from : p.t("span", { from, to });
  const sub = document.createElement("small");
  sub.dataset["sub"] = "";
  const h = document.createElement("h2");
  h.className = "rail-y ptl-y";
  h.append(part.title, hours, sub);
  const ul = document.createElement("ul");
  ul.className = "gallery pgrid";
  ul.setAttribute("role", "list");
  ul.append(...tiles);
  const wrap = document.createElement("div");
  wrap.className = "pg-box";
  wrap.append(ul);
  section.append(h, wrap);
  return section;
};

/** A part's stop on the "Jump to" line. */
const jumpStop = (section: HTMLElement, part: Part, first: Photo): HTMLElement => {
  const stop = document.createElement("a");
  stop.href = `#${section.id}`;
  stop.dataset["jump"] = section.id;
  const at = document.createElement("i");
  at.textContent = clock(first.taken);
  stop.append(part.title, at);
  return stop;
};

/** The hero's photo, title and the line under it. */
const drawHero = (p: Portal, s: Session): void => {
  const g = s.gallery;
  p.el("[data-title]").textContent = g.title;
  if (p.isShare) p.el("[data-trail]").textContent = p.t("trailShare", { title: g.title });
  // The page's images are made here: an image with no address yet isn't valid HTML.
  const box = p.el("[data-view='gallery'] .media-hero");
  box.querySelector(":scope > img")?.remove();
  const hero = image(photoUrl(s, g.cover, "web"), "", "cg-hero");
  hero.loading = "eager";
  box.prepend(hero);
  const last = g.deliveries.at(-1)?.date;
  p.el("[data-meta]").textContent = [
    g.place,
    shortDay(g.date),
    g.photos.length === 1 ? p.t("onePhoto") : p.t("photos", { n: g.photos.length }),
    s.link.whole && g.deliveries.length > 1 && last
      ? p.t("lastAdded", { date: shortDay(last) })
      : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
};

/** How far down the sticky line sits, under the site's header. */
const headHeight = (): number => {
  const head = $(".site-head");
  return head && getComputedStyle(head).position === "sticky" ? head.offsetHeight : 0;
};

/** Wires the gallery view. */
export const makeGrid = (p: Portal): Grid => {
  const { root, state } = p;
  const stick = p.el("[data-stick]");
  let tiles = new Map<string, HTMLElement>();

  /** Tells the styles how tall the sticky lines are, so each sticks below the one above it. */
  const measure = (): void => {
    root.style.setProperty("--cg-stick", `${headHeight()}px`);
    root.style.setProperty("--cg-line", `${stick.offsetHeight}px`);
    // The selection's bar wraps on a phone, so the page keeps room for all of it (22-dock.css).
    const bar = p.el("[data-dock='pick']").firstElementChild as HTMLElement;
    document.documentElement.style.setProperty("--dock-room", `${bar.offsetHeight}px`);
  };

  const onScroll = (): void => {
    if (!state.session || p.el("[data-view='gallery']").hidden) return;
    const top = headHeight();
    stick.classList.toggle("is-stuck", stick.getBoundingClientRect().top <= top + 1);
    const line = top + stick.offsetHeight;
    const box = p.el("[data-ptl]").getBoundingClientRect();
    const done = (line - box.top) / Math.max(1, box.height - innerHeight / 2);
    p.el("[data-prog]").style.width = `${Math.min(1, Math.max(0, done)) * 100}%`;
    const current = $$("[data-part]", root).findLast(
      (s) => !s.hidden && s.getBoundingClientRect().top <= line + IN_VIEW_PX,
    )?.id;
    for (const a of $$("[data-jump]", root)) {
      if (a.dataset["jump"] === current) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    }
  };

  /** Each part's heading: how many of its photos show, and where they were taken. */
  const drawParts = (g: Gallery, visible: ReadonlySet<string>): void => {
    for (const section of $$("[data-part]", root)) {
      const photos = g.photos.filter(
        (x) => x.part === section.dataset["part"] && visible.has(x.id),
      );
      const n = photos.length;
      section.hidden = n === 0;
      const places = [...new Set(photos.flatMap((x) => x.where ?? []))];
      ($("[data-sub]", section) as HTMLElement).textContent =
        places.length > 0
          ? p.t("railPlaces", {
              n,
              places: places.join(places.length === 2 ? ` ${p.t("and")} ` : ", "),
            })
          : p.t("railPhotos", { n });
      $(`[data-jump="${section.id}"]`, root)?.classList.toggle("is-off", n === 0);
    }
  };

  /** The line saying how many photos show, with Clear beside it while any filter is on. */
  const drawCount = (n: number, total: number): void => {
    const count = p.el("[data-count]");
    if (!anyOn(p)) {
      count.replaceChildren(n === 1 ? p.t("onePhoto") : p.t("photos", { n }));
      return;
    }
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "link-btn";
    clear.dataset["clear"] = "";
    clear.textContent = p.t("clear");
    count.replaceChildren(p.t("countOf", { shown: n, total }), " ", clear);
  };

  const downloadLabel = (n: number): string =>
    n === 1 ? p.t("downloadOne") : p.t("downloadN", { n });

  const render = (): void => {
    const g = state.session?.gallery;
    /* v8 ignore if -- a guard; the page renders only with a gallery open */
    if (!g) return;
    const { selected } = state;
    const visible = new Set(shown(p).map((x) => x.id));
    for (const id of selected) if (!visible.has(id)) selected.delete(id);
    for (const [id, li] of tiles) {
      li.hidden = !visible.has(id);
      li.classList.toggle("is-sel", selected.has(id));
      $(".pick", li)?.setAttribute("aria-pressed", String(selected.has(id)));
    }
    const n = visible.size;
    const on = anyOn(p);
    drawParts(g, visible);
    drawCount(n, g.photos.length);
    drawActive(p, g);
    p.el("[data-empty]").hidden = n > 0;
    p.el("[data-pop-count]").textContent = p.t("countOf", { shown: n, total: g.photos.length });
    // Download all is the one ready-made zip only for the whole gallery, unfiltered.
    p.el("[data-download-label]").textContent =
      state.session?.link.whole === true && !on ? p.t("downloadAll") : downloadLabel(n);
    const shareView = $("[data-share-view]", root);
    if (shareView) {
      p.el("[data-share-label]").textContent = on ? p.t("shareThese", { n }) : p.t("share");
      shareView.hidden = n === 0;
    }
    p.el("[data-download-view]").hidden = n === 0 || !p.canDownload();
    // A view-only share link has no ticks to show, so no Select either.
    p.el("[data-select]").hidden = p.isShare && !p.canDownload();

    root.classList.toggle("has-sel", selected.size > 0);
    // The selection lives in the dock at the foot of the window.
    p.el("[data-dock='pick']").hidden = selected.size === 0;
    document.documentElement.classList.toggle("has-dock", selected.size > 0);
    p.el("[data-sel-count]").textContent = p.t("selected", { n: selected.size });
    p.el("[data-sel-download]").hidden = !p.canDownload();
    p.el("[data-sel-download-label]").textContent = downloadLabel(selected.size);
    measure();
    onScroll();
  };

  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", measure);

  return {
    layOut(s) {
      const g = s.gallery;
      drawHero(p, s);
      drawMenu(p, g);
      tiles = new Map(g.photos.map((photo, i) => [photo.id, tile(p, s, photo, i + 1)]));
      const jumps = p.el("[data-jumps]");
      for (const a of $$("a", jumps)) a.remove();
      const sections: HTMLElement[] = [];
      for (const part of g.parts) {
        const photos = g.photos.filter((x) => x.part === part.id);
        const [first] = photos;
        if (!first) continue;
        const section = railSection(
          p,
          part,
          photos,
          photos.map((x) => tiles.get(x.id) as HTMLElement),
        );
        sections.push(section);
        jumps.append(jumpStop(section, part, first));
      }
      const timeline = p.el("[data-ptl]");
      timeline.dataset["caption"] = g.title;
      timeline.replaceChildren(...sections);
      jumps.hidden = sections.length < MIN_JUMPS;
      render();
    },
    render,
    jump(id) {
      const section = document.getElementById(id);
      if (!section || section.hidden) return;
      const top = headHeight() + stick.offsetHeight + JUMP_GAP_PX;
      scrollTo({ top: section.getBoundingClientRect().top + scrollY - top, behavior: "smooth" });
    },
  };
};
