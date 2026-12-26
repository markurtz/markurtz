// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A map of places in the browser, shared by Studio's map, a country's and a place's page, an
 * album's Map view and the client portal's: places too close to tell apart on screen share one
 * pin, which zooms in when tapped until they separate; Zoom back out returns. The pins take one
 * Tab stop, and the arrow keys move between them. Zooming doesn't animate for anyone who asks for
 * less motion.
 *
 * @module
 */

import { $, $$, reducedMotion } from "./dom";
import { uiText } from "./strings";

const SVG = "http://www.w3.org/2000/svg";
/** Pins closer than this on screen, in pixels, share one. */
const NEAR = 26;
const R = 10;

type View = [number, number, number, number];

const parse = (s: string | undefined): View => (s ?? "0 0 1 1").split(" ").map(Number) as View;

/** Where a pin sits on the map. */
const at = (el: SVGElement): [number, number] => [Number(el.dataset["x"]), Number(el.dataset["y"])];

/** Puts a pin in place, at the map's scale. */
const place = (el: SVGElement, x: number, y: number, k: number): void =>
  el.setAttribute("transform", `translate(${x} ${y}) scale(${k})`);

/** The event a page sends a map's figure after it turns pins off or on, to have them grouped again. */
export const MAP_REDRAW = "smap:redraw";

/** Whether a pin is one the page's filters have turned off. */
const off = (pin: Element): boolean => pin.classList.contains("is-off");

/** What stops each wired map's listeners, by its figure. */
const STOPS = new WeakMap<HTMLElement, AbortController>();

/** Wires one map. */
const initOne = (fig: HTMLElement): void => {
  const svg = $<SVGSVGElement>("svg", fig) as SVGSVGElement;
  const layer = $<SVGGElement>(".smap-pins", fig) as SVGGElement;
  const pins = $$<SVGAElement>(".smap-pin", fig);
  const out = $<HTMLButtonElement>("[data-map-out]", fig);
  const home = parse(fig.dataset["view"]);
  let view: View = [...home];
  const uses = $$<SVGUseElement>("[data-map-marker] use", svg);
  // The marker's copies sit a set number of screen pixels apart along its nib, at any zoom.
  const nib = (k: number): void => {
    for (const u of uses) {
      const t = Number(u.dataset["t"]) * 0.7 * k;
      u.setAttribute("transform", `translate(${t.toFixed(3)} ${(-t).toFixed(3)})`);
    }
  };

  /** The pins and groups showing, which the keyboard steps through. */
  const shownPins = (): SVGElement[] =>
    $$<SVGElement>(".smap-pin:not([display])", layer).filter((p) => !off(p));

  /** Where the pin last focused sat, for the focus to come back near it. */
  let last: [number, number] | undefined;
  layer.addEventListener("focusin", (e) => {
    if (e.target instanceof SVGElement && e.target.dataset["x"]) last = at(e.target);
  });

  const draw = (): void => {
    // The pin that has the focus may be redrawn as a group or split, and Zoom back out may hide:
    // the focus then moves to the pin nearest where it was.
    const focused = document.activeElement as SVGElement | HTMLElement | null;
    const fromOut = focused !== null && focused === out;
    const onPin = focused !== null && layer.contains(focused);
    // From Zoom back out, the pin nearest the one last focused.
    const keep = onPin ? at(focused as SVGElement) : fromOut ? last : undefined;
    svg.setAttribute("viewBox", view.join(" "));
    const k = view[2] / (svg.clientWidth || 1200);
    nib(k);
    for (const g of $$(".smap-group", layer)) g.remove();
    // Greedy grouping by distance on screen, largest first; a pin the filters turned off joins none.
    const left = pins.filter((p) => !off(p));
    const groups: SVGAElement[][] = [];
    while (left.length > 0) {
      const first = left.shift() as SVGAElement;
      const [x, y] = at(first);
      const near = left.filter((p) => {
        const [px, py] = at(p);
        return Math.hypot(px - x, py - y) / k < NEAR;
      });
      for (const p of near) left.splice(left.indexOf(p), 1);
      groups.push([first, ...near]);
    }
    for (const group of groups) {
      if (group.length === 1) {
        const p = group[0] as SVGAElement;
        p.removeAttribute("display");
        place(p, ...at(p), k);
        continue;
      }
      for (const p of group) p.setAttribute("display", "none");
      const pts = group.map(at);
      const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
      const cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
      // A pin with no album adds none to the count. `data-albums` holds what a pin counts, each
      // once: album slugs on the site's maps, photo ids on a client gallery's.
      const albums = new Set(
        group.flatMap((p) => (p.dataset["albums"] ?? "").split(" ").filter(Boolean)),
      );
      const g = document.createElementNS(SVG, "g");
      g.setAttribute("class", "smap-pin smap-group");
      g.setAttribute("role", "button");
      g.setAttribute("aria-label", uiText("map.group", { n: group.length }));
      g.dataset["x"] = String(cx);
      g.dataset["y"] = String(cy);
      const circle = document.createElementNS(SVG, "circle");
      circle.setAttribute("r", String(R + 3));
      const text = document.createElementNS(SVG, "text");
      text.setAttribute("dy", "3.5");
      text.textContent = String(albums.size);
      g.append(circle, text);
      place(g, cx, cy, k);
      g.addEventListener("click", () => zoomTo(pts));
      g.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          zoomTo(pts);
        }
      });
      layer.append(g);
    }
    // One Tab stop for every pin; the arrow keys move between them.
    const stops = shownPins();
    let stop = stops[0];
    if (keep) {
      const gap = (p: SVGElement): number => Math.hypot(at(p)[0] - keep[0], at(p)[1] - keep[1]);
      stop = stops.reduce((a, b) => (gap(b) < gap(a) ? b : a), stop as SVGElement);
    }
    for (const p of stops) p.setAttribute("tabindex", p === stop ? "0" : "-1");
    if (out) out.hidden = view.join() === home.join();
    // Only a focus the redraw took away moves: Zoom back out keeps it while it still shows.
    if ((onPin && !layer.contains(document.activeElement)) || (fromOut && out?.hidden))
      stop?.focus();
  };

  /** The zoom running, if any: a new one takes over from where it has got to. */
  let frame = 0;
  const go = (to: View): void => {
    cancelAnimationFrame(frame);
    const from = [...view] as View;
    if (reducedMotion()) {
      view = to;
      draw();
      return;
    }
    const t0 = performance.now();
    const step = (now: number): void => {
      const f = Math.min(1, (now - t0) / 450);
      const e = 1 - (1 - f) ** 3;
      view = from.map((v, i) => v + ((to[i] as number) - v) * e) as View;
      svg.setAttribute("viewBox", view.join(" "));
      nib(view[2] / (svg.clientWidth || 1200));
      if (f < 1) frame = requestAnimationFrame(step);
      else draw();
    };
    frame = requestAnimationFrame(step);
  };

  const zoomTo = (pts: readonly [number, number][]): void => {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const aspect = home[2] / home[3];
    let w = Math.max((Math.max(...xs) - Math.min(...xs)) * 2.2, 6);
    let h = Math.max((Math.max(...ys) - Math.min(...ys)) * 2.2, 6 / aspect);
    if (w / h > aspect) h = w / aspect;
    else w = h * aspect;
    const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
    const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
    go([cx - w / 2, cy - h / 2, w, h]);
  };

  layer.addEventListener("keydown", (e) => {
    if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].includes(e.key)) return;
    const stops = shownPins();
    const i = stops.indexOf(document.activeElement as SVGElement);
    if (i < 0) return;
    e.preventDefault();
    const next =
      stops[
        (i + (e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1) + stops.length) %
          stops.length
      ];
    stops[i]?.setAttribute("tabindex", "-1");
    next?.setAttribute("tabindex", "0");
    next?.focus();
  });
  out?.addEventListener("click", () => go([...home]));
  // The map is drawn again at each new width, also in a hidden tab once it shows; a map a tab band
  // has taken away stops listening.
  const stopped = new AbortController();
  STOPS.set(fig, stopped);
  stopped.signal.addEventListener("abort", () => cancelAnimationFrame(frame));
  const redraw = (): void => {
    if (fig.isConnected) draw();
    else stopped.abort();
  };
  if (typeof ResizeObserver === "function") {
    const watch = new ResizeObserver(redraw);
    watch.observe(svg);
    stopped.signal.addEventListener("abort", () => watch.disconnect());
  } else addEventListener("resize", redraw, { signal: stopped.signal });
  document.addEventListener("astro:after-swap", redraw, { signal: stopped.signal });
  fig.addEventListener(MAP_REDRAW, redraw, { signal: stopped.signal });
  draw();
};

/**
 * Stops a map that is about to leave the page: its size watcher, its page listener and a zoom on
 * its way. A page that redraws its map calls this before it takes the old one away.
 *
 * @param fig The map's figure.
 */
export const teardownMap = (fig: HTMLElement): void => STOPS.get(fig)?.abort();

/** Wires every map on the page, each once. */
export const initMaps = (): void => {
  for (const fig of $$("[data-map]")) {
    if (fig.dataset["mapWired"] !== undefined) continue;
    fig.dataset["mapWired"] = "";
    initOne(fig);
  }
};
