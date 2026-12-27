// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The picture workspace's bars: the stages (Choose, Fill in, Check), each with its count, and each
 * stage's own bar. Choose's has its views (Grid, List), a filter by tick with counts, a sort by day
 * or rating, and filters by stars, tag, person, camera and folder to help pick. Fill in's has
 * Needs you, Guesses, Done and All with counts, its views (List, which is a table past the Panel
 * width, and Time and place), Group by and Sort. Both have Search. Check has no bar: nothing is
 * changed there. Filters and Search are the panel's list controls, the same as every list's.
 *
 * @module
 */

import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useDock } from "../kit/dock.ts";
import { Icon, type IconName } from "../kit/icons.tsx";
import { Seg, Tip } from "../kit/parts.tsx";
import type { BarState, GroupBy, SortBy, ViewName } from "./shape.ts";
import {
  type ChooseBar,
  type ChooseSort,
  type FillShown,
  type PickShown,
  type Stage,
  STAGES,
  type StageCounts,
  stageDone,
} from "./stages.ts";
import { WORKSPACE_WORDS as W } from "./words.ts";

/**
 * Keeps the bars' height on the workspace as `--pw-bars`, so the table's head sticks just under
 * them.
 */
const barsHeight = (el: HTMLDivElement | null): (() => void) | undefined => {
  const root = el?.closest<HTMLElement>(".pw-root");
  if (!el || !root || typeof ResizeObserver === "undefined") return undefined;
  const sized = new ResizeObserver(() => {
    // The bars stick over the screen's top padding, which they hold.
    const pad = Number.parseFloat(getComputedStyle(el).paddingTop) || 0;
    root.style.setProperty("--pw-bars", `${el.offsetHeight - pad}px`);
  });
  sized.observe(el);
  return () => sized.disconnect();
};

export { type Stage, STAGES } from "./stages.ts";

/**
 * The stages as one strip: each a step with the work left in it. The stage shown is marked; a
 * stage whose work is done has a tick.
 */
export const Stages = ({
  stage,
  counts,
  onStage,
  send = false,
}: {
  readonly stage: Stage;
  /** A client gallery's: its last stage is Send. */
  readonly send?: boolean;
  readonly counts: StageCounts;
  readonly onStage: (stage: Stage) => void;
}) => {
  const nameOf = (s: Stage): string => (send && s === "check" ? W.sendStage : W.stage[s]);
  const said: Readonly<Record<Stage, string>> = {
    choose: W.chooseSays(counts.ticked),
    fill: W.fillSays(counts.needs),
    check: W.checkSays(counts.up),
  };
  return (
    <nav className="pw-stages" aria-label={W.stages}>
      <ol>
        {STAGES.map((s, i) => {
          const done = s !== stage && stageDone(s, counts);
          return (
            <li key={s} className={s === stage ? "on" : done ? "done" : undefined}>
              <button
                type="button"
                aria-current={s === stage ? "step" : undefined}
                aria-label={`${nameOf(s)}: ${said[s]}`}
                title={`${send && s === "check" ? W.sendHow : W.stageHow[s]} ${said[s]}`}
                onClick={() => onStage(s)}
              >
                <b aria-hidden="true">{done ? <Icon name="check" /> : i + 1}</b>
                <span className="pw-stage-words">
                  <span>{nameOf(s)}</span>
                  <small aria-hidden="true">{said[s]}</small>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
};

/**
 * A button that opens a small panel under it: lists to pick from. It closes on Escape (the focus
 * back on its button), a press outside it, or a pick.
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
    if (state === "open") {
      const at = box.current;
      // The choice that is on takes the focus, so the arrows step from it.
      (
        at?.querySelector<HTMLElement>("input:checked") ??
        at?.querySelector<HTMLElement>("input, button, select")
      )?.focus();
      // Opened from a button at the panel's left edge, the box would run off it: it hangs from
      // the button's left side there.
      const within = at?.closest(".pw-bars")?.getBoundingClientRect().left ?? 0;
      if (at && at.getBoundingClientRect().left < within) at.dataset["side"] = "start";
    }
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
        aria-controls={open ? id : undefined}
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
  onDone,
}: {
  readonly label: string;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  readonly value: T | undefined;
  readonly onPick: (value: T) => void;
  /** Closes the list: a choice was pressed, or Enter. */
  readonly onDone: () => void;
}) => {
  const name = useId();
  // The arrows pick the next choice as they move, which leaves the list open; a press picks and
  // closes, and so does Enter.
  const byArrow = useRef(false);
  return (
    <fieldset className="pw-choices">
      <legend>{label}</legend>
      {options.map((o) => (
        <label key={o.value} className={o.value === value ? "on" : undefined}>
          <input
            type="radio"
            name={name}
            checked={o.value === value}
            onKeyDown={(e) => {
              byArrow.current = e.key.startsWith("Arrow");
              if (e.key === "Enter") onDone();
            }}
            onChange={() => {
              onPick(o.value);
              if (!byArrow.current) onDone();
              byArrow.current = false;
            }}
          />
          <span>{o.label}</span>
          {o.value === value ? <Icon name="check" /> : null}
        </label>
      ))}
    </fieldset>
  );
};

/** One filter as the panel's list control: its icon over a menu, Any or one value. */
export const PickOne = <T extends string>({
  icon,
  label,
  any,
  value,
  options: offered,
  onPick,
  wordsOf,
}: {
  readonly icon: IconName;
  readonly label: string;
  readonly any: string;
  readonly value: T | undefined;
  /** Each value with its words, in groups when given a group's name. */
  readonly options: readonly (readonly [T, string, string?])[];
  readonly onPick: (value: T | undefined) => void;
  /** The words of a value no picture has any more, so the filter in use still shows and clears. */
  readonly wordsOf?: (value: T) => string;
}) => {
  // The value in use is always among the choices: one no picture has any more (a tag removed, a
  // folder detached) still narrows the pictures until it is changed here.
  const options =
    value === undefined || offered.some((o) => o[0] === value)
      ? offered
      : [...offered, [value, wordsOf?.(value) ?? value] as const];
  const groups = [...new Set(options.map((o) => o[2] ?? ""))];
  const option = ([v, words]: readonly [T, string, string?]) => (
    <option key={v} value={v}>
      {words}
    </option>
  );
  return (
    <label className="list-pick pw-filter" title={label} data-on={value !== undefined || undefined}>
      <Icon name={icon} />
      <span className="vh">{label}</span>
      <select
        value={value ?? ""}
        onChange={(e) => onPick((e.target.value || undefined) as T | undefined)}
      >
        <option value="">{any}</option>
        {groups.length > 1
          ? groups.map((g) => (
              <optgroup key={g} label={g}>
                {options.filter((o) => (o[2] ?? "") === g).map(option)}
              </optgroup>
            ))
          : options.map(option)}
      </select>
    </label>
  );
};

/** The search box: the panel's list search, matching names, words, places, tags and cameras. */
export const Search = ({
  value,
  onSearch,
}: {
  readonly value: string | undefined;
  readonly onSearch: (search: string | undefined) => void;
}) => (
  <label className="list-search pw-search">
    <Icon name="search" />
    <span className="vh">{W.searchPictures}</span>
    <input
      type="search"
      value={value ?? ""}
      placeholder={W.search}
      onChange={(e) => onSearch(e.target.value || undefined)}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !value) return;
        // The first Escape clears the search; the next steps back.
        e.preventDefault();
        e.stopPropagation();
        onSearch(undefined);
      }}
    />
  </label>
);

/** A stage's filter by what its pictures are: chips with counts, one on. */
const Counted = <T extends string>({
  label,
  value,
  options,
  onPick,
}: {
  readonly label: string;
  readonly value: T;
  readonly options: readonly (readonly [T, string, number])[];
  readonly onPick: (value: T) => void;
}) => (
  <Seg
    label={label}
    value={value}
    options={options.map(([v, words, n]) => ({
      value: v,
      label: `${words} ${n.toLocaleString("en-US")}`,
    }))}
    onChange={onPick}
  />
);

/** The stars choices of Choose's filter: N and up, or none. */
const STARS = [5, 4, 3, 2, 1, 0] as const;

/** A stored tag (`what|Animals|Penguins`) as a filter says it: `Animals › Penguins`. */
/**
 * A folder as its filter names it: its own name, with the folder it is in where another attached
 * folder has the same name (`DriveA/Day1` beside `DriveB/Day1`).
 */
export const folderWords = (folder: string, all: readonly string[]): string => {
  const parts = folder.split("/").filter(Boolean);
  const name = parts.at(-1) ?? folder;
  const twin = all.some((f) => f !== folder && f.split("/").findLast(Boolean) === name);
  return twin && parts.length > 1 ? parts.slice(-2).join("/") : name;
};

const tagWords = (tag: string): string => tag.split("|").slice(1).join(" \u203a ");

/** Choose's bar. */
export const ChooseBarView = ({
  bar,
  onBar,
  counts,
  cameras,
  tags,
  folders,
}: {
  readonly bar: ChooseBar;
  readonly onBar: (bar: ChooseBar) => void;
  readonly counts: StageCounts;
  readonly cameras: readonly string[];
  /** The tags the pictures have, as stored: `what|Penguins`, `who|Family|Ana`. */
  readonly tags: readonly string[];
  /** The folders the pictures' files are in. */
  readonly folders: readonly string[];
}) => {
  const set = <K extends keyof ChooseBar>(key: K, value: ChooseBar[K] | undefined): void => {
    const { [key]: _gone, ...rest } = bar;
    onBar((value === undefined ? rest : { ...rest, [key]: value }) as ChooseBar);
  };
  const people = tags.filter((t) => t.startsWith("who|"));
  const others = tags.filter((t) => !t.startsWith("who|"));
  return (
    <div className="pw-bars" ref={barsHeight}>
      <div className="pw-bar pw-bar-first" role="toolbar" aria-label={W.chooseTools}>
        <Counted<PickShown>
          label={W.shownByTick}
          value={bar.pick}
          options={[
            ["all", W.pick.all, counts.all],
            ["ticked", W.pick.ticked, counts.ticked],
            ["unticked", W.pick.unticked, counts.all - counts.ticked],
          ]}
          onPick={(pick) => onBar({ ...bar, pick })}
        />
      </div>
      <div className="pw-bar" role="toolbar" aria-label={W.views}>
        <Seg
          label={W.views}
          value={bar.view}
          options={[
            { value: "grid", label: W.view.grid, icon: "grid" },
            { value: "list", label: W.view.list, icon: "list" },
          ]}
          onChange={(view) => onBar({ ...bar, view })}
        />
        <Tip text={W.chooseHow} />
        <span className="pw-bar-gap" />
        <PickOne<ChooseSort>
          icon="sort"
          label={W.sortBy}
          any={W.chooseSort.day}
          value={bar.sort === "day" ? undefined : bar.sort}
          options={[["rating", W.chooseSort.rating]]}
          onPick={(sort) => onBar({ ...bar, sort: sort ?? "day" })}
        />
        <PickOne<string>
          icon="star"
          label={W.stars}
          any={W.anyStars}
          value={bar.stars === undefined ? undefined : String(bar.stars)}
          options={STARS.map((n) => [String(n), W.starsAtLeast(n)])}
          onPick={(v) => set("stars", v === undefined ? undefined : Number(v))}
        />
        {others.length || bar.tag !== undefined ? (
          <PickOne<string>
            icon="tag"
            label={W.tag}
            any={W.anyTag}
            value={bar.tag}
            options={others.map((t) => [t, tagWords(t), t.startsWith("what|") ? W.what : W.scene])}
            onPick={(v) => set("tag", v)}
            wordsOf={tagWords}
          />
        ) : null}
        {people.length || bar.person !== undefined ? (
          <PickOne<string>
            icon="user"
            label={W.people}
            any={W.anyPerson}
            value={bar.person}
            options={people.map((t) => [t, tagWords(t)])}
            onPick={(v) => set("person", v)}
            wordsOf={tagWords}
          />
        ) : null}
        {cameras.length > 1 || bar.camera !== undefined ? (
          <PickOne<string>
            icon="camera"
            label={W.camera}
            any={W.anyCamera}
            value={bar.camera}
            options={cameras.map((c) => [c, c])}
            onPick={(v) => set("camera", v)}
          />
        ) : null}
        {folders.length > 1 || bar.folder !== undefined ? (
          <PickOne<string>
            icon="folder"
            label={W.folder}
            any={W.anyFolder}
            value={bar.folder}
            options={folders.map((f) => [f, folderWords(f, folders)])}
            onPick={(v) => set("folder", v)}
            wordsOf={(f) => folderWords(f, folders)}
          />
        ) : null}
      </div>
      <div className="pw-bar pw-bar-search">
        <Search value={bar.search} onSearch={(v) => set("search", v)} />
      </div>
    </div>
  );
};

/**
 * Fill in's bar. Time and place has a column for each camera with time going down, so Group by is
 * off there.
 */
export const FillBar = ({
  bar,
  onBar,
  counts,
  sections,
  searchOnly = false,
}: {
  readonly bar: BarState;
  readonly onBar: (bar: BarState) => void;
  readonly counts: StageCounts;
  /** Whether the page has sections to group by. */
  readonly sections: boolean;
  /** Search alone: a section's list, which is always the List view sorted by time. */
  readonly searchOnly?: boolean;
}) => {
  const dock = useDock();
  const wide = dock !== "panel";
  const shown = bar.shown;
  const setShown = (next: BarState["shown"]): void => onBar({ ...bar, shown: next });
  const search = (
    <Search
      value={shown.search}
      onSearch={(v) => {
        const { search: _s, ...rest } = shown;
        setShown(v ? { ...rest, search: v } : rest);
      }}
    />
  );
  if (searchOnly) return <div className="pw-bar pw-bar-search">{search}</div>;
  const groups: GroupBy[] = [
    "day",
    ...(sections ? (["section"] as const) : []),
    "place",
    "camera",
    "none",
  ];
  return (
    <div className="pw-bars" ref={barsHeight}>
      <div className="pw-bar pw-bar-first" role="toolbar" aria-label={W.fillTools}>
        <Counted<FillShown>
          label={W.shownByNeed}
          value={shown.fill ?? "all"}
          options={[
            ["needs", W.fillShown.needs, counts.needs],
            ["guesses", W.fillShown.guesses, counts.guesses],
            ["done", W.fillShown.done, counts.done],
            ["all", W.fillShown.all, counts.ticked],
          ]}
          onPick={(fill) => {
            const { fill: _f, ...rest } = shown;
            setShown(fill === "all" ? rest : { ...rest, fill });
          }}
        />
      </div>
      <div className="pw-bar" role="toolbar" aria-label={W.views}>
        <Seg<ViewName>
          label={W.views}
          value={bar.view}
          options={[
            { value: "list", label: wide ? W.view.table : W.view.list, icon: "list" },
            { value: "time", label: W.view.time, icon: "clock" },
          ]}
          onChange={(view) => onBar({ ...bar, view })}
        />
        <Tip text={W.fillHow} />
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
              onPick={(group) => onBar({ ...bar, group })}
              onDone={close}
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
              onPick={(sort) => onBar({ ...bar, sort })}
              onDone={close}
            />
          )}
        </Pop>
      </div>
      <div className="pw-bar pw-bar-search">{search}</div>
    </div>
  );
};
