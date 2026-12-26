// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Where a row is drawn on the site: picking a row scrolls the site to it and outlines it, without
 * touching the site's own markup. The panel finds a row by the ids the site already renders (a
 * section's jump link) and the page's title by its heading.
 *
 * @module
 */

import { useLayoutEffect, useState } from "react";
import type { Row } from "./api.ts";

/** A heading's region: the section it names, if there is one, else the heading itself. */
const regionOf = (el: HTMLElement): HTMLElement =>
  /^H[1-6]$/.test(el.tagName) ? (el.closest<HTMLElement>("section") ?? el) : el;

/**
 * The element a row is drawn as on the site, if the page shows it: the page's title for Details,
 * else the element with the row's id (a section's jump link; Home's headings end in `-h`), as the
 * whole section a heading names.
 */
export const targetOf = (row: Row, doc: Document = document): HTMLElement | null => {
  if (row.kind === "details")
    return doc.querySelector<HTMLElement>("main h1") ?? doc.querySelector<HTMLElement>("h1");
  if (!row.anchor) return null;
  const el = doc.getElementById(row.anchor) ?? doc.getElementById(`${row.anchor}-h`);
  return el ? regionOf(el) : null;
};

/**
 * An entry's card on a list page: the card with the entry's slug as its id, or the card that links
 * to its page.
 */
export const cardOf = (
  entry: { readonly folder: string; readonly address: string },
  doc: Document = document,
): HTMLElement | null => {
  const slug = entry.folder.split("/").at(-1) ?? "";
  const byId = slug ? doc.getElementById(slug) : null;
  if (byId) return byId;
  // The site's own link to its page, with or without the closing slash; a link to another site
  // that happens to end the same way is not it.
  const here = new URL(doc.baseURI);
  const address = entry.address.replace(/\/$/, "");
  const link = [...doc.querySelectorAll<HTMLAnchorElement>("main a[href]")].find((a) => {
    const to = new URL(a.href, here);
    return to.origin === here.origin && to.pathname.replace(/\/$/, "") === address;
  });
  return link ? (link.closest<HTMLElement>("li, article") ?? link) : null;
};

/** Whether the person asked for less motion. */
export const reducedMotion = (): boolean =>
  globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/** Scrolls the site to a row's element. */
export const showOnSite = (target: HTMLElement): void =>
  target.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });

/** The box around an element, as the window shows it now. */
interface Box {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

const boxOf = (target: HTMLElement): Box => {
  const r = target.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height };
};

const same = (a: Box | undefined, b: Box): boolean =>
  a !== undefined &&
  a.top === b.top &&
  a.left === b.left &&
  a.width === b.width &&
  a.height === b.height;

/**
 * An outline drawn over the site around an element, following it as the site scrolls and
 * reflows. It takes no clicks, so the site under it works as it does for visitors.
 *
 * It measures only when something moved: the window scrolled or changed size, the element or the
 * page changed size, or the site drew part of the page anew. An element the site replaced is off
 * the page, so it is found again; while none is found, nothing is drawn.
 *
 * @param target The element to draw around.
 * @param again Finds the element again once the site has drawn it anew.
 */
export const Outline = ({
  target,
  again,
}: {
  readonly target: HTMLElement | null;
  readonly again?: () => HTMLElement | null;
}) => {
  const [box, setBox] = useState<Box>();
  // Measured before the next paint, so a new element is never drawn around where the last was.
  useLayoutEffect(() => {
    if (!target) return undefined;
    const doc = target.ownerDocument;
    let el: HTMLElement | null = target;
    let frame = 0;
    let last: Box | undefined;
    const soon = (): void => {
      frame ||= requestAnimationFrame(measure);
    };
    const sized = new ResizeObserver(soon);
    const measure = (): void => {
      frame = 0;
      if (!el?.isConnected) {
        el = again?.() ?? null;
        if (el) sized.observe(el);
      }
      const next = el?.isConnected ? boxOf(el) : undefined;
      if (next ? !same(last, next) : last !== undefined) setBox((last = next));
    };
    sized.observe(target);
    sized.observe(doc.documentElement);
    const drawn = new MutationObserver(soon);
    drawn.observe(doc.body, { childList: true, subtree: true });
    globalThis.addEventListener("scroll", soon, { capture: true, passive: true });
    globalThis.addEventListener("resize", soon);
    measure();
    return () => {
      cancelAnimationFrame(frame);
      sized.disconnect();
      drawn.disconnect();
      globalThis.removeEventListener("scroll", soon, { capture: true });
      globalThis.removeEventListener("resize", soon);
    };
  }, [target, again]);
  if (!target || !box) return null;
  return (
    <div
      className="outline"
      aria-hidden="true"
      style={{ top: box.top - 4, left: box.left - 4, width: box.width + 8, height: box.height + 8 }}
    />
  );
};
