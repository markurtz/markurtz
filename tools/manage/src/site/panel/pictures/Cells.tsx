// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The fields a picture's row, table line, tile and drawer share, each typed into in place: its
 * words (alt text and caption in one), its tags, and its place, time and gear with how each was
 * filled. An edit is kept for Publish, which writes it into the picture's own files; the site
 * beside the panel shows it at once.
 *
 * @module
 */

import { type ReactNode, type RefObject, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Picture } from "../../../app/albums/types.ts";
import { Fill } from "../kit/parts.tsx";
import { Icon } from "../kit/icons.tsx";
import { shortTime } from "../places/time-text.ts";
import { type FileEdit, nameOf as nameOfPicture } from "./model.ts";
import { Popover } from "./Popover.tsx";
import { placeLine } from "../places/line.ts";
import { PLACE_FACTS } from "../places/model.ts";
import { gearOf, type Guess, setByYou, tagsOf, TIME_FACTS, timeOf } from "./shape.ts";
import { WORKSPACE_WORDS as W } from "./words.ts";

/** An edit of a picture's files, kept for Publish, with its words for History. */
export type OnEdit = (title: string, edit: Omit<FileEdit, "files">) => void;

/**
 * A picture's words in one box: its alt text, and its caption too unless it has one of its own.
 * It keeps what is typed until it is left or Enter is pressed; an empty box is drawn as needed.
 */
export const WordsBox = ({
  name,
  label,
  value,
  needed,
  onSave,
  multiline = false,
}: {
  readonly name: string;
  /** Its name for a screen reader, when it isn't the picture's words. */
  readonly label?: string;
  readonly value: string;
  readonly needed: boolean;
  readonly onSave: (value: string) => void;
  /** A box that wraps, for the drawer and the picture's own screen. */
  readonly multiline?: boolean;
}) => {
  const [text, setText] = useState(value);
  const [was, setWas] = useState(value);
  if (value !== was) {
    setWas(value);
    setText(value);
  }
  const leave = (): void => {
    if (text.trim() !== value.trim()) onSave(text);
  };
  const common = {
    className: "pw-words",
    value: text,
    "aria-label": label ?? W.wordsOf(name),
    title: needed && !text ? W.wordsNeeded : W.wordsHow,
    "data-need": needed && !text ? true : undefined,
    onBlur: leave,
  };
  // A box that wraps: two lines in a row or a table's cell, more in the picture's own view.
  return (
    <textarea
      {...common}
      rows={multiline ? 3 : 2}
      placeholder={W.wordsPlaceholder}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          leave();
        }
        if (e.key === "Escape" && text !== value) {
          // The first Escape puts the words back; the next steps back.
          e.preventDefault();
          e.stopPropagation();
          setText(value);
        }
      }}
    />
  );
};

/** The tag groups. */
export type TagGroup = "who" | "what" | "scene";

/** A tag typed with its group in front (`Who: Ana`), else the group given. */
export const parseTag = (typed: string, group: TagGroup): string | undefined => {
  const text = typed.trim();
  if (!text) return undefined;
  const at = /^(who|what|scene)\s*:\s*(.+)$/i.exec(text);
  return at ? `${(at[1] as string).toLowerCase()}|${(at[2] as string).trim()}` : `${group}|${text}`;
};

/** Every tag group, in the order a picture shows them. */
const ALL_GROUPS: readonly TagGroup[] = ["who", "what", "scene"];

/**
 * A picture's tags in some groups, each a chip with its remove on hover, then a small box that
 * adds one: to the group given, or the one typed in front (`Scene: Ice`).
 */
export const TagsBox = ({
  picture,
  name,
  groups = ALL_GROUPS,
  addTo = "what",
  limit,
  onEdit,
}: {
  readonly picture: Picture;
  readonly name: string;
  readonly groups?: readonly TagGroup[];
  readonly addTo?: TagGroup;
  /** How many to show, the rest as "+N". */
  readonly limit?: number;
  readonly onEdit?: OnEdit;
}) => {
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const tags = tagsOf(picture).filter((t) => groups.includes(t.group));
  const shown = limit === undefined ? tags : tags.slice(0, limit);
  const add = (): void => {
    const tag = parseTag(text, addTo);
    setText("");
    if (!tag) return;
    onEdit?.(W.tagAdded(tag.split("|").at(-1) ?? tag), { add: [tag] });
  };
  return (
    <span className="pw-tags">
      {shown.map((t) => (
        <span key={`${t.group}|${t.tag}`} className="pw-tag" title={`${W[t.group]}: ${t.tag}`}>
          {t.name}
          {onEdit ? (
            <button
              type="button"
              aria-label={W.removeTag(t.name)}
              onClick={() => onEdit(W.tagRemoved(t.name), { remove: [`${t.group}|${t.tag}`] })}
            >
              <Icon name="close" />
            </button>
          ) : null}
        </span>
      ))}
      {tags.length > shown.length ? (
        <span className="pw-more">{`+${tags.length - shown.length}`}</span>
      ) : null}
      {onEdit ? (
        adding ? (
          <input
            ref={input}
            className="pw-tag-in"
            aria-label={W.addTagTo(name)}
            placeholder={W[addTo]}
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- opened by its button, to type in
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => {
              add();
              setAdding(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                add();
              }
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setText("");
                setAdding(false);
              }
            }}
          />
        ) : (
          <button
            type="button"
            className="pw-tag-add"
            aria-label={W.addTagTo(name)}
            title={W.addTag}
            onClick={() => setAdding(true)}
          >
            <Icon name="plus" />
          </button>
        )
      ) : null}
    </span>
  );
};

/** How a cell's value opens its editor. */
interface Edit {
  readonly ref: RefObject<HTMLButtonElement | null>;
  readonly open: boolean;
  readonly onOpen: () => void;
  /** The button's name, given the value it shows (empty for Add). */
  readonly label: (value: string) => string;
}

/** A cell's editor, opened from its value: whether it is open, and the popover around it. */
const useEditor = (
  label: string,
  editor: ((close: () => void) => ReactNode) | undefined,
  name: (value: string) => string,
): { readonly edit: Edit | undefined; readonly pop: ReactNode } => {
  const ref = useRef<HTMLButtonElement>(null);
  // Where it opens: the workspace, outside the row's words, which can't hold a form.
  const [host, setHost] = useState<Element | null>(null);
  if (!editor) return { edit: undefined, pop: null };
  return {
    edit: {
      ref,
      open: host !== null,
      onOpen: () => setHost(host ? null : (ref.current?.closest(".pw-root") ?? document.body)),
      label: name,
    },
    pop: host
      ? createPortal(
          <Popover anchor={ref} label={label} onClose={() => setHost(null)}>
            {(done) => editor(done)}
          </Popover>,
          host,
        )
      : null,
  };
};

/**
 * A value as it was filled: filled for you or a best guess (with why, and ✓ for a guess), else
 * from the file, else needed or left empty.
 */
const Filled = ({
  label,
  text,
  whole,
  guess,
  needed,
  from,
  onAccept,
  guessText,
  yours = false,
  edit,
}: {
  readonly label: string;
  readonly text: string;
  /** Opens the value's editor: the value itself is its button, or an Add button where it is empty. */
  readonly edit?: Edit | undefined;
  /** The whole value, for the hover, where the text is short. */
  readonly whole?: string;
  readonly guess: Guess | undefined;
  readonly needed: boolean;
  /** Where the file's own value came from, for its hover. */
  readonly from?: string;
  readonly onAccept?: (guess: Guess) => void;
  /** A guess as this cell says it, where it says less than the guess's own words. */
  readonly guessText?: (guess: Guess) => string;
  /** Set by the person, in an edit waiting: plain, whatever a fill would guess. */
  readonly yours?: boolean;
}) => {
  // Accept takes its own button away: focus goes to the picture it is on first, not the page.
  const accept = onAccept
    ? (g: Guess): void => {
        const at = focused()?.closest(".pw-row, .pw-line, .pw-one, .pw-tile");
        at?.querySelector<HTMLElement>("[data-focus], .pw-one-name")?.focus();
        onAccept(g);
      }
    : undefined;
  return (
    <span className="pw-filled">
      {filledOf({
        label,
        text,
        whole,
        guess,
        needed,
        from,
        guessText,
        onAccept: accept,
        yours,
        edit,
      })}
    </span>
  );
};

/** The element with focus, inside the panel's shadow root too. */
const focused = (): Element | null => {
  let at = document.activeElement;
  /* v8 ignore next -- the panel lives in a shadow root on the site; the tests draw it in the page */
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at;
};

/** The mark a value as it was filled shows. */
const filledOf = ({
  label,
  text,
  whole,
  guess,
  needed,
  from,
  onAccept,
  guessText,
  yours,
  edit,
}: {
  readonly label: string;
  readonly text: string;
  readonly edit: Edit | undefined;
  readonly whole: string | undefined;
  readonly guess: Guess | undefined;
  readonly needed: boolean;
  readonly from: string | undefined;
  readonly onAccept: ((guess: Guess) => void) | undefined;
  readonly guessText: ((guess: Guess) => string) | undefined;
  readonly yours: boolean;
}): ReactNode => {
  // The value is its editor's button; an empty one gets an Add button of its own.
  const shown = (words: string): ReactNode =>
    edit ? (
      <button
        type="button"
        className="pw-cell-edit"
        ref={edit.ref}
        aria-label={edit.label(words)}
        aria-expanded={edit.open}
        onClick={edit.onOpen}
      >
        {words}
      </button>
    ) : (
      words
    );
  const add = edit ? (
    <button
      type="button"
      className="pw-cell-add"
      ref={edit.ref}
      aria-label={edit.label("")}
      aria-expanded={edit.open}
      onClick={edit.onOpen}
    >
      <Icon name="plus" />
      <span>{label}</span>
    </button>
  ) : null;
  // What the person set is theirs: plain, never a fill's spark or guess over it.
  if (yours && text)
    return (
      <Fill
        label={label}
        how="typed"
        value={shown(text)}
        why={[whole && whole !== text ? whole : "", W.setByYou].filter(Boolean).join(" · ")}
      />
    );
  if (guess && (guess.how === "guess" || !text))
    return (
      <Fill
        label={label}
        how={guess.how}
        value={shown(guessText?.(guess) ?? guess.text)}
        why={guess.reasons.join("; ")}
        {...(guess.how === "guess" && onAccept ? { onAccept: () => onAccept(guess) } : {})}
      />
    );
  if (guess && guess.how === "auto")
    return <Fill label={label} how="auto" value={shown(text)} why={guess.reasons.join("; ")} />;
  if (text)
    return (
      <Fill
        label={label}
        how="file"
        value={shown(text)}
        why={[whole && whole !== text ? whole : "", from ?? ""].filter(Boolean).join(" · ")}
      />
    );
  return needed ? (
    <>
      <Fill label={label} how="need" why={W.needed(label)} />
      {add}
    </>
  ) : (
    add
  );
};

/** A picture's place, as it was filled: its name and its point, or its point alone. */
export const PlaceCell = ({
  picture,
  guess,
  needed,
  short = false,
  onAccept,
  editor,
}: {
  readonly picture: Picture;
  /** For a row: the short name and the point to a tenth; every name is in the hover. */
  readonly short?: boolean;
  readonly guess?: Guess | undefined;
  readonly needed: boolean;
  readonly onAccept?: (guess: Guess) => void;
  /** The place picker for this picture, opened from its place. */
  readonly editor?: (close: () => void) => ReactNode;
}) => {
  const name = nameOfPicture(picture);
  const { edit, pop } = useEditor(W.placeOf(name), editor, (v) =>
    v ? W.changePlace(name, v) : W.addPlace(name),
  );
  // Its name and its point together, as every view says a place; none reads as empty.
  const yours = setByYou(picture, PLACE_FACTS);
  const line = placeLine(picture, { yours });
  const has = line.name !== undefined || line.point !== undefined;
  return (
    <>
      <Filled
        label={W.place}
        text={has ? (short ? line.short : line.whole) : ""}
        whole={line.whole}
        guess={guess}
        needed={needed}
        {...(line.source === "file" && line.sourceText ? { from: line.sourceText } : {})}
        yours={yours}
        edit={edit}
        {...(onAccept ? { onAccept } : {})}
      />
      {pop}
    </>
  );
};

/** A picture's time, as it was filled; short for the Panel's rows. */
export const TimeCell = ({
  picture,
  guess,
  needed,
  how = "whole",
  onAccept,
  editor,
}: {
  readonly picture: Picture;
  readonly guess?: Guess | undefined;
  readonly needed: boolean;
  readonly how?: "whole" | "zone" | "short";
  readonly onAccept?: (guess: Guess) => void;
  /** The time fields for this picture, opened from its time. */
  readonly editor?: (close: () => void) => ReactNode;
}) => {
  const name = nameOfPicture(picture);
  const { edit, pop } = useEditor(W.timeOf(name), editor, (v) =>
    v ? W.changeTime(name, v) : W.addTime(name),
  );
  return (
    <>
      <Filled
        label={W.time}
        text={timeOf(picture, how)}
        whole={timeOf(picture)}
        guess={guess}
        needed={needed}
        from={W.fromFile}
        yours={setByYou(picture, TIME_FACTS)}
        guessText={(g) => (g.taken ? guessTime(g.taken, g.zone, how) : g.text)}
        edit={edit}
        {...(onAccept ? { onAccept } : {})}
      />
      {pop}
    </>
  );
};

/** A guessed time as a cell says it: beside its day, the clock and zone alone. */
const guessTime = (
  taken: string,
  zone: string | undefined,
  how: "whole" | "zone" | "short",
): string => {
  const hm = /[ T](\d{2}:\d{2})/.exec(taken)?.[1];
  if (!hm || how === "whole") return shortTime(taken, zone);
  return how === "short" || !zone ? hm : `${hm} ${zone.replace("-", "\u2212")}`;
};

/** A picture's camera and lens, filled from its file and matched to Toolkit. */
export const GearCell = ({ picture }: { readonly picture: Picture }) => {
  const gear = gearOf(picture);
  return gear ? <Fill label={W.gear} how="auto" value={gear} why={W.gearHow} /> : null;
};

/** A field in the drawer and the picture's own screen: its label (with a hover) over its value. */
export const Field = ({
  label,
  how,
  wide,
  children,
}: {
  readonly label: string;
  readonly how?: string;
  /** A field that takes the whole width where fields sit side by side. */
  readonly wide?: boolean;
  readonly children: ReactNode;
}) => {
  const id = useId();
  return (
    <fieldset className={wide ? "pw-field wide" : "pw-field"} aria-labelledby={id}>
      <span id={id} className="pw-field-label">
        {label}
        {how ? (
          <span className="pw-field-how" title={how}>
            <Icon name="info" />
            <span className="vh">{how}</span>
          </span>
        ) : null}
      </span>
      <span className="pw-field-value">{children}</span>
    </fieldset>
  );
};
