// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A gallery on its timeline. The gallery's page document is laid out by the same compose() as the
 * site's albums: a rail row per part of the day, a row per section placed by what it holds, and
 * text, notes and places beside the photos they are tied to, each as wide as the page says. Sorted
 * A to Z it is one grid of photos. Its top shows its covers (several cross-fade) in its layout,
 * and its intro reads as a welcome note under it. The "Jump to" line stays in view with how far
 * through the photos the page is, and every count keeps in step with the filters and the
 * selection.
 *
 * @module
 */

import {
  HDR_SIZE,
  HDR_THUMB_SIZE,
  type Gallery,
  type Photo,
} from "@markurtz/media-contract/gallery";
import {
  compose,
  sectionOf,
  type Cell,
  type ComposeItem,
  type Row,
} from "@markurtz/content/compose";
import { galleryItem } from "@markurtz/content/gallery";
import type { Block, GalleryPage } from "@markurtz/content/schema";
import { gridClass, ratioClass } from "../../lib/ratio";
import { $, $$ } from "../dom";
import { playSlides } from "../slides";
import { sizeBlocks } from "../page-grid";
import { anyOn, drawMenu, shown } from "./filter";
import type { Jump, Toolbar } from "../toolbar";
import { shortDay } from "../../lib/dates";
import { clock, image, type Portal } from "./page";
import { canShare, photoUrl, type Session } from "./session";
import { paragraphs } from "./words";

/** Wiggle room, in px, between the sticky line and the part it marks as in view. */
const IN_VIEW_PX = 60;
/** The gap, in px, left under the sticky line after a jump. */
const JUMP_GAP_PX = 12;
/** A page document with nothing in it: the gallery by its parts of the day. */
const NO_PAGE: GalleryPage = { flow: "time", sections: [], blocks: [] };

/** The gallery view. */
export interface Grid {
  /** Lays out the open gallery, then renders it. */
  layOut(s: Session): void;
  /** Brings every row, count, tile, tag and button in step with the sort, filters and selection. */
  render(): void;
  /** Brings the ticks, the selection's bar and its counts in step with the selection alone. */
  paint(): void;
  /** Scrolls to a row of the timeline, by its id. */
  jump(row: string): void;
}

/** The gallery's page document, which the Worker has checked; none lays it out by part. */
export const pageOf = (g: Gallery): GalleryPage => ({
  ...NO_PAGE,
  ...(g.page as Partial<GalleryPage> | undefined),
});

/**
 * An HDR photo's grid image: its HDR copy for HDR screens, its WebP for every other. The page
 * keeps it near its white, as every img is (01-base.css).
 */
const hdrPicture = (src: string, img: HTMLImageElement): HTMLPictureElement => {
  const picture = document.createElement("picture");
  const source = document.createElement("source");
  source.media = "(dynamic-range: high)";
  source.type = "image/jpeg";
  source.srcset = src;
  picture.append(source, img);
  return picture;
};

/** One photo's tile, the nth of its gallery. */
const tile = (p: Portal, s: Session, photo: Photo, n: number): HTMLElement => {
  const { title } = s.gallery;
  const li = p.tpl("tile");
  li.dataset["photo"] = photo.id;
  const a = $<HTMLAnchorElement>("a[data-lightbox]", li) as HTMLAnchorElement;
  a.href = photoUrl(s, photo.id, "web");
  a.dataset["full"] = photoUrl(s, photo.id, "web");
  // The viewer shows an HDR photo's HDR copy on an HDR screen, with the screen's whole headroom.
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
  a.append(photo.hdr ? hdrPicture(photoUrl(s, photo.id, HDR_THUMB_SIZE), img) : img);
  const pick = $<HTMLButtonElement>(".pick", li) as HTMLButtonElement;
  pick.hidden = p.isShare && !p.canDownload();
  pick.setAttribute("aria-label", p.t(film ? "pickFilm" : "pick", { n }));
  const share = $<HTMLButtonElement>("[data-photo-share]", li) as HTMLButtonElement;
  share.hidden = !canShare(p.state.session, 1);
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

/** Some towns as one line: "A", "A and B", "A, B, C". */
const townList = (p: Portal, towns: readonly string[]): string =>
  towns.join(towns.length === 2 ? ` ${p.t("and")} ` : ", ");

/** What the laid-out page needs besides the rows: its photos and words for places. */
interface Context {
  readonly p: Portal;
  readonly g: Gallery;
  readonly page: GalleryPage;
  readonly items: readonly ComposeItem[];
  readonly photos: ReadonlyMap<string, Photo>;
  readonly tiles: ReadonlyMap<string, HTMLElement>;
}

/** A place block. */
type PlaceBlock = Extract<Block, { type: "place" }>;

/**
 * The towns a place block names: the page's, the row's, a section's, or its own with their
 * countries and pins.
 */
const blockTowns = (
  c: Context,
  block: PlaceBlock,
  row: Row,
): {
  readonly name: string;
  readonly country?: string | undefined;
  readonly pin?: readonly [number, number] | undefined;
}[] => {
  const { places } = block;
  const townsOf = (ids: readonly (string | number)[]): { name: string }[] =>
    [...new Set(ids.flatMap((id) => c.photos.get(String(id))?.where ?? []))].map((name) => ({
      name,
    }));
  if (places === "page") return townsOf(c.g.photos.map((x) => x.id));
  if (places === "nearby")
    return townsOf(row.cells.flatMap((x) => (x.kind === "item" ? [x.item.id] : [])));
  if ("section" in places) {
    const owner = sectionOf(c.page.sections, c.items);
    return townsOf([...owner].flatMap(([id, s]) => (s === places.section ? [id] : [])));
  }
  return places.map((x) => ({ name: x.name, country: x.country, pin: x.pin }));
};

/** A text, note or place block's cell. */
const blockCell = (c: Context, block: Block, width: number, row: Row): HTMLElement => {
  const li = document.createElement("li");
  li.className = `cg-blk cg-blk--${block.type} pg-${width}`;
  li.dataset["block"] = block.id;
  const inner = document.createElement("div");
  inner.className = "cg-blk-in";
  if (block.type === "text" || block.type === "note") inner.append(...paragraphs(block.text));
  else if (block.type === "place") {
    const towns = blockTowns(c, block, row);
    const names = towns.map((x) => x.name);
    li.dataset["look"] = block.look;
    li.hidden = towns.length === 0;
    const route = block.look === "route-line" || block.look === "route-map";
    if (block.look === "text-card") {
      // A card lists its towns under a heading, as an album's does.
      const head = document.createElement("p");
      head.className = "cg-place-h";
      head.textContent = c.p.root.dataset[names.length > 1 ? "places" : "place"] ?? "";
      const list = document.createElement("ul");
      list.setAttribute("role", "list");
      list.append(
        ...names.map((name) => Object.assign(document.createElement("li"), { textContent: name })),
      );
      inner.append(head, list);
    } else {
      const line = document.createElement("p");
      line.className = "cg-place";
      line.textContent = route ? names.join(" → ") : townList(c.p, names);
      inner.append(line);
    }
    // A map look draws its towns on a small map once the map's outlines are here.
    if (block.look === "map-card" || block.look === "route-map") {
      inner.dataset["mapTowns"] = JSON.stringify(towns);
      if (route) inner.dataset["mapRoute"] = "";
    }
  }
  li.append(inner);
  return li;
};

/** A row's cells as list items: each photo's tile and each block, at their widths. */
const cellsOf = (c: Context, row: Row): HTMLElement[] =>
  row.cells.map((cell: Cell) => {
    if (cell.kind === "block") return blockCell(c, cell.block, cell.width, row);
    const li = c.tiles.get(String(cell.item.id)) as HTMLElement;
    const photo = c.photos.get(String(cell.item.id)) as Photo;
    li.className = `${ratioClass(photo.w / photo.h)} ${gridClass(photo.w / photo.h, cell.width)}`;
    return li;
  });

/** The photos a row shows, in time order. */
const rowPhotos = (c: Context, row: Row): Photo[] =>
  row.cells
    .flatMap((x) => (x.kind === "item" ? [c.photos.get(String(x.item.id)) as Photo] : []))
    .toSorted((a, b) => (a.taken < b.taken ? -1 : a.taken > b.taken ? 1 : 0));

/** A row's heading: a part's or section's title, else the parts a section spans. */
const rowTitle = (c: Context, row: Row): string | undefined => {
  const part = (id: string): string => c.g.parts.find((x) => x.id === id)?.title ?? "";
  if (row.kind === "group")
    return row.group && "part" in row.group
      ? part(row.group.part) || c.p.t("railRest")
      : row.id === "rest"
        ? c.p.t("railRest")
        : undefined;
  if (row.section.title) return row.section.title;
  const { first, last } = row.span ?? {};
  const from = first && "part" in first ? part(first.part) : "";
  const to = last && "part" in last ? part(last.part) : "";
  // A span with one end unnamed is named by the end that has a name, never "Ceremony to" nothing.
  if (!from || !to || from === to) return from || to || c.p.t("railRest");
  return c.p.t("span", { from, to });
};

/** One row of the timeline: its heading with its hours and what it holds, its words, its grid. */
const rowSection = (c: Context, row: Row, flat: boolean): HTMLElement => {
  const section = document.createElement("section");
  // A section's id is the page's to choose, so the timeline's own ids keep clear of the page's.
  section.id = `row-${row.id}`;
  section.dataset["row"] = row.id;
  if (row.kind === "section" && row.section.look) section.dataset["look"] = row.section.look;
  const title = flat ? undefined : rowTitle(c, row);
  section.className = title === undefined ? "cg-plain" : "rail ptl-m";
  const box = document.createElement("div");
  box.className = "pg-box";
  if (title !== undefined) {
    section.setAttribute("aria-label", title);
    const photos = rowPhotos(c, row);
    const h = document.createElement("h2");
    h.className = "rail-y ptl-y";
    h.append(title);
    const [first] = photos;
    if (first) {
      const hours = document.createElement("small");
      const from = clock(first.taken);
      const to = clock((photos.at(-1) as Photo).taken);
      hours.textContent = from === to ? from : c.p.t("span", { from, to });
      const sub = document.createElement("small");
      const towns = [...new Set(photos.flatMap((x) => x.where ?? []))];
      const n = photos.length;
      sub.textContent =
        towns.length > 0
          ? c.p.t(n === 1 ? "railPlacesOne" : "railPlaces", { n, places: townList(c.p, towns) })
          : c.p.t(n === 1 ? "onePhoto" : "railPhotos", { n });
      h.append(hours, sub);
    }
    section.append(h);
  }
  if (row.kind === "section" && row.section.text) {
    const words = document.createElement("div");
    words.className = "cg-words";
    words.append(...paragraphs(row.section.text));
    box.append(words);
  }
  if (row.cells.length > 0) {
    const ul = document.createElement("ul");
    ul.className = "gallery pgrid";
    ul.setAttribute("role", "list");
    ul.append(...cellsOf(c, row));
    box.append(ul);
  }
  section.append(box);
  return section;
};

/** A row's stop on the "Jump to" line, with the time of its first photo. */
const jumpStop = (section: HTMLElement, title: string, first: Photo | undefined): Jump => ({
  id: section.id,
  label: title,
  ...(first && { at: clock(first.taken) }),
});

/** How far down the sticky line sits, under the site's header. */
const headHeight = (): number => {
  const head = $(".site-head");
  return head && getComputedStyle(head).position === "sticky" ? head.offsetHeight : 0;
};

/** Wires the gallery view. */
export const makeGrid = (p: Portal, bar: Toolbar): Grid => {
  const { root, state } = p;
  const stick = p.el("[data-stick]");
  const timeline = p.el("[data-ptl]");
  /** The Timeline tab's panel, which the Map tab hides. */
  const panel = p.el("#timeline");
  let context: Context | undefined;
  let stopSlides: (() => void) | undefined;

  /**
   * Tells the styles how tall the sticky lines are, so each sticks below the one above it, and
   * gives each block as many of its grid's rows as its words need.
   */
  const measure = (): void => {
    root.style.setProperty("--cg-stick", `${headHeight()}px`);
    root.style.setProperty("--cg-line", `${stick.offsetHeight}px`);
    // Each block takes the grid rows its words need (scripts/page-grid.ts, shared with albums).
    sizeBlocks(timeline, ".cg-blk");
  };

  const follow = (): void => {
    // Under the Map tab the timeline is hidden: there is nothing to follow, and nothing to measure.
    if (!state.session || p.el("[data-view='gallery']").hidden || panel.hidden) return;
    const top = headHeight();
    stick.classList.toggle("is-stuck", stick.getBoundingClientRect().top <= top + 1);
    const line = top + stick.offsetHeight;
    const box = timeline.getBoundingClientRect();
    const done = (line - box.top) / Math.max(1, box.height - innerHeight / 2);
    p.el("[data-prog]").style.width = `${Math.min(1, Math.max(0, done)) * 100}%`;
    const current = $$("[data-row]", timeline).findLast(
      (s) => s.getBoundingClientRect().top <= line + IN_VIEW_PX,
    )?.id;
    for (const a of $$("[data-jump]", root)) {
      if (a.dataset["jump"] === current) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    }
  };

  /** A scroll is followed once a frame, however many scroll events the frame brings. */
  let waiting = false;
  const onScroll = (): void => {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => {
      waiting = false;
      follow();
    });
  };

  /** The words saying how many photos show. */
  const countText = (n: number, total: number): string => {
    if (anyOn(p)) return p.t("countOf", { shown: n, total });
    return n === 1 ? p.t("onePhoto") : p.t("photos", { n });
  };

  /** The timeline's rows for the sort and filters; gives a jump stop for each row with a heading. */
  const drawRows = (c: Context, visible: ReadonlySet<string>): Jump[] => {
    const laid = compose(c.page, c.items, {
      sort: state.view.sort,
      rail: { parts: c.g.parts.map((x) => x.id) },
      ...(anyOn(p) && { only: visible }),
    });
    const rows = laid.rows.map((row) => rowSection(c, row, laid.flat));
    timeline.replaceChildren(...rows);
    timeline.classList.toggle("is-flat", laid.flat);
    root.dispatchEvent(new CustomEvent("cg:drawn"));
    return laid.rows.flatMap((row, i) => {
      const title = rows[i]?.getAttribute("aria-label");
      return title ? [jumpStop(rows[i] as HTMLElement, title, rowPhotos(c, row)[0])] : [];
    });
  };

  const downloadLabel = (n: number): string =>
    n === 1 ? p.t("downloadOne") : p.t("downloadN", { n });

  const render = (): void => {
    const g = state.session?.gallery;
    /* v8 ignore if -- a guard; the page renders only with a gallery open */
    if (!g || !context) return;
    const { selected } = state;
    const visible = new Set(shown(p).map((x) => x.id));
    for (const id of selected) if (!visible.has(id)) selected.delete(id);
    const n = visible.size;
    const on = anyOn(p);
    const jumps = drawRows(context, visible);
    bar.show(countText(n, g.photos.length), n, jumps);
    // Download all is the one ready-made zip only for the whole gallery, unfiltered.
    p.el("[data-download-label]").textContent =
      state.session?.link.whole === true && !on ? p.t("downloadAll") : downloadLabel(n);
    const shareView = $("[data-share-view]", root);
    if (shareView) {
      // One photo left by the filters is "this photo", as its Download says "1 photo".
      p.el("[data-share-label]").textContent = !on
        ? p.t("share")
        : n === 1
          ? p.t("shareOne")
          : p.t("shareThese", { n });
      shareView.hidden = n === 0 || !canShare(state.session, on ? n : null);
    }
    p.el("[data-download-view]").hidden = n === 0 || !p.canDownload();
    // A view-only share link has no ticks to show, so no Select either.
    p.el("[data-select]").hidden = p.isShare && !p.canDownload();
    paint();
    measure();
    follow();
  };

  /** The selection alone: each tile's tick, and the bar at the foot of the window with its counts. */
  const paint = (): void => {
    /* v8 ignore if -- a guard; a tick is pressed only with a gallery open */
    if (!context) return;
    const { selected } = state;
    for (const [id, li] of context.tiles) {
      li.classList.toggle("is-sel", selected.has(id));
      $(".pick", li)?.setAttribute("aria-pressed", String(selected.has(id)));
    }
    root.classList.toggle("has-sel", selected.size > 0);
    // The selection lives in the dock at the foot of the window.
    p.el("[data-dock='pick']").hidden = selected.size === 0;
    document.documentElement.classList.toggle("has-dock", selected.size > 0);
    p.el("[data-sel-count]").textContent = p.t("selected", { n: selected.size });
    p.el("[data-sel-download]").hidden = !p.canDownload();
    // A share link's page has no Share.
    const selShare = $("[data-sel-share]");
    if (selShare) selShare.hidden = !canShare(state.session, selected.size);
    p.el("[data-sel-download-label]").textContent = downloadLabel(selected.size);
    keepRoom();
  };

  /** The selection's bar wraps on a phone, so the page keeps room for all of it (22-dock.css). */
  const keepRoom = (): void => {
    const pickBar = p.el("[data-dock='pick']").firstElementChild as HTMLElement;
    document.documentElement.style.setProperty("--dock-room", `${pickBar.offsetHeight}px`);
  };

  /** The top: its covers in its layout, the title and the line under it, and the welcome note. */
  const drawTop = (s: Session, page: GalleryPage): void => {
    const g = s.gallery;
    p.el("[data-title]").textContent = g.title;
    if (p.isShare) p.el("[data-trail]").textContent = p.t("trailShare", { title: g.title });
    const box = p.el("[data-view='gallery'] .media-hero");
    const layout = page.top?.layout ?? "behind";
    box.dataset["layout"] = layout;
    // The page's images are made here: an image with no address yet isn't valid HTML.
    // The Play button sits among the top's buttons, so it is found anywhere in the top.
    for (const old of [...$$(":scope > .cg-hero", box), ...$$(".cg-hero-play", box)]) old.remove();
    stopSlides?.();
    const covers = layout === "plain" ? [] : (page.top?.covers ?? [g.cover]).map(String);
    const heroes = covers.map((id, i) => {
      const hero = image(photoUrl(s, id, "web"), "", "cg-hero");
      if (i === 0) {
        hero.loading = "eager";
        hero.classList.add("is-on");
      }
      return hero;
    });
    box.prepend(...heroes);
    // Several covers play once over the first, as an album's do (scripts/slides.ts): each takes
    // a turn, waiting while the pointer or the keyboard is on the top or the gallery is put away.
    stopSlides = playSlides(box, heroes.slice(1));
    // A film's top plays its film in the viewer.
    const film = g.photos.find((x) => x.id === covers[0])?.film;
    if (layout === "film" && film) {
      const play = document.createElement("button");
      play.type = "button";
      play.className = "btn btn--primary cg-hero-play";
      play.dataset["heroPlay"] = covers[0];
      play.textContent = p.t("playFilm", { duration: film.duration });
      $(".cg-acts", box)?.prepend(play);
    }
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
    const intro = p.el("[data-intro]");
    intro.hidden = !page.intro;
    ($("[data-intro-words]", intro) as HTMLElement).replaceChildren(
      ...(page.intro ? paragraphs(page.intro) : []),
    );
  };

  // The timeline drawn while hidden (a town picked on the map filters it under the Map tab) has
  // no sizes to measure: its blocks and the bar's height are measured when it shows again.
  new MutationObserver(() => {
    if (panel.hidden) return;
    measure();
    follow();
  }).observe(panel, { attributes: true, attributeFilter: ["hidden"] });

  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", () => {
    measure();
    // A turned phone wraps the bar differently.
    keepRoom();
  });

  return {
    layOut(s) {
      const g = s.gallery;
      const page = pageOf(g);
      drawTop(s, page);
      drawMenu(p, g, bar);
      context = {
        p,
        g,
        page,
        items: g.photos.map(galleryItem),
        photos: new Map(g.photos.map((x) => [x.id, x])),
        tiles: new Map(g.photos.map((photo, i) => [photo.id, tile(p, s, photo, i + 1)])),
      };
      timeline.dataset["caption"] = g.title;
      render();
    },
    render,
    paint,
    jump(id) {
      const section = document.getElementById(id);
      if (!section) return;
      const top = headHeight() + stick.offsetHeight + JUMP_GAP_PX;
      scrollTo({ top: section.getBoundingClientRect().top + scrollY - top, behavior: "smooth" });
    },
  };
};
