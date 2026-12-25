// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The download menu: a photo's small JPEG for sharing, its full-size JPEG for screens and print
 * shops, and its print file when it has one, each with a line on what it is for (which says HDR
 * for an HDR photo). A film has no menu: it downloads as it is. The menu opens beside the photo's
 * download button, in the grid or in the photo viewer, which holds a copy of the tile's buttons.
 *
 * "Download all" and a selection's download open the same menu for their set: Share or Screen,
 * and Print only for a selection whose every photo has a print file; otherwise a line says how
 * many have one. Its lines say HDR when any photo of the set is HDR. Films download as they are
 * whichever is picked.
 *
 * @module
 */

import {
  downloadName,
  downloadsOf,
  type Download,
  type Photo,
} from "@markurtz/media-contract/gallery";
import { $, $$, ownClick, VIEWER_STEP } from "../dom";
import type { Portal } from "./page";
import { photoUrl, type Session } from "./session";

/** The room kept between the menu and its button, and the window's sides, in pixels. */
const GAP = 8;

/** What a pick does while the menu is open for a set; nothing while it is open for one photo. */
let picked: ((d: Download) => void) | undefined;

/** The button the open menu belongs to, which takes the keyboard back when the menu closes. */
let opener: HTMLElement | undefined;

/** Whether the menu is showing, as the browser last said. */
let open = false;

/**
 * The menu's own button, while a press on it is under way: the browser closes an open menu on a
 * press outside it, so the click that follows must not open it again.
 */
let closing: HTMLElement | undefined;

/** The downloads a set's menu offers: Share and Screen, and Print when every photo has one. */
export const setChoices = (
  photos: readonly Photo[],
  { print }: { readonly print: boolean },
): Download[] => {
  const stills = photos.filter((x) => !x.film);
  const all = print && stills.length > 0 && stills.every((x) => x.print !== undefined);
  return ["share", "screen", ...(all ? (["print"] as const) : [])];
};

/** How many of a set's photos have a print file, when some but not all do; else nothing. */
export const printsOf = (photos: readonly Photo[]): { n: number; total: number } | undefined => {
  const stills = photos.filter((x) => !x.film);
  const n = stills.filter((x) => x.print !== undefined).length;
  return n > 0 && n < stills.length ? { n, total: stills.length } : undefined;
};

/** Starts one file's download. */
export const startDownload = (href: string, name: string): void => {
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
};

/** Where the menu goes: under its button, else over it, inside the window. */
export const menuAt = (
  button: Pick<DOMRect, "left" | "right" | "top" | "bottom">,
  menu: Pick<DOMRect, "width" | "height">,
  view: { readonly width: number; readonly height: number },
): { readonly left: number; readonly top: number } => {
  const left = Math.max(GAP, Math.min(button.right - menu.width, view.width - menu.width - GAP));
  const below = button.bottom + GAP;
  const top =
    below + menu.height <= view.height - GAP
      ? below
      : Math.max(GAP, button.top - GAP - menu.height);
  return { left, top };
};

/**
 * Answers a photo's download button: a film downloads, a photo opens its menu with only the
 * downloads it has.
 */
export const openDownloads = (p: Portal, s: Session, button: HTMLElement): void => {
  const photo = s.gallery.photos.find((x) => x.id === button.dataset["photo"]);
  if (!photo || !p.canDownload()) return;
  const has = downloadsOf(photo);
  if (!has.length) {
    startDownload(photoUrl(s, photo.id, "original"), photo.file);
    return;
  }
  const menu = $<HTMLElement>("[data-dl-menu]");
  if (!menu) return;
  picked = undefined;
  fill(s, menu, photo, has);
  note(menu, "");
  show(p, menu, button);
};

/**
 * Opens the menu for a set of photos, beside the button that asked: Download all (`print` false)
 * or a selection. A pick hands the download it names to `pick`. A set of films alone has nothing
 * to choose, so `pick` has it at once.
 */
export const openSetDownloads = (
  p: Portal,
  button: HTMLElement,
  photos: readonly Photo[],
  { print }: { readonly print: boolean },
  pick: (d: Download) => void,
): void => {
  const menu = $<HTMLElement>("[data-dl-menu]");
  if (!menu || !photos.some((x) => !x.film)) {
    pick("screen");
    return;
  }
  const has = setChoices(photos, { print });
  picked = pick;
  for (const a of $$<HTMLAnchorElement>("a[data-dl]", menu)) {
    const d = a.dataset["dl"] as Download;
    a.hidden = !has.includes(d);
    // Nothing to follow: a pick is answered here.
    a.href = "#";
    a.removeAttribute("download");
  }
  helpLines(
    menu,
    photos.some((x) => x.hdr === true),
  );
  const some = print ? printsOf(photos) : undefined;
  note(menu, some ? p.t("dl.printSome", some) : "");
  show(p, menu, button);
};

/** Shows the menu beside its button, inside the photo viewer when it is open. */
const show = (p: Portal, menu: HTMLElement, button: HTMLElement): void => {
  // The open photo viewer makes the rest of the page inert, so the menu goes inside it, and back
  // to the page as the viewer closes: the viewer's next photo replaces everything inside it.
  const viewer = button.closest("dialog");
  const home = viewer ?? p.root;
  if (menu.parentElement !== home) {
    home.append(menu);
    viewer?.addEventListener("close", () => p.root.append(menu), { once: true });
  }
  // A press on the open menu's own button closes it: by pointer the browser already has, and by
  // keyboard it closes here.
  if (closing === button) {
    closing = undefined;
    return;
  }
  if (open && opener === button) {
    menu.hidePopover();
    return;
  }
  // Open for another button: it closes there first, as a menu can't be shown twice.
  if (open) menu.hidePopover();
  opener = button;
  menu.showPopover();
  const at = menuAt(button.getBoundingClientRect(), menu.getBoundingClientRect(), {
    width: innerWidth,
    height: innerHeight,
  });
  menu.style.left = `${at.left}px`;
  menu.style.top = `${at.top}px`;
  $<HTMLElement>("a:not([hidden])", menu)?.focus();
};

/** Sets the menu's choices for a photo, hiding a print file it doesn't have. */
const fill = (s: Session, menu: HTMLElement, photo: Photo, has: readonly Download[]): void => {
  for (const a of $$<HTMLAnchorElement>("a[data-dl]", menu)) {
    const d = a.dataset["dl"] as Download;
    a.hidden = !has.includes(d);
    if (a.hidden) continue;
    a.href = photoUrl(s, photo.id, d);
    a.download = downloadName(photo, d);
  }
  helpLines(menu, photo.hdr === true);
};

/** Shows each choice's HDR line in place of its plain one, or the plain ones. */
const helpLines = (menu: HTMLElement, hdr: boolean): void => {
  for (const a of $$<HTMLAnchorElement>("a[data-dl]", menu)) {
    const lit = $<HTMLElement>("[data-help-hdr]", a);
    if (!lit) continue;
    lit.hidden = !hdr;
    ($("[data-help]", a) as HTMLElement).hidden = hdr;
  }
};

/** Sets the line under the choices, or hides it with none: the portal's menu always has one. */
const note = (menu: HTMLElement, text: string): void => {
  const line = $<HTMLElement>("[data-dl-note]", menu) as HTMLElement;
  line.textContent = text;
  line.hidden = text === "";
};

/** Where the arrow keys move in the menu, from the choice the keyboard is on. */
const STEPS: Readonly<Record<string, (at: number, n: number) => number>> = {
  ArrowDown: (at, n) => (at + 1) % n,
  ArrowUp: (at, n) => (at - 1 + n) % n,
  Home: () => 0,
  End: (_, n) => n - 1,
};

/** Wires the menu: a choice starts its download and closes it; the arrow keys move between them. */
export const initDownloads = (): void => {
  const menu = $<HTMLElement>("[data-dl-menu]");
  open = false;
  closing = undefined;
  menu?.addEventListener("click", (e) => {
    const a = e.target instanceof Element ? e.target.closest<HTMLElement>("a[data-dl]") : null;
    if (!a) return;
    const pick = picked;
    if (pick) {
      // A set's choice leads nowhere, so it has nothing to open in a new tab or window.
      e.preventDefault();
      if (ownClick(e as MouseEvent)) return;
      picked = undefined;
    }
    menu.hidePopover();
    pick?.(a.dataset["dl"] as Download);
  });
  // The middle button on a set's choice would open the page again in a new tab.
  menu?.addEventListener("auxclick", (e) => {
    if (picked && e.target instanceof Element && e.target.closest("a[data-dl]")) e.preventDefault();
  });
  menu?.addEventListener("beforetoggle", (e) => {
    open = (e as ToggleEvent).newState === "open";
  });
  document.addEventListener(
    "pointerdown",
    (e) => {
      closing = open && opener?.contains(e.target as Node) ? opener : undefined;
    },
    true,
  );
  // The viewer's next photo has its own download button: the menu open for the last one closes.
  document.addEventListener(VIEWER_STEP, () => {
    if (open) menu?.hidePopover();
  });
  // Closed without a pick (Escape, or a press elsewhere): the set's pick is dropped, and the
  // keyboard goes back to the button when the close left it nowhere or on a choice now hidden.
  menu?.addEventListener("toggle", (e) => {
    if ((e as ToggleEvent).newState !== "closed") return;
    picked = undefined;
    const on = document.activeElement;
    if (opener?.isConnected && (on === null || on === document.body || menu.contains(on)))
      opener.focus();
    opener = undefined;
  });
  menu?.addEventListener("keydown", (e) => {
    const step = STEPS[e.key];
    if (!step) return;
    e.preventDefault();
    const choices = $$<HTMLAnchorElement>("a[data-dl]:not([hidden])", menu);
    const at = choices.indexOf(document.activeElement as HTMLAnchorElement);
    choices[step(Math.max(at, 0), choices.length)]?.focus();
  });
};
