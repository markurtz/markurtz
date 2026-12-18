// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The table: one row per picture shown, with its name, time, place, tags and where it is. A click
 * on a row picks it, as a tile does.
 *
 * @module
 */

import { WHERE_WORDS } from "../../shared/marks.tsx";
import { pickOf } from "../../shared/Tile.tsx";
import { nameOf, useShown } from "../../store/media.ts";
import { useStore } from "../../store/store.ts";

export const TableView = () => {
  const shown = useShown();
  const [selected, store] = useStore((s) => s.selected);
  const order = shown.map((p) => p.id);
  return (
    <table className="table-view">
      <thead>
        <tr>
          <th scope="col">Name</th>
          <th scope="col">Taken</th>
          <th scope="col">Town</th>
          <th scope="col">Who</th>
          <th scope="col">What</th>
          <th scope="col">Scene</th>
          <th scope="col">Where</th>
        </tr>
      </thead>
      <tbody>
        {shown.map((p) => (
          <tr
            key={p.id}
            aria-selected={selected.has(p.id)}
            onClick={(e) => store.pick(p.id, pickOf(e), order)}
          >
            <td>{nameOf(p)}</td>
            <td>{p.facts.taken ?? ""}</td>
            <td>{p.facts.town ?? ""}</td>
            <td>{p.facts.who.join(", ")}</td>
            <td>{p.facts.what.join(", ")}</td>
            <td>{p.facts.scene.join(", ")}</td>
            <td>{WHERE_WORDS[p.where]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};
