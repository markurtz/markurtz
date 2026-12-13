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
interface Hit {
  url: string;
  excerpt: string;
  meta: { title?: string; section?: string };
}

/** The sections, in the order results show. */
const GROUPS = ["professional", "lab", "studio", "blog", "site"] as const;
/** The most results the dialog shows. */
const MAX = 24;

/** Wires the search button, its shortcut and the dialog, on pages that have them. */
export const initSearch = (): void => {
  const button = $<HTMLButtonElement>("[data-search-open]");
  const dialog = $<HTMLDialogElement>("[data-search-dialog]");
  if (!button || !dialog) return;
  const input = $<HTMLInputElement>("#site-q", dialog);
  const status = $("[data-search-status]", dialog);
  const list = $("[data-search-results]", dialog);
  const none = $("[data-search-none]", dialog);
  if (!input || !status || !list || !none) return;
  // Without script there is no search, so the button shows only now.
  button.hidden = false;
  // The site's base path: the body's root is relative to the page.
  const root = new URL(document.body.dataset["root"] ?? "/", location.href).pathname;
  let pagefind: Promise<Pagefind> | undefined;
  let active = -1;

  const load = (): Promise<Pagefind> => {
    pagefind ??= (async () => {
      const pf = (await import(/* @vite-ignore */ `${root}pagefind/pagefind.js`)) as Pagefind;
      await pf.options({ baseUrl: root, excerptLength: 16 });
      pf.init();
      return pf;
    })();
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
    const groups = GROUPS.map(
      (g) => [g, hits.filter((h) => (h.meta.section ?? "site") === g)] as const,
    );
    let n = 0;
    list.innerHTML = groups
      .filter(([, hs]) => hs.length > 0)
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
      status.textContent = status.dataset["hint"] ?? "";
      return;
    }
    const pf = await load();
    const found = await pf.debouncedSearch(q, {}, 120);
    // A newer search replaced this one while it ran.
    if (!found || q !== latest) return;
    const hits = await Promise.all(found.results.slice(0, MAX).map((r) => r.data()));
    if (q === latest) render(q, hits);
  };

  const open = (): void => {
    if (!dialog.open) dialog.showModal();
    input.focus();
    input.select();
    if (!pagefind) {
      status.textContent = uiText("search.loading");
      load()
        .then(() => {
          if (!input.value.trim()) status.textContent = status.dataset["hint"] ?? "";
        })
        .catch(() => undefined);
    }
  };

  status.dataset["hint"] = status.textContent?.trim() ?? "";
  button.addEventListener("click", open);
  addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
      e.preventDefault();
      open();
    }
  });
  $("[data-search-close]", dialog)?.addEventListener("click", () => dialog.close());
  // A click on the backdrop, outside the box, closes it.
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => button.focus());
  $("[data-search-form]", dialog)?.addEventListener("submit", (e) => {
    e.preventDefault();
    options()[active]?.click();
  });
  input.addEventListener("input", () => {
    run().catch(() => undefined);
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
