// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Where a row is drawn on the site: picking a row scrolls the site to it and outlines it, without
 * touching the site's own markup. The panel finds a row by the ids the site already renders (a
 * section's jump link) and the page's title by its heading.
 *
 * @module
 */

import { useEffect, useState } from "react";
import type { Row } from "./api.ts";

/** The element a row is drawn as on the site, if the page shows it. */
export const targetOf = (row: Row, doc: Document = document): HTMLElement | null =>
  row.kind === "details"
    ? (doc.querySelector<HTMLElement>("main h1") ?? doc.querySelector<HTMLElement>("h1"))
    : row.anchor
      ? doc.getElementById(row.anchor)
      : null;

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
 */
export const Outline = ({ target }: { readonly target: HTMLElement | null }) => {
  const [box, setBox] = useState<Box>();
  useEffect(() => {
    if (!target) return undefined;
    let frame = 0;
    let last: Box | undefined;
    const follow = (): void => {
      const next = boxOf(target);
      if (!same(last, next)) setBox((last = next));
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [target]);
  if (!target || !box) return null;
  return (
    <div
      className="outline"
      aria-hidden="true"
      style={{ top: box.top - 4, left: box.left - 4, width: box.width + 8, height: box.height + 8 }}
    />
  );
};
