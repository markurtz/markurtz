// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Finding and selecting. The middle's toolbar is one line: the five views, the search box, Filter
 * and the View menu (sort, grouping and picture size). Under it the quick filters, each with its
 * count, and how many pictures show. Under that, while anything is selected, the selection bar:
 * how many are selected (and how many of those the filter hides), Tag, Place and Time (each
 * opening its part of the right column), Exclude from album, Filter to selection, Select all and
 * Clear. ⌘A selects every picture shown, in any view.
 *
 * @module
 */

import { type ReactNode, useMemo } from "react";
import type { AlbumId, Local } from "../api.ts";
import { FilterButton } from "../filters/index.tsx";
import { countsOf, QUICK, QUICK_FACET } from "../filters/facets.ts";
import { useLocal } from "../album/local.ts";
import { label } from "../model.ts";
import { ToggleChip } from "../shared/Chip.tsx";
import { Popover, usePopover } from "../shared/Popover.tsx";
import { countText } from "../shared/Progress.tsx";
import { useTip } from "../shared/Tip.tsx";
import { useShell } from "../shell/context.ts";
import { useFilterContext, useMedia, usePicked, useShown } from "../store/media.ts";
import { type Grouping, type Sort, type Store, useStore, VIEWS } from "../store/store.ts";
import { alsoExcluded, excludable, exclusionsOf, withExclusions } from "./exclude.ts";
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
  ["folder", "By folder"],
  ["none", "None"],
];

/** One choice of a View menu's group: a radio, its name. */
const Choice = (props: {
  readonly name: string;
  readonly group: string;
  readonly checked: boolean;
  readonly onPick: () => void;
}) => (
  <label className="view-choice">
    <input type="radio" name={props.group} checked={props.checked} onChange={props.onPick} />
    <span className="truncate">{props.name}</span>
  </label>
);

/** A group of the View menu: its heading, then its choices. */
const Group = (props: { readonly title: string; readonly children?: ReactNode }) => (
  <fieldset className="view-group">
    <legend>{props.title}</legend>
    {props.children}
  </fieldset>
);

/** The View menu: the order, and in the gallery its grouping and picture size. */
export const ViewMenu = () => {
  const [sort, store] = useStore((s) => s.sort);
  const [view] = useStore((s) => s.view);
  const [grouping] = useStore((s) => s.grouping);
  const [size] = useStore((s) => s.size);
  const pop = usePopover();
  const { props: tip, tip: shown } = useTip<HTMLSpanElement>("Sort, group and picture size");
  return (
    <>
      <span {...tip} className="view-button">
        <button type="button" className="btn btn--sm" aria-haspopup="dialog" {...pop.button}>
          View
        </button>
      </span>
      {shown}
      {pop.open && (
        <Popover
          anchor={pop.anchor}
          label="View"
          className="view-pop"
          width={240}
          align="end"
          onClose={pop.close}
        >
          <Group title="Sort">
            {SORTS.map(([words, s]) => (
              <Choice
                key={words}
                name={words}
                group="view-sort"
                checked={s.by === sort.by && s.desc === sort.desc}
                onPick={() => store.setSort(s)}
              />
            ))}
          </Group>
          {view === "gallery" && (
            <>
              <Group title="Group">
                {GROUPINGS.map(([g, words]) => (
                  <Choice
                    key={g}
                    name={words}
                    group="view-group"
                    checked={grouping === g}
                    onPick={() => store.setGrouping(g)}
                  />
                ))}
              </Group>
              <Group title="Picture size">
                <input
                  type="range"
                  aria-label="Picture size"
                  min={80}
                  max={480}
                  step={20}
                  value={size}
                  onChange={(e) => store.setSize(Number(e.target.value))}
                />
              </Group>
            </>
          )}
        </Popover>
      )}
    </>
  );
};

/** The middle's toolbar, on one line: the views, the search, Filter and View. */
export const Toolbar = () => {
  const [view, store] = useStore((s) => s.view);
  const [words] = useStore((s) => s.filter.words);
  const shown = useShown();
  useViewKeys((e) => {
    if (e.key !== "a" || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return false;
    store.select(shown.map((p) => p.id));
    return true;
  });
  return (
    <div className="toolbar">
      <nav className="views" aria-label="View">
        {VIEWS.map((v, i) => (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            aria-keyshortcuts={`Alt+${i + 1}`}
            onClick={() => store.setView(v)}
          >
            {label(v)}
          </button>
        ))}
      </nav>
      <input
        type="search"
        data-search
        placeholder="Search  /"
        aria-label="Search names, words, tags and places"
        aria-keyshortcuts="/"
        value={words}
        onChange={(e) => store.setFilter({ words: e.target.value })}
      />
      <FilterButton />
      <ViewMenu />
    </div>
  );
};

/** One quick filter: its name and count, its meaning in a tip. */
const Quick = (props: {
  readonly name: string;
  readonly short?: string | undefined;
  readonly help?: string | undefined;
  readonly count: number;
  readonly pressed: boolean;
  readonly onClick: () => void;
}) => {
  const { props: tip, tip: shown } = useTip<HTMLSpanElement>(props.help);
  return (
    <>
      <span {...tip} className="quick" data-empty={(!props.count && !props.pressed) || undefined}>
        <ToggleChip pressed={props.pressed} count={props.count} onClick={props.onClick}>
          {props.short ? (
            <>
              <span className="quick-long">{props.name}</span>
              <span className="quick-short" aria-hidden="true">
                {props.short}
              </span>
            </>
          ) : (
            props.name
          )}
        </ToggleChip>
      </span>
      {shown}
    </>
  );
};

/**
 * The quick filters, each with how many it would show given the rest of the filter: All, Needs
 * attention, Unsaved edits, Suggestions and Changes at next Sync. Then how many show.
 */
export const QuickFilters = () => {
  const [filter, store] = useStore((s) => s.filter);
  const media = useMedia();
  const context = useFilterContext();
  const shown = useShown();
  const pictures = media.data?.pictures;
  const counts = useMemo(
    () => countsOf(pictures ?? [], filter, context, [QUICK_FACET])[QUICK_FACET.id] ?? {},
    [pictures, filter, context],
  );
  if (!pictures?.length) return null;
  const on = filter.values[QUICK_FACET.id]?.[0];
  const pick = (value: string | undefined): void => {
    const { [QUICK_FACET.id]: _was, ...rest } = filter.values;
    store.setFilter({
      values: value === undefined ? rest : { ...rest, [QUICK_FACET.id]: [value] },
    });
  };
  const total = pictures.length;
  return (
    <fieldset className="quick-filters">
      <legend className="vh">Quick filters</legend>
      <Quick
        name="All"
        count={counts[""] ?? 0}
        pressed={on === undefined}
        onClick={() => pick(undefined)}
      />
      {QUICK.map((q) => (
        <Quick
          key={q.value}
          name={q.name}
          short={q.short}
          help={q.help}
          count={counts[q.value] ?? 0}
          pressed={on === q.value}
          onClick={() => pick(on === q.value ? undefined : q.value)}
        />
      ))}
      <span className="count" aria-live="polite" data-all={shown.length === total || undefined}>
        {shown.length === total
          ? `${countText(total)} ${total === 1 ? "item" : "items"}`
          : `${countText(shown.length)} of ${countText(total)}`}
      </span>
    </fieldset>
  );
};

/**
 * Opens a part of the right column for the pictures selected: the column, then the part's fold,
 * then its first field (a button only where it has none), so Tag, Place and Time go straight to
 * typing.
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

/** T, P and K: the part of the right column each opens for the pictures selected. */
const PART_KEYS: Readonly<Record<string, "tags" | "place" | "time">> = {
  t: "tags",
  p: "place",
  k: "time",
};

/** A selection bar's button: its name, with what it does in a tip. */
const Action = (props: {
  readonly children: ReactNode;
  readonly help: string;
  readonly onClick: () => void;
  readonly disabled?: boolean;
  readonly keys?: string;
}) => {
  const { props: tip, tip: shown } = useTip<HTMLButtonElement>(props.help);
  return (
    <>
      <button
        {...tip}
        type="button"
        className="btn btn--ghost btn--sm"
        disabled={props.disabled}
        {...(props.keys ? { "aria-keyshortcuts": props.keys } : {})}
        onClick={props.onClick}
      >
        {props.children}
      </button>
      {shown}
    </>
  );
};

/** Exclude from album: the selected pictures' files leave the album, with Undo in the toast. */
const useExclude = () => {
  const [album] = useStore((s) => s.album);
  const picked = usePicked();
  const media = useMedia();
  const { read, save } = useLocal();
  const { tell } = useShell();
  const local = read.data?.local;
  const count = album === undefined ? 0 : excludable(local, album, picked);
  const run = (): void => {
    // The button is off until the settings are read with the album open: both are here.
    const at = album as AlbumId;
    const exclusions = exclusionsOf(local as Local, at, picked);
    const names = [...exclusions.values()].reduce((n, l) => n + l.length, 0);
    if (!names) {
      tell({ text: "These pictures are already excluded." });
      return;
    }
    const ids = new Set(picked.map((p) => p.id));
    const also = alsoExcluded(exclusions, media.data?.pictures ?? [], ids);
    const others = also
      ? ` ${countText(also)} more with the same ${also === 1 ? "name goes" : "names go"} too.`
      : "";
    save.mutate((now) => withExclusions(now, at, exclusions), {
      onSuccess: () =>
        tell({
          text: `${countText(count)} ${count === 1 ? "picture" : "pictures"} excluded from the album`,
          more: `The files stay on your Mac. Sync won't remove copies already on the site.${others}`,
          action: {
            label: "Undo",
            run: () => save.mutate((now) => withExclusions(now, at, exclusions, true)),
          },
        }),
      onError: (error) => tell({ text: `Not excluded: ${error.message}`, tone: "problem" }),
    });
  };
  return { count, run, busy: save.isPending };
};

/** The selection bar, shown while anything is selected. */
export const SelectionBar = () => {
  const [selected, store] = useStore((s) => s.selected);
  const [only] = useStore((s) => s.filter.only);
  const shown = useShown();
  const exclude = useExclude();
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
      <span className="selection-count">
        {countText(selected.size)} selected
        {hidden > 0 && <small> · {countText(hidden)} hidden by the filter</small>}
      </span>
      <span className="selection-actions">
        <Action
          help="Add or remove Who, What and Scene tags."
          keys="T"
          onClick={() => openPart(store, "tags")}
        >
          Tag
        </Action>
        <Action help="Set where they were taken." keys="P" onClick={() => openPart(store, "place")}>
          Place
        </Action>
        <Action
          help="Set when they were taken, and the time zone."
          keys="K"
          onClick={() => openPart(store, "time")}
        >
          Time
        </Action>
        <Action
          help={
            exclude.count
              ? "Leaves them out of this album from the next Sync on. The files stay on your Mac."
              : "Only pictures in one of the album's folders can be excluded."
          }
          disabled={!exclude.count || exclude.busy}
          onClick={exclude.run}
        >
          Exclude from album
        </Action>
      </span>
      <span className="selection-end">
        {(only.length !== selected.size || !only.every((id) => selected.has(id))) && (
          <Action
            help="Show only the selected pictures."
            onClick={() => store.setFilter({ only: [...selected] })}
          >
            Filter to selection
          </Action>
        )}
        {visible < shown.length && (
          <Action
            help="Select every picture shown."
            keys="Meta+A"
            onClick={() => store.select(shown.map((p) => p.id))}
          >
            Select all {countText(shown.length)}
          </Action>
        )}
        <Action help="Select nothing." keys="Escape" onClick={() => store.clear()}>
          Clear
        </Action>
      </span>
    </div>
  );
};
