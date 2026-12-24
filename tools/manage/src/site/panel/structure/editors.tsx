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

import { useId, useState } from "react";
import { formOf, placesOf, rulesOf, spanOf } from "@markurtz/content/rows";
import type { EditorProps } from "../registry.ts";
import { Typed, TypingContext, useTyped } from "../fields/typed.tsx";
import { bodyIndex, bodyOf, kindOfPage, moveEdit, moveNow, rowNow, savingBy } from "./PageRows.tsx";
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

/** A date as words, as the page's document gives it. */
const dateWords = (v: unknown): string => (v === undefined ? "" : String(v));

/** Move up, Move down and Remove, as the page's form allows; Remove asks once more. */
export const RowActions = (props: EditorProps) => {
  const { page, row, save, saveBy, go } = props;
  const [asking, setAsking] = useState(false);
  const saveNow = savingBy(page, save, saveBy);
  const n = bodyIndex(row.id);
  const kind = kindOfPage(page);
  if (n === undefined || !kind) return null;
  const body = bodyOf(page);
  const rules = rulesOf(kind, body, n);
  const span = spanOf(body, n);
  const stops = [...placesOf(kind, body, n), n].toSorted((a, b) => a - b);
  const at = stops.indexOf(n);
  const up = stops[at - 1];
  const down = stops[at + 1];
  const move = (to: number): void => {
    saveNow((now) => {
      const edit = moveNow(body, n, to, bodyOf(now));
      return edit && [edit];
    });
    go?.({ name: "row", row: `body.${moveEdit(body, n, to).moveTo as number}` });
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
        <button type="button" className="pill danger" onClick={() => setAsking(true)}>
          {STRUCTURE.remove}
        </button>
      ) : null}
      {asking ? (
        <fieldset className="confirm" aria-label={STRUCTURE.remove}>
          <p>{row.kind === "section" ? STRUCTURE.removeSection(span - 1) : STRUCTURE.removeRow}</p>
          <button
            type="button"
            className="pill danger"
            onClick={() => {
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
          <button type="button" className="pill" onClick={() => setAsking(false)}>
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
      <label htmlFor={id}>{label}</label>
      <Typed
        id={id}
        field={field}
        value={value}
        commit={write}
        {...(help && { "aria-describedby": `${id}-help` })}
      />
      {help ? (
        <p className="field-help" id={`${id}-help`}>
          {help}
        </p>
      ) : null}
    </div>
  );
};

/**
 * A section: on a page with pictures, its screen of rules and pictures; else its title, and on a
 * page laid out by time, the dates and places of its pictures.
 */
export const SectionEditor = (props: EditorProps) =>
  hasPictures(props.page) ? <SectionScreen {...props} /> : <PlainSection {...props} />;

/** A section of a page without pictures: its title. */
const PlainSection = (props: EditorProps) => {
  const { page, row, save, typing, onTyping } = props;
  const n = bodyIndex(row.id) as number;
  const data = rowData(props);
  const kind = kindOfPage(page);
  const byTime = kind?.shape.flow === "time";
  const under = spanOf(bodyOf(page), n) - 1;
  const set = (key: string) => (words: string) =>
    save([{ path: ["body", n, key], value: words.trim() === "" ? undefined : words }]);
  const places = Array.isArray(data["places"]) ? (data["places"] as unknown[]).map(String) : [];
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
        {byTime ? (
          <fieldset className="field group">
            <legend>{STRUCTURE.byRule}</legend>
            <RowLine
              label={STRUCTURE.from}
              field="from"
              value={dateWords(data["from"])}
              write={set("from")}
            />
            <RowLine
              label={STRUCTURE.to}
              field="to"
              value={dateWords(data["to"])}
              write={set("to")}
            />
            <PlacesField
              value={places}
              write={(next) =>
                save([{ path: ["body", n, "places"], value: next.length > 0 ? next : undefined }])
              }
            />
          </fieldset>
        ) : null}
        <p className="quiet">{STRUCTURE.rowsUnder(under)}</p>
        <RowActions {...props} />
      </div>
    </TypingContext>
  );
};

/** A section's places, one per line. */
const PlacesField = ({
  value,
  write,
}: {
  readonly value: readonly string[];
  readonly write: (next: string[]) => void;
}) => {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{STRUCTURE.places}</label>
      <Typed
        id={id}
        field="places"
        rows={3}
        value={value.join("\n")}
        aria-describedby={`${id}-help`}
        commit={(words) =>
          write(
            words
              .split("\n")
              .map((w) => w.trim())
              .filter(Boolean),
          )
        }
      />
      <p className="field-help" id={`${id}-help`}>
        {STRUCTURE.placesHelp}
      </p>
    </div>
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

/** Some words with a held mark confirmed (its words kept) or removed (its words taken out). */
export const settle = (words: string, held: Held, keep: boolean): string =>
  `${words.slice(0, held.start)}${keep ? held.kept : ""}${words.slice(held.end)}`.replace(
    /  +/g,
    " ",
  );

/** Markdown the toolbar wraps the selection in, or puts in front of each line. */
const MARKS = {
  bold: { around: "**" },
  italic: { around: "_" },
  link: { around: "[", after: "](https://)" },
  list: { lines: "- " },
} as const;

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
    const from = words.lastIndexOf("\n", start - 1) + 1;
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
  const { page, row, save, typing, onTyping } = props;
  const n = bodyIndex(row.id) as number;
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
                onChange={(e) =>
                  save([
                    {
                      path: ["body", n],
                      value: { [e.target.checked ? "note" : "text"]: value, ...rest(data, word) },
                    },
                  ])
                }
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
      <label htmlFor={id}>{STRUCTURE.words}</label>
      <div className="md-tools" role="toolbar" aria-label={STRUCTURE.words} aria-controls={id}>
        {tool("bold", STRUCTURE.bold, "B")}
        {tool("italic", STRUCTURE.italic, "I")}
        {tool("link", STRUCTURE.link, "[ ]")}
        {tool("list", STRUCTURE.list, "•")}
      </div>
      <textarea id={id} rows={8} aria-describedby={`${id}-help`} {...typed} />
      <p className="field-help" id={`${id}-help`}>
        {STRUCTURE.wordsHelp}
      </p>
      {held.length > 0 ? (
        <fieldset className="held" aria-label={STRUCTURE.held}>
          <p className="field-help">{STRUCTURE.heldHelp}</p>
          <ul className="items">
            {held.map((h) => (
              <li key={`${h.start}-${h.text}`} className="item">
                <mark className="held-mark">{h.text}</mark>
                <span className="item-tools">
                  <button type="button" className="pill" onClick={() => settleHeld(h, true)}>
                    {STRUCTURE.confirm}
                  </button>
                  {h.guess ? (
                    <button type="button" className="pill" onClick={() => settleHeld(h, false)}>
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
