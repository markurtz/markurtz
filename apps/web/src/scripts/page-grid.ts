// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A page's photo grid (`ul.pgrid`) runs on rows a quarter of a photo row tall. Each block in it
 * (words, a note, a place) gets as many of those rows as its words need, so a short one leaves no
 * hole under it and a long one runs over nothing. Without scripts a block's row grows to fit it
 * instead. Shared by albums, recipes and the client portal.
 *
 * @module
 */

import { $$ } from "./dom";

/** How many grid rows make a photo row (src/styles/site/11-studio.css). */
export const ROWS_PER_PHOTO = 4;

/** The blocks albums draw (PageBlock.astro). */
const BLOCKS = ".pg-b";

/**
 * The height of one of a grid's rows, from its width: a photo row is two thirds of a column.
 *
 * @param width The grid's width.
 * @param columns How many columns it has.
 * @param gap The gap between its rows and columns.
 */
export const rowHeight = (width: number, columns: number, gap: number): number => {
  const photo = ((width - (columns - 1) * gap) / columns) * (2 / 3);
  return (photo - (ROWS_PER_PHOTO - 1) * gap) / ROWS_PER_PHOTO;
};

/**
 * How many rows a block takes: enough for its height, and at least one.
 *
 * @param need The block's own height.
 * @param row One row's height.
 * @param gap The gap between rows.
 */
export const rowsFor = (need: number, row: number, gap: number): number =>
  Math.max(1, Math.ceil((need + gap) / (row + gap)));

/**
 * Gives every block in the grids under `root` the rows its words need.
 *
 * @param root Where the grids are.
 * @param blocks Which of a grid's items are blocks.
 */
export const sizeBlocks = (root: ParentNode = document, blocks = BLOCKS): void => {
  for (const ul of $$("ul.pgrid", root)) {
    const css = getComputedStyle(ul);
    const columns = css.gridTemplateColumns.split(" ").filter(Boolean).length || 1;
    const gap = Number.parseFloat(css.rowGap) || 0;
    const row = rowHeight(ul.clientWidth, columns, gap);
    if (!(row > 0)) continue;
    for (const li of $$(`:scope > ${blocks}`, ul)) {
      // Its words' own height, not the rows it was given.
      li.style.gridRowEnd = "";
      li.style.gridRowEnd = `span ${rowsFor(li.scrollHeight, row, gap)}`;
    }
  }
};

/**
 * Sizes the blocks now, and a grid's again whenever its width changes, as when the window
 * narrows or the tab holding it opens. A grid drawn later is sized by whoever draws it.
 *
 * @returns Stops watching.
 */
export const initPageGrids = (root: ParentNode = document, blocks = BLOCKS): (() => void) => {
  const grids = $$("ul.pgrid", root);
  if (grids.length === 0) return () => {};
  const widths = new WeakMap<Element, number>();
  const watch = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      if (widths.get(target) === target.clientWidth) continue;
      widths.set(target, target.clientWidth);
      sizeBlocks(target.parentElement ?? root, blocks);
    }
  });
  for (const ul of grids) watch.observe(ul);
  return () => watch.disconnect();
};
