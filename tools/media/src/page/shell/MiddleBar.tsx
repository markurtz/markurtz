// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { FilterChips } from "../filters/index.tsx";
import { label } from "../model.ts";
import { ViewTools } from "../select/index.tsx";
import { useStore, VIEWS } from "../store/store.ts";

/** The middle's top line: the five views, the search and filters; under it the filter's chips. */
export const MiddleBar = () => {
  const [view, store] = useStore((s) => s.view);
  return (
    <div className="middle-bar">
      <div className="middle-line">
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
        <ViewTools />
      </div>
      <FilterChips />
    </div>
  );
};
