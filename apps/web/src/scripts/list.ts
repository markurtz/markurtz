// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The shared list template: search, filters and `?year=` in the address. Without JavaScript every
 * item shows and the search box submits to the same page.
 *
 * @module
 */

import { $, $$, closest, ownClick } from "./dom";
import { syncJumps } from "./jumps";
import { uiText } from "./strings";
import { fitTimeline, spanLabel, type Priority, type Row } from "../lib/timeline";

/** Every filter pill: the switch's sections and the topics in the rows under it. */
const PILLS = ".seg a, .seg-row a";

/**
 * The query's filters: only parameters named after one of the list's facets, so a shared link's
 * `utm_source`, `fbclid` or `gclid` doesn't hide every item.
 *
 * @param keys The facet names the list's filter pills set, such as `section` and `sub`.
 */
export const facetsOf = (
  params: URLSearchParams,
  keys: ReadonlySet<string>,
): (readonly [string, string])[] => [...params].filter(([k]) => keys.has(k));

/**
 * The words the count line uses for the current query.
 *
 * @param names Each pill's own words by `param=value`, so the line says "Professional" rather than
 *   "section professional"; a facet with no pill falls back to its name and value.
 */
export const describe = (
  params: URLSearchParams,
  keys: ReadonlySet<string>,
  names: ReadonlyMap<string, string> = new Map(),
): string[] => {
  const q = (params.get("q") ?? "").trim().toLowerCase();
  const y = params.get("year") ?? "";
  const facets = facetsOf(params, keys);
  return [
    ...facets.map(([k, v]) => names.get(`${k}=${v}`) ?? `${k} ${v.replace(/-/g, " ")}`),
    y && uiText("list.yearPart", { year: y }),
    q && `“${q}”`,
  ].filter((p): p is string => Boolean(p));
};

/** Whether one item matches the query. */
export const matches = (
  item: HTMLElement,
  params: URLSearchParams,
  keys: ReadonlySet<string>,
): boolean => {
  const q = (params.get("q") ?? "").trim().toLowerCase();
  const y = params.get("year") ?? "";
  const facets = facetsOf(params, keys);
  return (
    (!q || (item.dataset["text"] ?? "").includes(q)) &&
    (!y || item.dataset["year"] === y) &&
    facets.every(([k, v]) => (item.getAttribute(`data-f-${k}`) ?? "").split(" ").includes(v))
  );
};

/** An item's sub-group rank, when it has one (`data-sr`). */
const rankOf = (el: HTMLElement): number | undefined =>
  el.dataset["sr"] === undefined ? undefined : Number(el.dataset["sr"]);

/**
 * Fits a priority timeline again to the items a filter left, by the same rules as the build: the
 * shown items move into fresh year groups, each in its fitted rows (a group with sub-groups in one
 * block of rows under its heading for each sub-group still shown), and the hidden ones wait in a
 * holder outside them.
 *
 * @param box The timeline's container.
 * @param items Every item, in the order the page drew them.
 */
export const refitTimeline = (box: HTMLElement, items: readonly HTMLElement[]): void => {
  const shown = items
    .filter((el) => !el.hidden)
    .toSorted(
      (a, b) =>
        Number(b.dataset["year"]) - Number(a.dataset["year"]) ||
        (rankOf(a) ?? -1) - (rankOf(b) ?? -1),
    );
  const names = box.dataset["names"]
    ? (JSON.parse(box.dataset["names"]) as Record<string, string>)
    : undefined;
  const holder = document.createElement("ul");
  holder.hidden = true;
  for (const el of items) if (el.hidden) holder.append(el);
  /** A list of rows' items, each with its width and its place in date order among them. */
  const rowsList = (rows: readonly Row[]): HTMLUListElement => {
    const ul = document.createElement("ul");
    ul.className = "view view--priority";
    ul.setAttribute("role", "list");
    const byDate = rows.flatMap((r) => r.ids).toSorted((a, b) => a - b);
    for (const r of rows)
      r.ids.forEach((id, k) => {
        const el = shown[id] as HTMLElement;
        el.dataset["w"] = String(r.widths[k]);
        el.dataset["o"] = String(byDate.indexOf(id));
        ul.append(el);
      });
    return ul;
  };
  const sections = fitTimeline(
    shown.map((el) => ({
      year: Number(el.dataset["year"]),
      priority: Number(el.dataset["p"] ?? 1) as Priority,
      sub: rankOf(el),
    })),
  ).map((g) => {
    const section = document.createElement("section");
    const label = spanLabel(
      g.from,
      g.to,
      uiText(names ? "list.joinedNames" : "list.joined", { from: "{from}", to: "{to}" }),
      names,
    );
    section.className = g.parts ? "rail rail--subs" : "rail";
    section.id = `y-${g.to}`;
    section.dataset["group"] = "";
    section.setAttribute("aria-label", label);
    const h = document.createElement("h2");
    h.className = "rail-y";
    h.textContent = label;
    section.append(h);
    if (!g.parts) section.append(rowsList(g.rows));
    for (const p of g.parts ?? []) {
      const part = document.createElement("div");
      part.className = "rail-sub";
      part.dataset["part"] = "";
      const ul = rowsList(p.rows);
      const sub = (ul.firstElementChild as HTMLElement).dataset["sub"];
      if (sub) {
        const h3 = document.createElement("h3");
        h3.className = "rail-s";
        h3.textContent = sub;
        part.append(h3);
      }
      part.append(ul);
      section.append(part);
    }
    return section;
  });
  box.replaceChildren(...sections, holder);
};

/** Wires the list on this page, if it has one. */
export const initList = (): void => {
  const list = $("[data-list]");
  if (!list) return;
  list.dataset["enhanced"] = "";
  const noun = list.dataset["noun"] ?? "items";
  const one = list.dataset["one"] ?? noun;
  const items = $$("[data-item]", list);
  const input = $<HTMLInputElement>("#q", list);
  const year = $<HTMLSelectElement>("#year", list);
  const count = $("[data-count]", list);
  const empty = $("[data-empty]", list);
  // Every filter pill has its param (ListTemplate writes it).
  const keys = new Set($$(PILLS, list).flatMap((a) => a.dataset["param"] ?? []));
  // A pill's words without its count.
  const names = new Map(
    $$(PILLS, list)
      .filter((a) => a.dataset["param"])
      .map((a) => [
        `${a.dataset["param"]}=${a.dataset["value"]}`,
        [...a.childNodes]
          .filter((n) => n.nodeName !== "I")
          .map((n) => n.textContent)
          .join("")
          .trim(),
      ]),
  );
  // A page's own menus in the toolbar, such as Studio's tags, each kept in the address by its name.
  const extra = $$<HTMLSelectElement>("select[data-extra]", list);

  const apply = (): void => {
    const params = new URLSearchParams(location.search);
    const facets = facetsOf(params, keys);
    if (input && document.activeElement !== input) input.value = params.get("q") ?? "";
    if (year) year.value = params.get("year") ?? "";
    const parts = describe(params, keys, names);
    const narrowed = parts.length > 0;
    list.classList.toggle("is-narrowed", narrowed);
    let shown = 0;
    for (const el of items) {
      const ok = matches(el, params, keys);
      el.hidden = !ok;
      if (ok) shown++;
    }
    const timeline = $("[data-ptl]", list);
    if (timeline) refitTimeline(timeline, items);
    for (const ul of $$("[data-group] > ul, [data-part] > ul", list))
      ul.hidden = !$$("[data-item]", ul).some((li) => !li.hidden);
    // A sub-group with nothing shown hides with its heading, as a group does.
    for (const sub of $$("[data-part]", list))
      sub.hidden = $$(":scope > ul", sub).every((ul) => ul.hidden);
    for (const g of $$("[data-group]", list))
      g.hidden = $$(":scope > ul, :scope > [data-part]", g).every((el) => el.hidden);
    if (count) {
      const words = { n: shown, noun: shown === 1 ? one : noun };
      count.textContent = narrowed
        ? uiText("list.countFor", { ...words, parts: parts.join(", ") })
        : uiText("countPlain" in list.dataset ? "list.countPlain" : "list.count", words);
    }
    // A section's row of topics opens under the switch while that section is chosen.
    for (const row of $$(".seg-row", list)) {
      const open = params.get("section") === row.dataset["for"];
      row.toggleAttribute("data-open", open);
      row.inert = !open;
    }
    if (empty) empty.hidden = shown > 0;
    syncJumps();
    for (const a of $$(PILLS, list)) {
      const p = a.dataset["param"];
      const on = p ? params.get(p) === a.dataset["value"] : !facets.length;
      if (on) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    }
    for (const sel of extra) sel.value = params.get(sel.name) ?? "";
    // A page's own views (Studio's tag filter) follow the same address.
    list.dispatchEvent(new CustomEvent("list:apply", { detail: { params, shown } }));
  };

  const go = (params: URLSearchParams): void => {
    const qs = params.toString();
    history.replaceState(null, "", qs ? `?${qs}` : location.pathname);
    apply();
  };

  list.addEventListener("click", (e) => {
    const pill = closest(e, `${PILLS}, [data-clear]`);
    // A pill is a link: a click that asks for a new tab opens its filtered page there.
    if (!pill || ownClick(e)) return;
    e.preventDefault();
    const param = pill.dataset["param"];
    if (pill.hasAttribute("data-clear") || !param) {
      go(new URLSearchParams());
      return;
    }
    // The switch holds one filter at a time; choosing the active one again clears it.
    const params = new URLSearchParams(location.search);
    const on = params.get(param) === pill.dataset["value"];
    if (pill.dataset["parent"]) {
      // A sub-label narrows within its section, which stays chosen.
      params.delete(param);
      params.set("section", pill.dataset["parent"]);
    } else for (const k of keys) params.delete(k);
    // Every filter pill has its value (ListTemplate writes both).
    if (!on) params.set(param, pill.dataset["value"] as string);
    go(params);
  });
  $("[data-search]", list)?.addEventListener("submit", (e) => e.preventDefault());
  const set = (key: string, value: string): void => {
    const params = new URLSearchParams(location.search);
    if (value) params.set(key, value);
    else params.delete(key);
    go(params);
  };
  input?.addEventListener("input", () => set("q", input.value.trim()));
  year?.addEventListener("change", () => set("year", year.value));
  for (const sel of extra) sel.addEventListener("change", () => set(sel.name, sel.value));
  apply();
};
