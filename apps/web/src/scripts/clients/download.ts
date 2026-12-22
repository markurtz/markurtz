// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * One photo's download menu: its small JPEG for sharing, its full-size JPEG for screens and print
 * shops, and its print file when it has one, each with a line on what it is for. A film has no
 * menu: it downloads as it is. The menu opens beside the photo's download button, in the grid or
 * in the photo viewer, which holds a copy of the tile's buttons.
 *
 * @module
 */

import {
  downloadName,
  downloadsOf,
  type Download,
  type Photo,
} from "@markurtz/media-contract/gallery";
import { $, $$ } from "../dom";
import type { Portal } from "./page";
import { photoUrl, type Session } from "./session";

/** The room kept between the menu and its button, and the window's sides, in pixels. */
const GAP = 8;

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
  fill(s, menu, photo, has);
  // The open photo viewer makes the rest of the page inert, so the menu goes inside it, and back
  // to the page as the viewer closes: the viewer's next photo replaces everything inside it.
  const viewer = button.closest("dialog");
  const home = viewer ?? p.root;
  if (menu.parentElement !== home) {
    home.append(menu);
    viewer?.addEventListener("close", () => p.root.append(menu), { once: true });
  }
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
  menu?.addEventListener("click", (e) => {
    if (e.target instanceof Element && e.target.closest("a[data-dl]")) menu.hidePopover();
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
