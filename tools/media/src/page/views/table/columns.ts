// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The table's columns: which there are, which can be edited, and which are shown in what order,
 * kept in the browser between launches.
 *
 * @module
 */

import { useState } from "react";

/** Every column, in its first order. */
export const COLUMNS = [
  "thumb",
  "name",
  "location",
  "selection",
  "sync",
  "marks",
  "taken",
  "zone",
  "town",
  "who",
  "what",
  "scene",
  "title",
  "alt",
  "rating",
  "headline",
  "caption",
] as const;

/** One column. */
export type Column = (typeof COLUMNS)[number];

/** Each column's heading. */
export const HEADINGS: Readonly<Record<Column, string>> = {
  thumb: "Picture",
  name: "Name",
  location: "Location",
  selection: "Selection",
  sync: "Sync",
  marks: "Marks",
  taken: "Taken",
  zone: "Zone",
  town: "Town",
  who: "Who",
  what: "What",
  scene: "Scene",
  title: "Title",
  alt: "Alt text",
  rating: "Rating",
  headline: "Headline",
  caption: "Caption",
};

/** The columns that hold a fact, which a cell edits. */
export const EDITABLE: readonly Column[] = [
  "taken",
  "zone",
  "town",
  "who",
  "what",
  "scene",
  "title",
  "alt",
  "rating",
  "headline",
  "caption",
];

/** Whether a column holds a fact that can be edited. */
export const isEditable = (c: string): boolean => (EDITABLE as readonly string[]).includes(c);

/** The columns shown, in order. */
export interface Layout {
  readonly order: readonly Column[];
  readonly hidden: readonly Column[];
}

/** Where the layout is kept. */
export const LAYOUT_KEY = "media-app.table";

/** The first layout: every column, in order. */
export const FIRST_LAYOUT: Layout = { order: COLUMNS, hidden: [] };

/** A kept layout, checked: unknown columns left out, missing ones put back at the end. */
export const layoutOf = (kept: string | null): Layout => {
  try {
    const got = JSON.parse(kept ?? "") as Partial<Layout>;
    const known = (c: unknown): c is Column => (COLUMNS as readonly unknown[]).includes(c);
    const order = [...new Set((got.order ?? []).filter(known))];
    return {
      order: [...order, ...COLUMNS.filter((c) => !order.includes(c))],
      hidden: (got.hidden ?? []).filter(known),
    };
  } catch {
    return FIRST_LAYOUT;
  }
};

/** Moves a column one place earlier or later among those shown, passing over hidden ones. */
export const moved = (
  order: readonly Column[],
  column: Column,
  by: -1 | 1,
  hidden: readonly Column[] = [],
): Column[] => {
  const at = order.indexOf(column);
  let to = at + by;
  while (hidden.includes(order[to] as Column)) to += by;
  if (to < 0 || to >= order.length) return [...order];
  const next = order.filter((c) => c !== column);
  next.splice(to, 0, column);
  return next;
};

/** The table's layout, kept in the browser. */
export const useLayout = (kept: Storage | null = globalThis.localStorage) => {
  const [layout, setLayout] = useState<Layout>(() => layoutOf(kept?.getItem(LAYOUT_KEY) ?? null));
  const set = (next: Layout): void => {
    setLayout(next);
    try {
      kept?.setItem(LAYOUT_KEY, JSON.stringify(next));
    } catch {
      // Storage refused: the layout holds for this launch.
    }
  };
  return {
    layout,
    shown: layout.order.filter((c) => !layout.hidden.includes(c)),
    toggle: (c: Column): void =>
      set({
        ...layout,
        hidden: layout.hidden.includes(c)
          ? layout.hidden.filter((h) => h !== c)
          : [...layout.hidden, c],
      }),
    move: (c: Column, by: -1 | 1): void =>
      set({ ...layout, order: moved(layout.order, c, by, layout.hidden) }),
    reset: (): void => set(FIRST_LAYOUT),
  };
};
