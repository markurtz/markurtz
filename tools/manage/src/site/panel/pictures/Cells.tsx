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
import { gearOf, type Guess, keywordsOf, setByYou, tagsOf, timeOf } from "./shape.ts";
import {
  ALL_GROUPS,
  KeywordChip,
  leafOf,
  TagChip,
  type TagGroup,
  tagKey,
  TagPicker,
  usePop,
} from "./Tags.tsx";
import { WORKSPACE_WORDS as W } from "./words.ts";
import { PLACE_FACTS, TIME_FACTS } from "../../../meta/fields.ts";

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

/**
 * A picture's tags in some groups, each a chip that opens its menu, then its plain keywords, then
 * a small button that opens the tag picker, on the one group shown or on any.
 */
export const TagsBox = ({
  picture,
  name,
  groups = ALL_GROUPS,
  keywords = groups === ALL_GROUPS,
  limit,
  onEdit,
}: {
  readonly picture: Picture;
  readonly name: string;
  readonly groups?: readonly TagGroup[];
  /** Whether its plain keywords show after its tags: where every group does, unless said. */
  readonly keywords?: boolean;
  /** How many to show, the rest as "+N". */
  readonly limit?: number;
  readonly onEdit?: OnEdit;
}) => {
  const { ref, open, toggle, pop } = usePop();
  const all = tagsOf(picture).map(tagKey);
  const tags = all.filter((t) => groups.some((g) => t.startsWith(`${g}|`)));
  const plain = keywords ? keywordsOf(picture) : [];
  const shown = limit === undefined ? tags : tags.slice(0, limit);
  // Keywords get as much room again: they are what is still to file.
  const room = limit ?? plain.length;
  const more = tags.length - shown.length + Math.max(plain.length - room, 0);
  return (
    <span className="pw-tags">
      {shown.map((t) => (
        <TagChip key={t} tag={t} skip={all} onEdit={onEdit} />
      ))}
      {plain.slice(0, room).map((k) => (
        <KeywordChip key={k} keyword={k} onEdit={onEdit} />
      ))}
      {more ? <span className="pw-more">{`+${more}`}</span> : null}
      {onEdit ? (
        <>
          <button
            type="button"
            ref={ref}
            className="pw-tag-add"
            aria-label={W.addTagTo(name)}
            title={W.addTag}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={toggle}
          >
            <Icon name="plus" />
          </button>
          {pop(
            W.addTagTo(name),
            () => (
              <TagPicker
                label={W.addTagTo(name)}
                root={groups.length === 1 ? (groups[0] as TagGroup) : "any"}
                skip={all}
                onPick={(tag) => onEdit(W.tagAdded(leafOf(tag)), { add: [tag] })}
              />
            ),
            "pw-tag-pop",
          )}
        </>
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
        <span>{words}</span>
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
  // What the person cleared stays cleared: no guess or fill is shown over it.
  const fill = yours ? undefined : guess;
  // A fill shows what it filled: a time with the zone it found, a point with the town it named,
  // where the file held only a part.
  if (fill) {
    const filled = guessText?.(fill) ?? fill.text;
    // Beside what the file holds already, unless that says it too.
    const both = fill.how === "auto" && text && !guessText && !text.includes(filled);
    return (
      <Fill
        label={label}
        how={fill.how}
        value={shown(
          both ? `${filled} · ${text}` : fill.how === "auto" && text && !guessText ? text : filled,
        )}
        why={fill.reasons.join("; ")}
        {...(fill.how === "guess" && onAccept ? { onAccept: () => onAccept(fill) } : {})}
      />
    );
  }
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
