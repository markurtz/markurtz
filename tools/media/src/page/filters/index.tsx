// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The filter, as the middle's top line shows it: a Filter button with how many values are picked,
 * opening a pop-over of every facet's values, each with its count and a help line (Location,
 * Selection and Sync side by side, the kind of change under them); and a chip for
 * each thing the filter holds, with Clear filters.
 *
 * @module
 */

import { useMemo } from "react";
import { label } from "../model.ts";
import { RemovableChip } from "../shared/Chip.tsx";
import { Popover, usePopover } from "../shared/Popover.tsx";
import { useTip } from "../shared/Tip.tsx";
import { useMedia } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import { leafOf } from "../views/gallery/layout.ts";
import { countsOf, type Facet, type FacetValue, FACETS, isFiltered, pickedOf } from "./facets.ts";
import { countText } from "../shared/Progress.tsx";
import "./filters.css";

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
      <label {...tip} className="facet-value">
        <input type="checkbox" checked={props.picked} onChange={props.onToggle} />
        <span className="truncate">{props.value.name}</span>
        <small className="facet-count">{countText(props.count)}</small>
      </label>
      {shown}
    </>
  );
};

/** One facet's values, under their headings, each a checkbox with its count. */
const FacetValues = (props: {
  readonly facet: Facet;
  readonly counts: Readonly<Record<string, number>>;
  /** Why its values can't be picked now, if they can't. */
  readonly off?: string | undefined;
}) => {
  const [picked, store] = useStore((s) => s.filter.values[props.facet.id]);
  return (
    <fieldset className={`facet facet--${props.facet.id}`} disabled={props.off !== undefined}>
      <legend>{props.facet.name}</legend>
      {props.off && <p className="facet-off">{props.off}</p>}
      <ul>
        {props.facet.values.map((v) => (
          <li key={v.value}>
            <Value
              value={v}
              count={props.counts[v.value] ?? 0}
              picked={picked?.includes(v.value) === true}
              onToggle={() => store.toggleValue(props.facet.id, v.value)}
            />
          </li>
        ))}
      </ul>
    </fieldset>
  );
};

/** The facets shown side by side, as a picture has one value of each. */
const SIDE_BY_SIDE: ReadonlySet<string> = new Set(["location", "selection", "sync"]);

/** The Filter button and its pop-over. */
export const FilterButton = (props: { readonly facets?: readonly Facet[] }) => {
  const facets = props.facets ?? FACETS;
  const [filter, store] = useStore((s) => s.filter);
  const [album] = useStore((s) => s.album);
  const media = useMedia();
  const pop = usePopover();
  const unchecked = media.data?.unchecked;
  const counts = useMemo(
    () =>
      pop.open
        ? countsOf(media.data?.pictures ?? [], filter, { album, checked: !unchecked }, facets)
        : {},
    [pop.open, media.data, filter, album, facets, unchecked],
  );
  /** Why a facet's values can't be picked: the album's check failed, and it needs it. */
  const offOf = (f: Facet): string | undefined =>
    f.needsCheck && unchecked ? `This album couldn't be checked: ${unchecked.reason}` : undefined;
  const picked = pickedOf(filter, facets).length;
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
          width={560}
          onClose={pop.close}
        >
          <div className="facet-row">
            {facets
              .filter((f) => SIDE_BY_SIDE.has(f.id))
              .map((f) => (
                <FacetValues key={f.id} facet={f} counts={counts[f.id] ?? {}} off={offOf(f)} />
              ))}
          </div>
          {facets
            .filter((f) => !SIDE_BY_SIDE.has(f.id))
            .map((f) => (
              <FacetValues key={f.id} facet={f} counts={counts[f.id] ?? {}} off={offOf(f)} />
            ))}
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
  const picked = pickedOf(filter, props.facets ?? FACETS);
  if (!isFiltered(filter)) return null;
  return (
    <div className="filter-chips">
      {picked.map((p) => (
        <RemovableChip
          key={`${p.facet}:${p.value}`}
          text={p.name}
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
