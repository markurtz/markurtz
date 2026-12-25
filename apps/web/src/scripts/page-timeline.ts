// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A page's timeline with its toolbar: on every search, filter or sort the page is laid out again
 * by the same compose() the build used, and its photos, films and blocks, each drawn once by the
 * build, move into their new rows. A photo the filters leave out, or a block tied to one, leaves
 * the page (and the viewer's set). Sorted A to Z the page is one flat grid. On the map the filters
 * hide the places with nothing left to show.
 *
 * @module
 */

import { compose, type ComposeItem, type Row } from "@markurtz/content/compose";
import type { PageLayout } from "@markurtz/content/schema";
import { railLabel, railSub, type RailWords } from "../lib/page-rows";
import { $, $$ } from "./dom";
import { initJumps } from "./jumps";
import { MAP_REDRAW } from "./map";
import { sizeBlocks } from "./page-grid";
import { initToolbar, type ToolbarState } from "./toolbar";

/** What the build gives the page, as JSON beside its timeline. */
export interface PageData {
  readonly layout: PageLayout;
  readonly items: readonly ComposeItem[];
  readonly words: RailWords & {
    /** The count with nothing on, with `{total}`. */
    readonly countAll: string;
    /** The count with nothing on, for one photo. */
    readonly countOne: string;
    /** The count with something on, with `{shown}` and `{total}`. */
    readonly countOf: string;
  };
  /** Each place on the page's map, by its pin's label, and the photos taken there. */
  readonly places: Readonly<Record<string, readonly (number | string)[]>>;
}

/** Fills a template's `{name}` slots. */
const fill = (text: string, values: Record<string, string | number>): string =>
  text.replace(/\{(\w+)\}/g, (m, name: string) => String(values[name] ?? m));

/** A rail row's section, made like the build's. */
const newRow = (id: string): HTMLElement => {
  const section = document.createElement("section");
  section.className = "rail ptl-m";
  section.id = id;
  section.dataset["moment"] = "";
  const h = document.createElement("h2");
  h.className = "rail-y ptl-y";
  const box = document.createElement("div");
  box.className = "pg-box";
  section.append(h, box);
  return section;
};

/**
 * Wires one page's timeline to its toolbar.
 *
 * @param ptl The timeline (`[data-page-timeline]`), with its data inside.
 * @returns Lays the page out for a state, for tests.
 */
export const initPageTimeline = (ptl: HTMLElement): ((state: ToolbarState) => void) => {
  const data = JSON.parse(
    ($("script[data-page-data]", ptl) as HTMLElement).textContent ?? "{}",
  ) as PageData;
  const panel = ptl.closest("[data-page-panels]") ?? document;
  const bar = $("[data-toolbar]", panel) as HTMLElement;
  // Every cell and row the build drew, by its key.
  const cells = new Map($$("[data-cell]", ptl).map((c) => [c.dataset["cell"] as string, c]));
  const rows = new Map($$("section[data-moment]", ptl).map((r) => [r.id, r]));
  const pins = $$<SVGElement>(".smap-pin[data-label]", panel);
  const places = $$("li[data-label]", panel);
  const maps = $$("[data-map]", panel);

  const draw = (row: Row, flat: boolean): HTMLElement => {
    const section = rows.get(row.id) ?? newRow(row.id);
    rows.set(row.id, section);
    const label = railLabel(row, data.words);
    const sub = railSub(row, data.words);
    // A written page's rows have no rail label: their headings are the sections' own.
    const h = $("h2.rail-y", section);
    if (h) {
      h.hidden = flat;
      const small =
        sub === undefined
          ? []
          : [Object.assign(document.createElement("small"), { textContent: sub })];
      h.replaceChildren(label, ...small);
    }
    section.setAttribute("aria-label", label);
    const box = $(".pg-box", section) as HTMLElement;
    let ul = $("ul.pgrid", box);
    if (!ul) {
      ul = document.createElement("ul");
      ul.className = "gallery pgrid";
      ul.setAttribute("role", "list");
      box.append(ul);
    }
    ul.replaceChildren(
      ...row.cells.flatMap((c) => {
        const key = c.kind === "item" ? `i:${c.item.id}` : `b:${c.block.id}`;
        const cell = cells.get(key);
        if (!cell) return [];
        // A sort can give a cell another width than the build drew it at.
        cell.className = cell.className.replace(/\bpg-[1-3]\b/, `pg-${c.width}`);
        return [cell];
      }),
    );
    return section;
  };

  const layOut = (state: ToolbarState): void => {
    const filters = Object.fromEntries(
      Object.entries(state.filters).map(([f, on]) => [f, [...on]]),
    );
    const laid = compose(data.layout, data.items, {
      sort: state.sort,
      filters,
      words: state.words,
    });
    ptl.classList.toggle("ptl--flat", laid.flat);
    const drawn = laid.rows.map((r) => draw(r, laid.flat));
    ptl.replaceChildren($("script[data-page-data]", ptl) as HTMLElement, ...drawn);
    sizeBlocks(ptl);
    const shown = new Set(laid.items.map((i) => i.id));
    for (const [label, ids] of Object.entries(data.places)) {
      const off = !ids.some((id) => shown.has(id));
      for (const pin of pins)
        if (pin.dataset["label"] === label) pin.classList.toggle("is-off", off);
      for (const li of places) if (li.dataset["label"] === label) li.hidden = off;
    }
    // The map groups and steps through only the pins still on.
    for (const fig of maps) fig.dispatchEvent(new Event(MAP_REDRAW));
    toolbar.show(
      toolbar.on()
        ? fill(data.words.countOf, { shown: laid.shown, total: laid.total })
        : laid.total === 1
          ? data.words.countOne
          : fill(data.words.countAll, { total: laid.total }),
      laid.shown,
      laid.flat ? [] : laid.rows.map((r) => ({ id: r.id, label: railLabel(r, data.words) })),
    );
    // The line's links are new: the mark for the part on screen follows them.
    initJumps();
  };

  const toolbar = initToolbar(bar, layOut);
  // Sort has no meaning on the map.
  const map = $("[data-panel='map']", panel);
  const tabs = (): void => toolbar.sortable(!map || !!map.hidden);
  new MutationObserver(tabs).observe(map ?? ptl, { attributes: true, attributeFilter: ["hidden"] });
  tabs();
  layOut(toolbar.state);
  return layOut;
};

/** Wires every page timeline that has a toolbar. */
export const initPageTimelines = (root: ParentNode = document): void => {
  for (const ptl of $$("[data-page-timeline]", root)) initPageTimeline(ptl);
};
