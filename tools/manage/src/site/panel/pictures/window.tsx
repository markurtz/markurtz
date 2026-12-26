// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Drawing only what is on screen. The views split their groups into pages of a few dozen pictures
 * (a day is a natural page; a long day is split), and a page far from the screen is an empty box
 * of the height it had, or of a guess before it was ever drawn. As the panel scrolls, pages near
 * the screen draw and those far from it empty again, so a page of 3,000 pictures holds a few
 * hundred rows at once.
 *
 * Where the browser can't say what is near the screen (an old browser, a test's page), every page
 * draws.
 *
 * @module
 */

import { type ReactNode, useEffect, useState } from "react";

/** How many pictures a page holds at most. */
export const PAGE = 40;

/** How far from the screen a page still draws, in px. */
const NEAR = "1200px 0px";

/** A group's pictures cut into pages. */
export const pagesOf = <T,>(items: readonly T[], size = PAGE): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out.length ? out : [[]];
};

/** Whether a box is near the screen; always, where the browser can't tell. */
const useNear = (box: Element | null): boolean => {
  const [near, setNear] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (!box || typeof IntersectionObserver === "undefined") return undefined;
    const root = box.closest(".screen");
    // A page that holds the focus stays drawn, so the focus never drops out of the list.
    const holds = (): boolean => {
      const doc = box.getRootNode() as Document | ShadowRoot;
      return doc.activeElement !== null && box.contains(doc.activeElement);
    };
    // Several changes can come at once in a fast scroll: the last is how it stands now.
    const seen = new IntersectionObserver(
      (entries) => setNear(Boolean(entries.at(-1)?.isIntersecting) || holds()),
      { root, rootMargin: NEAR },
    );
    seen.observe(box);
    return () => seen.disconnect();
  }, [box]);
  return near;
};

/**
 * One page of a view: its rows while near the screen, else an empty box as tall as it was last
 * drawn. A table's page is a body whose stand-in is one empty row across its `columns`.
 */
export const Page = ({
  guess,
  keep = false,
  columns,
  children,
  as: As = "div",
  className,
}: {
  /** The height to guess before the page was ever drawn, in px. */
  readonly guess: number;
  /** Draw it whatever: it holds the focus, or the picture open. */
  readonly keep?: boolean;
  /** For a table's body: how many columns its stand-in row spans. */
  readonly columns?: number;
  readonly children: () => ReactNode;
  readonly as?: "div" | "tbody" | "ul";
  readonly className?: string;
}) => {
  const [box, setBox] = useState<HTMLElement | null>(null);
  const near = useNear(box);
  // Its height as last measured, and the guess that was for: a page that now holds other rows (a
  // view switched, a filter set, a narrower dock) stands in at its new guess, not its old size.
  const [sized, setSized] = useState({ guess, height: guess });
  const height = sized.guess === guess ? sized.height : guess;
  const drawn = near || keep;
  // The height it had while drawn, for the stand-in once it empties.
  useEffect(() => {
    if (!drawn || !box || typeof ResizeObserver === "undefined") return undefined;
    const watch = new ResizeObserver(([e]) => {
      const h = e?.contentRect.height;
      if (h) setSized({ guess, height: h });
    });
    watch.observe(box);
    return () => watch.disconnect();
  }, [drawn, box, guess]);
  const stand =
    As === "tbody" ? (
      <tr aria-hidden="true" className="pw-page-stand">
        {/* oxlint-disable-next-line jsx-a11y/control-has-associated-label -- an empty stand-in, hidden */}
        <td colSpan={columns} style={{ height }} />
      </tr>
    ) : null;
  return (
    <As
      ref={setBox as never}
      className={className}
      data-page={drawn ? "drawn" : "empty"}
      style={drawn || As === "tbody" ? undefined : { height }}
    >
      {drawn ? children() : stand}
    </As>
  );
};
