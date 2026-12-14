// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The site search: a dialog over any public page, opened by the header button or Ctrl K / Cmd K.
 * Nothing of the search loads until it opens; then Pagefind's script and only the pieces of the
 * index a search needs. Results come as you type, grouped by section, and stay in the browser.
 *
 * @module
 */

import { $, $$, esc } from "./dom";
import type { ClientKey } from "../i18n/ui";
import { SEARCH_GROUPS, type SearchGroup } from "../lib/search";
import { uiText } from "./strings";

/** Pagefind's browser API, as much of it as the dialog uses. */
interface Pagefind {
  options: (o: Record<string, unknown>) => Promise<void>;
  init: () => void;
  debouncedSearch: (
    q: string,
    o?: Record<string, unknown>,
    ms?: number,
  ) => Promise<{ results: { data: () => Promise<Hit> }[] } | null>;
}

/** One result's data. */
export interface Hit {
  url: string;
  excerpt: string;
  meta: { title?: string; section?: string };
  /** The page's words, as Pagefind read them, and where in them the query matched. */
  content?: string;
  locations?: number[];
}

/** The most results the dialog shows. */
const MAX = 24;

/** Text without case or accents, split into words: "Crème Brûlée" → ["creme", "brulee"]. */
export const words = (text: string): string[] =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * A word without its usual English ending, so "running", "runs" and "run", "cookies" and "cookie"
 * or "berries" and "berry" come out alike.
 */
export const stem = (word: string): string => {
  const w = word
    .replace(/(?<=.{3})(?:ing|ed|es|er|s)$/, "")
    .replace(/(?<=.{3})e$/, "")
    // "berries" and "berry" both end "berri".
    .replace(/y$/, "i");
  // "running" loses its ending and then one of its doubled last consonants, meeting "runs".
  return /([^aeiouls])\1$/.test(w) ? w.slice(0, -1) : w;
};

/** Whether a word in a page answers a query word: it starts with it, or they share a stem. */
export const related = (query: string, found: string): boolean =>
  found.startsWith(query) || stem(found) === stem(query);

/**
 * Whether a result really answers the query. Pagefind, finding no word for a query word, tries
 * ever shorter starts of it, so "vegetarian" can end up matching "I've" and a typo matches any word
 * starting with its first letter; such a result is dropped, so a search that finds nothing says so.
 * A result without its words to check is kept.
 */
export const relevant = (hit: Hit, q: string): boolean => {
  const { content, locations } = hit;
  if (content === undefined || !locations?.length) return true;
  const asked = words(q);
  const all = content.split(/\s+/).filter(Boolean);
  return locations.some((at) =>
    words(all[at] ?? "").some((found) => asked.some((w) => related(w, found))),
  );
};

/** How many of a query's words a title holds, forgiving accents and word endings. */
export const titleMatches = (title: string, q: string): number => {
  const have = words(title);
  return words(q).filter((w) => have.some((h) => related(w, h))).length;
};

/**
 * Results as the dialog shows them: grouped by section in SEARCH_GROUPS's order (a result with no
 * known section goes under the site's other pages), and in each group the results whose title
 * matches more of the query first, otherwise in Pagefind's order.
 */
export const arrange = (hits: readonly Hit[], q: string): [SearchGroup, Hit[]][] => {
  const groupOf = (h: Hit): SearchGroup =>
    (SEARCH_GROUPS as readonly string[]).includes(h.meta.section ?? "")
      ? (h.meta.section as SearchGroup)
      : "site";
  const ranked = hits
    .map((h, i) => ({ h, i, t: titleMatches(h.meta.title ?? "", q) }))
    .toSorted((a, b) => b.t - a.t || a.i - b.i)
    .map(({ h }) => h);
  return SEARCH_GROUPS.map(
    (g) => [g, ranked.filter((h) => groupOf(h) === g)] as [SearchGroup, Hit[]],
  ).filter(([, hs]) => hs.length > 0);
};

/** Whether a key press is the search shortcut: Ctrl K or Cmd K, never a bare letter. */
export const isShortcut = (
  e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">,
): boolean => (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k";

/** What a failed search or load comes to: nothing, and the next one tries again. */
const ignore = (): undefined => undefined;

/** Loads Pagefind's script from the site. */
const importIndex = (url: string): Promise<unknown> => import(/* @vite-ignore */ url);

/**
 * Wires the search button, its shortcut and the dialog, on pages that have them.
 *
 * @param loadScript How Pagefind's script is loaded: by its address, from the site.
 */
export const initSearch = (loadScript: (url: string) => Promise<unknown> = importIndex): void => {
  const button = $<HTMLButtonElement>("[data-search-open]");
  const dialog = $<HTMLDialogElement>("[data-search-dialog]");
  if (!button || !dialog) return;
  const input = $<HTMLInputElement>("#site-q", dialog);
  const status = $("[data-search-status]", dialog);
  const list = $("[data-search-results]", dialog);
  const none = $("[data-search-none]", dialog);
  if (!input || !status || !list || !none) return;
  // Without script there is no search, so the button shows only now, and the results become
  // the search box's listbox.
  button.hidden = false;
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", dialog.getAttribute("aria-label") ?? "");
  // The words the box shows while empty, given back when it is emptied.
  const hint = status.textContent.trim();
  // The site's base path: the body's root is relative to the page.
  const root = new URL(document.body.dataset["root"] ?? "/", location.href).pathname;
  let pagefind: Promise<Pagefind> | undefined;
  let active = -1;

  const load = (): Promise<Pagefind> => {
    pagefind ??= (async () => {
      const pf = (await loadScript(`${root}pagefind/pagefind.js`)) as Pagefind;
      await pf.options({ baseUrl: root, excerptLength: 16 });
      pf.init();
      return pf;
    })().catch((error: unknown) => {
      // Offline, say: the next search or opening tries again.
      pagefind = undefined;
      throw error;
    });
    return pagefind;
  };

  const options = (): HTMLAnchorElement[] => $$<HTMLAnchorElement>("[role=option]", list);
  const select = (i: number): void => {
    const all = options();
    active = all.length ? (i + all.length) % all.length : -1;
    all.forEach((a, k) => a.setAttribute("aria-selected", String(k === active)));
    const on = all[active];
    if (on) {
      input.setAttribute("aria-activedescendant", on.id);
      on.scrollIntoView({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  };

  const render = (q: string, hits: Hit[]): void => {
    const groups = arrange(hits, q);
    let n = 0;
    list.innerHTML = groups
      .map(
        ([g, hs]) =>
          `<div class="search-group" role="group" aria-labelledby="sg-${g}">` +
          `<p class="search-group-h" id="sg-${g}">${esc(uiText(`search.group.${g}` as ClientKey))}</p>` +
          hs
            .map(
              (h) =>
                `<a class="search-hit" role="option" id="sr-${n++}" href="${esc(h.url)}" aria-selected="false">` +
                `<span class="search-hit-t">${esc(h.meta.title ?? h.url)}</span>` +
                // Pagefind escapes the page's words and marks the matches.
                `<span class="search-hit-x">${h.excerpt}</span></a>`,
            )
            .join("") +
          `</div>`,
      )
      .join("");
    input.setAttribute("aria-expanded", String(hits.length > 0));
    none.hidden = hits.length > 0;
    status.textContent = hits.length
      ? uiText(hits.length === 1 ? "search.countOne" : "search.count", { n: hits.length })
      : uiText("search.none", { q });
    select(hits.length ? 0 : -1);
  };

  let latest = "";
  const run = async (): Promise<void> => {
    const q = input.value.trim();
    latest = q;
    if (!q) {
      list.innerHTML = "";
      none.hidden = true;
      input.setAttribute("aria-expanded", "false");
      status.textContent = hint;
      return;
    }
    const pf = await load();
    const found = await pf.debouncedSearch(q, {}, 120);
    // A newer search replaced this one while it ran.
    if (!found || q !== latest) return;
    const hits = await Promise.all(found.results.slice(0, MAX).map((r) => r.data()));
    if (q === latest)
      render(
        q,
        hits.filter((h) => relevant(h, q)),
      );
  };

  /** What had focus before the dialog opened, which gets it back on close. */
  let opener: HTMLElement | null = null;

  const open = (): void => {
    if (!dialog.open) {
      opener = document.activeElement as HTMLElement | null;
      dialog.showModal();
    }
    input.focus();
    input.select();
    if (!pagefind) {
      status.textContent = uiText("search.loading");
      load()
        .then(() => {
          if (!input.value.trim()) status.textContent = hint;
          return undefined;
        })
        .catch(ignore);
    }
  };

  button.addEventListener("click", open);
  addEventListener("keydown", (e) => {
    if (isShortcut(e)) {
      e.preventDefault();
      open();
    }
  });
  $("[data-search-close]", dialog)?.addEventListener("click", () => dialog.close());
  // A click on the backdrop, outside the box, closes it.
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => {
    // Back to what opened it: the button, or whatever had focus when Ctrl K was pressed.
    (opener && opener !== document.body && opener.isConnected ? opener : button).focus();
    opener = null;
  });
  $("[data-search-form]", dialog)?.addEventListener("submit", (e) => {
    e.preventDefault();
    options()[active]?.click();
  });
  input.addEventListener("input", () => {
    run().catch(ignore);
  });
  // A search box elsewhere on the page, such as the not-found page's, opens this one with its words.
  // Without JavaScript it submits as a plain form instead.
  for (const form of $$<HTMLFormElement>("form[data-search-from]"))
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      input.value = new FormData(form).get("q")?.toString() ?? "";
      open();
      run().catch(ignore);
    });
  input.addEventListener("keydown", (e) => {
    // A search box clears itself on Escape; here Escape closes the dialog, as everywhere else.
    if (e.key === "Escape") {
      e.preventDefault();
      dialog.close();
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      select(active + (e.key === "ArrowDown" ? 1 : -1));
    }
  });
};
