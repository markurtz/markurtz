// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The screens of a section and of words (a text or a note row): a section's title and, on a page
 * laid out by its pictures' times, which pictures it holds; words typed as Markdown with a small
 * toolbar, held marks to confirm or remove, and the row's width on an entry's own page. Each screen
 * ends with the row's moves and Remove, as the page's form allows.
 *
 * @module
 */

import { useEffect, useId, useRef } from "react";
import { removingKey, useKept } from "./kept.ts";
import { formOf, placesOf, rulesOf, spanOf } from "@markurtz/content/rows";
import type { EditorProps } from "../registry.ts";
import { Tip, useEscape } from "../kit/parts.tsx";
import { Typed, TypingContext, useTyped } from "../fields/typed.tsx";
import { bodyIndex, bodyOf, kindOfPage, moveNow, rowNow, savingBy } from "./PageRows.tsx";
import { hasPictures } from "./sections.ts";
import { SectionScreen } from "./SectionScreen.tsx";
import { STRUCTURE } from "./words.ts";

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The body row a screen is for, as written. */
export const rowData = (props: EditorProps): Record<string, unknown> => {
  const n = bodyIndex(props.row.id);
  const row = n === undefined ? undefined : bodyOf(props.page)[n];
  return isRecord(row) ? row : {};
};

/** Move up, Move down and Remove, as the page's form allows; Remove asks once more. */
export const RowActions = (props: EditorProps & { readonly still?: boolean }) => {
  const { page, row, save, saveBy, go } = props;
  const [asking, setAsking] = useKept(removingKey(page.address, row.id), false);
  // Asked from the card's menu or here, the sheet comes into sight with its safe answer in focus;
  // Escape answers Cancel, the focus back on Remove.
  const sure = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLFieldSetElement>(null);
  const asker = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef(false);
  useEscape(sheet, () => setAsking(false));
  useEffect(() => {
    if (asking) {
      sure.current?.scrollIntoView({ block: "nearest" });
      sure.current?.focus({ preventScroll: true });
    } else if (wasAsking.current) asker.current?.focus({ preventScroll: true });
    wasAsking.current = asking;
  }, [asking]);
  const saveNow = savingBy(page, save, saveBy);
  const n = bodyIndex(row.id);
  const kind = kindOfPage(page);
  if (n === undefined || !kind) return null;
  const body = bodyOf(page);
  // A page laid out by time keeps its sections in time: they don't move by hand.
  const rules = { ...rulesOf(kind, body, n), ...(props.still === true && { moves: false }) };
  const span = spanOf(body, n);
  const stops = [...placesOf(kind, body, n), n].toSorted((a, b) => a - b);
  const at = stops.indexOf(n);
  const up = stops[at - 1];
  const down = stops[at + 1];
  const move = (to: number): void => {
    saveNow((now) => {
      const edit = moveNow(body, n, to, bodyOf(now));
      // The screen follows the row to where the move puts it now; a move that is no move (the
      // row gone, or already there) leaves the screen where it is.
      if (edit) go?.({ name: "row", row: `body.${edit.moveTo as number}` });
      return edit && [edit];
    });
  };
  if (!rules.moves && !rules.removes) return <p className="quiet">{STRUCTURE.fixed}</p>;
  return (
    <fieldset className="row-actions" aria-label={STRUCTURE.move(row.text || row.kind)}>
      {rules.moves ? (
        <>
          <button
            type="button"
            className="pill"
            disabled={up === undefined}
            onClick={() => up !== undefined && move(up)}
          >
            {STRUCTURE.moveUp}
          </button>
          <button
            type="button"
            className="pill"
            disabled={down === undefined}
            onClick={() => down !== undefined && move(down)}
          >
            {STRUCTURE.moveDown}
          </button>
        </>
      ) : null}
      {rules.removes && !asking ? (
        <button type="button" className="pill danger" ref={asker} onClick={() => setAsking(true)}>
          {STRUCTURE.remove}
        </button>
      ) : null}
      {asking ? (
        <fieldset className="confirm" aria-label={STRUCTURE.remove} ref={sheet}>
          <p>{row.kind === "section" ? STRUCTURE.removeSection(span - 1) : STRUCTURE.removeRow}</p>
          <button
            type="button"
            className="pill danger"
            onClick={() => {
              setAsking(false);
              saveNow((now) => {
                const from = rowNow(body, n, bodyOf(now));
                return from === undefined
                  ? undefined
                  : [{ path: ["body", from], count: spanOf(bodyOf(now), from) }];
              });
              go?.({ name: "page" });
            }}
          >
            {STRUCTURE.removeGo(span)}
          </button>
          <button type="button" className="pill" ref={sure} onClick={() => setAsking(false)}>
            {STRUCTURE.cancel}
          </button>
        </fieldset>
      ) : null}
    </fieldset>
  );
};

/** One typed line of a body row, written at its key on each pause. */
const RowLine = ({
  label,
  help,
  field,
  value,
  write,
}: {
  readonly label: string;
  readonly help?: string;
  readonly field: string;
  readonly value: string;
  readonly write: (words: string) => void;
}) => {
  const id = useId();
  return (
    <div className="field">
      <div className="field-head">
        <label htmlFor={id}>{label}</label>
        {help ? <Tip text={help} /> : null}
      </div>
      <Typed
        id={id}
        field={field}
        value={value}
        commit={write}
        {...(help && { "aria-describedby": `${id}-help` })}
      />
      {help ? (
        <span className="vh" id={`${id}-help`}>
          {help}
        </span>
      ) : null}
    </div>
  );
};

/**
 * A section: on a page with pictures, its screen of rules and pictures; else its title.
 */
export const SectionEditor = (props: EditorProps) =>
  hasPictures(props.page) ? <SectionScreen {...props} /> : <PlainSection {...props} />;

/** A section of a page without pictures: its title. */
const PlainSection = (props: EditorProps) => {
  const { page, row, save, typing, onTyping } = props;
  const n = bodyIndex(row.id) as number;
  const data = rowData(props);
  const under = spanOf(bodyOf(page), n) - 1;
  return (
    <TypingContext value={{ typing, onTyping }}>
      <div className="fields">
        <RowLine
          label={STRUCTURE.sectionTitle}
          help={STRUCTURE.sectionTitleHelp}
          field="section"
          value={typeof data["section"] === "string" ? data["section"] : ""}
          write={(words) => words.trim() && save([{ path: ["body", n, "section"], value: words }])}
        />
        <p className="quiet">{STRUCTURE.rowsUnder(under)}</p>
        <RowActions {...props} />
      </div>
    </TypingContext>
  );
};

/** A held mark in words: a guess (`⟦…⟧`) or a note to confirm (`[confirm …]`). */
export interface Held {
  readonly start: number;
  readonly end: number;
  readonly text: string;
  /** What Confirm leaves: the guess's own words, or nothing for a note to confirm. */
  readonly kept: string;
  /** Whether Remove can take the words out: only a guess holds its words. */
  readonly guess: boolean;
}

/** The held marks in some words, in order (as the site finds them). */
export const heldIn = (words: string): Held[] =>
  [...words.matchAll(/⟦([^⟧]*)⟧|\s?\[confirm[^\]]*\]/g)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
    text: m[0].trim(),
    kept: m[1] ?? "",
    guess: m[1] !== undefined,
  }));

/**
 * Some words with a held mark confirmed (its words kept) or removed (its words taken out). Where a
 * mark taken out leaves a space on each side of it, one is kept; every other space stays as typed
 * (a line's indent, the two spaces of a hard break).
 */
export const settle = (words: string, held: Held, keep: boolean): string => {
  const head = words.slice(0, held.start);
  const kept = keep ? held.kept : "";
  const tail = words.slice(held.end);
  return `${head}${kept}${kept === "" && head.endsWith(" ") ? tail.replace(/^ +/, "") : tail}`;
};

/** Markdown the toolbar wraps the selection in, or puts in front of each line. */
const MARKS = {
  bold: { around: "**" },
  italic: { around: "_" },
  link: { around: "[", after: "](https://)" },
  list: { lines: "- " },
} as const;

/** A held mark's own words, for the names of its buttons: a guess's words, a note's after "confirm". */
export const heldWords = (held: Held): string =>
  held.guess ? held.kept : held.text.replace(/^\[confirm:?\s*|\]$/g, "") || held.text;

/** Some words with a toolbar mark put on the selection. */
export const marked = (
  words: string,
  start: number,
  end: number,
  mark: keyof typeof MARKS,
): { words: string; start: number; end: number } => {
  const m: { around?: string; after?: string; lines?: string } = MARKS[mark];
  const picked = words.slice(start, end);
  if (m.lines) {
    // From the start of the first line picked (a search from before the first letter would wrap).
    const from = start === 0 ? 0 : words.lastIndexOf("\n", start - 1) + 1;
    const lines = words
      .slice(from, end)
      .split("\n")
      .map((l) => `${m.lines}${l}`)
      .join("\n");
    const next = `${words.slice(0, from)}${lines}${words.slice(end)}`;
    return { words: next, start: from, end: from + lines.length };
  }
  const open = m.around ?? "";
  const close = m.after ?? open;
  const next = `${words.slice(0, start)}${open}${picked}${close}${words.slice(end)}`;
  return { words: next, start: start + open.length, end: start + open.length + picked.length };
};

/** Sets a box's words as typing would, so its own change handler writes them after a pause. */
const typeInto = (box: HTMLTextAreaElement, words: string, start: number, end: number): void => {
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  set?.call(box, words);
  box.dispatchEvent(new Event("input", { bubbles: true }));
  box.focus();
  box.setSelectionRange(start, end);
};

/** A text or note row: its words, held marks, a tip or not, and its width. */
export const WordsEditor = (props: EditorProps) => {
  const { page, row, save, saveBy, typing, onTyping } = props;
  const n = bodyIndex(row.id) as number;
  const saveNow = savingBy(page, save, saveBy);
  const data = rowData(props);
  const word = row.kind === "note" ? "note" : "text";
  const kind = kindOfPage(page);
  const entry = kind !== undefined && formOf(kind) === "entry";
  const value = typeof data[word] === "string" ? data[word] : "";
  return (
    <TypingContext value={{ typing, onTyping }}>
      <div className="fields">
        <Words
          value={value}
          write={(words) => words.trim() && save([{ path: ["body", n, word], value: words }])}
        />
        {entry ? (
          <>
            <label className="switch">
              <input
                type="checkbox"
                checked={word === "note"}
                onChange={(e) => {
                  const to = e.target.checked ? "note" : "text";
                  // From the row as the writes before left it: words typed a moment ago, written
                  // as the box lost the focus to this switch, are the words it keeps.
                  // The kind it is now, too: a second quick press turns it back.
                  const from = to === "note" ? "text" : "note";
                  saveNow((now) => {
                    const was = bodyOf(now)[n];
                    return isRecord(was) && typeof was[from] === "string"
                      ? [{ path: ["body", n], value: { [to]: was[from], ...rest(was, from) } }]
                      : undefined;
                  });
                }}
              />
              <span>{STRUCTURE.tip}</span>
            </label>
            <fieldset className="field">
              <legend>{STRUCTURE.width}</legend>
              <div className="chips">
                {[1, 2, 3].map((w) => (
                  <label key={w} className="chip">
                    <input
                      type="radio"
                      name={`width-${row.id}`}
                      checked={(typeof data["width"] === "number" ? data["width"] : 3) === w}
                      onChange={() =>
                        save([{ path: ["body", n, "width"], value: w === 3 ? undefined : w }])
                      }
                    />
                    <span>{STRUCTURE.widthWords(w)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </>
        ) : null}
        <RowActions {...props} />
      </div>
    </TypingContext>
  );
};

/** A row's keys besides its word, in their order. */
const rest = (data: Record<string, unknown>, word: string): Record<string, unknown> =>
  Object.fromEntries(Object.entries(data).filter(([k]) => k !== word));

/** Words typed as Markdown, with the toolbar and the held marks under them. */
const Words = ({
  value,
  write,
}: {
  readonly value: string;
  readonly write: (words: string) => void;
}) => {
  const id = useId();
  const typed = useTyped("words", value, write);
  const box = typed.ref as unknown as { current: HTMLTextAreaElement | null };
  const held = heldIn(typed.value);
  /** Confirms or removes a held mark, as typing would. */
  const settleHeld = (h: Held, keep: boolean): void => {
    const b = box.current as HTMLTextAreaElement;
    typeInto(b, settle(b.value, h, keep), h.start, h.start);
  };
  const tool = (mark: keyof typeof MARKS, name: string, glyph: string) => (
    <button
      type="button"
      className="tool small"
      aria-label={name}
      title={name}
      // Keep the selection in the box while the button is pressed.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        // The box is drawn with its toolbar.
        const b = box.current as HTMLTextAreaElement;
        const next = marked(b.value, b.selectionStart, b.selectionEnd, mark);
        typeInto(b, next.words, next.start, next.end);
      }}
    >
      <span aria-hidden="true">{glyph}</span>
    </button>
  );
  return (
    <div className="field">
      <div className="field-head">
        <label htmlFor={id}>{STRUCTURE.words}</label>
        <Tip text={STRUCTURE.wordsHelp} />
      </div>
      <div className="md-tools" role="toolbar" aria-label={STRUCTURE.words} aria-controls={id}>
        {tool("bold", STRUCTURE.bold, "B")}
        {tool("italic", STRUCTURE.italic, "I")}
        {tool("link", STRUCTURE.link, "[ ]")}
        {tool("list", STRUCTURE.list, "•")}
      </div>
      <textarea id={id} rows={8} aria-describedby={`${id}-help`} {...typed} />
      <span className="vh" id={`${id}-help`}>
        {STRUCTURE.wordsHelp}
      </span>
      {held.length > 0 ? (
        <fieldset className="held" aria-label={STRUCTURE.held}>
          <legend className="field-head">
            {STRUCTURE.held}
            <Tip text={STRUCTURE.heldHelp} />
          </legend>
          <ul className="items">
            {held.map((h) => (
              <li key={`${h.start}-${h.text}`} className="item">
                <mark className="held-mark">{h.text}</mark>
                <span className="item-tools">
                  <button
                    type="button"
                    className="pill"
                    aria-label={STRUCTURE.confirmHeld(heldWords(h))}
                    onClick={() => settleHeld(h, true)}
                  >
                    {STRUCTURE.confirm}
                  </button>
                  {h.guess ? (
                    <button
                      type="button"
                      className="pill"
                      aria-label={STRUCTURE.removeHeldOne(heldWords(h))}
                      onClick={() => settleHeld(h, false)}
                    >
                      {STRUCTURE.removeHeld}
                    </button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </fieldset>
      ) : null}
    </div>
  );
};

/**
 * A place row's screen, a map or a line of places: where it sits, Move and Remove. What it shows
 * comes from the page's pictures, so it has nothing else to set here.
 */
export const PlaceEditor = (props: EditorProps) => <RowActions {...props} />;
