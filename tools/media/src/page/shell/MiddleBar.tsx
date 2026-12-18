// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { label } from "../model.ts";
import { ViewTools } from "../select/index.tsx";
import { type Side, useStore, VIEWS } from "../store/store.ts";

/** The sides the middle can show, in words. */
export const SIDE_WORDS: Readonly<Record<Side, string>> = {
  after: "After sync",
  now: "On the site now",
};

/** The middle's top line: the five views, the search and filters, and which side it shows. */
export const MiddleBar = () => {
  const [view, store] = useStore((s) => s.view);
  const [side] = useStore((s) => s.side);
  return (
    <div className="middle-bar">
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
      <fieldset className="side-switch">
        <legend className="vh">Show</legend>
        {(["after", "now"] as const).map((s) => (
          <button key={s} type="button" aria-pressed={side === s} onClick={() => store.setSide(s)}>
            {SIDE_WORDS[s]}
          </button>
        ))}
      </fieldset>
    </div>
  );
};
