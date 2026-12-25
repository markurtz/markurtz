// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The client portal (ClientPortal.astro). A client link is `/studio/clients/#<token>`: the token stays
 * after `#`, so it never reaches a server log, and is sent once to the client Worker, which checks
 * it and answers with the gallery as that link sees it and a cookie that lets its photos load as
 * plain images. A share link is `/s/<token>` and opens the same page with every way to share
 * taken away.
 *
 * `/studio/clients/` with no link says to open the one I sent; with one gallery saved on this
 * browser, it opens that gallery; with several, it goes to Studio, which lists them under Your
 * galleries. This file opens links and sends each click to the part that answers it: the toolbar
 * (scripts/toolbar.ts, matched by filter.ts), grid.ts, share.ts and links.ts, and map.ts once a
 * map shows.
 *
 * @module
 */

import { $, $$, closest } from "../dom";
import { initToolbar, type Toolbar } from "../toolbar";
import { sizeBlocks } from "../page-grid";
import { anyOn, shown, type Filters } from "./filter";
import { makeGrid, pageOf, type Grid } from "./grid";
import { copyLink, countLinks, deleteLink, showLinks } from "./links";
import { findPortal, focusLost, type Portal } from "./page";
import { canShare, isToken, openSession, type Session } from "./session";
import { initDownloads, openDownloads } from "./download";
import { downloadSelected, downloadShown, makeSheet, type Sheet } from "./share";
import { forget, loadSaved, save, type Saved } from "./store";

/** The page every refused link lands on. */
const EXPIRED = "/link-expired/";

/** Remembers an opened client link on this browser. Gives whether its gallery is new here. */
const remember = (token: string, s: Session): boolean => {
  const g = s.gallery;
  return save({
    token,
    link: s.link.id,
    gallery: g.id,
    title: g.title,
    ...(g.place ? { place: g.place } : {}),
    date: g.date,
    count: g.photos.length,
    // The first of the top's covers is the gallery's picture wherever it is listed.
    cover: String(pageOf(g).top?.covers?.[0] ?? g.cover),
    ...(g.deliveries.length > 1 ? { last: g.deliveries.at(-1)?.date as string } : {}),
  });
};

/** How long typing in the search box rests before the gallery is laid out again, in ms. */
const TYPING_PAUSE = 400;

/** Counts the openings, so an answer that comes after a newer opening began is dropped. */
let opening = 0;

/** The opening that failed last, which Retry starts again. */
let failed: { readonly token: string; readonly isNew: boolean } | undefined;

/** Opens a token's gallery. */
const open = async (
  p: Portal,
  grid: Grid,
  bar: Toolbar,
  token: string,
  { isNew = false }: { isNew?: boolean } = {},
): Promise<void> => {
  // A sheet or a viewer left open belongs to the gallery before.
  for (const d of $$<HTMLDialogElement>("dialog[open]")) d.close();
  p.show("loading");
  // A second link pasted while this one loads starts its own opening: only the latest is shown.
  const mine = (opening += 1);
  failed = undefined;
  let s: Session | undefined;
  try {
    s = await openSession(token);
  } catch {
    if (mine !== opening) return;
    failed = { token, isNew };
    p.show("retry");
    return;
  }
  if (mine !== opening) return;
  if (!s) {
    if (!p.isShare) forget(loadSaved().find((x) => x.token === token)?.gallery ?? "");
    location.replace(EXPIRED);
    return;
  }
  // The token leaves the address bar once its gallery is open, so it isn't left on screen or in
  // history. Until then it stays, so a page that couldn't load can be loaded again.
  if (location.hash.slice(1) === token) history.replaceState(null, "", location.pathname);
  p.state.session = s;
  p.state.selected.clear();
  bar.reset();
  const first = !p.isShare && remember(token, s) && isNew;
  p.show("gallery");
  showTabs(p, s, bar);
  grid.layOut(s);
  if (first) p.toast(p.t("stored"));
  // Links you've made, for a link that may make some.
  const links = $<HTMLElement>("[data-open-links]", p.root);
  if (links) links.hidden = !canShare(s, 1) && !canShare(s, null);
  void countLinks(p, s);
};

/** Whether a gallery has a town on its map: Timeline and Map show as tabs only then. */
const hasMap = ({ gallery: g }: Session): boolean =>
  g.photos.some((x) => x.where !== undefined && g.places?.[x.where] !== undefined);

/**
 * Shows the Timeline and Map tabs for a gallery with a map; one without shows its timeline, with
 * the tabs put back on Timeline so they agree with the panels when a gallery with a map opens next.
 * Sort goes while the map shows, on a page loaded at the map too.
 */
const showTabs = (p: Portal, s: Session, bar: Toolbar): void => {
  const on = hasMap(s);
  p.el("[data-cg-tabs]").hidden = !on;
  if (!on) {
    p.el("#timeline").hidden = false;
    p.el("[data-map-panel]").hidden = true;
    for (const [id, picked] of [
      ["#timeline-tab", true],
      ["#map-tab", false],
    ] as const) {
      const tab = $(id, p.root);
      tab?.setAttribute("aria-selected", String(picked));
      if (tab) tab.tabIndex = picked ? 0 : -1;
    }
  }
  bar.sortable(!mapShows(p));
};

/** Whether the Map tab is the one showing. */
const mapShows = (p: Portal): boolean =>
  !p.el("[data-cg-tabs]").hidden && !p.el("[data-map-panel]").hidden;

/** Draws the map, and the small maps of the place blocks, for what shows now. */
const drawMaps = async (p: Portal): Promise<void> => {
  const g = p.state.session?.gallery;
  const needed = mapShows(p) || $("[data-map-towns]", p.el("[data-ptl]")) !== null;
  if (!g || !needed) return;
  const { drawBlockMaps, drawMap } = await import("./map");
  if (mapShows(p)) await drawMap(p, g, shown(p));
  await drawBlockMaps(p, g, p.el("[data-ptl]"));
  // A small map makes its block taller: the blocks take their grid rows again.
  sizeBlocks(p.el("[data-ptl]"), ".cg-blk");
};

/** Shows one town's photos on the timeline, from the map. */
const showTown = (p: Portal, grid: Grid, bar: Toolbar, town: string): void => {
  bar.set("where", [town]);
  p.el("#timeline-tab").click();
  p.el("#timeline-tab").focus({ preventScroll: true });
  grid.jump("timeline");
};

/** The client page decides what to show from its address and what this browser remembers. */
const route = async (p: Portal, grid: Grid, bar: Toolbar): Promise<void> => {
  const token = location.hash.slice(1);
  if (isToken(token)) {
    await open(p, grid, bar, token, { isNew: true });
    return;
  }
  const saved = loadSaved();
  if (saved.length === 0) p.show("none");
  else if (saved.length === 1) await open(p, grid, bar, (saved[0] as Saved).token);
  else location.replace(p.root.dataset["studio"] ?? "/studio/");
};

/** After a tag or Clear that went away with its own press, the keyboard goes on from the filters. */
const toFilter = (p: Portal): void => {
  if (!focusLost()) return;
  ($("[data-tb-active] .chip", p.root) ?? p.el("[data-tb-filter] summary")).focus({
    preventScroll: true,
  });
};

/** What each button and link does, by the selector it matches; the first match answers. */
const actions = (
  p: Portal,
  grid: Grid,
  bar: Toolbar,
  sheet: Sheet | undefined,
): [string, (b: HTMLElement, s: Session) => void][] => {
  const { state } = p;
  return [
    ["[data-town]", (b) => showTown(p, grid, bar, b.dataset["town"] as string)],
    [
      ".pick",
      (b) => {
        const id = (b.closest("[data-photo]") as HTMLElement).dataset["photo"] as string;
        if (!state.selected.delete(id)) state.selected.add(id);
        grid.paint();
      },
    ],
    [
      "[data-sel-clear]",
      () => {
        state.selected.clear();
        grid.paint();
        p.keepFocus();
      },
    ],
    [
      "[data-select]",
      (b) => {
        // Select shows every photo's tick, for picking without hovering.
        const on = b.getAttribute("aria-pressed") !== "true";
        b.setAttribute("aria-pressed", String(on));
        p.root.classList.toggle("is-picking", on);
      },
    ],
    ["[data-sel-share]", () => sheet?.open([...state.selected])],
    ["[data-sel-download]", (b, s) => downloadSelected(p, s, b, [...state.selected])],
    ["[data-share-view]", () => sheet?.open(anyOn(p) ? shown(p).map((x) => x.id) : null)],
    ["[data-download-view]", (b, s) => downloadShown(p, s, b)],
    ["[data-open-links]", (_, s) => void showLinks(p, s)],
    [
      "[data-to-gallery]",
      () => {
        p.show("gallery");
        grid.render();
        p.el("[data-open-links]").focus({ preventScroll: true });
      },
    ],
    ["[data-copy-link]", (b) => void copyLink(p, b)],
    ["[data-delete-link]", (b, s) => void deleteLink(p, s, b)],
    ["[data-jump]", (b) => grid.jump(b.dataset["jump"] as string)],
    [
      "[data-hero-play]",
      (b) => {
        // The film plays from the timeline: from the Map tab, the timeline shows first.
        if (mapShows(p)) p.el("#timeline-tab").click();
        // A film filtered off the timeline comes back, so the viewer has it to play.
        const find = () =>
          $<HTMLElement>(`[data-photo="${b.dataset["heroPlay"]}"] a[data-lightbox]`);
        if (!find()) {
          bar.reset();
          grid.render();
        }
        find()?.click();
      },
    ],
  ];
};

/** Wires the portal, if this page is it. */
export const initClients = (): void => {
  const p = findPortal();
  if (!p) return;
  const { root, state, isShare } = p;
  // The grid is made next; the toolbar tells it each change from then on.
  let grid: Grid | undefined;
  let typing: ReturnType<typeof setTimeout> | undefined;
  const bar = initToolbar(
    p.el("[data-toolbar]"),
    (_, what) => {
      clearTimeout(typing);
      // Each key would lay the whole gallery out again: the layout waits for a pause in typing.
      if (what === "words") {
        typing = setTimeout(() => grid?.render(), TYPING_PAUSE);
        return;
      }
      grid?.render();
      if (what === "filter" || what === "clear") toFilter(p);
    },
    p.el("[data-stick]"),
  );
  state.view = bar.state as typeof bar.state & { filters: Filters };
  p.el<HTMLInputElement>("#cg-q").setAttribute("list", "cg-tags");
  const shownGrid = makeGrid(p, bar);
  grid = shownGrid;
  const sheet = isShare ? undefined : makeSheet(p);
  const inGallery = actions(p, shownGrid, bar, sheet);
  initDownloads();
  // One Retry handler, which starts the opening that failed last: a second failure adds no second.
  p.el("[data-retry]").addEventListener("click", () => {
    if (failed) void open(p, shownGrid, bar, failed.token, { isNew: failed.isNew });
  });

  // Each drawing of the timeline, and the Map tab showing, draws the maps that show.
  root.addEventListener("cg:drawn", () => void drawMaps(p));
  // The map has no order, so Sort goes while it shows.
  new MutationObserver(() => {
    bar.sortable(!mapShows(p));
    void drawMaps(p);
  }).observe(p.el("[data-map-panel]"), { attributeFilter: ["hidden"] });
  document.addEventListener("click", (e) => {
    // A photo's share and download buttons are also copied into the photo viewer, outside the portal.
    const share = closest(e, "[data-photo-share]");
    if (share && state.session) sheet?.open([share.dataset["photo"] as string]);
    const download = closest(e, "[data-photo-dl]");
    if (download && state.session) openDownloads(p, state.session, download);
  });
  root.addEventListener("click", (e) => {
    const b = closest(e, "button, a");
    if (!b) return;
    const act = inGallery.find(([selector]) => b.matches(selector))?.[1];
    if (!act || !state.session) return;
    if (b.matches("a")) e.preventDefault();
    act(b, state.session);
  });
  addEventListener("hashchange", () => {
    if (!isShare && isToken(location.hash.slice(1))) void route(p, shownGrid, bar);
  });

  if (isShare) void open(p, shownGrid, bar, location.pathname.split("/")[2] ?? "");
  else void route(p, shownGrid, bar);
};
