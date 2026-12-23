// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Details row: the page's title and summary, typed in the panel. Each pause in typing writes
 * the file and the site redraws; words typed while the page reloads are kept and written after.
 *
 * @module
 */

import { type ChangeEvent, useEffect, useId, useRef, useState } from "react";
import type { EditorProps } from "./registry.ts";
import { WORDS } from "./words.ts";

/** How long typing pauses before the words are written, in ms. */
export const PAUSE_MS = 500;

/** One typed field of the page's top level, written after each pause. */
const TopField = ({
  name,
  label,
  help,
  value,
  multiline,
  save,
  typing,
  onTyping,
}: {
  readonly name: "title" | "summary";
  readonly label: string;
  readonly help?: string;
  readonly value: string;
  readonly multiline?: boolean;
} & Pick<EditorProps, "save" | "typing" | "onTyping">) => {
  const id = useId();
  const mine = typing?.field === name ? typing : undefined;
  const [text, setText] = useState(mine?.unsaved ?? value);
  /** The words the file holds, as last read. */
  const [written, setWritten] = useState(value);
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // The file changed under the field: its words follow, unless the field holds words of its own
  // (typed and not written yet, or refused because the file changed), which stay.
  if (value !== written) {
    setWritten(value);
    if (text === written) setText(value);
  }

  // Back where the reload left it, once: the caret in place, and words not written yet written now.
  const back = useRef(mine && { ...mine, file: value });
  useEffect(() => {
    const was = back.current;
    back.current = undefined;
    if (!was || !ref.current) return;
    ref.current.focus();
    ref.current.setSelectionRange(was.start, was.end);
    if (was.unsaved !== undefined && was.unsaved !== was.file)
      save([{ path: [name], value: was.unsaved }]);
  }, [name, save]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const change = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>): void => {
    const now = e.target.value;
    setText(now);
    const at = {
      field: name,
      start: e.target.selectionStart ?? 0,
      end: e.target.selectionEnd ?? 0,
    };
    onTyping({ ...at, unsaved: now });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      save([{ path: [name], value: now }]);
      onTyping(at);
    }, PAUSE_MS);
  };

  const shared = {
    id,
    ref,
    name,
    value: text,
    onChange: change,
    ...(help ? { "aria-describedby": `${id}-help` } : {}),
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {multiline ? <textarea rows={3} {...shared} /> : <input type="text" {...shared} />}
      {help ? (
        <p className="field-help" id={`${id}-help`}>
          {help}
        </p>
      ) : null}
    </div>
  );
};

export const Details = ({ page, save, typing, onTyping }: EditorProps) => (
  <div className="fields">
    <TopField
      name="title"
      label={WORDS.title}
      value={page.title}
      save={save}
      typing={typing}
      onTyping={onTyping}
    />
    <TopField
      name="summary"
      label={WORDS.summary}
      help={WORDS.summaryHelp}
      value={page.summary}
      multiline
      save={save}
      typing={typing}
      onTyping={onTyping}
    />
  </div>
);
