// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What every view shares: what they are given, a picture's thumbnail with its select mark, its
 * name with its state icons and the marks that read at a glance (blocked, a guess, a warning), its
 * stars, and a group's head with its select box, its tick and its actions.
 *
 * Rows are drawn again only when their own picture, its state or its selection changes: what they
 * call back through is one object that never changes ({@link useCalls}).
 *
 * @module
 */

import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Picture } from "../../../app/albums/types.ts";
import { useDock } from "../kit/dock.ts";
import { Icon } from "../kit/icons.tsx";
import { Hint, type MenuItem, Menu, PictureState as States, Tick } from "../kit/parts.tsx";
import type { OnEdit } from "./Cells.tsx";
import { nameOf, numberOf, thumbOf } from "./model.ts";
import { type How, howOf, onControl } from "./select.ts";
import type { Grouped, Guess, Guesses, PictureState } from "./shape.ts";
import { WORKSPACE_WORDS as W } from "./words.ts";

/** A picture as the views show it: the picture, with the edits waiting laid over it, and its state. */
export interface Item {
  readonly picture: Picture;
  readonly state: PictureState;
}

/** What the bulk bar can open, for a group's actions too. */
export type BulkTool = "words" | "tags" | "place" | "shift";

/** What the views call back, as one object that never changes. */
export interface Calls {
  /** Picks a row: alone, the run from the last, or one more. */
  readonly onPick: (id: string, how: How) => void;
  /** Selects some pictures, or takes them out of the selection. */
  readonly onSelectAll: (ids: readonly string[], on: boolean) => void;
  readonly onOpen: (id: string | undefined) => void;
  readonly onTick: (ids: readonly string[], on: boolean) => void;
  /** Keeps an edit of some pictures' files for Publish. */
  readonly onEdit: (ids: readonly string[]) => OnEdit;
  readonly onAccept: (guess: Guess) => void;
  /** Selects a group's pictures and opens one of the bulk bar's tools on them. */
  readonly onGroupTool: (ids: readonly string[], tool: BulkTool) => void;
}

/**
 * The views' callbacks as one object that never changes, each calling the latest given: a row
 * drawn with it is drawn again only for a change of its own.
 */
export const useCalls = (calls: Calls): Calls => {
  const latest = useRef(calls);
  useLayoutEffect(() => {
    latest.current = calls;
  });
  return useMemo(
    () => ({
      onPick: (id, how) => latest.current.onPick(id, how),
      onSelectAll: (ids, on) => latest.current.onSelectAll(ids, on),
      onOpen: (id) => latest.current.onOpen(id),
      onTick: (ids, on) => latest.current.onTick(ids, on),
      onEdit: (ids) => (title, edit) => latest.current.onEdit(ids)(title, edit),
      onAccept: (g) => latest.current.onAccept(g),
      onGroupTool: (ids, tool) => latest.current.onGroupTool(ids, tool),
    }),
    [],
  );
};

/** What every view is given. */
export interface ViewProps {
  readonly groups: readonly Grouped<Item>[];
  /** The page's covers, by file number. */
  readonly covers: readonly number[];
  readonly selected: ReadonlySet<string>;
  /** The picture open, if one is. */
  readonly open: string | undefined;
  /** The picture the focus comes back to, from its own screen: its page draws for it. */
  readonly back?: string | undefined;
  readonly guesses: Guesses;
  readonly calls: Calls;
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

/** Whether a picture is one of the page's covers. */
export const isCover = (p: Picture, covers: readonly number[]): boolean => {
  const n = numberOf(p);
  return n !== undefined && covers.includes(n);
};

/** A row's click and Space, which pick it unless on something of its own, and Enter, which opens it. */
export const rowPick = (id: string, calls: Calls) => ({
  // A ⇧ click picks a run of rows; it selects no text on the way.
  onMouseDown: (e: MouseEvent) => {
    if (e.shiftKey && !onControl(e.target)) e.preventDefault();
  },
  onClick: (e: MouseEvent) => {
    if (!onControl(e.target)) calls.onPick(id, howOf(e));
  },
  onKeyDown: (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === " ") {
      e.preventDefault();
      calls.onPick(id, howOf(e));
    } else if (e.key === "Enter") {
      e.preventDefault();
      calls.onOpen(id);
    }
  },
});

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
  // The address that failed, not just that one did: a new one (a drive back, a file in place of
  // the site's copy) is tried.
  const [failedSrc, setFailed] = useState<string>();
  const failed = failedSrc !== undefined && failedSrc === src;
  return (
    <span
      className={className}
      style={preview ? { backgroundImage: `url("${preview}")` } : undefined}
    >
      {src && !failed ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(src)} />
      ) : null}
    </span>
  );
};

/**
 * A picture's thumbnail: opens the picture, with its select mark in the corner, a circle apart
 * from the square tick, seen at rest and filled once selected.
 */
export const Thumbnail = ({
  picture,
  selected,
  onPick,
  onOpen,
  className,
}: {
  readonly picture: Picture;
  readonly selected: boolean;
  /** Its select circle's; a row picked by a click on itself has no circle. */
  readonly onPick?: (how: How) => void;
  readonly onOpen: () => void;
  readonly className: string;
}) => {
  const name = nameOf(picture);
  const src = thumbOf(picture);
  const preview = picture.cloud?.preview;
  // The address that failed, not just that one did: a new one (a drive back, a file in place of
  // the site's copy) is tried.
  const [failedSrc, setFailed] = useState<string>();
  const failed = failedSrc !== undefined && failedSrc === src;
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
          <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(src)} />
        ) : null}
      </button>
      {onPick ? (
        <label className="pw-select" title={W.select(name)}>
          <input
            type="checkbox"
            checked={selected}
            aria-label={W.select(name)}
            onChange={() => undefined}
            onClick={(e) => {
              // A click on the circle adds or takes away, as ⌘-click on the row does.
              e.stopPropagation();
              onPick({ range: e.shiftKey, add: true });
            }}
          />
          <span aria-hidden="true">
            <Icon name="check" />
          </span>
        </label>
      ) : null}
    </span>
  );
};

/** A short mark that reads at a glance: red for what blocks, amber for a warning. */
export const Mark = ({
  kind,
  words,
  why,
}: {
  readonly kind: "blocked" | "warn";
  readonly words: string;
  /** More, on hover and focus. */
  readonly why?: string;
}) =>
  why ? (
    <Hint text={why} className={`pw-mark ${kind}`}>
      <Icon name="alert" />
      <span>{words}</span>
    </Hint>
  ) : (
    <span className={`pw-mark ${kind}`}>
      <Icon name="alert" />
      <span>{words}</span>
    </span>
  );

/**
 * The marks a picture's state reads at a glance: what blocks it (red, with its short words), its
 * file gone or too small or unreadable, and a release to check for each person named. In Choose,
 * only what bears on a tick: what the site needs is Fill in's.
 */
export const Marks = ({
  state,
  choose = false,
}: {
  readonly state: PictureState;
  readonly choose?: boolean;
}) => (
  <>
    {/* A few words at a glance; the hover says the reasons whole. */}
    {!choose && state.sync === "blocked" && state.syncWhy ? (
      <Mark kind="blocked" words={state.syncWord ?? state.syncWhy} why={state.syncWhy} />
    ) : null}
    {state.missing ? <Mark kind="blocked" words={W.missing} why={W.missingHow} /> : null}
    {state.unreadable ? <Mark kind="warn" words={W.unreadable} why={W.unreadableHow} /> : null}
    {state.tooSmall ? <Mark kind="warn" words={W.tooSmall} why={W.tooSmallHow} /> : null}
    {!choose && state.people?.length ? (
      <Hint text={W.releaseFor(state.people)} className="pw-release">
        <Icon name="user" />
      </Hint>
    ) : null}
  </>
);

/** A picture's name with its state icons after it; its marks go on the line below. */
export const Name = ({
  item,
  small,
  marks = true,
}: {
  readonly item: Item;
  readonly small?: ReactNode;
  /** Whether its marks show here; off where the row shows them itself. */
  readonly marks?: boolean;
}) => {
  const s = item.state;
  const marked =
    marks &&
    ((s.sync === "blocked" && s.syncWhy) ||
      s.missing ||
      s.unreadable ||
      s.tooSmall ||
      s.people?.length);
  return (
    <span className="pw-name">
      <b>{nameOf(item.picture)}</b>
      <States at={s.lives} sync={s.sync === "blocked" ? undefined : s.sync} word={false} />
      {small || marked ? (
        <small>
          {marked ? <Marks state={s} /> : null}
          {small ? <span className="pw-name-more">{small}</span> : null}
        </small>
      ) : null}
    </span>
  );
};

/**
 * A rating as whole stars from 0 to 5. A file can say anything: Lightroom writes -1 for a
 * rejected photo, which is no stars here.
 */
export const starsOf = (n: number | undefined): number =>
  Number.isFinite(n) ? Math.min(5, Math.max(0, Math.round(n as number))) : 0;

/** A picture's stars, as five marks with the count for a screen reader. */
export const Stars = ({ n }: { readonly n: number | undefined }) => {
  const stars = starsOf(n);
  return stars ? (
    <span className="pw-stars" title={W.starsN(stars)}>
      <span aria-hidden="true">{"\u2605".repeat(stars)}</span>
      <span className="pw-stars-off" aria-hidden="true">
        {"\u2605".repeat(5 - stars)}
      </span>
      <span className="vh">{W.starsN(stars)}</span>
    </span>
  ) : null;
};

/** A picture's tick, as Choose draws it: off where it can't change, why it is off on hover. */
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
      {item.state.canTick ? null : <TickWhy item={item} />}
    </span>
  ) : null;

/** Why a tick can't change, for the keyboard and the hover: an info mark beside it. */
const TickWhy = ({ item }: { readonly item: Item }) => {
  const s = item.state;
  const why = s.on ? (s.lives === "site" ? W.offWhy.site : undefined) : s.offWhy;
  return why ? (
    <Hint text={why} className="pw-tick-why">
      <Icon name="info" />
    </Hint>
  ) : null;
};

/** A group's select box: every picture in it selected, some, or none. */
const SelectBox = ({
  ids,
  selected,
  label,
  onSelectAll,
}: {
  readonly ids: readonly string[];
  readonly selected: ReadonlySet<string>;
  readonly label: string;
  readonly onSelectAll: (ids: readonly string[], on: boolean) => void;
}) => {
  const all = ids.length > 0 && ids.every((id) => selected.has(id));
  const some = !all && ids.some((id) => selected.has(id));
  return (
    <label className="pw-select pw-group-select" title={label}>
      <input
        type="checkbox"
        checked={all}
        ref={(el) => {
          if (el) el.indeterminate = some;
        }}
        aria-label={label}
        onChange={() => onSelectAll(ids, !all)}
      />
      <span aria-hidden="true">
        <Icon name={some ? "minus" : "check"} />
      </span>
    </label>
  );
};

/** Selects everything shown: the list's head. */
export const SelectShown = ({
  groups,
  selected,
  onSelectAll,
}: {
  readonly groups: readonly Grouped<Item>[];
  readonly selected: ReadonlySet<string>;
  readonly onSelectAll: (ids: readonly string[], on: boolean) => void;
}) => (
  <SelectBox
    ids={groups.flatMap((g) => g.items.map((x) => x.picture.id))}
    selected={selected}
    label={W.selectShown}
    onSelectAll={onSelectAll}
  />
);

/**
 * A group's head: its select box, its title and count, and, in Choose, a tick for its pictures
 * (ticked when all of them are); in Fill in, its actions (Shift, Place, Tag): a menu at the Panel
 * width, words wider.
 */
export const GroupHead = ({
  group,
  selected,
  calls,
  tools,
  tick,
}: {
  readonly group: Grouped<Item>;
  readonly selected: ReadonlySet<string>;
  readonly calls: Calls;
  /** The tools the bulk bar has. */
  readonly tools: readonly BulkTool[];
  /** Whether its pictures can be ticked from it: Choose's. */
  readonly tick?: boolean;
}) => {
  const dock = useDock();
  const ids = group.items.map((x) => x.picture.id);
  const can = group.items.filter((x) => x.state.canTick);
  const allOn = can.length > 0 && can.every((x) => x.state.on);
  const actions: { tool: BulkTool; label: string; icon: "clock" | "pin" | "tag" }[] = [
    { tool: "shift", label: W.shiftTimes, icon: "clock" },
    { tool: "place", label: W.setPlace, icon: "pin" },
    { tool: "tags", label: W.tagAll, icon: "tag" },
  ];
  const offered = actions.filter((a) => tools.includes(a.tool));
  const onCount = group.items.filter((x) => x.state.on).length;
  return (
    <div className="pw-group-head">
      <SelectBox
        ids={ids}
        selected={selected}
        label={W.selectGroup(group.title)}
        onSelectAll={calls.onSelectAll}
      />
      {tick && can.length ? (
        <span className="pw-tick">
          <Tick
            on={allOn}
            label={W.tickGroup(group.title)}
            why={allOn ? W.untickGroup(group.title) : W.tickGroup(group.title)}
            onChange={(on) =>
              calls.onTick(
                can.map((x) => x.picture.id),
                on,
              )
            }
          />
        </span>
      ) : null}
      <h3>
        {group.title}
        {group.more ? <span className="pw-group-more">{` · ${group.more}`}</span> : null}
      </h3>
      <small>{tick ? W.groupTicked(ids.length, onCount) : W.groupCount(ids.length)}</small>
      <span className="pw-bar-gap" />
      {offered.length === 0 ? null : dock === "panel" ? (
        <Menu
          label={W.groupActions}
          items={offered.map((a): MenuItem => ({
            label: a.label,
            icon: a.icon,
            onPick: () => calls.onGroupTool(ids, a.tool),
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
              onClick={() => calls.onGroupTool(ids, a.tool)}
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
