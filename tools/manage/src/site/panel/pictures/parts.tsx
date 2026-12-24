// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the List and Grid views share: what they are given, a picture's thumbnail with its select
 * mark, its name with its state icons, and a group's head with its actions.
 *
 * @module
 */

import { type ReactNode, useState } from "react";
import type { Picture } from "../../../app/albums/types.ts";
import { useDock } from "../kit/dock.ts";
import { Icon } from "../kit/icons.tsx";
import { Hint, type MenuItem, Menu, PictureState as States, Tick } from "../kit/parts.tsx";
import type { OnEdit } from "./Cells.tsx";
import { nameOf, thumbOf } from "./model.ts";
import type { Grouped, Guess, Guesses, PictureState } from "./shape.ts";
import { WORKSPACE_WORDS as W } from "./words.ts";

/** A picture as the views show it: the picture, with the edits waiting laid over it, and its state. */
export interface Item {
  readonly picture: Picture;
  readonly state: PictureState;
}

/** What the bulk bar can open, for a group's actions too. */
export type BulkTool = "words" | "tags" | "place" | "shift";

/** What every view is given. */
export interface ViewProps {
  readonly groups: readonly Grouped<Item>[];
  /** The page's covers, by file number. */
  readonly covers: readonly number[];
  readonly selected: ReadonlySet<string>;
  readonly onSelect: (next: ReadonlySet<string>) => void;
  /** The picture open, if one is. */
  readonly open: string | undefined;
  readonly onOpen: (id: string | undefined) => void;
  readonly guesses: Guesses;
  readonly onTick: (ids: readonly string[], on: boolean) => void;
  /** Keeps an edit of some pictures' files for Publish. */
  readonly onEdit: (ids: readonly string[]) => OnEdit;
  readonly onAccept: (guess: Guess) => void;
  /** Selects a group's pictures and opens one of the bulk bar's tools on them. */
  readonly onGroupTool: (ids: readonly string[], tool: BulkTool) => void;
  /** One picture, as it opens in this view at this width: in place, or in the drawer. */
  readonly one: (id: string) => ReactNode;
  /** Whether the page asks for words: a client gallery's photos go without. */
  readonly wantsAlt: boolean;
  /** Whether the tick can change at all: a client gallery Sends instead. */
  readonly ticks: boolean;
  /** Whether a time says its day: the groups aren't days. */
  readonly dated: boolean;
  /** Whether the drawer is open beside the view, at Full. */
  readonly drawer: boolean;
}

/** A picture's file number on the site, which the page's covers name. */
const numberOf = (p: Picture): number | undefined => {
  const n = Number(p.cloud?.ref.entry);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

/** Whether a picture is one of the page's covers. */
export const isCover = (p: Picture, covers: readonly number[]): boolean => {
  const n = numberOf(p);
  return n !== undefined && covers.includes(n);
};

/** The selection with a picture added or taken away; with Shift, the run from the last one picked. */
export const toggled = (
  selected: ReadonlySet<string>,
  id: string,
  order: readonly string[],
  range: boolean,
  last: string | undefined,
): Set<string> => {
  const next = new Set(selected);
  if (range && last && last !== id) {
    const a = order.indexOf(last);
    const b = order.indexOf(id);
    if (a >= 0 && b >= 0) {
      for (const x of order.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(x);
      return next;
    }
  }
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
};

/** A picture's thumbnail alone: its web copy, or the site's preview while that loads or fails. */
export const Thumb = ({
  picture,
  className,
}: {
  readonly picture: Picture;
  readonly className: string;
}) => {
  const src = thumbOf(picture);
  const preview = picture.cloud?.preview;
  const [failed, setFailed] = useState(false);
  return (
    <span
      className={className}
      style={preview ? { backgroundImage: `url("${preview}")` } : undefined}
    >
      {src && !failed ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
      ) : null}
    </span>
  );
};

/**
 * A picture's thumbnail: opens the picture, with its select mark in the corner (shown on hover,
 * and always once something is selected).
 */
export const Thumbnail = ({
  picture,
  selected,
  onSelect,
  onOpen,
  className,
}: {
  readonly picture: Picture;
  readonly selected: boolean;
  readonly onSelect: (range: boolean) => void;
  readonly onOpen: () => void;
  readonly className: string;
}) => {
  const name = nameOf(picture);
  const src = thumbOf(picture);
  const preview = picture.cloud?.preview;
  const [failed, setFailed] = useState(false);
  return (
    <span className={`pw-thumb ${className}`} data-selected={selected || undefined}>
      <button
        type="button"
        className="pw-thumb-open"
        aria-label={W.open(name)}
        title={name}
        data-focus={picture.id}
        style={preview ? { backgroundImage: `url("${preview}")` } : undefined}
        onClick={onOpen}
      >
        {src && !failed ? (
          <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
        ) : null}
      </button>
      <label className="pw-select" title={W.select(name)}>
        <input
          type="checkbox"
          checked={selected}
          aria-label={W.select(name)}
          onChange={() => undefined}
          onClick={(e) => onSelect(e.shiftKey)}
        />
        <span aria-hidden="true">
          <Icon name="check" />
        </span>
      </label>
    </span>
  );
};

/**
 * A picture's name with its state icons after it; a blocked picture's words go on the line
 * below, so the name keeps its room.
 */
export const Name = ({ item, small }: { readonly item: Item; readonly small?: ReactNode }) => {
  // A few words at a glance; the state's hover says the reasons whole.
  const blocked = item.state.sync === "blocked" ? item.state.syncWord : undefined;
  return (
    <span className="pw-name">
      <b>{nameOf(item.picture)}</b>
      <States at={item.state.lives} sync={item.state.sync} why={item.state.syncWhy} word={false} />
      {small || blocked ? (
        <small>
          {blocked ? (
            <span className="k-state-word pw-blocked" title={item.state.syncWhy}>
              {blocked}
            </span>
          ) : null}
          {blocked && small ? " · " : null}
          {small}
        </small>
      ) : null}
    </span>
  );
};

/** A picture's tick, as the views draw it: off where it can't change. */
export const PictureTick = ({
  item,
  ticks,
  onTick,
}: {
  readonly item: Item;
  readonly ticks: boolean;
  readonly onTick: (on: boolean) => void;
}) =>
  // A client gallery takes every photo: there is nothing to tick.
  ticks ? (
    <span className="pw-tick">
      <Tick
        on={item.state.on}
        label={W.tickOf(nameOf(item.picture))}
        why={item.state.on ? W.goesOn : (item.state.offWhy ?? W.goesOn)}
        {...(item.state.canTick ? { onChange: onTick } : {})}
      />
      {/* Why it is left off, for the keyboard too: a hover alone can't be reached. */}
      {!item.state.on && item.state.offWhy ? (
        <Hint text={item.state.offWhy} className="pw-tick-why">
          <Icon name="info" />
        </Hint>
      ) : null}
    </span>
  ) : null;

/**
 * A group's head: its title and count, a box that selects its pictures, and its actions (Shift
 * times, Set place, Tag all): a menu at the Panel width, words wider.
 */
export const GroupHead = ({
  group,
  selected,
  onSelect,
  onTool,
  tools,
}: {
  readonly group: Grouped<Item>;
  readonly selected: ReadonlySet<string>;
  readonly onSelect: (next: ReadonlySet<string>) => void;
  readonly onTool: (ids: readonly string[], tool: BulkTool) => void;
  /** The tools the bulk bar has. */
  readonly tools: readonly BulkTool[];
}) => {
  const dock = useDock();
  const ids = group.items.map((x) => x.picture.id);
  const all = ids.length > 0 && ids.every((id) => selected.has(id));
  const some = !all && ids.some((id) => selected.has(id));
  const actions: { tool: BulkTool; label: string; icon: "clock" | "pin" | "tag" }[] = [
    { tool: "shift", label: W.shiftTimes, icon: "clock" },
    { tool: "place", label: W.setPlace, icon: "pin" },
    { tool: "tags", label: W.tagAll, icon: "tag" },
  ];
  const offered = actions.filter((a) => tools.includes(a.tool));
  return (
    <div className="pw-group-head">
      <label className="pw-select pw-group-select" title={W.selectGroup(group.title)}>
        <input
          type="checkbox"
          checked={all}
          ref={(el) => {
            if (el) el.indeterminate = some;
          }}
          aria-label={W.selectGroup(group.title)}
          onChange={() => {
            const next = new Set(selected);
            for (const id of ids)
              if (all) next.delete(id);
              else next.add(id);
            onSelect(next);
          }}
        />
        <span aria-hidden="true">
          <Icon name={some ? "minus" : "check"} />
        </span>
      </label>
      <h4>
        {group.title}
        {group.more ? <span className="pw-group-more">{` · ${group.more}`}</span> : null}
      </h4>
      <small>{W.groupCount(ids.length)}</small>
      <span className="pw-bar-gap" />
      {offered.length === 0 ? null : dock === "panel" ? (
        <Menu
          label={W.groupActions}
          items={offered.map((a): MenuItem => ({
            label: a.label,
            icon: a.icon,
            onPick: () => onTool(ids, a.tool),
          }))}
        />
      ) : (
        <span className="pw-group-tools">
          {offered.map((a) => (
            <button
              key={a.tool}
              type="button"
              className="pw-tool"
              title={a.label}
              onClick={() => onTool(ids, a.tool)}
            >
              <Icon name={a.icon} />
              <span className="pw-tool-words">
                {a.tool === "shift" ? W.shift : a.tool === "place" ? W.place : W.tag}
              </span>
            </button>
          ))}
        </span>
      )}
    </div>
  );
};
