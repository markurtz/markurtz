// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * "+ Add a row", at the end of the page's list: the rows this page takes, each written with the
 * words typed for it, so no file ever holds words nobody wrote. Home adds a section of one kind's
 * cards, the newest three to start; a list page a section of words; a page of prose a section or
 * words; an entry's own page a section, words, a note or a run of cards picked by hand, starting
 * from its first pick. The new row goes at the end of the page, and the panel steps to it.
 *
 * @module
 */

import { useEffect, useId, useRef, useState } from "react";
import type { Kind } from "@markurtz/content/kinds";
import { addAt, formOf, PICKED } from "@markurtz/content/rows";
import { Icon } from "../icon.tsx";
import type { Edit, PageView } from "../api.ts";
import type { Screen } from "../state.ts";
import { Picker, useFound } from "./Cards.tsx";
import { bodyOf } from "./PageRows.tsx";
import { usePagePictures } from "./SectionCards.tsx";
import { daysOf } from "./SectionScreen.tsx";
import { hasPictures, refOf, sectionsOf } from "./sections.ts";
import { SECTION_SCREEN, STRUCTURE } from "./words.ts";

/** One kind of row the page takes, as the form offers it. */
interface Choice {
  readonly id: string;
  readonly name: string;
  /** What the form asks for: a title, words, both, a first card to pick, or nothing. */
  readonly asks: "title" | "words" | "both" | "pick" | "none";
  /** The rows it writes, from what was typed (or the address picked, as the words). */
  readonly rows: (title: string, words: string) => unknown[];
}

/** The rows a page takes, by its form. */
export const choicesOf = (kind: Kind): readonly Choice[] => {
  switch (formOf(kind)) {
    case "home":
      return PICKED.map((p) => ({
        id: p.kinds[0] as string,
        name: STRUCTURE.addCardsOf(p.words),
        asks: "title" as const,
        rows: (title: string) => [{ section: title }, { cards: p.kinds[0], limit: 3 }],
      }));
    case "list":
      return [
        {
          id: "words",
          name: STRUCTURE.addWords,
          asks: "both",
          rows: (title, words) => [{ section: title }, { text: words }],
        },
      ];
    case "prose":
      return [
        {
          id: "section",
          name: STRUCTURE.addSection,
          asks: "both",
          rows: (title, words) => [{ section: title }, ...(words ? [{ text: words }] : [])],
        },
        {
          id: "text",
          name: STRUCTURE.addText,
          asks: "words",
          rows: (_, words) => [{ text: words }],
        },
      ];
    case "gallery":
      // A gallery by time puts a section's photos by their Scene, its title.
      return [
        {
          id: "section",
          name: STRUCTURE.addSection,
          asks: "title",
          rows: (t) => [{ section: t, ...(kind.shape.flow === "time" && { scene: [t] }) }],
        },
        { id: "text", name: STRUCTURE.addText, asks: "words", rows: (_, w) => [{ text: w }] },
        { id: "note", name: STRUCTURE.addNote, asks: "words", rows: (_, w) => [{ note: w }] },
      ];
    case "entry":
      return [
        { id: "section", name: STRUCTURE.addSection, asks: "title", rows: (t) => [{ section: t }] },
        { id: "text", name: STRUCTURE.addText, asks: "words", rows: (_, w) => [{ text: w }] },
        { id: "note", name: STRUCTURE.addNote, asks: "words", rows: (_, w) => [{ note: w }] },
        { id: "cards", name: STRUCTURE.addCards, asks: "pick", rows: (_, p) => [{ cards: [p] }] },
        // A route map of every place the page's pictures were taken in, as a row of its own.
        {
          id: "map",
          name: STRUCTURE.addMap,
          asks: "none",
          rows: () => [{ place: "page", look: "route-map" }],
        },
      ];
    default:
      return [];
  }
};

/** Whether a choice has what it needs typed. */
const ready = (choice: Choice, title: string, words: string): boolean =>
  choice.asks === "none" ||
  ((choice.asks === "words" || choice.asks === "pick" || title.trim() !== "") &&
    (choice.asks === "title" || choice.id === "section" || words.trim() !== ""));

/**
 * The day a new section on a page laid out by time takes its pictures from: a page by time needs
 * each section's rule, so the section is written with its first one. Its days are those of the
 * pictures on the site; the first a section doesn't start on yet is picked to begin with.
 */
const SectionDay = ({
  page,
  id,
  day,
  onDay,
}: {
  readonly page: PageView;
  readonly id: string;
  readonly day: string | undefined;
  readonly onDay: (day: string | undefined) => void;
}) => {
  const pictures = usePagePictures(page);
  const days = pictures ? daysOf(pictures.filter((p) => refOf(p) !== undefined)) : undefined;
  const first = days?.[0]?.value;
  const taken = new Set(sectionsOf(page).map((s) => String(s.rule?.from ?? "")));
  const start = days?.find((d) => !taken.has(d.value))?.value ?? first;
  useEffect(() => {
    if (day === undefined && start !== undefined) onDay(start);
  }, [day, start, onDay]);
  if (!days) return <p className="quiet">{SECTION_SCREEN.reading}</p>;
  if (!days.length) return <p className="quiet">{STRUCTURE.sectionNeedsPictures}</p>;
  return (
    <div className="field">
      <label htmlFor={`${id}-day`}>{STRUCTURE.sectionDay}</label>
      <select id={`${id}-day`} value={day ?? start} onChange={(e) => onDay(e.target.value)}>
        {days.map((d) => (
          <option key={d.value} value={d.value}>
            {`${d.words} · ${d.count}`}
          </option>
        ))}
      </select>
    </div>
  );
};

/** Every kind a run of cards picks from. */
const KINDS = PICKED.flatMap((p) => p.kinds);

/** No card picked yet. */
const NONE: ReadonlySet<string> = new Set();

/** The first card of a new run: any entry Home shows, or a page of its own. */
const FirstPick = ({ onPick }: { readonly onPick: (path: string) => void }) => {
  const found = useFound(KINDS);
  return <Picker found={[...found.doors, ...found.entries]} picked={NONE} onPick={onPick} />;
};

export const AddRow = ({
  page,
  kind,
  save,
  go,
}: {
  readonly page: PageView;
  readonly kind: Kind;
  readonly save: (edits: readonly Edit[]) => void;
  readonly go: (screen: Screen) => void;
}) => {
  // A map shows where the page's pictures were taken: only a page with pictures offers one.
  const choices = choicesOf(kind).filter((c) => c.id !== "map" || hasPictures(page));
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(0);
  const [title, setTitle] = useState("");
  const [words, setWords] = useState("");
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const choice = choices[Math.min(picked, choices.length - 1)];
  const asks = choice?.asks;
  // A section on a page by time is written with its first rule: a day of its pictures.
  const byDay = choice?.id === "section" && formOf(kind) === "entry" && kind.shape.flow === "time";
  const [day, setDay] = useState<string>();
  // The form opens in sight, for typing: its first box takes the focus, and again when the choice
  // changes. It opens at the end of the page, often past the bottom of the panel.
  useEffect(() => {
    if (open) form.current?.scrollIntoView?.({ block: "nearest" });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const box = form.current?.querySelector<HTMLElement>(
      asks === "words" ? "textarea" : "input[type=text], input[type=search], textarea",
    );
    box?.focus({ preventScroll: true });
  }, [open, asks]);
  // Escape closes the form only, not the screen.
  useEffect(() => {
    const el = form.current;
    if (!open || !el) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setTitle("");
      setWords("");
      setDay(undefined);
      button.current?.focus({ preventScroll: true });
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  }, [open]);
  if (!choice) return null;
  const close = (): void => {
    setOpen(false);
    setTitle("");
    setWords("");
    setDay(undefined);
    button.current?.focus({ preventScroll: true });
  };
  const add = (pick?: string): void => {
    const body = bodyOf(page);
    // A row after a section's heading is that section's: a map of the whole page goes before the
    // first one, a row of its own.
    const first = body.findIndex((r) => typeof r === "object" && r !== null && "section" in r);
    const at = choice.id === "map" && first >= 0 ? first : addAt(kind, body);
    const made = choice.rows(title.trim(), pick ?? words.trim());
    const rows = byDay
      ? made.map((r, i) => (i === 0 ? { ...(r as object), from: day, to: day } : r))
      : made;
    save([{ path: ["body", at], insert: rows }]);
    setOpen(false);
    setTitle("");
    setWords("");
    setDay(undefined);
    go({ name: "row", row: `body.${at}` });
  };
  return (
    <div className="add-row">
      <button
        type="button"
        className="k-add"
        ref={button}
        aria-expanded={open}
        aria-controls={`${id}-form`}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Icon name="plus" />
        <span>{STRUCTURE.add}</span>
      </button>
      {open ? (
        <form
          ref={form}
          className="add-form fields"
          id={`${id}-form`}
          aria-label={STRUCTURE.add}
          onSubmit={(e) => {
            e.preventDefault();
            if (ready(choice, title, words) && (!byDay || day)) add();
          }}
        >
          {choices.length > 1 ? (
            <fieldset className="field">
              <legend>{STRUCTURE.add}</legend>
              <div className="chips">
                {choices.map((c, i) => (
                  <label key={c.id} className="chip">
                    <input
                      type="radio"
                      name={`${id}-kind`}
                      checked={i === picked}
                      onChange={() => setPicked(i)}
                    />
                    <span>{c.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          {choice.asks === "pick" ? <FirstPick onPick={(path) => add(path)} /> : null}
          {choice.asks === "title" || choice.asks === "both" ? (
            <div className="field">
              <label htmlFor={`${id}-title`}>{STRUCTURE.sectionTitle}</label>
              <input
                id={`${id}-title`}
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
          ) : null}
          {byDay ? <SectionDay page={page} id={id} day={day} onDay={setDay} /> : null}
          {choice.asks === "words" || choice.asks === "both" ? (
            <div className="field">
              <label htmlFor={`${id}-words`}>{STRUCTURE.words}</label>
              <textarea
                id={`${id}-words`}
                rows={3}
                value={words}
                onChange={(e) => setWords(e.target.value)}
              />
            </div>
          ) : null}
          <div className="row-actions">
            {choice.asks === "pick" ? null : (
              <button
                type="submit"
                className="pill primary"
                disabled={!ready(choice, title, words) || (byDay && !day)}
              >
                {choice.name}
              </button>
            )}
            <button type="button" className="pill" onClick={close}>
              {STRUCTURE.cancel}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
};
