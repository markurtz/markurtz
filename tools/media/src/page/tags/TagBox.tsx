// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useQuery } from "@tanstack/react-query";
import { type KeyboardEvent, type ReactNode, useCallback, useId, useMemo, useState } from "react";
import { answer, api, type Change, type Picture } from "../api.ts";
import { useMedia } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import {
  allHave,
  cancelOut,
  GROUP_NAMES,
  leafOf,
  partsOf,
  suggest,
  TAG_GROUPS,
  tagChange,
  tagCounts,
  tagText,
  withTags,
} from "./model.ts";
import { useSession } from "./session.ts";

/**
 * Every tag the box can complete: those on the album's pictures, those the library's files carry
 * (read once the box is first used), and the session's recent and pinned ones.
 */
export const useKnownTags = (wanted: boolean): string[] => {
  const media = useMedia();
  const [recent] = useSession((s) => s.recent);
  const [pinned] = useSession((s) => s.pinned);
  const library = useQuery({
    queryKey: ["tags"],
    queryFn: () => answer(api.tags.$get()),
    enabled: wanted,
  });
  return useMemo(
    () => [
      ...new Set([
        ...recent,
        ...tagCounts(media.data?.pictures ?? []).map(([t]) => t),
        ...TAG_GROUPS.flatMap((g) => (library.data?.[g] ?? []).map((t) => `${g}|${t.tag}`)),
        ...pinned.filter(Boolean),
      ]),
    ],
    [recent, pinned, media.data, library.data],
  );
};

/** Some pictures as they will be once the tag changes collected so far are written. */
/**
 * Collects a tag change: one that undoes a collected one on some pictures cancels it there
 * instead of piling up a put-on and a take-off.
 */
export const useAddTags = (): ((made: Change | undefined) => void) => {
  const [, store] = useStore((s) => s.changes);
  return useCallback(
    (made: Change | undefined) => {
      if (!made) return;
      const out = cancelOut(store.get().changes, made);
      for (const c of out.smaller)
        if (c.targets.length) store.replaceChange(c);
        else store.dropChange(c.id);
      if (out.made) store.collectChange(out.made);
    },
    [store],
  );
};

export const useTagged = (pictures: readonly Picture[]): readonly Picture[] => {
  const [changes] = useStore((s) => s.changes);
  return useMemo(() => withTags(pictures, changes), [pictures, changes]);
};

/**
 * The tag box: the tags some pictures carry, by group, each with how many of them carry it (a tag
 * on only some shows "2 of 5", and a click puts it on the rest); a box that completes across Who,
 * What and Scene with the full path; and the tags used lately, one click each. Who, What and
 * Scene each take none, one or many tags. Each change is collected, not written: the one review
 * writes them.
 *
 * With `palette`, it picks the tags paint puts on instead, and changes no picture.
 */
export const TagBox = (props: {
  readonly pictures: readonly Picture[];
  readonly palette?: boolean;
  /** More under each group's heading: the panel's mark of where its tags came from. */
  readonly renderMark?: (group: (typeof TAG_GROUPS)[number]) => ReactNode;
}) => {
  const addTags = useAddTags();
  const pictures = useTagged(props.pictures);
  const [recent, session] = useSession((s) => s.recent);
  const [palette] = useSession((s) => s.palette);
  const [typed, setTyped] = useState("");
  const [used, setUsed] = useState(false);
  const [at, setAt] = useState(0);
  const known = useKnownTags(used);
  const list = useId();
  const found = suggest(typed, known);
  const n = pictures.length;
  /** Puts tags on (or takes them off) the pictures, as one collected change. */
  const change = (add: readonly string[], remove: readonly string[] = []): void => {
    if (props.palette) {
      session.setPalette([...palette.filter((t) => !remove.includes(t)), ...add]);
      return;
    }
    addTags(tagChange(pictures, add, remove));
    session.used(add);
  };
  const pick = (tag: string): void => {
    change([tag]);
    setTyped("");
    setAt(0);
  };
  const keys = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setAt((i) => Math.max(0, Math.min(found.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))));
    } else if (e.key === "Enter" && found[at]) {
      e.preventDefault();
      pick(found[at] as string);
    }
  };
  const shown: [string, number][] = props.palette
    ? palette.map((t) => [t, n])
    : tagCounts(pictures);
  return (
    <div className="tag-box">
      {TAG_GROUPS.map((g) => {
        const own = shown.filter(([t]) => partsOf(t)?.group === g);
        return (
          <div key={g} className="tag-group">
            <h3>{GROUP_NAMES[g]}</h3>
            {props.renderMark?.(g)}
            {own.length === 0 && <span className="muted">None</span>}
            <ul>
              {own.map(([tag, count]) => (
                <li key={tag} className="chip" data-partial={count < n || undefined}>
                  <button
                    type="button"
                    className="chip-name"
                    title={tagText(tag)}
                    onClick={() => count < n && change([tag])}
                  >
                    <span className="chip-text">{leafOf(tag)}</span>
                    {count < n && (
                      <small>
                        {count} of {n}
                      </small>
                    )}
                  </button>
                  <button
                    type="button"
                    className="chip-off"
                    aria-label={`Take off ${tagText(tag)}`}
                    onClick={() => change([], [tag])}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <div className="tag-find">
        <input
          type="text"
          role="combobox"
          aria-label="Add a tag"
          aria-expanded={found.length > 0}
          aria-controls={list}
          aria-activedescendant={found.length ? `${list}-${at}` : undefined}
          placeholder="Add a tag: who, what or scene"
          value={typed}
          onFocus={() => setUsed(true)}
          onChange={(e) => {
            setTyped(e.target.value);
            setAt(0);
          }}
          onKeyDown={keys}
        />
        {found.length > 0 && (
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a combobox's own list: a datalist can't mark new tags or keep the full path
          <div id={list} role="listbox" aria-label="Tags">
            {found.map((tag, i) => (
              <div
                key={tag}
                id={`${list}-${i}`}
                tabIndex={-1}
                // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an option of the list above
                role="option"
                aria-selected={i === at}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(tag);
                }}
              >
                {tagText(tag)}
                {!known.includes(tag) && <small> new</small>}
              </div>
            ))}
          </div>
        )}
        {typed.trim() && found.length === 0 && (
          <p className="muted">Start with who, what or scene, as in What › Animals › Penguin.</p>
        )}
      </div>
      {recent.length > 0 && (
        <div className="tag-recent">
          <h3>Recent</h3>
          <ul>
            {recent.map((tag) => (
              <li key={tag}>
                <button
                  type="button"
                  className="chip"
                  title={tagText(tag)}
                  aria-pressed={props.palette ? palette.includes(tag) : allHave(pictures, tag)}
                  onClick={() =>
                    (props.palette ? palette.includes(tag) : allHave(pictures, tag))
                      ? change([], [tag])
                      : change([tag])
                  }
                >
                  {leafOf(tag)}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
