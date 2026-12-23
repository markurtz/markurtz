// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Puts the panel into the toolbar app's shadow root: the brand's tokens and the panel's styles,
 * light or dark as the site is, and the keys that reach it from anywhere on the site. The panel is
 * drawn only while it is open, so a closed panel leaves the site as visitors see it.
 *
 * @module
 */

import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import tokens from "@markurtz/tokens/tokens.css?inline";
import styles from "./panel.css?inline";
import { Panel, type PanelKeys } from "./Panel.tsx";
import { Details } from "./Details.tsx";
import { editRows } from "./registry.ts";
import { keepOpen, readOpen } from "./state.ts";

/** The channel's event for a changed content file (the integration's CHANGED). */
export const CHANGED_EVENT = "manage:changed";

/** The toolbar app's id (the integration's APP_ID). */
export const APP_ID = "site-manager";

/** What the toolbar app gives the panel. */
export interface Host {
  /** Opens or closes the app on Astro's toolbar. */
  readonly toggle: (state: boolean) => void;
  /** Hears each content file that changes, by its path under the content folder. */
  readonly listen: (heard: (file: string) => void) => void;
}

/** The mounted panel, as the toolbar app drives it. */
export interface Mounted {
  /** Astro opened or closed the app. */
  readonly toggled: (open: boolean) => void;
  /** Opens the panel again if it was open on the last page. */
  readonly start: () => void;
  /** Whether Astro may close the app now: not right after Escape stepped back a screen. */
  readonly closing: () => boolean;
}

/** The tokens, set on the panel's own root rather than the page's, which the shadow root can't see. */
export const scoped = (css: string): string => css.replaceAll(":root", ".manage");

/** Whether a key press is ⌥E (by the key's place: ⌥E types an accent on a Mac). */
export const isToggleKey = (e: KeyboardEvent): boolean =>
  e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.code === "KeyE";

/** Whether a key press is ⌘K, or Ctrl+K off a Mac. */
export const isSearchKey = (e: KeyboardEvent): boolean =>
  (e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k";

/** The Site manager's button on Astro's toolbar, which a closing panel gives the focus back to. */
export const buttonOf = (doc: Document): HTMLElement | null =>
  doc
    .querySelector("astro-dev-toolbar")
    ?.shadowRoot?.querySelector<HTMLElement>(`[data-app-id="${APP_ID}"]`) ?? null;

// Every part's editor, registered once.
editRows(["details"], Details);

export const mount = (canvas: ShadowRoot, host: Host, doc: Document = document): Mounted => {
  const sheet = doc.createElement("style");
  sheet.textContent = `${scoped(tokens)}\n${styles}`;
  canvas.append(sheet);
  const box = doc.createElement("div");
  box.className = "manage";
  canvas.append(box);

  // Light or dark as the site is: its own switch, else the system's.
  const theme = (): void => {
    const set = doc.documentElement.dataset["theme"];
    if (set) box.dataset["theme"] = set;
    else delete box.dataset["theme"];
  };
  theme();
  new MutationObserver(theme).observe(doc.documentElement, { attributeFilter: ["data-theme"] });

  const heard = new Set<(file: string) => void>();
  host.listen((file) => {
    for (const h of heard) h(file);
  });
  const onChanged = (h: (file: string) => void): (() => void) => {
    heard.add(h);
    return () => heard.delete(h);
  };

  /** What the keys do before the panel has drawn, or once it has gone. */
  const NO_KEYS: PanelKeys = { back: () => false, search: () => undefined };
  let keys = NO_KEYS;
  const onKeys = (given: PanelKeys | undefined): void => {
    keys = given ?? NO_KEYS;
  };
  let root: Root | undefined;
  let open = false;
  let steppedBack = false;
  // Whether the focus was in the panel as Astro asked to close it: Astro hides the panel before
  // it says it's closed, and the browser may have moved the focus to the page by then.
  let giveBack = false;
  const inPanel = (): boolean => box.contains(canvas.activeElement);

  const toggled = (state: boolean): void => {
    open = state;
    keepOpen(state);
    if (!state) {
      // Focus goes back to the toolbar's button, if it was in the panel.
      const had = giveBack || inPanel();
      giveBack = false;
      root?.unmount();
      root = undefined;
      if (had) buttonOf(doc)?.focus();
      return;
    }
    // The site's header stays in reach: the panel starts below it.
    const header = doc.querySelector("body > header, header")?.getBoundingClientRect().bottom ?? 0;
    box.style.setProperty("--site-top", `${Math.max(0, Math.round(header))}px`);
    root ??= createRoot(box);
    root.render(
      <StrictMode>
        <Panel
          address={location.pathname}
          onClose={() => host.toggle(false)}
          onChanged={onChanged}
          onKeys={onKeys}
        />
      </StrictMode>,
    );
  };

  doc.addEventListener("keydown", (e) => {
    if (isToggleKey(e)) {
      e.preventDefault();
      host.toggle(!open);
    } else if (isSearchKey(e) && open) {
      // The site's own search takes ⌘K too, on the window: the open panel keeps it from there.
      // While the panel is closed, ⌘K is the site's.
      e.preventDefault();
      e.stopPropagation();
      keys.search();
    } else if (e.key === "Escape" && open) {
      // Escape steps back a screen; on the first screen it closes the panel. Astro closes the app
      // on Escape too, but only while its toolbar shows: closing() keeps it from undoing a step.
      steppedBack = keys.back();
      if (!steppedBack) host.toggle(false);
    }
  });

  return {
    toggled,
    start: () => {
      if (readOpen()) host.toggle(true);
    },
    closing: () => {
      const stay = steppedBack;
      steppedBack = false;
      if (!stay) giveBack ||= inPanel();
      return !stay;
    },
  };
};
