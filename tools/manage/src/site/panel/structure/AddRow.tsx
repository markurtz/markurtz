// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The page's Add button, at the end of its list ("Add a section" where sections are all it adds,
 * else "Add to the page"): the rows this page takes, each written with the words typed for it, so
 * no file ever holds words nobody wrote. Home adds a section of one kind's cards, the newest three
 * to start; a list page a section of words; a page of prose a section or words; an entry's own
 * page a section, words, a note, a map or a run of cards picked by hand, starting from its first
 * pick. On a page laid out by time a new section takes its pictures by a day, place or tag of
 * theirs. The new row goes at the end of the page (a map before its first section, or at its
 * time), and the panel steps to it.
 *
 * @module
 */

import { useEffect, useId, useRef, useState } from "react";
import type { Kind } from "@markurtz/content/kinds";
import type { Picture } from "../../../app/albums/types.ts";
import { addAt, formOf, PICKED } from "@markurtz/content/rows";
import { Icon } from "../icon.tsx";
import { Seg } from "../kit/parts.tsx";
import type { Edit, PageView } from "../api.ts";
import type { MakeEdits } from "../registry.ts";
import type { Screen } from "../state.ts";
import { Picker, useFound } from "./Cards.tsx";
import { bodyOf, savingBy } from "./PageRows.tsx";
import { Reading, usePagePictures, usePageRead } from "./SectionCards.tsx";
import { daysOf, placesOf, tagsOf } from "./SectionScreen.tsx";
import { hasPictures, refOf, sectionsOf, viewOf } from "./sections.ts";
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
      // A gallery by time asks what its new section takes its photos by, as an album does: a rule
      // guessed from its title would name a Scene no photo may carry, which stops the next Send.
      return [
        { id: "section", name: STRUCTURE.addSection, asks: "title", rows: (t) => [{ section: t }] },
        { id: "text", name: STRUCTURE.addText, asks: "words", rows: (_, w) => [{ text: w }] },
        { id: "note", name: STRUCTURE.addNote, asks: "words", rows: (_, w) => [{ note: w }] },
      ];
    case "entry":
      return [
        { id: "section", name: STRUCTURE.addSection, asks: "title", rows: (t) => [{ section: t }] },
        { id: "text", name: STRUCTURE.addText, asks: "words", rows: (_, w) => [{ text: w }] },
        { id: "note", name: STRUCTURE.addNote, asks: "words", rows: (_, w) => [{ note: w }] },
        { id: "cards", name: STRUCTURE.addCards, asks: "pick", rows: (_, p) => [{ cards: [p] }] },
        // A route map of every place the page's pictures were taken in, as a row of its own (on
        // a page by time, at the time its first picture was taken).
        {
          id: "map",
          name: STRUCTURE.addMap,
          asks: "none",
          rows: (_, first) => [{ place: "page", look: "route-map", ...(first && { time: first }) }],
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

/** When the first of the pictures was taken, as a page's time writes it: `2024-12-23T08:00`. */
export const firstTaken = (pictures: readonly Picture[]): string | undefined =>
  pictures
    .map((p) => viewOf(p).taken?.slice(0, 16).replace(" ", "T"))
    .filter((t): t is string => t !== undefined && t.length === 16)
    .toSorted()[0];

/** What a new section takes its pictures by, and the value picked. */
export interface NewRule {
  readonly by: "day" | "place" | "tag";
  readonly value: string;
}

/** A new section's rule as the page's document writes it. */
export const ruleRow = (rule: NewRule): Record<string, unknown> => {
  if (rule.by === "day") return { from: rule.value, to: rule.value };
  if (rule.by === "place") return { places: [rule.value] };
  const at = rule.value.indexOf(":");
  return { [rule.value.slice(0, at)]: [rule.value.slice(at + 1)] };
};

/**
 * What a new section on a page laid out by time takes its pictures by: a page by time needs each
 * section's rule, so the section is written with its first one: a day of the pictures going on the
 * page, or a place or a tag of those on the site. A day starts on the first no section starts on.
 */
const SectionRule = ({
  page,
  id,
  rule,
  onRule,
}: {
  readonly page: PageView;
  readonly id: string;
  readonly rule: NewRule | undefined;
  readonly onRule: (rule: NewRule | undefined) => void;
}) => {
  const reading = usePageRead(page);
  const pictures = reading.pictures;
  // The site's build refuses a place or tag no picture on the site has: those come from the
  // pictures there, a day from every picture going on the page.
  const onSite = pictures?.filter((p) => refOf(p) !== undefined);
  const [by, setBy] = useState<NewRule["by"]>("day");
  const values =
    pictures && onSite
      ? by === "day"
        ? daysOf(pictures)
        : by === "place"
          ? placesOf(onSite)
          : tagsOf(onSite)
      : undefined;
  const taken = new Set(sectionsOf(page).map((s) => String(s.rule?.from ?? "")));
  const start =
    (by === "day" ? values?.find((d) => !taken.has(d.value)) : undefined)?.value ??
    values?.[0]?.value;
  useEffect(() => {
    if ((rule === undefined || rule.by !== by) && start !== undefined) onRule({ by, value: start });
  }, [rule, by, start, onRule]);
  if (!pictures) return <Reading read={reading} words={SECTION_SCREEN.reading} />;
  // A place or tag is offered only from pictures on the site: with none of those and no day,
  // there is nothing to go by yet.
  if (!daysOf(pictures).length && !placesOf(onSite ?? []).length && !tagsOf(onSite ?? []).length)
    return <p className="quiet">{STRUCTURE.sectionNeedsPictures}</p>;
  return (
    <>
      <div className="field">
        <Seg
          label={STRUCTURE.sectionBy}
          options={[
            { value: "day", label: STRUCTURE.byDay, icon: "calendar" },
            { value: "place", label: STRUCTURE.byPlace, icon: "pin" },
            { value: "tag", label: STRUCTURE.byTag, icon: "tag" },
          ]}
          value={by}
          onChange={(next) => {
            setBy(next);
            onRule(undefined);
          }}
        />
      </div>
      {values?.length ? (
        <div className="field">
          <label htmlFor={`${id}-rule`}>{STRUCTURE.sectionDay}</label>
          <select
            id={`${id}-rule`}
            value={rule?.by === by ? rule.value : (start ?? "")}
            onChange={(e) => onRule({ by, value: e.target.value })}
          >
            {values.map((d) => (
              <option key={d.value} value={d.value}>
                {`${d.words} · ${d.count}`}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <p className="quiet">{STRUCTURE.noneBy}</p>
      )}
    </>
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
  saveBy,
  go,
}: {
  readonly page: PageView;
  readonly kind: Kind;
  readonly save: (edits: readonly Edit[]) => void;
  /** Writes edits made from the page as the writes before left it (see EditorProps). */
  readonly saveBy?: (make: MakeEdits) => void;
  readonly go: (screen: Screen) => void;
}) => {
  // A map shows where the page's pictures were taken: only a page with pictures offers one, and
  // on a page by time, only once a picture has its time, which places the map among them.
  // The page's kind says how it is laid out (a client gallery's kind follows its own `flow`).
  const timed = kind.shape.flow === "time";
  const pictures = usePagePictures(page);
  const first = timed ? firstTaken(pictures ?? []) : undefined;
  const choices = choicesOf(kind).filter(
    (c) => c.id !== "map" || (hasPictures(page) && (!timed || first !== undefined)),
  );
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(0);
  const [title, setTitle] = useState("");
  const [words, setWords] = useState("");
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const choice = choices[Math.min(picked, choices.length - 1)];
  const asks = choice?.asks;
  // A section on a page by time is written with its first rule: a day, place or tag.
  const pageForm = formOf(kind);
  const byRule =
    choice?.id === "section" && (pageForm === "entry" || pageForm === "gallery") && timed;
  const [rule, setRule] = useState<NewRule>();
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
      setRule(undefined);
      button.current?.focus({ preventScroll: true });
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  }, [open]);
  if (!choice) return null;
  // What the button adds, said as it is: a section where that is all the page takes, else a part
  // of the page (words, a note, cards, a map).
  const addWords = choices.every(
    (c) => c.id === "section" || c.asks === "title" || c.asks === "both",
  )
    ? STRUCTURE.add
    : STRUCTURE.addPart;
  const close = (): void => {
    setOpen(false);
    setTitle("");
    setWords("");
    setRule(undefined);
    button.current?.focus({ preventScroll: true });
  };
  const add = (pick?: string): void => {
    // Where the rows go, in a body: after its last row; a map of the whole page before its first
    // section, a row of its own (a row after a section's heading is that section's), unless the
    // page goes by time, where its time places it.
    const placeIn = (body: readonly unknown[]): number => {
      const lead = body.findIndex((r) => typeof r === "object" && r !== null && "section" in r);
      return choice.id === "map" && !timed && lead >= 0 ? lead : addAt(kind, body);
    };
    const made = choice.rows(
      title.trim(),
      pick ?? (choice.id === "map" ? (first ?? "") : words.trim()),
    );
    const rows =
      byRule && rule
        ? made.map((r, i) => (i === 0 ? { ...(r as object), ...ruleRow(rule) } : r))
        : made;
    // Placed in the body as the writes before left it, and the panel steps to where it lands.
    savingBy(
      page,
      save,
      saveBy,
    )((now) => {
      const at = placeIn(bodyOf(now));
      go({ name: "row", row: `body.${at}` });
      return [{ path: ["body", at], insert: rows }];
    });
    setOpen(false);
    setTitle("");
    setWords("");
    setRule(undefined);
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
        <span>{addWords}</span>
      </button>
      {open ? (
        <form
          ref={form}
          className="add-form fields"
          id={`${id}-form`}
          aria-label={addWords}
          onSubmit={(e) => {
            e.preventDefault();
            if (ready(choice, title, words) && (!byRule || rule)) add();
          }}
        >
          {choices.length > 1 ? (
            <fieldset className="field">
              <legend>{addWords}</legend>
              <div className="chips">
                {choices.map((c, i) => (
                  <label key={c.id} className="chip">
                    <input
                      type="radio"
                      name={`${id}-kind`}
                      // The choice in use: the one picked, or the last when the page offers fewer.
                      checked={c === choice}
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
          {byRule ? <SectionRule page={page} id={id} rule={rule} onRule={setRule} /> : null}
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
                disabled={!ready(choice, title, words) || (byRule && !rule)}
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
