// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The gallery: the pictures shown, as tiles under a heading for each day. A heading picks its
 * day; double clicking a tile opens it on its own.
 *
 * @module
 */

import { dayText } from "../../model.ts";
import { Tile } from "../../shared/Tile.tsx";
import { useShown } from "../../store/media.ts";
import { useStore } from "../../store/store.ts";

export const GalleryView = () => {
  const shown = useShown();
  const [selected, store] = useStore((s) => s.selected);
  const [focus] = useStore((s) => s.focus);
  const [size] = useStore((s) => s.size);
  const order = shown.map((p) => p.id);
  const days = Map.groupBy(shown, (p) => p.day ?? "");
  return (
    <div className="gallery">
      {[...days].map(([day, pictures]) => (
        <section key={day} className="day">
          <h2>
            <button type="button" onClick={() => store.select(pictures.map((p) => p.id))}>
              {dayText(day)}
            </button>
            <small>{pictures.length}</small>
          </h2>
          <div className="tiles">
            {pictures.map((p) => (
              <Tile
                key={p.id}
                picture={p}
                selected={selected.has(p.id)}
                focused={focus === p.id}
                size={size}
                onPick={(how) => store.pick(p.id, how, order)}
                onOpen={() => {
                  store.pick(p.id);
                  store.setView("single");
                }}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
};
