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
import maps from "maplibre-gl/dist/maplibre-gl.css?inline";
import styles from "./panel.css?inline";
import fieldStyles from "./fields/fields.css?inline";
import { Panel, type PanelKeys } from "./Panel.tsx";
import { Details } from "./Details.tsx";
import { addLive } from "./live.tsx";
import { Pictures } from "./pictures.tsx";
import { Galleries } from "./clients.tsx";
import { LocationHistory } from "./places/History.tsx";
import { Faces, Tags } from "./library.tsx";
import { Storage, WritesTo } from "./upkeep.tsx";
import { HISTORY_WORDS, LIBRARY_WORDS, UPKEEP_WORDS } from "./words.ts";
import { addScreen, editRows, SETTINGS } from "./registry.ts";
import { Facts } from "./fields/Facts.tsx";
import { Cook } from "./cook/Cook.tsx";
import { registerStructure } from "./structure/index.ts";
import structureStyles from "./structure/structure.css?inline";
import { Gear } from "./gear/Gear.tsx";
import { Settings } from "./settings/Settings.tsx";
import { SETTINGS_WORDS } from "./settings/words.ts";
import { keepOpen, readOpen } from "./state.ts";

/** The channel's event for a changed content file (the integration's CHANGED). */
export const CHANGED_EVENT = "manage:changed";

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

/**
 * What on the page had the focus as the panel opened, to give it back to as the panel closes. Not
 * Astro's toolbar (it hides itself once no app is open, and the focus with it) nor the page's body.
 */
const openerOf = (doc: Document): HTMLElement | undefined => {
  const at = doc.activeElement;
  return at instanceof HTMLElement && at !== doc.body && at.localName !== "astro-dev-toolbar"
    ? at
    : undefined;
};

// Every part's editor, and the live side's foot and screens, registered once.
editRows(["details"], Details);
editRows(["facts"], Facts);
editRows(["cook"], Cook);
editRows(["gear"], Gear);
editRows(["pictures"], Pictures);
editRows(["galleries"], Galleries);
registerStructure();
addLive();
addScreen({ id: SETTINGS, name: SETTINGS_WORDS.name, order: 4, Screen: Settings });
// The library's own screens, listed in Settings.
addScreen({
  id: "location-history",
  name: HISTORY_WORDS.name,
  order: 10,
  menu: false,
  settings: true,
  Screen: LocationHistory,
});
addScreen({
  id: "writes-to",
  name: UPKEEP_WORDS.writesName,
  order: 11,
  menu: false,
  settings: true,
  Screen: WritesTo,
});
addScreen({
  id: "storage",
  name: UPKEEP_WORDS.storageName,
  order: 12,
  menu: false,
  settings: true,
  Screen: Storage,
});
addScreen({
  id: "faces",
  name: LIBRARY_WORDS.facesName,
  order: 13,
  menu: false,
  settings: true,
  Screen: Faces,
});
addScreen({
  id: "tags",
  name: LIBRARY_WORDS.tagsName,
  order: 14,
  menu: false,
  settings: true,
  Screen: Tags,
});

export const mount = (canvas: ShadowRoot, host: Host, doc: Document = document): Mounted => {
  const sheet = doc.createElement("style");
  sheet.textContent = `${scoped(tokens)}\n${maps}\n${styles}\n${fieldStyles}\n${structureStyles}`;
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
  let opener: HTMLElement | undefined;

  const toggled = (state: boolean): void => {
    open = state;
    keepOpen(state);
    if (!state) {
      // The focus, if it was in the panel, goes back to what had it on the page.
      const had = giveBack || inPanel();
      giveBack = false;
      root?.unmount();
      root = undefined;
      if (had && opener?.isConnected) opener.focus({ preventScroll: true });
      opener = undefined;
      return;
    }
    if (!root) opener = openerOf(doc);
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
