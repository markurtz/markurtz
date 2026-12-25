// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What every part of the portal shares: its state, its words, its templates, how a view or a
 * toast is shown, and how a day and a time read.
 *
 * @module
 */

import { $, $$ } from "../dom";
import type { Sort } from "@markurtz/content/compose";
import { noFilters, type Filters } from "./filter";
import type { Session } from "./session";

/** How long a toast stays, in ms. */
const TOAST_MS = 4000;
/** How long one with an address to copy by hand stays. */
export const LONG_TOAST_MS = 60_000;

/** Whether what the keyboard was on has gone or is hidden. */
export const focusLost = (): boolean =>
  document.activeElement === document.body || Boolean(document.activeElement?.closest("[hidden]"));

/** What the toolbar has on: the search (lower case), the tags by facet, and the order. */
export interface View {
  readonly words: string;
  readonly filters: Filters;
  readonly sort: Sort;
}

/** What is open and what is switched on. */
export interface State {
  session: Session | undefined;
  /** The toolbar's, once it is wired. */
  view: View;
  readonly selected: Set<string>;
}

/** The portal's one page. */
export interface Portal {
  readonly root: HTMLElement;
  /** Whether this is the page a share link opens. */
  readonly isShare: boolean;
  readonly state: State;
  /** One of the page's words, with its `{blanks}` filled in. */
  t(key: string, vars?: Readonly<Record<string, string | number>>): string;
  /** An element the page always has. */
  el<T extends HTMLElement = HTMLElement>(selector: string): T;
  /** A fresh copy of a template's element. */
  tpl(name: string): HTMLElement;
  /** Shows one view and hides the rest, with any toast about the one before. */
  show(view: string): void;
  /** Moves the keyboard to the open view's heading when what it was on is gone or hidden. */
  keepFocus(): void;
  toast(text: string, ms?: number): void;
  /** Whether the open link may download. */
  canDownload(): boolean;
}

/**
 * The portal on this page, or nothing when the page isn't it.
 */
export const findPortal = (): Portal | undefined => {
  const root = $("[data-portal]");
  if (!root) return undefined;
  const words = JSON.parse($("#cg-strings")?.textContent ?? "{}") as Readonly<
    Record<string, string>
  >;
  const state: State = {
    session: undefined,
    view: { words: "", filters: noFilters(), sort: "oldest" },
    selected: new Set(),
  };
  const el = <T extends HTMLElement = HTMLElement>(selector: string): T =>
    $<T>(selector, root) as T;
  const box = el("[data-toast]");
  const keepFocus = (): void => {
    if (!focusLost()) return;
    const view = el("[data-view]:not([hidden])");
    const target = $("h1, h2", view) ?? view;
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** How far down the gallery was when Links you've made took its place. */
  let galleryAt: number | undefined;
  return {
    root,
    isShare: root.dataset["portal"] === "share",
    state,
    t: (key, vars = {}) =>
      (words[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? "")),
    el,
    tpl: (name) =>
      (
        $<HTMLTemplateElement>(`template[data-tpl="${name}"]`, root) as HTMLTemplateElement
      ).content.firstElementChild?.cloneNode(true) as HTMLElement,
    keepFocus,
    show(view) {
      const wasHere = root.contains(document.activeElement);
      const from = $("[data-view]:not([hidden])", root)?.dataset["view"];
      // Back from the links, the gallery is where it was left; any other change starts at the top.
      const back = view === "gallery" && from === "links" ? galleryAt : undefined;
      galleryAt = from === "gallery" && view === "links" ? scrollY : undefined;
      for (const v of $$("[data-view]", root)) v.hidden = v.dataset["view"] !== view;
      // The selection's dock belongs to the gallery; the selection waits there for the way back.
      const docked = view === "gallery" && state.selected.size > 0;
      el("[data-dock='pick']").hidden = !docked;
      document.documentElement.classList.toggle("has-dock", docked);
      box.hidden = true;
      if (wasHere) keepFocus();
      scrollTo(0, back ?? 0);
    },
    toast(text, ms = TOAST_MS) {
      // The open photo viewer covers the rest of the page, so the toast goes inside it.
      const home = $("dialog.pv[open]") ?? root;
      // Moved only when it must be: screen readers miss what a live region says as it is added.
      if (box.parentElement !== home) {
        home.append(box);
        // Back to the page as the viewer closes: the viewer's next photo replaces all it holds.
        if (home !== root) home.addEventListener("close", () => root.append(box), { once: true });
      }
      box.hidden = false;
      box.textContent = text;
      clearTimeout(timer);
      timer = setTimeout(() => (box.hidden = true), ms);
    },
    canDownload: () => Boolean(state.session?.link.download),
  };
};

/** A lazily loaded image. */
export const image = (src: string, alt: string, cls = ""): HTMLImageElement => {
  const img = document.createElement("img");
  img.src = src;
  img.alt = alt;
  img.loading = "lazy";
  img.decoding = "async";
  if (cls) img.className = cls;
  return img;
};

/** "15:05:00" as "3:05 PM". */
export const clock = (taken: string): string => {
  const [h = 0, m = 0] = (taken.split("T")[1] ?? "").split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
