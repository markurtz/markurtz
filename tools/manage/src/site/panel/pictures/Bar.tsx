// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The picture workspace's two bars: the stages (Choose, Fill in, Publish), each with its count past
 * the Panel width, and the views' one bar: List, Grid or Time and place, then Group by, Sort,
 * Filter and Search. At the Panel width the bar is icons, each with its words on hover; wider, the
 * words show beside them.
 *
 * @module
 */

import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useDock } from "../kit/dock.ts";
import { Icon, type IconName } from "../kit/icons.tsx";
import type { BarState, GroupBy, Shown, SortBy, StateShown, ViewName } from "./shape.ts";
import { WORKSPACE_WORDS as W } from "./words.ts";

/** The workspace's stages, in turn. */
export type Stage = "choose" | "fill" | "publish";

export const STAGES: readonly Stage[] = ["choose", "fill", "publish"];

/** The stages as one strip: each a step, done before the one shown, with its count past Panel. */
export const Stages = ({
  stage,
  counts,
  onStage,
  send = false,
}: {
  readonly stage: Stage;
  /** A client gallery's: its last stage is Send. */
  readonly send?: boolean;
  /** Each stage's count, in words: `37 · 30 ticked`. */
  readonly counts: Readonly<Record<Stage, string>>;
  readonly onStage: (stage: Stage) => void;
}) => {
  const at = STAGES.indexOf(stage);
  const nameOf = (s: Stage): string => (send && s === "publish" ? W.sendStage : W.stage[s]);
  return (
    <nav className="pw-stages" aria-label={W.stages}>
      <ol>
        {STAGES.map((s, i) => (
          <li key={s} className={i === at ? "on" : i < at ? "done" : undefined}>
            <button
              type="button"
              aria-current={i === at ? "step" : undefined}
              aria-label={`${nameOf(s)}: ${counts[s]}`}
              title={`${send && s === "publish" ? W.sendHow : W.stageHow[s]} ${counts[s]}`}
              onClick={() => onStage(s)}
            >
              <b aria-hidden="true">{i < at ? <Icon name="check" /> : i + 1}</b>
              <span>{nameOf(s)}</span>
              <small>{counts[s]}</small>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
};

/**
 * A button that opens a small panel under it: lists to pick from, or a field. It closes on Escape
 * (the focus back on its button), a press outside it, or a pick that says so.
 */
export const Pop = ({
  icon,
  label,
  words,
  on,
  disabled,
  title,
  children,
}: {
  readonly icon: IconName;
  /** What it is, for a screen reader and the hover. */
  readonly label: string;
  /** What it is set to, shown beside the icon past the Panel width. */
  readonly words?: string;
  /** Drawn as set: a filter on. */
  readonly on?: boolean;
  readonly disabled?: boolean;
  /** The hover, where it says more than the label: why it is off. */
  readonly title?: string;
  readonly children: (close: () => void) => ReactNode;
}) => {
  // Closed by a pick or Escape, it is "back": closed, with the focus back on its button.
  const [state, setState] = useState<"open" | "shut" | "back">("shut");
  const open = state === "open";
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDialogElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    if (state === "open") box.current?.querySelector<HTMLElement>("input, button, select")?.focus();
    if (state === "back") button.current?.focus({ preventScroll: true });
  }, [state]);
  useEffect(() => {
    if (!open) return undefined;
    const at = box.current;
    const away = (e: Event): void => {
      const path = e.composedPath();
      if (!path.includes(at as EventTarget) && !path.includes(button.current as EventTarget))
        setState("shut");
    };
    const key = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setState("back");
    };
    document.addEventListener("pointerdown", away, true);
    at?.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      at?.removeEventListener("keydown", key);
    };
  }, [open]);
  const close = (): void => setState("back");
  return (
    <span className="pw-pop">
      <button
        type="button"
        className="pw-tool"
        ref={button}
        aria-label={words ? `${label}: ${words}` : label}
        title={title ?? (words ? `${label}: ${words}` : label)}
        aria-expanded={open}
        aria-controls={id}
        data-on={on || undefined}
        disabled={disabled}
        onClick={() => setState(open ? "shut" : "open")}
      >
        <Icon name={icon} />
        {words ? <span className="pw-tool-words">{words}</span> : null}
      </button>
      {open ? (
        <dialog open className="pw-pop-box" id={id} ref={box} aria-label={label}>
          {children(close)}
        </dialog>
      ) : null}
    </span>
  );
};

/** A short list of choices in a Pop: one is on. */
const Choices = <T extends string>({
  label,
  options,
  value,
  onPick,
}: {
  readonly label: string;
  readonly options: readonly {
    readonly value: T;
    readonly label: string;
    readonly disabled?: boolean;
  }[];
  readonly value: T | undefined;
  readonly onPick: (value: T) => void;
}) => {
  const name = useId();
  return (
    <fieldset className="pw-choices">
      <legend>{label}</legend>
      {options.map((o) => (
        <label key={o.value} className={o.value === value ? "on" : undefined}>
          <input
            type="radio"
            name={name}
            checked={o.value === value}
            disabled={o.disabled}
            onChange={() => onPick(o.value)}
          />
          <span>{o.label}</span>
          {o.value === value ? <Icon name="check" /> : null}
        </label>
      ))}
    </fieldset>
  );
};

const VIEWS: readonly { readonly value: ViewName; readonly icon: IconName }[] = [
  { value: "list", icon: "list" },
  { value: "grid", icon: "grid" },
  { value: "time", icon: "clock" },
];

/** The filters set, as the Filter button says them past Panel. */
const filterWords = (shown: Shown, count: number, all: number): string =>
  shown.state || shown.check || shown.tag || shown.camera || shown.search
    ? W.shownOf(count, all)
    : W.allShown(all);

/**
 * The views' bar: which view, how its pictures are grouped and sorted, and which show. Time and
 * place has a column for each camera with time going down, so Group by is off there.
 */
export const ViewBar = ({
  bar,
  onBar,
  count,
  all,
  cameras,
  tags,
  sections,
  searchOnly = false,
}: {
  readonly bar: BarState;
  /** Search alone: a section's list, which is always the List view sorted by time. */
  readonly searchOnly?: boolean;
  readonly onBar: (bar: BarState) => void;
  /** How many pictures show, and how many the page has. */
  readonly count: number;
  readonly all: number;
  readonly cameras: readonly string[];
  /** The tags the page's pictures have, as stored: `what|Penguins`. */
  readonly tags: readonly string[];
  /** Whether the page has sections to group by. */
  readonly sections: boolean;
}) => {
  const dock = useDock();
  const wide = dock !== "panel";
  const name = useId();
  const [searching, setSearching] = useState(Boolean(bar.shown.search));
  const set = (shown: Shown): void => onBar({ ...bar, shown });
  const filtered = Boolean(bar.shown.state || bar.shown.check || bar.shown.tag || bar.shown.camera);
  const groups: GroupBy[] = [
    "day",
    ...(sections ? (["section"] as const) : []),
    "place",
    "camera",
    "none",
  ];
  return (
    <div className="pw-bar" role="toolbar" aria-label={W.views}>
      {searchOnly ? (
        <span className="pw-bar-gap" />
      ) : (
        <>
          <span className="pw-switch" role="radiogroup" aria-label={W.views}>
            {VIEWS.map((v) => (
              <label
                key={v.value}
                className={v.value === bar.view ? "on" : undefined}
                title={W.view[v.value]}
              >
                <input
                  type="radio"
                  name={name}
                  checked={v.value === bar.view}
                  onChange={() => onBar({ ...bar, view: v.value })}
                />
                <Icon name={v.icon} />
                <span className={wide ? undefined : "vh"}>{W.view[v.value]}</span>
              </label>
            ))}
          </span>
          <span className="pw-bar-gap" />
          <Pop
            icon="stack"
            label={W.groupBy}
            {...(wide ? { words: W.group[bar.group] } : {})}
            disabled={bar.view === "time"}
            {...(bar.view === "time" ? { title: W.groupOff } : {})}
          >
            {(close) => (
              <Choices
                label={W.groupBy}
                options={groups.map((g) => ({ value: g, label: W.group[g] }))}
                value={bar.group}
                onPick={(group) => {
                  onBar({ ...bar, group });
                  close();
                }}
              />
            )}
          </Pop>
          <Pop icon="sort" label={W.sortBy} {...(wide ? { words: W.sort[bar.sort] } : {})}>
            {(close) => (
              <Choices<SortBy>
                label={W.sortBy}
                options={(["time", "name", "rating", "state"] as const).map((s) => ({
                  value: s,
                  label: W.sort[s],
                }))}
                value={bar.sort}
                onPick={(sort) => {
                  onBar({ ...bar, sort });
                  close();
                }}
              />
            )}
          </Pop>
          <Pop
            icon="filter"
            label={W.filter}
            on={filtered}
            {...(wide ? { words: filterWords(bar.shown, count, all) } : {})}
          >
            {() => (
              <div className="pw-filters">
                <label className="pw-check">
                  <input
                    type="checkbox"
                    checked={Boolean(bar.shown.check)}
                    onChange={(e) => {
                      const { check: _c, ...rest } = bar.shown;
                      set(e.target.checked ? { ...rest, check: true } : rest);
                    }}
                  />
                  <span>{W.toCheck}</span>
                </label>
                <Pick
                  label={W.state}
                  any={W.anyState}
                  value={bar.shown.state}
                  options={(Object.keys(W.states) as StateShown[]).map((s) => [s, W.states[s]])}
                  onPick={(state) => {
                    const { state: _s, ...rest } = bar.shown;
                    set(state ? { ...rest, state } : rest);
                  }}
                />
                {cameras.length > 1 ? (
                  <Pick
                    label={W.camera}
                    any={W.anyCamera}
                    value={bar.shown.camera}
                    options={cameras.map((c) => [c, c])}
                    onPick={(camera) => {
                      const { camera: _c, ...rest } = bar.shown;
                      set(camera ? { ...rest, camera } : rest);
                    }}
                  />
                ) : null}
                {tags.length ? (
                  <Pick
                    label={W.tag}
                    any={W.anyTag}
                    value={bar.shown.tag}
                    options={tags.map((t) => {
                      const [g = "", ...rest] = t.split("|");
                      const group = g === "who" ? W.who : g === "what" ? W.what : W.scene;
                      return [t, `${group}: ${rest.at(-1) ?? ""}`];
                    })}
                    onPick={(tag) => {
                      const { tag: _t, ...rest } = bar.shown;
                      set(tag ? { ...rest, tag } : rest);
                    }}
                  />
                ) : null}
                {filtered ? (
                  <button
                    type="button"
                    className="pw-link"
                    onClick={() => set(bar.shown.search ? { search: bar.shown.search } : {})}
                  >
                    {W.clearFilters}
                  </button>
                ) : null}
              </div>
            )}
          </Pop>
        </>
      )}
      {searching ? (
        <span className="pw-search">
          <Icon name="search" />
          <input
            type="search"
            aria-label={W.searchPictures}
            placeholder={W.search}
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- opened by its button, to type in
            autoFocus
            value={bar.shown.search ?? ""}
            onChange={(e) => {
              const { search: _s, ...rest } = bar.shown;
              set(e.target.value ? { ...rest, search: e.target.value } : rest);
            }}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.preventDefault();
              e.stopPropagation();
              const { search: _s, ...rest } = bar.shown;
              set(rest);
              setSearching(false);
            }}
            onBlur={() => {
              if (!bar.shown.search) setSearching(false);
            }}
          />
        </span>
      ) : (
        <button
          type="button"
          className="pw-tool"
          aria-label={W.searchPictures}
          title={W.searchPictures}
          onClick={() => setSearching(true)}
        >
          <Icon name="search" />
        </button>
      )}
    </div>
  );
};

/** One filter as a drop-down: Any, or one value. */
const Pick = <T extends string>({
  label,
  any,
  value,
  options,
  onPick,
}: {
  readonly label: string;
  readonly any: string;
  readonly value: T | undefined;
  readonly options: readonly (readonly [T, string])[];
  readonly onPick: (value: T | undefined) => void;
}) => {
  const id = useId();
  return (
    <div className="pw-pick">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        value={value ?? ""}
        onChange={(e) => onPick((e.target.value || undefined) as T | undefined)}
      >
        <option value="">{any}</option>
        {options.map(([v, words]) => (
          <option key={v} value={v}>
            {words}
          </option>
        ))}
      </select>
    </div>
  );
};
