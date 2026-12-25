// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The tag picker: one way to add a tag everywhere a picture takes one. It finds, as you type,
 * every Who, What and Scene path in use on the page's pictures with how many carry it, narrowed to
 * one root if asked; offers the tags used last; and makes a new path from what was typed. A tag
 * already on a picture opens a small menu: change it, move it to another root, or remove it. Plain
 * keywords, outside the three roots, show beside them and can be filed under one.
 *
 * @module
 */

import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { Picture } from "../../../app/albums/types.ts";
import { Icon } from "../kit/icons.tsx";
import { Seg } from "../kit/parts.tsx";
import { Popover } from "./Popover.tsx";
import { tagsOf } from "./shape.ts";
import { WORKSPACE_WORDS as W } from "./words.ts";

/** The tag groups: the three roots. */
export type TagGroup = "who" | "what" | "scene";

/** Every tag group, in the order a picture shows them. */
export const ALL_GROUPS: readonly TagGroup[] = ["who", "what", "scene"];

/** A tag in use: its root, its path under it, and how many pictures carry it. */
export interface TagOption {
  readonly group: TagGroup;
  readonly tag: string;
  readonly count: number;
}

/** A tag as an edit names it: `what|animals|penguin`. */
export const tagKey = (o: { readonly group: TagGroup; readonly tag: string }): string =>
  `${o.group}|${o.tag}`;

/** A tag's path in words: `What › Animals › Penguin`. */
export const pathWords = (key: string): string => {
  const [group = "", ...path] = key.split("|");
  return [W[group as TagGroup], ...path].join(" › ");
};

/** A tag's last name: what its chip shows. */
export const leafOf = (key: string): string => key.split("|").at(-1) as string;

/** Every tag in use on some pictures, the most used first. */
export const optionsOf = (pictures: readonly Picture[]): TagOption[] => {
  const counts = new Map<string, number>();
  for (const p of pictures)
    for (const t of tagsOf(p)) counts.set(tagKey(t), (counts.get(tagKey(t)) ?? 0) + 1);
  return [...counts]
    .map(([key, count]) => {
      const [group, ...path] = key.split("|");
      return { group: group as TagGroup, tag: path.join("|"), count };
    })
    .toSorted((a, b) => b.count - a.count || tagKey(a).localeCompare(tagKey(b)));
};

/** The picker's root filter. */
export type Root = TagGroup | "any";

/**
 * The tags in use that match what was typed, in a root: those whose last name starts with it
 * first, then those with it anywhere in their path; the most used first within each.
 */
export const matchTags = (
  options: readonly TagOption[],
  typed: string,
  root: Root,
  limit = 8,
): TagOption[] => {
  // As typed for a new one: a root in front and levels split are read as the path's words. A
  // root typed in front is the root looked in, whichever one the picker stands on.
  const front = /^\s*(who|what|scene)\s*:(.*)$/iu.exec(typed);
  if (front) root = (front[1] as string).toLowerCase() as TagGroup;
  const text = (front ? (front[2] as string) : typed)
    .toLowerCase()
    .split(/[>›|]/u)
    .map((level) => level.trim())
    .filter(Boolean)
    .join(" ");
  const within = options.filter((o) => root === "any" || o.group === root);
  if (!text) return within.slice(0, limit);
  const starts = within.filter((o) => leafOf(o.tag).toLowerCase().startsWith(text));
  const holds = within.filter(
    (o) => !starts.includes(o) && o.tag.toLowerCase().replaceAll("|", " ").includes(text),
  );
  return [...starts, ...holds].slice(0, limit);
};

/**
 * A tag typed: its root in front (`Who: Ana`) or the one given, and its levels split by `>`, `›`
 * or `|` (`Animals > Penguin`).
 */
export const parseTag = (typed: string, group: TagGroup): string | undefined => {
  const at = /^(who|what|scene)\s*:\s*(.*)$/i.exec(typed.trim());
  const root = at ? ((at[1] as string).toLowerCase() as TagGroup) : group;
  const path = (at ? (at[2] as string) : typed)
    .split(/[>›|]/u)
    .map((level) => level.trim())
    .filter(Boolean);
  return path.length ? `${root}|${path.join("|")}` : undefined;
};

/** Where the tags used last are kept, across pages. */
const RECENT_KEY = "manage:recent-tags";
/** How many are kept. */
const RECENT = 6;

/** The tags used last, the newest first. */
export const readRecent = (): readonly string[] => {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    // Only tags under one of the three roots: anything else kept there has no words to show.
    return Array.isArray(kept)
      ? kept.filter((t): t is string => typeof t === "string" && /^(who|what|scene)\|./u.test(t))
      : [];
  } catch {
    return [];
  }
};

/** The tags used last, with one more in front. */
export const withRecent = (recent: readonly string[], tag: string): readonly string[] =>
  [tag, ...recent.filter((t) => t !== tag)].slice(0, RECENT);

/** What the picker reads from the workspace. */
export interface TagsFrom {
  /** Every tag in use on the page's pictures. */
  readonly options: readonly TagOption[];
  readonly recent: readonly string[];
  /** Notes a tag as used, for Recent. */
  readonly used: (tag: string) => void;
  /** Opens Settings' Tags, where a tag is renamed for every picture; none where it can't open. */
  readonly everywhere?: (() => void) | undefined;
}

/** Settings' Tags screen, by its id. */
export const TAGS_SCREEN = "tags";

/* v8 ignore start -- a stand-in: the workspace always gives its own */
const From = createContext<TagsFrom>({ options: [], recent: [], used: () => undefined });
/* v8 ignore stop */

/** Gives the picker the workspace's tags. */
export const TagsProvider = From.Provider;

/** The workspace's tags for its pickers: those in use on its pictures, and those used last. */
export const useTagsFrom = (pictures: readonly Picture[], everywhere?: () => void): TagsFrom => {
  const options = useMemo(() => optionsOf(pictures), [pictures]);
  const [recent, setRecent] = useState(readRecent);
  return useMemo(
    () => ({
      options,
      recent,
      everywhere,
      used: (tag: string) =>
        setRecent((was) => {
          const next = withRecent(was, tag);
          try {
            localStorage.setItem(RECENT_KEY, JSON.stringify(next));
          } catch {
            // Kept for this page alone where the browser keeps nothing.
          }
          return next;
        }),
    }),
    [options, recent, everywhere],
  );
};

/** None skipped. */
const NONE: readonly string[] = [];

const ROOTS: readonly { value: Root; label: string }[] = [
  { value: "any", label: W.anyRoot },
  { value: "who", label: W.who },
  { value: "what", label: W.what },
  { value: "scene", label: W.scene },
];

/**
 * The picker: a root filter, a box to type in over the list of matches (↑ and ↓ move, Enter
 * picks), New for a path not in use, and the tags used last.
 */
export const TagPicker = ({
  label,
  root: first = "any",
  skip = NONE,
  onPick,
}: {
  /** The box's name: what the tag goes on. */
  readonly label: string;
  /** The root it opens on. */
  readonly root?: Root;
  /** Tags not offered: those already there. */
  readonly skip?: readonly string[];
  readonly onPick: (tag: string) => void;
}) => {
  const { options, recent, used } = useContext(From);
  const [root, setRoot] = useState<Root>(first);
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const id = useId();
  const free = options.filter((o) => !skip.includes(tagKey(o)));
  const found = matchTags(free, text, root);
  const made = parseTag(text, root === "any" ? "what" : root);
  // New, unless what was typed is a tag in use (offered above) or one already there.
  const fresh =
    made !== undefined &&
    !skip.some((s) => s.toLowerCase() === made.toLowerCase()) &&
    !options.some((o) => tagKey(o).toLowerCase() === made.toLowerCase())
      ? made
      : undefined;
  const rows = [...found.map(tagKey), ...(fresh ? [fresh] : [])];
  const active = Math.min(at, rows.length - 1);
  // The first Escape empties the box, before what holds the picker hears it and closes.
  const box = useRef<HTMLInputElement>(null);
  const typed = useRef(text);
  useEffect(() => {
    typed.current = text;
  });
  useEffect(() => {
    const el = box.current;
    /* v8 ignore next -- a guard: drawn before this runs */
    if (!el) return undefined;
    const key = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || !typed.current) return;
      e.preventDefault();
      e.stopPropagation();
      setText("");
    };
    el.addEventListener("keydown", key);
    return () => el.removeEventListener("keydown", key);
  }, []);
  const pick = (tag: string): void => {
    used(tag);
    setText("");
    setAt(0);
    onPick(tag);
  };
  const lately = recent.filter(
    (t) => !skip.includes(t) && (root === "any" || t.startsWith(`${root}|`)),
  );
  return (
    <div className="pw-tagpick">
      <Seg
        label={W.tagRoot}
        options={ROOTS}
        value={root}
        onChange={(next) => {
          setRoot(next);
          setAt(0);
        }}
      />
      <input
        ref={box}
        className="pw-tagpick-in"
        role="combobox"
        aria-label={label}
        aria-expanded={rows.length > 0}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={rows.length ? `${id}-${active}` : undefined}
        placeholder={W.tagFind}
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- opened to be typed in
        autoFocus
        data-first=""
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setAt(0);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (rows.length)
              setAt((active + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length);
          } else if (e.key === "Enter") {
            e.preventDefault();
            const tag = rows[active];
            if (tag) pick(tag);
          }
        }}
      />
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- the box above is its combobox: a select can't be typed in */}
      <div className="pw-tagpick-list" role="listbox" id={`${id}-list`} aria-label={W.tagsInUse}>
        {rows.map((tag, i) => (
          // oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- the box above takes the keys
          <div
            key={tag}
            id={`${id}-${i}`}
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an option of the list above
            role="option"
            tabIndex={-1}
            aria-selected={i === active}
            className={tag === fresh ? "new" : undefined}
            // The box keeps the focus: a press picks without leaving it.
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => pick(tag)}
          >
            {tag === fresh ? (
              <>
                <Icon name="plus" />
                <b>{W.newTag(pathWords(tag))}</b>
              </>
            ) : (
              <>
                <b>{pathWords(tag)}</b>
                <small title={W.tagCount((found[i] as TagOption).count)}>
                  {(found[i] as TagOption).count}
                </small>
              </>
            )}
          </div>
        ))}
      </div>
      {lately.length && !text ? (
        <div className="pw-tagpick-recent">
          <span className="pw-tagpick-label">{W.recentTags}</span>
          {lately.map((tag) => (
            <button key={tag} type="button" className="pw-tag" onClick={() => pick(tag)}>
              {pathWords(tag)}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
};

/** A popover opened from a button, drawn in the workspace so a row's words needn't hold it. */
export const usePop = (): {
  readonly ref: RefObject<HTMLButtonElement | null>;
  readonly open: boolean;
  readonly toggle: () => void;
  readonly pop: (
    label: string,
    children: (done: () => void) => ReactNode,
    className?: string,
  ) => ReactNode;
} => {
  const ref = useRef<HTMLButtonElement>(null);
  const [host, setHost] = useState<Element | null>(null);
  return {
    ref,
    open: host !== null,
    toggle: () => setHost(host ? null : (ref.current?.closest(".pw-root") ?? document.body)),
    pop: (label, children, className) =>
      host
        ? createPortal(
            <Popover
              anchor={ref}
              label={label}
              onClose={() => setHost(null)}
              {...(className ? { className } : {})}
            >
              {children}
            </Popover>,
            host,
          )
        : null,
  };
};

/** A change of tags: the words that say it, and the tags added and taken away. */
export type OnTags = (
  words: string,
  edit: { readonly add?: readonly string[]; readonly remove?: readonly string[] },
) => void;

/**
 * A tag on a picture: its chip is a button that opens its menu: change it here, move it to
 * another root, or remove it.
 */
export const TagChip = ({
  tag,
  skip,
  onEdit,
}: {
  /** The tag, as an edit names it. */
  readonly tag: string;
  /** The picture's tags: a change isn't offered one of them. */
  readonly skip: readonly string[];
  readonly onEdit: OnTags | undefined;
}) => {
  const { ref, open, toggle, pop } = usePop();
  const { everywhere } = useContext(From);
  const [changing, setChanging] = useState(false);
  const name = leafOf(tag);
  const [group = "", ...path] = tag.split("|");
  if (!onEdit)
    return (
      <span className="pw-tag" title={pathWords(tag)}>
        {name}
      </span>
    );
  return (
    <>
      <button
        type="button"
        ref={ref}
        className="pw-tag"
        title={pathWords(tag)}
        aria-label={W.tagOf(name)}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setChanging(false);
          toggle();
        }}
      >
        {name}
      </button>
      {pop(
        pathWords(tag),
        (done) =>
          changing ? (
            <TagPicker
              label={W.changeTagTo(name)}
              root={group as TagGroup}
              skip={skip}
              onPick={(next) => {
                onEdit(W.tagChanged(name, leafOf(next)), { add: [next], remove: [tag] });
                done();
              }}
            />
          ) : (
            <div className="pw-tag-menu">
              <b>{pathWords(tag)}</b>
              <button type="button" onClick={() => setChanging(true)}>
                {W.changeTag}
              </button>
              {ALL_GROUPS.filter((g) => g !== group).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => {
                    onEdit(W.tagMoved(name, W[g]), {
                      add: [`${g}|${path.join("|")}`],
                      remove: [tag],
                    });
                    done();
                  }}
                >
                  {W.moveTagTo(W[g])}
                </button>
              ))}
              {everywhere ? (
                <button
                  type="button"
                  title={W.renameEverywhereHow}
                  onClick={() => {
                    done();
                    everywhere();
                  }}
                >
                  {W.renameEverywhere}
                </button>
              ) : null}
              <button
                type="button"
                data-danger=""
                onClick={() => {
                  onEdit(W.tagRemoved(name), { remove: [tag] });
                  done();
                }}
              >
                {W.removeTagHere}
              </button>
            </div>
          ),
        "pw-tag-pop",
      )}
    </>
  );
};

/**
 * A plain keyword on a picture, outside the three roots: muted, and where it can change, a
 * button that files it under one of them or removes it.
 */
export const KeywordChip = ({
  keyword,
  onEdit,
}: {
  readonly keyword: string;
  readonly onEdit: OnTags | undefined;
}) => {
  const { ref, open, toggle, pop } = usePop();
  if (!onEdit)
    return (
      <span className="pw-tag keyword" title={W.keywordOf(keyword)}>
        {keyword}
      </span>
    );
  return (
    <>
      <button
        type="button"
        ref={ref}
        className="pw-tag keyword"
        title={W.keywordOf(keyword)}
        aria-label={W.keywordOf(keyword)}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggle}
      >
        {keyword}
      </button>
      {pop(
        W.keywordOf(keyword),
        (done) => (
          <div className="pw-tag-menu">
            <b>{W.keywordOf(keyword)}</b>
            {ALL_GROUPS.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => {
                  // A plain keyword is named with no root in front.
                  onEdit(W.keywordFiled(keyword, W[g]), {
                    add: [`${g}|${keyword}`],
                    remove: [keyword],
                  });
                  done();
                }}
              >
                {W.fileUnder(W[g])}
              </button>
            ))}
            <button
              type="button"
              data-danger=""
              onClick={() => {
                onEdit(W.tagRemoved(keyword), { remove: [keyword] });
                done();
              }}
            >
              {W.removeTagHere}
            </button>
          </div>
        ),
        "pw-tag-pop",
      )}
    </>
  );
};
