// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Puts the panel into the toolbar app's shadow root: the brand's tokens and the panel's styles,
 * light or dark as the site is, and the keys that reach it from anywhere on the site. The panel is
 * drawn only while it is open, so a closed panel leaves the site as visitors see it, but for a
 * note on the client galleries page that says where they are made.
 *
 * While it is open, the site's reload after a write waits on the panel: until typing pauses, and
 * then only if the site still draws the page. A page it can't draw stays as it was, the panel with
 * it, saying why, so the value can be put right from the panel. Across the reload, the field being
 * typed in, its caret and the keys typed meanwhile are put back (reload.ts).
 *
 * @module
 */

import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import tokens from "@markurtz/tokens/tokens.css?inline";
import maps from "maplibre-gl/dist/maplibre-gl.css?inline";
import styles from "./panel.css?inline";
import kitStyles from "./kit/kit.css?inline";
import { HOLD_MS, PROBLEM_MARK } from "../keys.ts";
import { checkPage } from "./api.ts";
import fieldStyles from "./fields/fields.css?inline";
import lifeStyles from "./life/life.css?inline";
import { registerLife } from "./life/index.ts";
import { Boundary } from "./Boundary.tsx";
import { Panel, type PanelKeys } from "./Panel.tsx";
import { Details } from "./Details.tsx";
import { addJobs } from "./jobs.tsx";
import { addLive } from "./live.tsx";
import { Pictures } from "./pictures.tsx";
import { CLIENT_PAGE, Galleries, GalleriesDoor, GALLERIES_PLACE } from "./clients.tsx";
import { LocationHistory } from "./places/History.tsx";
import { PlacesOnline } from "./places/OnlineSetting.tsx";
import { PICK_WORDS } from "./places/words.ts";
import { Faces, Tags } from "./library.tsx";
import { Storage, WritesTo } from "./upkeep.tsx";
import { CLIENT_WORDS, HISTORY_WORDS, LIBRARY_WORDS, UPKEEP_WORDS } from "./words.ts";
import { addScreen, editRows, SETTINGS } from "./registry.ts";
import { Facts } from "./fields/Facts.tsx";
import { Cook } from "./cook/Cook.tsx";
import { registerStructure } from "./structure/index.ts";
import structureStyles from "./structure/structure.css?inline";
import sectionStyles from "./structure/sections.css?inline";
import timeStyles from "./places/time.css?inline";
import pictureStyles from "./pictures/pictures.css?inline";
import changedStyles from "./changed.css?inline";
import { Gear } from "./gear/Gear.tsx";
import { Settings } from "./settings/Settings.tsx";
import { SETTINGS_WORDS } from "./settings/words.ts";
import { HOLD_HOOK, takeOwed } from "./hold.ts";
import { redrawsOf } from "./redraw.ts";
import {
  type FieldPlace,
  fieldIn,
  isField,
  keepField,
  placeOf,
  putBack,
  readField,
  takeHeld,
} from "./reload.ts";
import { keepOpen, keepPlace, readOpen } from "./state.ts";

/** The channel's event for a changed content file (the integration's CHANGED). */
export const CHANGED_EVENT = "manage:changed";

/** What the toolbar app gives the panel. */
export interface Host {
  /** Opens or closes the app on Astro's toolbar. */
  readonly toggle: (state: boolean) => void;
  /** Hears each content file that changes, by its path under the content folder. */
  readonly listen: (heard: (file: string) => void) => void;
  /** Reloads the page, as the site would have. */
  readonly reload: () => void;
}

/** The mounted panel, as the toolbar app drives it. */
export interface Mounted {
  /** Astro opened or closed the app. */
  readonly toggled: (open: boolean) => void;
  /** Opens the panel again if it was open on the last page. */
  readonly start: () => void;
  /** Whether Astro may close the app now: not right after Escape stepped back a screen. */
  readonly closing: () => boolean;
  /**
   * The site wants to reload: true if the open panel takes it over (it reloads once typing pauses
   * and the site still draws the page), false to let the site reload now.
   */
  readonly holdReload: () => boolean;
  /** Takes the panel off the page with everything it listens for: the page is as before it. */
  readonly dispose: () => void;
}

/** How long typing must pause before the panel lets the site reload, in ms. */
export const IDLE_MS = 1000;

/** The tokens, set on the panel's own root rather than the page's, which the shadow root can't see. */
export const scoped = (css: string): string => css.replaceAll(":root", ".manage");

/** Whether the site has a dialog or a pop-over of its own open, which Escape closes. */
export const siteHasEscape = (doc: Document): boolean => {
  if (doc.querySelector("dialog[open]")) return true;
  try {
    return doc.querySelector(":popover-open") !== null;
  } catch {
    // A browser that knows no pop-overs has none open.
    return false;
  }
};

/** Whether a key press is ⌥E (by the key's place: ⌥E types an accent on a Mac). */
export const isToggleKey = (e: KeyboardEvent): boolean =>
  e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.code === "KeyE";

/** Whether a key press is ⌘K, or Ctrl+K off a Mac. */
export const isSearchKey = (e: KeyboardEvent): boolean =>
  (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k";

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
registerLife();
addJobs();
addLive();
addScreen({ id: SETTINGS, name: SETTINGS_WORDS.name, order: 4, Screen: Settings });
addScreen({
  id: "client-galleries",
  name: CLIENT_WORDS.galleries,
  order: 3.5,
  Screen: GalleriesDoor,
});
// The library's own screens, listed under Pictures in Settings, in the order they show.
addScreen({
  id: "location-history",
  name: HISTORY_WORDS.name,
  order: 10,
  menu: false,
  settings: true,
  Screen: LocationHistory,
});
addScreen({
  id: "places-online",
  name: PICK_WORDS.onlineName,
  order: 10.5,
  menu: false,
  settings: true,
  Screen: PlacesOnline,
});
addScreen({
  id: "writes-to",
  name: UPKEEP_WORDS.writesName,
  order: 13,
  menu: false,
  settings: true,
  Screen: WritesTo,
});
addScreen({
  id: "storage",
  name: UPKEEP_WORDS.storageName,
  order: 14,
  menu: false,
  settings: true,
  Screen: Storage,
});
addScreen({
  id: "faces",
  name: LIBRARY_WORDS.facesName,
  order: 11,
  menu: false,
  settings: true,
  Screen: Faces,
});
addScreen({
  id: "tags",
  name: LIBRARY_WORDS.tagsName,
  order: 12,
  menu: false,
  settings: true,
  Screen: Tags,
});

/** What a key does while there is no panel to hear it. */
const nothing = (): void => undefined;

/**
 * Whether the page is one the site couldn't draw: it answered with an error, or is marked so, by the
 * site's own problem page or where the toolbar's head was put into it (heads.ts).
 */
const failed = (doc: Document): boolean => {
  const [nav] = (doc.defaultView?.performance.getEntriesByType("navigation") ?? []) as {
    responseStatus?: number;
  }[];
  return (
    (nav?.responseStatus ?? 0) >= 400 ||
    doc.querySelector(`meta[name="${PROBLEM_MARK}"], meta[name="content-problem"]`) !== null
  );
};

export const mount = (canvas: ShadowRoot, host: Host, doc: Document = document): Mounted => {
  const sheet = doc.createElement("style");
  sheet.textContent = `${scoped(tokens)}
${maps}
${styles}
${kitStyles}
${fieldStyles}
${structureStyles}
${sectionStyles}
${timeStyles}
${lifeStyles}
${pictureStyles}
${changedStyles}`;
  canvas.append(sheet);
  const box = doc.createElement("div");
  box.className = "manage";
  canvas.append(box);
  // Ended as the panel is taken off the page: every listener it put there goes with it.
  const ended = new AbortController();
  const live = { signal: ended.signal };

  // Light or dark as the site is: its own switch, else the system's.
  const theme = (): void => {
    const set = doc.documentElement.dataset["theme"];
    if (set) box.dataset["theme"] = set;
    else delete box.dataset["theme"];
  };
  theme();
  const themed = new MutationObserver(theme);
  themed.observe(doc.documentElement, { attributeFilter: ["data-theme"] });
  ended.signal.addEventListener("abort", () => themed.disconnect());

  const heard = new Set<(file: string) => void>();
  host.listen((file) => {
    for (const h of heard) h(file);
  });
  const onChanged = (h: (file: string) => void): (() => void) => {
    heard.add(h);
    return () => heard.delete(h);
  };

  // Why the site can't draw this page, since a write; the panel says so.
  let problem: string | undefined;
  const told = new Set<(problem: string | undefined) => void>();
  const onProblem = (h: (problem: string | undefined) => void): (() => void) => {
    told.add(h);
    h(problem);
    return () => told.delete(h);
  };
  const tell = (now: string | undefined): void => {
    problem = now;
    for (const h of told) h(now);
  };

  // The site's reload, held: once typing pauses, and only if the site still draws the page. While
  // a field of the panel's has the focus, the page is redrawn in place instead (redraw.ts) and
  // reloads once the field is left: a reload always has an instant with no page to type in. Not while the page is going to another, which a reload would
  // cancel: the next page is drawn fresh.
  let lastKey = 0;
  let reloading = false;
  let leaving = false;
  let waitingToLeave = false;
  // The page as served, kept as a field is first typed in, to redraw it in place against.
  const redraws = redrawsOf(doc);
  canvas.addEventListener(
    "focusin",
    (e) => {
      if (isField(e.target as Element)) void redraws.keep(location.href);
    },
    live,
  );
  // The field still to put back after a reload.
  let pending: FieldPlace | undefined;
  // The page is being redrawn in place, and a write came while it was.
  let redrawing = false;
  let again = false;
  const reloadWhenIdle = async (): Promise<void> => {
    if (leaving) return;
    // Keys typed while the field isn't back yet are held from the panel: they count once it is.
    const wait = pending ? IDLE_MS : lastKey + IDLE_MS - Date.now();
    if (wait > 0) {
      setTimeout(() => void reloadWhenIdle(), wait);
      return;
    }
    const check = await checkPage(location.pathname);
    if (leaving) return;
    // Typing came back while the site was asked: the reload waits for the next pause.
    if (pending || lastKey + IDLE_MS > Date.now()) {
      void reloadWhenIdle();
      return;
    }
    if (!check.ok) {
      reloading = false;
      tell(check.problem);
      return;
    }
    tell(undefined);
    // A page the site couldn't draw has no parts to redraw: it is drawn anew, the field put back.
    if (open && isField(canvas.activeElement) && !failed(doc)) {
      // A page that changed shape, or one the site can't serve just now, can't be redrawn in
      // place: the site shows the page as it was until the field is left, when it loads anew.
      // The field being typed in comes first: a reload now would take it from under the hands.
      // Only once it is redrawn does the page wait for the field: a write or a field left
      // meanwhile would else start a second redraw over this one.
      redrawing = true;
      await redraws.redraw(location.href);
      redrawing = false;
      waitingToLeave = true;
      noteClients();
      // A write that came meanwhile is redrawn now; a field left meanwhile brings the page.
      if (again) {
        again = false;
        waitingToLeave = false;
        void reloadWhenIdle();
      } else fieldLeft();
      return;
    }
    reloading = false;
    host.reload();
  };
  // The field was left: the page is asked about again (it may have changed since), then reloads.
  const fieldLeft = (): void => {
    if (!waitingToLeave || (open && isField(canvas.activeElement))) return;
    waitingToLeave = false;
    void reloadWhenIdle();
  };
  canvas.addEventListener("focusout", () => setTimeout(fieldLeft, 0), live);
  globalThis.addEventListener(
    "beforeunload",
    () => {
      leaving = true;
    },
    live,
  );
  // Still here, so the page didn't go after all: the held reload comes due again.
  const stayed = (): void => {
    if (!leaving) return;
    leaving = false;
    if (reloading) void reloadWhenIdle();
  };
  doc.addEventListener("pointerdown", stayed, { capture: true, signal: ended.signal });

  // The field being typed in, kept as the page goes and put back once the panel has drawn it. A
  // page that goes again before then keeps the field it was to put back (and keys.ts the keys).
  globalThis.addEventListener(
    "pagehide",
    () => {
      const now = Date.now();
      if (pending) keepField({ ...pending, at: now });
      else keepField(open ? placeOf(canvas, location.pathname, now) : undefined);
    },
    live,
  );
  const settle = (): void => {
    pending = undefined;
    lastKey = Date.now();
  };
  const putBackWhenDrawn = (place: FieldPlace): void => {
    pending = place;
    const ready = (): boolean => {
      if (!fieldIn(canvas, place)) return false;
      // After the row's own effects, which may set its caret.
      setTimeout(() => {
        putBack(canvas, place, takeHeld(globalThis));
        settle();
      }, 0);
      return true;
    };
    // A field drawn already has nothing more to draw: its keys are given back now, not held on.
    if (ready()) return;
    // The panel draws the page anew after a reload: the field comes with it.
    const drawn = new MutationObserver(() => {
      if (!ready()) return;
      drawn.disconnect();
      clearTimeout(givenUp);
    });
    drawn.observe(box, { childList: true, subtree: true });
    const givenUp = setTimeout(() => {
      drawn.disconnect();
      if (pending !== place) return;
      takeHeld(globalThis);
      settle();
    }, HOLD_MS);
    ended.signal.addEventListener("abort", () => {
      drawn.disconnect();
      clearTimeout(givenUp);
    });
  };

  /** What the keys do before the panel has drawn, or once it has gone. */
  const NO_KEYS: PanelKeys = { back: () => false, search: nothing, show: nothing };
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

  const close = (): void => host.toggle(false);

  const toggled = (state: boolean): void => {
    open = state;
    keepOpen(state);
    if (!state) {
      setTimeout(fieldLeft, 0);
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
    root ??= createRoot(box);
    root.render(
      <StrictMode>
        <Boundary onClose={close}>
          <Panel
            address={location.pathname}
            onClose={close}
            onChanged={onChanged}
            onKeys={onKeys}
            onProblem={onProblem}
          />
        </Boundary>
      </StrictMode>,
    );
  };

  /**
   * On the client page, which says only what a client without a link reads: a note, drawn by the
   * Site manager alone, that galleries are in the panel, with a button that opens their list.
   */
  const noteClients = (): void => {
    if (location.pathname !== CLIENT_PAGE || doc.querySelector("[data-manage-note]")) return;
    const note = doc.createElement("p");
    note.dataset["manageNote"] = "clients";
    note.style.cssText =
      "display:flex;flex-wrap:wrap;align-items:center;gap:0.75rem;margin:1rem max(1rem, calc(50% - 20rem));padding:0.75rem 1rem;border:1px dashed currentColor;border-radius:8px;font:inherit";
    const button = doc.createElement("button");
    button.type = "button";
    button.textContent = CLIENT_WORDS.pageOpen;
    button.style.cssText =
      "min-height:44px;padding:0 1rem;border:1px solid currentColor;border-radius:6px;background:none;color:inherit;font:inherit;cursor:pointer";
    button.addEventListener("click", () => {
      keepPlace(GALLERIES_PLACE);
      // Open already: the panel steps there, and keeps what it holds unsaved.
      if (open) keys.show(GALLERIES_PLACE.screen);
      else host.toggle(true);
    });
    note.append(CLIENT_WORDS.pageNote, button);
    (doc.querySelector("main") ?? doc.body).prepend(note);
  };

  doc.addEventListener(
    "keydown",
    (e) => {
      lastKey = Date.now();
      stayed();
      // A key that is part of a word being composed (an accent, a character picked from a list) is
      // the input method's: Escape there closes its list, not the panel.
      if (e.isComposing || e.keyCode === 229) return;
      if (isToggleKey(e)) {
        e.preventDefault();
        host.toggle(!open);
      } else if (isSearchKey(e) && open) {
        // The site's own search takes ⌘K too, on the window: the open panel keeps it from there.
        // While the panel is closed, ⌘K is the site's.
        e.preventDefault();
        e.stopPropagation();
        keys.search();
      } else if (e.key === "Escape" && open && siteHasEscape(doc)) {
        // The site's own dialog (its menu, search, a photo) takes Escape; the panel stays open.
        steppedBack = true;
      } else if (e.key === "Escape" && open) {
        // Escape steps back a screen; on the first screen it closes the panel. Astro closes the app
        // on Escape too, but only while its toolbar shows: closing() keeps it from undoing a step.
        steppedBack = keys.back();
        if (!steppedBack) host.toggle(false);
      }
    },
    live,
  );
  // Astro closes the app as Escape is let go, and only while its toolbar shows. With the toolbar
  // hidden it never asks, so the step back is forgotten once the key is up and Astro has had its
  // turn: left standing, it would refuse the next real close from the toolbar's button.
  doc.addEventListener(
    "keyup",
    (e) => {
      if (e.key === "Escape")
        setTimeout(() => {
          steppedBack = false;
        }, 0);
    },
    live,
  );

  const holdReload = (): boolean => {
    if (!open) return false;
    // A write while the page waits for the field to be left: it is redrawn again at the next pause.
    if (redrawing) again = true;
    else if (!reloading || waitingToLeave) {
      reloading = true;
      waitingToLeave = false;
      void reloadWhenIdle();
    }
    return true;
  };
  const page = globalThis as Record<string, unknown>;
  page[HOLD_HOOK] = holdReload;
  ended.signal.addEventListener("abort", () => {
    if (page[HOLD_HOOK] === holdReload) delete page[HOLD_HOOK];
  });

  return {
    toggled,
    start: () => {
      noteClients();
      const back = readField(location.pathname);
      keepField(undefined);
      if (readOpen()) host.toggle(true);
      if (readOpen() && back) putBackWhenDrawn(back);
      else takeHeld(globalThis);
      // A write that landed as the page came back: its reload waits for the panel too.
      if (takeOwed(globalThis)) holdReload();
      // A page the site can't draw: the panel says why, and putting it right brings the page.
      else if (failed(doc))
        void checkPage(location.pathname).then((check) => tell(check.ok ? problem : check.problem));
    },
    closing: () => {
      const stay = steppedBack;
      steppedBack = false;
      if (!stay) giveBack ||= inPanel();
      return !stay;
    },
    holdReload,
    dispose: () => {
      ended.abort();
      root?.unmount();
      root = undefined;
      doc.querySelector("[data-manage-note]")?.remove();
      box.remove();
      sheet.remove();
    },
  };
};
