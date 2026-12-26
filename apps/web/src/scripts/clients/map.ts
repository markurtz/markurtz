// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A gallery's Map tab, and the small maps of its place blocks: the site's own drawing of the world
 * (src/lib/map-shapes.ts) with a pin for each town its showing photos were taken in, at town level.
 * The outlines come from the site (/studio/clients/countries.json) only when a map first shows.
 * Tapping a pin, or a town in the list under the map, shows that town's photos on the timeline;
 * pins too close to tell apart share one that zooms in (src/scripts/map.ts).
 *
 * @module
 */

import type { Gallery, Photo, Pin } from "@markurtz/media-contract/gallery";
import {
  BLOCK_SPAN,
  countryPaths,
  fit,
  project,
  type Outline,
  type View,
} from "../../lib/map-shapes";
import { $, $$ } from "../dom";
import { initMaps, teardownMap } from "../map";
import type { Portal } from "./page";

const SVG = "http://www.w3.org/2000/svg";
/** The width the map is simplified for, in pixels. */
const PX = 1200;
/** A pin's radius, at the map's scale. */
const R = 10;

/** The outlines, asked for once. */
let outlines: Promise<readonly Outline[]> | undefined;

/** Forgets the outlines asked for, so the next map asks again (for tests). */
export const resetOutlines = (): void => {
  outlines = undefined;
};

/** The country outlines, from the site; a failed answer is asked for again next time. */
const loadOutlines = (url: string): Promise<readonly Outline[]> => {
  outlines ??= fetch(url).then(async (res) => {
    if (!res.ok) throw new Error(`countries: ${res.status}`);
    return (await res.json()) as Outline[];
  });
  outlines.catch(() => (outlines = undefined));
  return outlines;
};

/** An SVG element with its attributes. */
const svgEl = <K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Readonly<Record<string, string>> = {},
): SVGElementTagNameMap[K] => {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

/** A view as the viewBox attribute writes it. */
const box = (view: View): string => view.map((v) => v.toFixed(2)).join(" ");

/** The land for a view: every country faint, the parts with a pin tinted. */
const land = (
  all: readonly Outline[],
  view: View,
  towns: readonly { readonly pin: Pin; readonly country?: string | undefined }[],
): SVGGElement => {
  const visited = new Map<string, Pin[]>();
  for (const t of towns)
    if (t.country) visited.set(t.country, [...(visited.get(t.country) ?? []), t.pin]);
  const g = svgEl("g", { class: "smap-land", "aria-hidden": "true" });
  for (const path of countryPaths(view, PX, visited, all))
    g.append(svgEl("path", { class: path.visited ? "smap-c smap-c--on" : "smap-c", d: path.d }));
  return g;
};

/** One town on the map: its name, pin, country and the photos showing from it. */
interface MapTown {
  readonly name: string;
  readonly pin: Pin;
  readonly country?: string | undefined;
  readonly photos: readonly string[];
}

/** The towns the showing photos were taken in that have a pin, in the order they first show. */
export const townsOf = (g: Gallery, photos: readonly Photo[]): MapTown[] => {
  const out = new Map<string, MapTown>();
  for (const photo of photos) {
    const town = photo.where === undefined ? undefined : g.places?.[photo.where];
    if (!town || photo.where === undefined) continue;
    const had = out.get(photo.where);
    out.set(photo.where, {
      name: photo.where,
      pin: town.pin,
      country: town.country,
      photos: [...(had?.photos ?? []), photo.id],
    });
  }
  return [...out.values()];
};

/** How many times the Map tab's map has been asked for: only the newest request draws. */
let drawn = 0;

/** Takes the Map tab's map away, stopped first, so it leaves no listener behind. */
const dropMap = (panel: HTMLElement): void => {
  const old = $("[data-map]", panel);
  if (!old) return;
  teardownMap(old);
  old.remove();
};

/**
 * Draws the Map tab for the photos showing: the map with a pin per town and the list of towns.
 *
 * @param p The portal.
 * @param g The open gallery.
 * @param photos The photos the filters and search leave.
 */
export const drawMap = async (p: Portal, g: Gallery, photos: readonly Photo[]): Promise<void> => {
  const panel = p.el("[data-map-panel]");
  const towns = townsOf(g, photos);
  const list = p.el("[data-towns]");
  list.replaceChildren(
    ...towns.map((t) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip";
      b.dataset["town"] = t.name;
      b.textContent = p.t(t.photos.length === 1 ? "railPlacesOne" : "railPlaces", {
        n: t.photos.length,
        places: t.name,
      });
      li.append(b);
      return li;
    }),
  );
  const turn = ++drawn;
  dropMap(panel);
  if (towns.length === 0) return;
  let all: readonly Outline[];
  try {
    all = await loadOutlines(p.root.dataset["countries"] ?? "");
  } catch {
    return;
  }
  // A newer drawing took over while the outlines were on their way: this one is left undrawn.
  if (turn !== drawn) return;
  const fig = p.tpl("map");
  const view = fit(
    towns.map((t) => t.pin),
    2,
  );
  fig.dataset["view"] = box(view);
  const svg = $<SVGSVGElement>("svg", fig) as SVGSVGElement;
  svg.setAttribute("viewBox", box(view));
  svg.setAttribute("aria-label", p.t("mapLabel"));
  const k = view[2] / PX;
  const pins = svgEl("g", { class: "smap-pins" });
  for (const t of towns) {
    const [x, y] = project(t.pin);
    const a = svgEl("a", {
      class: "smap-pin",
      href: "#timeline",
      "data-x": x.toFixed(2),
      "data-y": y.toFixed(2),
      // The shared map script (scripts/map.ts) counts a merged pin by this list, each id once:
      // album slugs on the site's maps, the town's photo ids here.
      "data-albums": t.photos.join(" "),
      "data-town": t.name,
      "aria-label":
        t.photos.length === 1
          ? p.t("mapPinOne", { place: t.name })
          : p.t("mapPin", { place: t.name, n: t.photos.length }),
      transform: `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${k.toFixed(4)})`,
    });
    const text = svgEl("text", { dy: "3.5" });
    text.textContent = String(t.photos.length);
    a.append(svgEl("circle", { r: String(R) }), text);
    pins.append(a);
  }
  svg.replaceChildren(land(all, view, towns), pins);
  panel.prepend(fig);
  initMaps();
};

/**
 * Draws the small maps of the place blocks showing, each fitted to its towns, with a line between
 * them for a route.
 */
export const drawBlockMaps = async (p: Portal, g: Gallery, root: ParentNode): Promise<void> => {
  // Taken at once, so a second call while the outlines load draws none of them twice.
  const boxes = $$("[data-map-towns]", root).filter((el) => el.dataset["mapDrawn"] === undefined);
  for (const el of boxes) el.dataset["mapDrawn"] = "";
  if (boxes.length === 0) return;
  let all: readonly Outline[];
  try {
    all = await loadOutlines(p.root.dataset["countries"] ?? "");
  } catch {
    for (const el of boxes) delete el.dataset["mapDrawn"];
    return;
  }
  for (const el of boxes) {
    // A town added by hand brings its own pin and country; the others are the gallery's.
    const named = JSON.parse(el.dataset["mapTowns"] ?? "[]") as {
      name: string;
      country?: string;
      pin?: Pin;
    }[];
    const towns = named.flatMap(({ name, country, pin }) => {
      const town = g.places?.[name];
      const at = pin ?? town?.pin;
      return at ? [{ pin: at, country: country ?? town?.country }] : [];
    });
    if (towns.length === 0) continue;
    const view = fit(
      towns.map((t) => t.pin),
      3 / 2,
      BLOCK_SPAN,
    );
    const k = view[2] / PX;
    const svg = svgEl("svg", {
      class: "cg-blk-map",
      viewBox: box(view),
      "aria-hidden": "true",
      preserveAspectRatio: "xMidYMid meet",
    });
    const pts = towns.map((t) => project(t.pin));
    const marks = svgEl("g", { class: "smap-pins" });
    if (el.dataset["mapRoute"] !== undefined && pts.length > 1)
      marks.append(
        svgEl("polyline", {
          class: "cg-route",
          points: pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" "),
          "vector-effect": "non-scaling-stroke",
        }),
      );
    for (const [x, y] of pts)
      marks.append(
        svgEl("circle", {
          class: "cg-dot",
          r: String(R / 2),
          transform: `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${k.toFixed(4)})`,
        }),
      );
    svg.append(land(all, view, towns), marks);
    el.prepend(svg);
  }
};
