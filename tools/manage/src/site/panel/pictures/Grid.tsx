// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Grid view: pick and scan. Each tile shows only its tick, its state icons, a red bar where
 * its words are missing, and a star on a cover; the tiles grow in number with the room. A tile
 * opens its picture: its own screen at the Panel and Wide widths, the drawer at Full, so pictures
 * can be filled in from the grid.
 *
 * @module
 */

import { useRef } from "react";
import { useDock } from "../kit/dock.ts";
import { Icon } from "../kit/icons.tsx";
import { PictureState as States } from "../kit/parts.tsx";
import { GROUP_TOOLS } from "./List.tsx";
import { GroupHead, isCover, PictureTick, Thumbnail, toggled, type ViewProps } from "./parts.tsx";
import { WORKSPACE_WORDS as W } from "./words.ts";

/** The Grid view. */
export const Grid = (props: ViewProps) => {
  const dock = useDock();
  const last = useRef<string>(undefined);
  const order = props.groups.flatMap((g) => g.items.map((x) => x.picture.id));
  return (
    <div className="pw-grid-view" data-dock={dock}>
      {props.groups.map((g) => (
        <section key={g.key} className="pw-group" aria-label={g.title}>
          <GroupHead
            group={g}
            selected={props.selected}
            onSelect={props.onSelect}
            onTool={props.onGroupTool}
            tools={GROUP_TOOLS}
          />
          <ul className="pw-tiles">
            {g.items.map((x) => {
              const p = x.picture;
              const selected = props.selected.has(p.id);
              return (
                <li
                  key={p.id}
                  className="pw-tile"
                  data-selected={selected || undefined}
                  data-off={x.state.on ? undefined : true}
                  data-open={props.open === p.id || undefined}
                >
                  <Thumbnail
                    picture={p}
                    className="tile"
                    selected={selected}
                    onSelect={(range) => {
                      props.onSelect(toggled(props.selected, p.id, order, range, last.current));
                      last.current = p.id;
                    }}
                    onOpen={() => props.onOpen(p.id)}
                  />
                  <span className="pw-tile-tick">
                    <PictureTick
                      item={x}
                      ticks={props.ticks}
                      onTick={(on) => props.onTick([p.id], on)}
                    />
                  </span>
                  <span className="pw-tile-states">
                    <States
                      at={x.state.lives}
                      sync={x.state.sync}
                      why={x.state.syncWhy}
                      word={false}
                    />
                  </span>
                  {x.state.syncWord ? (
                    <span className="pw-tile-blocked" aria-hidden="true">
                      {x.state.syncWord}
                    </span>
                  ) : null}
                  {isCover(p, props.covers) ? (
                    <span className="pw-tile-cover" title={W.cover}>
                      <Icon name="star" />
                      <span className="vh">{W.cover}</span>
                    </span>
                  ) : null}
                  {props.wantsAlt && x.state.needs.includes("words") ? (
                    <span className="pw-tile-need" title={W.wordsNeeded}>
                      <span className="vh">{W.wordsNeeded}</span>
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
};
