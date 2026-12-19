// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Finding and picking. In the middle's top line: the search box, the Filter button, the order,
 * and in the gallery its grouping and tile size, then how many show. Under it the selection bar: how many are picked (and how many
 * of those the filter hides), Tag, Place and Time (each opening its part of the right column), Show
 * only these, Pick all shown and Clear. ⌘A picks every picture shown, in any view.
 *
 * @module
 */

import { FilterButton } from "../filters/index.tsx";
import { useMedia, useShown } from "../store/media.ts";
import { type Grouping, type Sort, type Store, useStore } from "../store/store.ts";
import { useViewKeys } from "./keys.ts";
import "./select.css";

/** The orders, in words. */
export const SORTS: readonly (readonly [string, Sort])[] = [
  ["Oldest first", { by: "taken", desc: false }],
  ["Newest first", { by: "taken", desc: true }],
  ["Name, A to Z", { by: "name", desc: false }],
  ["Name, Z to A", { by: "name", desc: true }],
];

/** The gallery's groupings, in words. */
export const GROUPINGS: readonly (readonly [Grouping, string])[] = [
  ["day", "By day"],
  ["scene", "By scene"],
  ["none", "No groups"],
];

/** The middle's search, filters, order, grouping and size, and the count. */
export const ViewTools = () => {
  const [filter, store] = useStore((s) => s.filter);
  const [sort] = useStore((s) => s.sort);
  const [view] = useStore((s) => s.view);
  const [grouping] = useStore((s) => s.grouping);
  const [size] = useStore((s) => s.size);
  const shown = useShown();
  const media = useMedia();
  const total = media.data?.pictures.length ?? 0;
  useViewKeys((e) => {
    if (e.key !== "a" || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return false;
    store.select(shown.map((p) => p.id));
    return true;
  });
  return (
    <div className="view-tools">
      <input
        type="search"
        data-search
        placeholder="Search names, words, tags, places  /"
        aria-label="Search"
        aria-keyshortcuts="/"
        value={filter.words}
        onChange={(e) => store.setFilter({ words: e.target.value })}
      />
      <FilterButton />
      <span className="view-tools-end">
        <select
          aria-label="Order"
          value={SORTS.findIndex(([, s]) => s.by === sort.by && s.desc === sort.desc)}
          onChange={(e) =>
            store.setSort((SORTS[Number(e.target.value)] as (typeof SORTS)[number])[1])
          }
        >
          {SORTS.map(([words], i) => (
            <option key={words} value={i}>
              {words}
            </option>
          ))}
        </select>
        {view === "gallery" && (
          <>
            <select
              aria-label="Groups"
              value={grouping}
              onChange={(e) => store.setGrouping(e.target.value as Grouping)}
            >
              {GROUPINGS.map(([g, words]) => (
                <option key={g} value={g}>
                  {words}
                </option>
              ))}
            </select>
            <input
              type="range"
              aria-label="Picture size"
              min={80}
              max={480}
              step={20}
              value={size}
              onChange={(e) => store.setSize(Number(e.target.value))}
            />
          </>
        )}
        <span className="count">
          {shown.length === total ? total : `${shown.length} of ${total}`}
        </span>
      </span>
    </div>
  );
};

/**
 * Opens a part of the right column for the pictures picked: the column, then the part's fold, then
 * its first field (a button only where it has none), so Tag, Place and Time go straight to typing.
 */
const openPart = (store: Store, part: "tags" | "place" | "time"): void => {
  store.fold("shell.right", true);
  store.fold(`panel.${part}`, true);
  requestAnimationFrame(() => {
    const body = document.getElementById(`fold-panel-${part}`);
    body?.scrollIntoView({ block: "nearest" });
    const field =
      body?.querySelector<HTMLElement>("input, textarea, select") ??
      body?.querySelector<HTMLElement>("button");
    field?.focus();
  });
};

/** T, P and K: the part of the right column each opens for the pictures picked. */
const PART_KEYS: Readonly<Record<string, "tags" | "place" | "time">> = {
  t: "tags",
  p: "place",
  k: "time",
};

/** The selection bar, shown while anything is picked. */
export const SelectionBar = () => {
  const [selected, store] = useStore((s) => s.selected);
  const [only] = useStore((s) => s.filter.only);
  const shown = useShown();
  useViewKeys((e) => {
    const part = PART_KEYS[e.key.toLowerCase()];
    if (!part || !selected.size || e.metaKey || e.ctrlKey || e.altKey) return false;
    openPart(store, part);
    return true;
  });
  if (selected.size === 0) return null;
  const visible = shown.filter((p) => selected.has(p.id)).length;
  const hidden = selected.size - visible;
  return (
    <div className="selection-bar" role="toolbar" aria-label="Selection">
      <span>
        {selected.size} selected
        {hidden > 0 && <small> · {hidden} hidden by the filter</small>}
      </span>
      <span className="selection-actions">
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={() => openPart(store, "tags")}
        >
          Tag
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={() => openPart(store, "place")}
        >
          Place
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={() => openPart(store, "time")}
        >
          Time
        </button>
      </span>
      <span className="selection-end">
        {(only.length !== selected.size || !only.every((id) => selected.has(id))) && (
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => store.setFilter({ only: [...selected] })}
          >
            Show only these
          </button>
        )}
        {visible < shown.length && (
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            aria-keyshortcuts="Meta+A"
            onClick={() => store.select(shown.map((p) => p.id))}
          >
            Pick all {shown.length}
          </button>
        )}
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          aria-keyshortcuts="Escape"
          onClick={() => store.clear()}
        >
          Clear
        </button>
      </span>
    </div>
  );
};
