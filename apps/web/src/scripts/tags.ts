// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Studio's tag filter: choosing a tag swaps the album timeline for the photos that carry it,
 * grouped by album. The tag sits in the address beside the region, so a link opens the same view.
 *
 * @module
 */

import { $, $$ } from "./dom";
import { uiText } from "./strings";

/** Wires the tag filter, when the page has one. */
export const initTagFilter = (): void => {
  const list = $("[data-list]");
  const results = $("[data-tag-results]");
  if (!list || !results) return;
  const count = $("[data-count]", list);
  const show = (params: URLSearchParams): void => {
    const value = params.get("tag") ?? "";
    const region = params.get("region");
    let n = 0;
    let name = "";
    for (const block of $$("[data-tag]", results)) {
      const on = block.dataset["tag"] === value;
      block.hidden = !on;
      if (!on) continue;
      name = block.dataset["name"] ?? value;
      for (const g of $$("[data-region]", block)) {
        g.hidden = Boolean(region) && g.dataset["region"] !== region;
        if (!g.hidden) n += $$("li", g).length;
      }
    }
    const tagged = Boolean(name);
    list.classList.toggle("is-tagged", tagged);
    if (tagged && count)
      count.textContent = uiText(n === 1 ? "tags.countOne" : "tags.count", { n, tag: name });
  };
  list.addEventListener("list:apply", (e) =>
    show((e as CustomEvent<{ params: URLSearchParams }>).detail.params),
  );
  show(new URLSearchParams(location.search));
};
