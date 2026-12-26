// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The toolbar over a page's photos (PageToolbar.astro), shared by albums, Lab projects and the
 * client portal: the search box, the Filter menu's tags, Sort, the row of active tags, the count
 * and the "Jump to" line. It keeps what is on and tells the page on every change; the page lays
 * its photos out again and gives back what shows. Tags in one facet widen, facets narrow.
 *
 * @module
 */

import { $, $$, focusLost } from "./dom";

/** The sorts the toolbar offers. */
type ToolbarSort = "oldest" | "newest" | "az";

/** What is on: the search's words (lower case), the tags by facet, and the sort. */
export interface ToolbarState {
  words: string;
  filters: Record<string, Set<string>>;
  sort: ToolbarSort;
}

/** What a change was: the search, a tag, Sort or Clear. */
export type ToolbarChange = "words" | "filter" | "sort" | "clear";

/** One tag of a facet in the Filter menu, with how many photos have it. */
interface ToolbarValue {
  readonly value: string;
  readonly label: string;
  readonly n: number;
}

/** One stop on the "Jump to" line. */
export interface Jump {
  readonly id: string;
  readonly label: string;
  /** When the stop starts, after its label, such as the time of its first photo. */
  readonly at?: string | undefined;
}

/** A toolbar, wired. */
export interface Toolbar {
  readonly state: ToolbarState;
  /**
   * Shows how many photos show and the stops of the page as it is laid out now.
   *
   * @param count The count's words.
   * @param shown How many show: none shows the "No photos match" line.
   */
  show(count: string, shown: number, jumps: readonly Jump[]): void;
  /** Whether any tag or the search is on. */
  on(): boolean;
  /** Offers Sort, or takes it away (the map has no order). */
  sortable(yes: boolean): void;
  /**
   * Fills the Filter menu's tags for pages laid out in the browser. A facet left out keeps its
   * tags; one with no tags hides, and so does the menu when none has any. Tags that are on and
   * still offered stay on.
   */
  setFacets(values: Readonly<Record<string, readonly ToolbarValue[]>>): void;
  /** Puts a facet's tags on, in place of those that were, and tells the page. */
  set(facet: string, values: readonly string[]): void;
  /** Takes everything off and sorts oldest first again, without telling the page. */
  reset(): void;
}

/** The fewest stops worth a "Jump to" line. */
const MIN_JUMPS = 3;

/** A tag's name, from its button in the Filter menu. */
const nameOf = (b: HTMLElement): string => b.firstChild?.textContent?.trim() ?? "";

/**
 * Wires a toolbar.
 *
 * @param root The toolbar (`[data-toolbar]`).
 * @param changed Called with what is on after each change, and what the change was.
 * @param line Where the count and the "Jump to" line are, when not in the toolbar itself.
 */
export const initToolbar = (
  root: HTMLElement,
  changed: (state: ToolbarState, what: ToolbarChange) => void,
  line: ParentNode = root,
): Toolbar => {
  /** The words on an active tag's button, with `{name}`. */
  const remove = root.dataset["remove"] ?? "{name}";
  const facets = $$("[data-facet]", root).map((f) => f.dataset["facet"] as string);
  const empty = (): ToolbarState["filters"] =>
    Object.fromEntries(facets.map((f) => [f, new Set<string>()]));
  const state: ToolbarState = { words: "", filters: empty(), sort: "oldest" };
  const input = $<HTMLInputElement>("[data-tb-search] input", root) as HTMLInputElement;
  const select = $<HTMLSelectElement>("[data-tb-sort]", root);
  const on = (): boolean =>
    state.words !== "" || Object.values(state.filters).some((s) => s.size > 0);

  /** The menu's tags pressed or not, the badge and the row of active tags. */
  const draw = (): void => {
    const active: HTMLButtonElement[] = [];
    for (const b of $$<HTMLButtonElement>(".cg-pop .chip", root)) {
      const pressed = state.filters[b.dataset["f"] as string]?.has(b.dataset["v"] as string);
      b.setAttribute("aria-pressed", String(Boolean(pressed)));
      if (!pressed) continue;
      const off = document.createElement("button");
      off.type = "button";
      off.className = "chip";
      off.setAttribute("aria-pressed", "true");
      off.dataset["off"] = "";
      off.dataset["f"] = b.dataset["f"];
      off.dataset["v"] = b.dataset["v"];
      const x = document.createElement("b");
      x.setAttribute("aria-hidden", "true");
      x.textContent = "×";
      off.append(nameOf(b), x);
      off.setAttribute("aria-label", remove.replace("{name}", nameOf(b)));
      active.push(off);
    }
    const badge = $("[data-tb-badge]", root) as HTMLElement;
    badge.hidden = active.length === 0;
    badge.textContent = String(active.length);
    const row = $("[data-tb-active]", root) as HTMLElement;
    row.hidden = active.length === 0;
    row.replaceChildren(...active);
  };

  const change = (what: ToolbarChange): void => {
    draw();
    changed(state, what);
    // A tag or Clear that went away with its own press: the keyboard goes on from the filters.
    if ((what !== "filter" && what !== "clear") || !focusLost()) return;
    ($("[data-tb-active] .chip", root) ?? $("[data-tb-filter] summary", root))?.focus({
      preventScroll: true,
    });
  };

  input.addEventListener("input", () => {
    state.words = input.value.trim().toLowerCase();
    change("words");
  });
  $("[data-tb-search]", root)?.addEventListener("submit", (e) => e.preventDefault());
  select?.addEventListener("change", () => {
    state.sort = select.value as ToolbarSort;
    change("sort");
  });
  // The Filter menu closes on Escape, its button taking focus back, and on a click outside it.
  const menu = $<HTMLDetailsElement>("[data-tb-filter]", root);
  root.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !menu?.open) return;
    // The key is spent here: the cook dock under the page stays open.
    e.preventDefault();
    menu.open = false;
    $("summary", menu)?.focus();
  });
  document.addEventListener("click", (e) => {
    if (menu?.open && !menu.contains(e.target as Node)) menu.open = false;
  });
  root.addEventListener("click", (e) => {
    const target = e.target as Element;
    if (target.closest("[data-tb-clear]")) {
      state.filters = empty();
      state.words = "";
      input.value = "";
      change("clear");
      return;
    }
    const tag = target.closest<HTMLElement>("button[data-f][data-v]");
    if (!tag) return;
    const set = state.filters[tag.dataset["f"] as string] as Set<string>;
    const v = tag.dataset["v"] as string;
    if (!set.delete(v)) set.add(v);
    change("filter");
  });
  root.hidden = false;

  return {
    state,
    on,
    show(count, shown, jumps) {
      ($("[data-tb-count]", line) as HTMLElement).textContent = count;
      ($("[data-tb-pop-count]", root) as HTMLElement).textContent = count;
      ($("[data-tb-empty]", root) as HTMLElement).hidden = shown > 0;
      const nav = $("[data-tb-jumps]", line) as HTMLElement;
      nav.hidden = jumps.length < MIN_JUMPS;
      const label = nav.firstElementChild as HTMLElement;
      nav.replaceChildren(
        label,
        ...jumps.map((j) => {
          const a = document.createElement("a");
          a.href = `#${j.id}`;
          a.dataset["jump"] = j.id;
          a.textContent = j.label;
          if (j.at !== undefined) {
            const at = document.createElement("i");
            at.textContent = j.at;
            a.append(" ", at);
          }
          return a;
        }),
      );
    },
    sortable(yes) {
      const box = $("[data-tb-sort-box]", root);
      if (box) box.hidden = !yes;
    },
    setFacets(values) {
      for (const box of $$("[data-facet]", root)) {
        const f = box.dataset["facet"] as string;
        const list = values[f];
        if (!list) continue;
        // A Set can drop the value a loop is on: the loop goes on with the next one.
        const chosen = state.filters[f] as Set<string>;
        for (const v of chosen) if (!list.some((x) => x.value === v)) chosen.delete(v);
        ($("[data-chips]", box) as HTMLElement).replaceChildren(
          ...list.map((v) => {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "chip";
            b.dataset["f"] = f;
            b.dataset["v"] = v.value;
            const n = document.createElement("i");
            n.textContent = String(v.n);
            b.append(`${v.label} `, n);
            return b;
          }),
        );
        box.hidden = list.length === 0;
      }
      ($("[data-tb-filter]", root) as HTMLElement).hidden = $$("[data-facet]", root).every(
        (b) => b.hidden,
      );
      draw();
    },
    set(facet, values) {
      state.filters[facet] = new Set(values);
      change("filter");
    },
    reset() {
      state.filters = empty();
      state.words = "";
      state.sort = "oldest";
      input.value = "";
      if (select) select.value = "oldest";
      draw();
    },
  };
};
