// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The shared list template: search, sort and filters, all kept in the address (`q`, `sort`, and
 * each filter's param once per chosen value). Picks in one filter group widen the list, picks
 * across groups narrow it. Each sort regroups the items down the rail under its own headings and
 * rebuilds the jump row from them; a priority timeline fits its rows again. Without JavaScript
 * every item shows in the opening sort and the search box submits to the same page.
 *
 * @module
 */

import { $, $$, closest, ownClick } from "./dom";
import { initJumps } from "./jumps";
import { uiText } from "./strings";
import { fitTimeline, MIN_JUMPS, spanLabel, type Priority, type Row } from "../lib/timeline";

/** One sort as the template writes it: its key on each item, its name in the address, its words. */
export interface SortInfo {
  readonly id: string;
  readonly name: string;
  readonly phrase: string;
  readonly subs: boolean;
  readonly time: boolean;
  /** Its groups' headings, by number. */
  readonly names: Readonly<Record<string, string>>;
}

/** How long the address waits after the last key typed in the search box, in milliseconds. */
const TYPING_PAUSE = 400;

/** An item's place under one sort: its group and its rank within it. */
export const keyOf = (el: HTMLElement, id: string): [group: number, rank: number] => {
  const [g = "0", r = "0"] = (el.getAttribute(`data-k-${id}`) ?? "").split(" ");
  return [Number(g), Number(r)];
};

/** A group's anchor, as the template writes it: a year's `y-2024`, any other's `g-` and its words. */
export const groupId = (label: string): string =>
  /^\d{4}$/.test(label)
    ? `y-${label}`
    : `g-${label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")}`;

/**
 * The query's filters, by param: only params of the list's filter groups, so a shared link's
 * `utm_source`, `fbclid` or `gclid` doesn't hide every item.
 */
export const facetsOf = (
  params: URLSearchParams,
  keys: ReadonlySet<string>,
): Map<string, string[]> => {
  const out = new Map<string, string[]>();
  for (const [k, v] of params) if (keys.has(k)) out.set(k, [...(out.get(k) ?? []), v]);
  return out;
};

/** Whether one item matches the query: its words, and some value in each chosen filter group. */
export const matches = (
  item: HTMLElement,
  params: URLSearchParams,
  keys: ReadonlySet<string>,
): boolean => {
  const q = (params.get("q") ?? "").trim().toLowerCase();
  if (q && !(item.dataset["text"] ?? "").includes(q)) return false;
  for (const [k, vs] of facetsOf(params, keys)) {
    const has = (item.getAttribute(`data-f-${k}`) ?? "").split(" ");
    if (!vs.some((v) => has.includes(v))) return false;
  }
  return true;
};

/** The items in a sort's order: group highest first, then sub-group when it keeps them, then rank. */
export const sortItems = (items: readonly HTMLElement[], sort: SortInfo): HTMLElement[] => {
  const sub = (el: HTMLElement): number => (sort.subs ? Number(el.dataset["sr"] ?? -1) : -1);
  return items.toSorted((a, b) => {
    const [ga, ra] = keyOf(a, sort.id);
    const [gb, rb] = keyOf(b, sort.id);
    return gb - ga || sub(a) - sub(b) || ra - rb;
  });
};

/** A group's section on the rail, with its heading. */
const section = (label: string, cls: string): HTMLElement => {
  const el = document.createElement("section");
  el.className = cls;
  el.id = groupId(label);
  el.dataset["group"] = "";
  el.setAttribute("aria-label", label);
  const h = document.createElement("h2");
  h.className = "rail-y";
  h.textContent = label;
  el.append(h);
  return el;
};

/**
 * Lays the shown items out again under one sort, one section per group, each in the list's own
 * view; the hidden ones wait in a holder outside them.
 *
 * @param view The list's view, whose class each group's list takes.
 */
export const regroup = (
  box: HTMLElement,
  items: readonly HTMLElement[],
  sort: SortInfo,
  view: string,
): void => {
  const holder = document.createElement("ul");
  holder.hidden = true;
  for (const el of items) if (el.hidden) holder.append(el);
  const out: HTMLElement[] = [];
  let last: number | undefined;
  let ul: HTMLUListElement | undefined;
  for (const el of sortItems(
    items.filter((i) => !i.hidden),
    sort,
  )) {
    const [g] = keyOf(el, sort.id);
    if (g !== last || !ul) {
      const s = section(sort.names[String(g)] ?? String(g), "rail");
      ul = document.createElement("ul");
      ul.className = view === "rc" ? "view rc-one" : `view view--${view}`;
      ul.setAttribute("role", "list");
      s.append(ul);
      out.push(s);
      last = g;
    }
    ul.append(el);
  }
  box.replaceChildren(...out, holder);
};

/**
 * Fits a priority timeline again to the items shown, under one sort, by the same rules as the
 * build: fresh groups, each in its fitted rows (a group with sub-groups in one block of rows under
 * its heading for each sub-group still shown), and the hidden ones in a holder outside them.
 */
export const refitTimeline = (
  box: HTMLElement,
  items: readonly HTMLElement[],
  sort: SortInfo,
  even = false,
): void => {
  const shown = sortItems(
    items.filter((el) => !el.hidden),
    sort,
  );
  const holder = document.createElement("ul");
  holder.hidden = true;
  for (const el of items) if (el.hidden) holder.append(el);
  /** A list of rows' items, each with its width and its place in the sort's order among them. */
  const rowsList = (rows: readonly Row[]): HTMLUListElement => {
    const ul = document.createElement("ul");
    ul.className = "view view--priority";
    ul.setAttribute("role", "list");
    const byOrder = rows.flatMap((r) => r.ids).toSorted((a, b) => a - b);
    for (const r of rows)
      r.ids.forEach((id, k) => {
        const el = shown[id] as HTMLElement;
        el.dataset["w"] = String(r.widths[k]);
        el.dataset["o"] = String(byOrder.indexOf(id));
        // Any number of cards: the stylesheet only knows the first places by name.
        el.style.setProperty("--o", el.dataset["o"]);
        ul.append(el);
      });
    return ul;
  };
  const joined = uiText(sort.time ? "list.joined" : "list.joinedNames", {
    from: "{from}",
    to: "{to}",
  });
  const sections = fitTimeline(
    shown.map((el) => ({
      year: keyOf(el, sort.id)[0],
      priority: Number(el.dataset["p"] ?? 1) as Priority,
      sub: sort.subs && el.dataset["sr"] !== undefined ? Number(el.dataset["sr"]) : undefined,
    })),
    even,
  ).map((g) => {
    const label = spanLabel(g.from, g.to, joined, sort.names);
    const s = section(label, g.parts ? "rail rail--subs" : "rail");
    s.id = groupId(sort.names[String(g.to)] ?? String(g.to));
    if (!g.parts) s.append(rowsList(g.rows));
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
      s.append(part);
    }
    return s;
  });
  box.replaceChildren(...sections, holder);
};

/** Rebuilds the jump row from the rail's headings, shown when there are enough of them. */
export const rebuildJumps = (nav: HTMLElement, box: HTMLElement): void => {
  const groups = $$(":scope > [data-group]", box);
  const label = $(".tl-links-l", nav);
  nav.replaceChildren(
    ...(label ? [label] : []),
    ...groups.map((g) => {
      const a = document.createElement("a");
      a.href = `#${g.id}`;
      a.dataset["jump"] = g.id;
      a.textContent = g.getAttribute("aria-label");
      return a;
    }),
  );
  nav.hidden = groups.length < MIN_JUMPS;
};

/**
 * Puts the choices in the address, keeping the router's own state on the entry. Safari refuses
 * more than a hundred such writes in a few seconds, so a refusal only leaves the address behind.
 */
const writeAddress = (params: URLSearchParams): void => {
  const qs = params.toString();
  try {
    history.replaceState(history.state, "", `${qs ? `?${qs}` : location.pathname}${location.hash}`);
  } catch {
    // The list still shows the choices; the address catches up with the next one.
  }
};

/** The address's query as it stands. */
const current = (): URLSearchParams => new URLSearchParams(location.search);

/** Wires the list on this page, if it has one. */
export const initList = (): void => {
  const list = $("[data-list]");
  if (!list) return;
  list.dataset["enhanced"] = "";
  for (const el of $$("[data-js]", list)) el.hidden = false;
  const noun = list.dataset["noun"] ?? "items";
  const one = list.dataset["one"] ?? noun;
  const view = list.dataset["view"] ?? "grid";
  const sorts = JSON.parse(list.dataset["sorts"] ?? "[]") as SortInfo[];
  const first = list.dataset["first"] ?? "";
  const even = list.hasAttribute("data-even");
  const items = $$("[data-item]", list);
  const box = $("[data-groups]", list);
  const input = $<HTMLInputElement>("#q", list);
  const menu = $<HTMLSelectElement>("#sort", list);
  const count = $("[data-count]", list);
  const chips = $("[data-chips]", list);
  const jumps = $("[data-jumps]", list);
  const empty = $("[data-empty]", list);
  const panel = $("[data-filters]", list);
  const open = $<HTMLButtonElement>("[data-filters-open]", list);
  const badge = $("[data-filters-n]", list);
  const show = $<HTMLButtonElement>("[data-filters-show]", list);
  const picks = $$<HTMLButtonElement>("[data-param]", panel ?? list);
  // A page's own menus in the toolbar (Studio's tags), each kept in the address by its name.
  const extras = $$<HTMLSelectElement>("select[data-extra]", list);
  // Every pick has its param and value (ListTemplate writes both).
  const keys = new Set(picks.map((b) => b.dataset["param"] as string));
  const chipOf = new Map(
    picks.map((b) => [`${b.dataset["param"]}=${b.dataset["value"]}`, b.dataset["chip"] ?? ""]),
  );
  const nounOf = (n: number): string => (n === 1 ? one : noun);
  /** The sort the address names, else the list's opening one. */
  const sortOf = (params: URLSearchParams): SortInfo => {
    const name = params.get("sort");
    return (
      sorts.find((s) => s.name === name) ??
      sorts.find((s) => s.id === first) ?? {
        id: "new",
        name: "new",
        phrase: "",
        subs: false,
        time: true,
        names: {},
      }
    );
  };
  // The panel's picks before Show applies them.
  let staged = new URLSearchParams(location.search);
  const showCount = (): void => {
    const n = items.filter((el) => matches(el, staged, keys)).length;
    if (show) show.textContent = uiText("list.show", { n, noun: nounOf(n) });
  };
  const syncPicks = (params: URLSearchParams): void => {
    const on = facetsOf(params, keys);
    for (const b of picks) {
      const p = b.dataset["param"] as string;
      b.setAttribute("aria-pressed", String((on.get(p) ?? []).includes(b.dataset["value"] ?? "")));
    }
  };

  const apply = (params = new URLSearchParams(location.search)): void => {
    const facets = facetsOf(params, keys);
    const q = (params.get("q") ?? "").trim();
    if (input && document.activeElement !== input) input.value = params.get("q") ?? "";
    const sort = sortOf(params);
    if (menu) menu.value = sort.name;
    for (const x of extras) x.value = params.get(x.name) ?? "";
    let shown = 0;
    for (const el of items) {
      const ok = matches(el, params, keys);
      el.hidden = !ok;
      if (ok) shown++;
    }
    box?.toggleAttribute("data-words", !sort.time);
    if (box && view === "priority") refitTimeline(box, items, sort, even);
    else if (box) regroup(box, items, sort, view);
    const on = [...facets].flatMap(([k, vs]) => vs.map((v) => [k, v] as const));
    list.classList.toggle("is-narrowed", on.length > 0 || Boolean(q));
    if (count)
      count.textContent =
        shown === items.length
          ? uiText("list.count", { n: shown, noun: nounOf(shown), order: sort.phrase })
          : uiText("list.countOf", {
              n: shown,
              total: items.length,
              noun,
              order: sort.phrase,
            });
    if (chips) {
      chips.replaceChildren(
        ...on.map(([k, v]) => {
          const li = document.createElement("li");
          const b = document.createElement("button");
          const name = chipOf.get(`${k}=${v}`) ?? v;
          b.type = "button";
          b.className = "chip chip--off";
          b.dataset["drop"] = `${k}=${v}`;
          b.setAttribute("aria-label", uiText("filter.remove", { name }));
          b.textContent = name;
          li.append(b);
          return li;
        }),
      );
      chips.hidden = on.length === 0;
    }
    if (badge) {
      badge.textContent = String(on.length);
      badge.hidden = on.length === 0;
    }
    if (jumps && box) rebuildJumps(jumps, box);
    initJumps();
    if (empty) empty.hidden = shown > 0;
    syncPicks(params);
    // A page's own views (Studio's tag filter) follow the same address.
    list.dispatchEvent(new CustomEvent("list:apply", { detail: { params, shown } }));
  };

  /**
   * The choices shown, kept here and not read back from the address, which can lag behind them:
   * while typing, or when the browser refuses a write.
   */
  let chosen = current();
  /** Whether the address waits for a pause in the keys, and its timer. */
  let pending = false;
  let writing = 0;
  /** The choices as they stand. */
  const now = (): URLSearchParams => new URLSearchParams(chosen);
  /** Forgets an address held back while typing. */
  const cancel = (): void => {
    clearTimeout(writing);
    pending = false;
  };
  /** Writes an address held back while typing, now. */
  const flush = (): void => {
    if (pending) writeAddress(chosen);
    cancel();
  };
  /**
   * Shows the list for a set of choices and puts them in the address; while typing, the address
   * waits for a pause in the keys.
   */
  const go = (params: URLSearchParams, typing = false): void => {
    chosen = params;
    cancel();
    if (typing) {
      pending = true;
      writing = window.setTimeout(flush, TYPING_PAUSE);
    } else writeAddress(params);
    apply(params);
  };
  /** The address with the filters swapped for another set's. */
  const withFacets = (from: URLSearchParams): URLSearchParams => {
    const params = now();
    for (const k of keys) params.delete(k);
    for (const [k, v] of from) if (keys.has(k)) params.append(k, v);
    return params;
  };
  // The template writes the panel and its button together.
  const setOpen = (on: boolean): void => {
    if (panel) panel.hidden = !on;
    open?.setAttribute("aria-expanded", String(on));
    staged = now();
    syncPicks(staged);
    showCount();
  };

  list.addEventListener("click", (e) => {
    if (ownClick(e)) return;
    const pick = closest<HTMLButtonElement>(e, "[data-filters] [data-param]");
    if (pick) {
      const p = pick.dataset["param"] as string;
      const v = pick.dataset["value"] as string;
      const vs = staged.getAll(p);
      staged.delete(p);
      for (const x of vs) if (x !== v) staged.append(p, x);
      if (!vs.includes(v)) staged.append(p, v);
      syncPicks(staged);
      showCount();
      return;
    }
    if (closest(e, "[data-filters-open]")) setOpen(Boolean(panel?.hidden));
    else if (closest(e, "[data-filters-clear]")) {
      for (const k of keys) staged.delete(k);
      syncPicks(staged);
      showCount();
    } else if (closest(e, "[data-filters-show]")) {
      go(withFacets(staged));
      setOpen(false);
      open?.focus();
    } else {
      const drop = closest(e, "[data-drop]");
      const clear = closest(e, "[data-clear]");
      if (drop) {
        // The name ends at the first =: a value may hold one of its own.
        const named = drop.dataset["drop"] ?? "";
        const cut = named.indexOf("=");
        const [k, v] = cut < 0 ? [named, ""] : [named.slice(0, cut), named.slice(cut + 1)];
        const params = now();
        const vs = params.getAll(k).filter((x) => x !== v);
        params.delete(k);
        for (const x of vs) params.append(k, x);
        go(params);
        (open ?? input)?.focus();
      } else if (clear) {
        const params = withFacets(new URLSearchParams());
        params.delete("q");
        for (const x of extras) params.delete(x.name);
        go(params);
        input?.focus();
      }
    }
  });
  panel?.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    // The key is spent here: the cook dock under the page stays open.
    e.preventDefault();
    setOpen(false);
    open?.focus();
  });
  $("[data-search]", list)?.addEventListener("submit", (e) => e.preventDefault());
  input?.addEventListener("input", () => {
    const params = now();
    const q = input.value.trim();
    if (q) params.set("q", q);
    else params.delete("q");
    go(params, true);
  });
  // Leaving the box, or the page by a link, writes what was typed at once. Back or Forward has
  // already moved the address to another entry, so what was typed stays off it. Once the router
  // swaps the page out, this list's page-wide listeners go with it.
  input?.addEventListener("change", flush);
  const life = new AbortController();
  const { signal } = life;
  addEventListener("pagehide", flush, { signal });
  // Back or Forward: what was typed is dropped, and the list shows what the address now says.
  addEventListener(
    "popstate",
    () => {
      cancel();
      chosen = current();
      apply(chosen);
    },
    { signal },
  );
  // The router may announce Back before the browser's own event reaches this list.
  document.addEventListener(
    "astro:before-preparation",
    (e) => {
      if ((e as Event & { navigationType?: string }).navigationType === "traverse") cancel();
      else flush();
    },
    { signal },
  );
  document.addEventListener(
    "astro:before-swap",
    () => {
      cancel();
      life.abort();
    },
    { signal },
  );
  menu?.addEventListener("change", () => {
    const params = now();
    const opening = sorts.find((s) => s.id === first);
    if (menu.value === opening?.name) params.delete("sort");
    else params.set("sort", menu.value);
    go(params);
  });
  for (const x of extras)
    x.addEventListener("change", () => {
      const params = now();
      if (x.value) params.set(x.name, x.value);
      else params.delete(x.name);
      go(params);
    });
  apply();
};
