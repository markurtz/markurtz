// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Studio's tag filter: choosing a tag swaps the album timeline for the photos that carry it,
 * grouped by album. The tag sits in the address beside the list's other filters, so a link opens
 * the same view, and those filters (region, year, words) narrow the tag's albums as they narrow
 * the timeline. Without JavaScript the menu stays out of sight and a photo's tag link lands on the
 * tag's photos by its fragment instead (11-studio.css).
 *
 * @module
 */

import { $, $$ } from "./dom";
import { matches } from "./list";
import { uiText } from "./strings";

/** Wires the tag filter, when the page has one. */
export const initTagFilter = (): void => {
  const list = $("[data-list]");
  const results = $("[data-tag-results]");
  if (!list || !results) return;
  const count = $("[data-count]", list);
  const empty = $("[data-empty]", list);
  const menu = $<HTMLSelectElement>("select[name=tag]", list);
  // The list's filter groups, by their params (ListTemplate writes them).
  const keys = new Set(
    $$("[data-filters] [data-param]", list).map((b) => b.dataset["param"] as string),
  );
  const show = (params: URLSearchParams): HTMLElement | undefined => {
    const value = params.get("tag") ?? "";
    let n = 0;
    let on: HTMLElement | undefined;
    for (const set of $$("[data-tag]", results)) {
      const hit = set.dataset["tag"] === value;
      set.classList.toggle("is-on", hit);
      if (!hit) continue;
      on = set;
      for (const g of $$("[data-album]", set)) {
        g.hidden = !matches(g, params, keys);
        if (!g.hidden) n += $$("li", g).length;
      }
    }
    list.classList.toggle("is-tagged", Boolean(on));
    // A tag the menu no longer offers leaves the whole list, with the menu on "All tags".
    if (menu && menu.selectedIndex < 0) menu.value = "";
    if (!on) return undefined;
    const tag = on.dataset["name"] ?? value;
    if (count) count.textContent = uiText(n === 1 ? "tags.countOne" : "tags.count", { n, tag });
    if (empty) empty.hidden = n > 0;
    return on;
  };
  list.addEventListener("list:apply", (e) =>
    show((e as CustomEvent<{ params: URLSearchParams }>).detail.params),
  );
  const first = show(new URLSearchParams(location.search));
  // A photo's tag link names the tag's photos by fragment; the timeline above them is gone now.
  if (first && location.hash === `#${first.id}`) first.scrollIntoView({ block: "start" });
};
