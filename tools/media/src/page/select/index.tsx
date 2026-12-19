// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Finding and picking. In the middle's top line: the search box, where, status and alt text
 * filters, a chip for each tag or pick the filter holds, the order, and in the gallery its grouping
 * and tile size, then how many show. Under it the selection bar: how many are picked (and how many
 * of those the filter hides), Tag, Place and Time (each opening its part of the right column), Show
 * only these, Pick all shown and Clear. ⌘A picks every picture shown, in any view.
 *
 * @module
 */

import type { Where } from "../api.ts";
import { GROUPS, label } from "../model.ts";
import { WHERE_WORDS } from "../shared/marks.tsx";
import { EVERY, NOWHERE, useMedia, useShown } from "../store/media.ts";
import { type Grouping, type Sort, type Store, useStore } from "../store/store.ts";
import { useViewKeys } from "./keys.ts";
import { leafOf } from "../views/gallery/layout.ts";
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

/** A tag held by the filter, in words: `what|Animals|Penguin` is "What: Penguin". */
const tagWords = (tag: string): string =>
  `${label(tag.slice(0, tag.indexOf("|")))}: ${leafOf(tag)}`;

/** The filter's tags and picks, each a chip that takes it out. */
const Held = ({ store }: { readonly store: Store }) => {
  const [filter] = useStore((s) => s.filter);
  return (
    <>
      {filter.tags.map((t) => (
        <button
          key={t}
          type="button"
          className="chip held"
          title={t.replaceAll("|", " › ")}
          onClick={() => store.setFilter({ tags: filter.tags.filter((x) => x !== t) })}
        >
          {tagWords(t)}
          <span aria-hidden="true"> ×</span>
          <span className="vh"> (take out)</span>
        </button>
      ))}
      {filter.only.length > 0 && (
        <button type="button" className="chip held" onClick={() => store.setFilter({ only: [] })}>
          Only {filter.only.length} picked
          <span aria-hidden="true"> ×</span>
          <span className="vh"> (take out)</span>
        </button>
      )}
    </>
  );
};

/** The middle's search, filters, order, grouping and size, and the count. */
export const ViewTools = () => {
  const [filter, store] = useStore((s) => s.filter);
  const [side] = useStore((s) => s.side);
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
  const filtered =
    filter.words !== "" ||
    filter.where !== "" ||
    filter.status !== "" ||
    filter.noAlt ||
    filter.tags.length > 0 ||
    filter.only.length > 0;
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
      <select
        aria-label="Where"
        value={filter.where}
        onChange={(e) => store.setFilter({ where: e.target.value as Where | "" })}
      >
        <option value="">Anywhere</option>
        {(["both", "cloud", "local"] as const).map((w) => (
          <option key={w} value={w}>
            {WHERE_WORDS[w]}
          </option>
        ))}
      </select>
      <select
        aria-label="Status"
        value={filter.status}
        onChange={(e) => store.setFilter({ status: e.target.value })}
      >
        <option value="">{side === "after" ? "Going at the next Sync" : "On the site now"}</option>
        <option value={EVERY}>Every status</option>
        <option value={NOWHERE}>No place to go yet</option>
        {GROUPS.map((g) => (
          <optgroup key={g.group} label={g.name}>
            <option value={g.group}>All {g.name.toLowerCase()}</option>
            {g.statuses.map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <button
        type="button"
        className="chip"
        aria-pressed={filter.noAlt}
        onClick={() => store.setFilter({ noAlt: !filter.noAlt })}
      >
        No alt text
      </button>
      <Held store={store} />
      {filtered && (
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={() => store.clearFilter()}
        >
          Clear filters
        </button>
      )}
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
