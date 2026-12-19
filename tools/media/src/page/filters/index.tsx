// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The filter, as the middle's toolbar shows it: a Filter button with how many values are picked,
 * opening a pop-over of every facet's values, each with its count and a help line: Location,
 * Selection and Sync side by side, then the kind of change, what pictures are missing, what waits
 * for review and problems with files, and what the pictures are (type, rating, camera, folder,
 * dates, tags and places). Under the toolbar, a chip for each thing the filter holds, with Clear
 * filters.
 *
 * @module
 */

import { useMemo, useState } from "react";
import { label } from "../model.ts";
import { RemovableChip } from "../shared/Chip.tsx";
import { Popover, usePopover } from "../shared/Popover.tsx";
import { useTip } from "../shared/Tip.tsx";
import { useFilterContext, useMedia } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import { leafOf } from "../views/gallery/layout.ts";
import {
  countsOf,
  DATE_FACET,
  type Facet,
  type FacetValue,
  FACETS,
  facetsFor,
  FROM,
  isFiltered,
  pickedOf,
  TO,
} from "./facets.ts";
import { countText } from "../shared/Progress.tsx";
import "./filters.css";

/** How many of a long list show before Show all. */
export const SHORT = 6;

/** One value: its checkbox, name and count; its meaning in a tip on hover or as the keys reach it. */
const Value = (props: {
  readonly value: FacetValue;
  readonly count: number;
  readonly picked: boolean;
  readonly onToggle: () => void;
}) => {
  const { props: tip, tip: shown } = useTip<HTMLLabelElement>(props.value.help);
  return (
    <>
      <label {...tip} className="facet-value" data-empty={props.count === 0 || undefined}>
        <input type="checkbox" checked={props.picked} onChange={props.onToggle} />
        <span className="truncate">{props.value.name}</span>
        <small className="facet-count">{countText(props.count)}</small>
      </label>
      {shown}
    </>
  );
};

/**
 * One facet's values, under their headings, each a checkbox with its count. A facet whose values
 * come from the album leaves out those no picture has, and shows the first few of a long list.
 */
const FacetValues = (props: {
  readonly facet: Facet;
  readonly counts: Readonly<Record<string, number>>;
  /** Why its values can't be picked now, if they can't. */
  readonly off?: string | undefined;
}) => {
  const [picked, store] = useStore((s) => s.filter.values[props.facet.id]);
  const [all, setAll] = useState(false);
  const { facet, counts } = props;
  const values = facet.found
    ? facet.values.filter((v) => (counts[v.value] ?? 0) > 0 || picked?.includes(v.value))
    : facet.values;
  if (!values.length) return null;
  const long = facet.found !== undefined && values.length > SHORT;
  const shown = long && !all ? values.slice(0, SHORT) : values;
  return (
    <fieldset className={`facet facet--${facet.id}`} disabled={props.off !== undefined}>
      <legend>{facet.name}</legend>
      {props.off ? (
        <p className="facet-off">{props.off}</p>
      ) : (
        facet.help && <p className="facet-off">{facet.help}</p>
      )}
      <ul>
        {shown.map((v) => (
          <li key={v.value}>
            <Value
              value={v}
              count={counts[v.value] ?? 0}
              picked={picked?.includes(v.value) === true}
              onToggle={() => store.toggleValue(facet.id, v.value)}
            />
          </li>
        ))}
      </ul>
      {long && (
        <button
          type="button"
          className="btn btn--ghost btn--sm facet-more"
          onClick={() => setAll((a) => !a)}
        >
          {all ? "Show fewer" : `Show all ${countText(values.length)}`}
        </button>
      )}
    </fieldset>
  );
};

/** The date range: from a day, to a day, or both, each set by hand. */
const DateRange = (props: { readonly first?: string; readonly last?: string }) => {
  const [picked, store] = useStore((s) => s.filter.values[DATE_FACET.id]);
  const end = (prefix: string): string =>
    picked?.find((v) => v.startsWith(prefix))?.slice(prefix.length) ?? "";
  const set = (prefix: string, day: string): void => {
    const rest = (picked ?? []).filter((v) => !v.startsWith(prefix));
    const { [DATE_FACET.id]: _was, ...others } = store.get().filter.values;
    const next = day ? [...rest, `${prefix}${day}`] : rest;
    store.setFilter({ values: next.length ? { ...others, [DATE_FACET.id]: next } : others });
  };
  return (
    <fieldset className="facet facet-dates">
      <legend>{DATE_FACET.name}</legend>
      <label>
        <span>From</span>
        <input
          type="date"
          value={end(FROM)}
          {...(props.first ? { min: props.first } : {})}
          {...(props.last ? { max: props.last } : {})}
          onChange={(e) => set(FROM, e.target.value)}
        />
      </label>
      <label>
        <span>To</span>
        <input
          type="date"
          value={end(TO)}
          {...(props.first ? { min: props.first } : {})}
          {...(props.last ? { max: props.last } : {})}
          onChange={(e) => set(TO, e.target.value)}
        />
      </label>
    </fieldset>
  );
};

/** The facets shown side by side, as a picture has one value of each. */
const SIDE_BY_SIDE: ReadonlySet<string> = new Set(["location", "selection", "sync"]);

/** The facet under them, its values in one row: the kind of change. */
const UNDER = "change";

/** The Filter button and its pop-over. */
export const FilterButton = (props: { readonly facets?: readonly Facet[] }) => {
  const [filter, store] = useStore((s) => s.filter);
  const media = useMedia();
  const context = useFilterContext();
  const pop = usePopover();
  const unchecked = media.data?.unchecked;
  const pictures = media.data?.pictures;
  const facets = useMemo(
    () => facetsFor(pictures ?? [], props.facets ?? FACETS),
    [pictures, props.facets],
  );
  const counts = useMemo(
    () => (pop.open ? countsOf(pictures ?? [], filter, context, facets) : {}),
    [pop.open, pictures, filter, context, facets],
  );
  const days = useMemo(
    () => (pictures ?? []).flatMap((p) => (p.day ? [p.day] : [])).toSorted(),
    [pictures],
  );
  /** Why a facet's values can't be picked: the album's check failed, and it needs it. */
  const offOf = (f: Facet): string | undefined =>
    f.needsCheck && unchecked ? `This album couldn't be checked: ${unchecked.reason}` : undefined;
  const picked = pickedOf(filter, facets).length;
  const menu = facets.filter((f) => !f.quick);
  const row = menu.filter((f) => SIDE_BY_SIDE.has(f.id));
  const under = menu.filter((f) => f.id === UNDER);
  const column = (about: boolean) =>
    menu
      .filter((f) => !SIDE_BY_SIDE.has(f.id) && f.id !== UNDER)
      .filter((f) => (f.heading !== undefined) === about)
      .map((f) =>
        f.id === DATE_FACET.id ? (
          <DateRange
            key={f.id}
            {...(days[0] ? { first: days[0] } : {})}
            {...(days.at(-1) ? { last: days.at(-1) as string } : {})}
          />
        ) : (
          <FacetValues key={f.id} facet={f} counts={counts[f.id] ?? {}} />
        ),
      );
  return (
    <>
      <button
        type="button"
        className="btn btn--sm filter-button"
        aria-haspopup="dialog"
        {...pop.button}
      >
        Filter
        {picked > 0 && <span className="chip-count">{picked}</span>}
      </button>
      {pop.open && (
        <Popover
          anchor={pop.anchor}
          label="Filter"
          className="filter-pop"
          width={600}
          onClose={pop.close}
        >
          <div className="facet-row">
            {row.map((f) => (
              <FacetValues key={f.id} facet={f} counts={counts[f.id] ?? {}} off={offOf(f)} />
            ))}
          </div>
          {under.map((f) => (
            <FacetValues key={f.id} facet={f} counts={counts[f.id] ?? {}} off={offOf(f)} />
          ))}
          <div className="filter-columns">
            <div className="filter-column">{column(false)}</div>
            <div className="filter-column">
              <h3 className="filter-heading">About the picture</h3>
              {column(true)}
            </div>
          </div>
          <footer className="filter-pop-foot">
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={!isFiltered(filter)}
              onClick={() => store.clearFilter()}
            >
              Clear filters
            </button>
          </footer>
        </Popover>
      )}
    </>
  );
};

/** A tag the filter holds, in words: `what|Animals|Penguin` is "What: Penguin". */
const tagWords = (tag: string): string =>
  `${label(tag.slice(0, tag.indexOf("|")))}: ${leafOf(tag)}`;

/** A chip for each thing the filter holds, each removing it, then Clear filters. */
export const FilterChips = (props: { readonly facets?: readonly Facet[] }) => {
  const [filter, store] = useStore((s) => s.filter);
  const media = useMedia();
  const pictures = media.data?.pictures;
  const facets = useMemo(
    () => facetsFor(pictures ?? [], props.facets ?? FACETS),
    [pictures, props.facets],
  );
  const picked = pickedOf(filter, facets);
  if (!picked.length && !filter.tags.length && !filter.only.length) return null;
  return (
    <div className="filter-chips">
      {picked.map((p) => (
        <RemovableChip
          key={`${p.facet}:${p.value}`}
          text={p.name}
          {...(p.full ? { title: p.full } : {})}
          onRemove={() => store.toggleValue(p.facet, p.value)}
        />
      ))}
      {filter.tags.map((t) => (
        <RemovableChip
          key={t}
          text={tagWords(t)}
          title={t.replaceAll("|", " › ")}
          onRemove={() => store.setFilter({ tags: filter.tags.filter((x) => x !== t) })}
        />
      ))}
      {filter.only.length > 0 && (
        <RemovableChip
          text={`${countText(filter.only.length)} selected`}
          onRemove={() => store.setFilter({ only: [] })}
        />
      )}
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => store.clearFilter()}>
        Clear filters
      </button>
    </div>
  );
};
