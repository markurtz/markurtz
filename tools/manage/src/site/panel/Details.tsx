// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Details row: the page's title and summary (where the site shows one), typed in the panel. Each pause in typing writes
 * the file and the site redraws; words typed while the page reloads are kept and written after.
 *
 * @module
 */

import { type ChangeEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { Tip } from "./kit/parts.tsx";
import { useUnsaved } from "./unsaved.ts";
import { detailsPartsOf, type EditorProps } from "./registry.ts";
import type { Typing } from "./state.ts";
import { SUMMARY_SHOWN, WORDS } from "./words.ts";

/** How long typing pauses before the words are written, in ms. */
export const PAUSE_MS = 500;

/** One typed field of the page's top level, written after each pause. */
const TopField = ({
  name,
  label,
  help,
  value,
  multiline,
  long,
  save,
  typing,
  onTyping,
}: {
  readonly name: "title" | "summary";
  readonly label: string;
  readonly help?: string;
  readonly value: string;
  readonly multiline?: boolean;
  /** Says when the words run past what a card holds: the title's. */
  readonly long?: boolean;
} & Pick<EditorProps, "save" | "typing" | "onTyping">) => {
  const id = useId();
  const mine = typing?.field === name ? typing : undefined;
  const [text, setText] = useState(mine?.unsaved ?? value);
  /** The words the file holds, as last read. */
  const [written, setWritten] = useState(value);
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Words the file doesn't hold, with no write of them waiting (the write failed, or was refused
  // because the file changed), are told to the panel, so the foot doesn't say Saved over them.
  // Words typed back to what the file held still wait to be written: the file may change first.
  const [waiting, setWaiting] = useState(false);

  // The file changed under the field: its words follow, unless the field holds words of its own
  // (typed and not written yet, or refused because the file changed), which stay.
  if (value !== written) {
    setWritten(value);
    if (text === written && !waiting) setText(value);
  }

  // Back after a reload: words not written yet are written now. The field, its caret and the keys
  // typed since are the panel's to put back (reload.ts), if it had the focus as the page went.
  const back = useRef(mine && { ...mine, file: value });
  useEffect(() => {
    const was = back.current;
    back.current = undefined;
    if (was?.unsaved !== undefined && was.unsaved !== was.file)
      save([{ path: [name], value: was.unsaved }]);
  }, [name, save]);

  // Words not written yet are written as the field is left: on blur, when the screen or the panel
  // goes, and when the browser leaves the page (the write is sent to outlive it).
  const pending = useRef<{ words: string; at: Typing }>(undefined);
  useUnsaved(!waiting && text !== written ? 1 : 0);
  const flush = useCallback((): void => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const now = pending.current;
    if (!now) return;
    pending.current = undefined;
    setWaiting(false);
    save([{ path: [name], value: now.words }]);
    onTyping(now.at);
  }, [name, save, onTyping]);
  const left = useRef(flush);
  useEffect(() => {
    left.current = flush;
  }, [flush]);
  useEffect(() => {
    const leave = (): void => left.current();
    globalThis.addEventListener("pagehide", leave);
    return () => {
      globalThis.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);

  const change = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>): void => {
    const now = e.target.value;
    setText(now);
    const at = {
      field: name,
      start: e.target.selectionStart ?? 0,
      end: e.target.selectionEnd ?? 0,
    };
    pending.current = { words: now, at };
    setWaiting(true);
    onTyping({ ...at, unsaved: now, kept: Date.now() });
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, PAUSE_MS);
  };

  const shared = {
    id,
    ref,
    name,
    value: text,
    onChange: change,
    // Left, the field has no caret to put back after a reload.
    onBlur: () => {
      flush();
      onTyping(undefined);
    },
    ...(help || isLong(long, text)
      ? {
          "aria-describedby": [help && `${id}-help`, isLong(long, text) && `${id}-long`]
            .filter(Boolean)
            .join(" "),
        }
      : {}),
  };
  return (
    <div className="field">
      <div className="field-head">
        <label htmlFor={id}>{label}</label>
        {help ? <Tip text={help} /> : null}
      </div>
      {multiline ? <textarea rows={3} {...shared} /> : <input type="text" {...shared} />}
      {/* What it takes is the info icon's hover, and the field's description. */}
      {help ? (
        <span className="vh" id={`${id}-help`}>
          {help}
        </span>
      ) : null}
      {long ? <LongTitle id={`${id}-long`} title={text} /> : null}
    </div>
  );
};

/**
 * What the Summary field says of where the summary shows, by the page's kind; `undefined` when the
 * site shows a summary nowhere on that kind and the page has none, so the field is left out.
 */
export const summaryHelpOf = (kind: string | undefined, summary: string): string | undefined => {
  const shown = kind === undefined ? undefined : SUMMARY_SHOWN[kind];
  if (shown !== null) return shown ?? WORDS.summaryHelp;
  // One written by hand stays in reach, to be taken out.
  return summary ? WORDS.summaryNowhere : undefined;
};

/** The most a title holds before a card's two lines cut it short, at four cards across. */
export const LONG_TITLE = 70;

/** Whether a title, one that says so, runs past what a card holds. */
const isLong = (long: boolean | undefined, title: string): boolean =>
  long === true && title.trim().length > LONG_TITLE;

/** Under a title past what a card holds: amber words, read out as they show. */
export const LongTitle = ({ id, title }: { readonly id: string; readonly title: string }) => (
  <output className="field-help field-long" id={id}>
    {title.trim().length > LONG_TITLE ? WORDS.longTitle(title.trim().length) : null}
  </output>
);

export const Details = (props: EditorProps) => {
  const { page, save, typing, onTyping } = props;
  const summaryHelp = summaryHelpOf(page.kind, page.summary);
  return (
    <>
      <div className="fields">
        <TopField
          name="title"
          label={WORDS.title}
          long
          value={page.title}
          save={save}
          typing={typing}
          onTyping={onTyping}
        />
        {summaryHelp === undefined ? null : (
          <TopField
            name="summary"
            label={WORDS.summary}
            help={summaryHelp}
            value={page.summary}
            multiline
            save={save}
            typing={typing}
            onTyping={onTyping}
          />
        )}
      </div>
      {detailsPartsOf().map(({ id, Part }) => (
        <Part key={id} {...props} />
      ))}
    </>
  );
};
