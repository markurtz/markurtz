// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The right column with nothing picked: what is in view, by where it is, each line picking those
 * pictures.
 *
 * @module
 */

import type { Picture, Where } from "../api.ts";
import { WHERE_WORDS } from "../shared/marks.tsx";
import { useShown } from "../store/media.ts";
import { useStore } from "../store/store.ts";

export const InView = () => {
  const shown = useShown();
  const [, store] = useStore((s) => s.selected);
  const where = Map.groupBy(shown, (p: Picture) => p.where);
  return (
    <section className="in-view" aria-label="In view">
      <h2>In view</h2>
      <p className="muted">{shown.length}</p>
      <ul>
        {(["both", "cloud", "local"] as const satisfies readonly Where[]).flatMap((w) => {
          const here = where.get(w);
          return here
            ? [
                <li key={w}>
                  <button type="button" onClick={() => store.select(here.map((p) => p.id))}>
                    {WHERE_WORDS[w]} <small>{here.length}</small>
                  </button>
                </li>,
              ]
            : [];
        })}
      </ul>
    </section>
  );
};
