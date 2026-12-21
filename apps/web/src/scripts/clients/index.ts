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
 * galleries. This file opens links and sends each click to the part that answers it: filter.ts,
 * grid.ts, share.ts and links.ts, and map.ts once a map shows.
 *
 * @module
 */

import type { Sort } from "@markurtz/page-format/compose";
import { $, $$, closest } from "../dom";
import { anyOn, clearAll, noFilters, shown, toggle, type Facet } from "./filter";
import { makeGrid, type Grid } from "./grid";
import { copyLink, countLinks, deleteLink, showLinks } from "./links";
import { findPortal, focusLost, type Portal } from "./page";
import { isToken, openSession, type Session } from "./session";
import { initDownloads, openDownloads } from "./download";
import { downloadEach, downloadShown, makeSheet, type Sheet } from "./share";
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
    cover: g.cover,
    ...(g.deliveries.length > 1 ? { last: g.deliveries.at(-1)?.date as string } : {}),
  });
};

/** Opens a token's gallery. */
const open = async (
  p: Portal,
  grid: Grid,
  token: string,
  { isNew = false }: { isNew?: boolean } = {},
): Promise<void> => {
  // A sheet or a viewer left open belongs to the gallery before.
  for (const d of $$<HTMLDialogElement>("dialog[open]")) d.close();
  p.show("loading");
  let s: Session | undefined;
  try {
    s = await openSession(token);
  } catch {
    p.show("retry");
    p.el("[data-retry]").addEventListener("click", () => void open(p, grid, token, { isNew }), {
      once: true,
    });
    return;
  }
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
  p.state.sort = "oldest";
  p.el<HTMLSelectElement>("[data-sort]").value = "oldest";
  clearAll(p);
  const first = !p.isShare && remember(token, s) && isNew;
  p.show("gallery");
  showTabs(p, s);
  grid.layOut(s);
  if (first) p.toast(p.t("stored"));
  void countLinks(p, s);
};

/** Whether a gallery has a town on its map: Timeline and Map show as tabs only then. */
const hasMap = ({ gallery: g }: Session): boolean =>
  g.photos.some((x) => x.where !== undefined && g.places?.[x.where] !== undefined);

/** Shows the Timeline and Map tabs for a gallery with a map; one without shows its timeline. */
const showTabs = (p: Portal, s: Session): void => {
  const on = hasMap(s);
  p.el("[data-cg-tabs]").hidden = !on;
  if (!on) {
    p.el("#timeline").hidden = false;
    p.el("[data-map-panel]").hidden = true;
  }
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
};

/** Shows one town's photos on the timeline, from the map. */
const showTown = (p: Portal, grid: Grid, town: string): void => {
  p.state.filters.where = new Set([town]);
  grid.render();
  p.el("#timeline-tab").click();
  p.el("#timeline-tab").focus({ preventScroll: true });
  grid.jump("timeline");
};

/** The client page decides what to show from its address and what this browser remembers. */
const route = async (p: Portal, grid: Grid): Promise<void> => {
  const token = location.hash.slice(1);
  if (isToken(token)) {
    await open(p, grid, token, { isNew: true });
    return;
  }
  const saved = loadSaved();
  if (saved.length === 0) p.show("none");
  else if (saved.length === 1) await open(p, grid, (saved[0] as Saved).token);
  else location.replace(p.root.dataset["studio"] ?? "/studio/");
};

/** After a tag or Clear that went away with its own press, the keyboard goes on from the filters. */
const toFilter = (p: Portal): void => {
  if (!focusLost()) return;
  ($("[data-active] .chip", p.root) ?? p.el("[data-filter] summary")).focus({
    preventScroll: true,
  });
};

/** What each button and link does, by the selector it matches; the first match answers. */
const actions = (
  p: Portal,
  grid: Grid,
  sheet: Sheet | undefined,
): [string, (b: HTMLElement, s: Session) => void][] => {
  const { state } = p;
  return [
    ["[data-town]", (b) => showTown(p, grid, b.dataset["town"] as string)],
    [
      "[data-clear]",
      () => {
        clearAll(p);
        grid.render();
        toFilter(p);
      },
    ],
    [
      ".chip",
      (b) => {
        toggle(p, b.dataset["f"] as Facet, b.dataset["v"] as string);
        grid.render();
        toFilter(p);
      },
    ],
    [
      ".pick",
      (b) => {
        const id = (b.closest("[data-photo]") as HTMLElement).dataset["photo"] as string;
        if (!state.selected.delete(id)) state.selected.add(id);
        grid.render();
      },
    ],
    [
      "[data-sel-clear]",
      () => {
        state.selected.clear();
        grid.render();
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
    ["[data-sel-download]", (_, s) => downloadEach(p, s, [...state.selected])],
    ["[data-share-view]", () => sheet?.open(anyOn(p) ? shown(p).map((x) => x.id) : null)],
    ["[data-download-view]", (_, s) => void downloadShown(p, s)],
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
        // A film filtered off the timeline comes back, so the viewer has it to play.
        const find = () =>
          $<HTMLElement>(`[data-photo="${b.dataset["heroPlay"]}"] a[data-lightbox]`);
        if (!find()) {
          clearAll(p);
          grid.render();
        }
        find()?.click();
      },
    ],
  ];
};

/** Wires the portal, if this page is it. */
export const initClients = (): void => {
  const p = findPortal(noFilters());
  if (!p) return;
  const { root, state, isShare } = p;
  const grid = makeGrid(p);
  const sheet = isShare ? undefined : makeSheet(p);
  const inGallery = actions(p, grid, sheet);
  initDownloads();

  p.el("[data-cg-search]").addEventListener("submit", (e) => e.preventDefault());
  p.el<HTMLInputElement>("#cg-q").addEventListener("input", (e) => {
    state.words = (e.target as HTMLInputElement).value.trim().toLowerCase();
    grid.render();
  });
  p.el<HTMLSelectElement>("[data-sort]").addEventListener("change", (e) => {
    state.sort = (e.target as HTMLSelectElement).value as Sort;
    grid.render();
  });
  // Each drawing of the timeline, and the Map tab showing, draws the maps that show.
  root.addEventListener("cg:drawn", () => void drawMaps(p));
  new MutationObserver(() => void drawMaps(p)).observe(p.el("[data-map-panel]"), {
    attributeFilter: ["hidden"],
  });
  document.addEventListener("click", (e) => {
    // A click outside the open Filter menu closes it.
    const menu = $<HTMLDetailsElement>("[data-filter]", root);
    if (menu?.open && !menu.contains(e.target as Node)) menu.open = false;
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
  root.addEventListener("keydown", (e) => {
    const menu = p.el<HTMLDetailsElement>("[data-filter]");
    if (e.key !== "Escape" || !menu.open) return;
    menu.open = false;
    $("summary", menu)?.focus();
  });
  addEventListener("hashchange", () => {
    if (!isShare && isToken(location.hash.slice(1))) void route(p, grid);
  });

  if (isShare) void open(p, grid, location.pathname.split("/")[2] ?? "");
  else void route(p, grid);
};
