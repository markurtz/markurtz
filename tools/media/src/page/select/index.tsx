// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Finding and picking: the search box, status and alt text filters and the count in the middle's
 * top line, and the selection bar.
 *
 * @module
 */

import { GROUPS, label } from "../model.ts";
import { useMedia, useShown } from "../store/media.ts";
import { useStore } from "../store/store.ts";

/** The middle's search, filters and count. */
export const ViewTools = () => {
  const [filter, store] = useStore((s) => s.filter);
  const shown = useShown();
  const media = useMedia();
  const total = media.data?.pictures.length ?? 0;
  return (
    <div className="view-tools">
      <input
        type="search"
        data-search
        placeholder="Search names, words, tags, places  /"
        aria-label="Search"
        value={filter.words}
        onChange={(e) => store.setFilter({ words: e.target.value })}
      />
      <select
        aria-label="Status"
        value={filter.status}
        onChange={(e) => store.setFilter({ status: e.target.value })}
      >
        <option value="">Every status</option>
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
      <span className="count">
        {shown.length === total ? total : `${shown.length} of ${total}`}
      </span>
    </div>
  );
};

/** The selection bar: how many are picked, and Clear. Shown while more than one is picked. */
export const SelectionBar = () => {
  const [selected, store] = useStore((s) => s.selected);
  if (selected.size < 2) return null;
  return (
    <div className="selection-bar" role="toolbar" aria-label="Selection">
      <span>{selected.size} selected</span>
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => store.clear()}>
        Clear
      </button>
    </div>
  );
};
