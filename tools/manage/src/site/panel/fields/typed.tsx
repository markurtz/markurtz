// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A field typed in: its words are kept as typed and handed on after each pause, as the field is
 * left, as its screen or the panel goes, and as the browser leaves the page. The site reloads
 * after a write, so the field being typed in (its caret and any words not handed on yet) is kept
 * across the reload and picked up where it was.
 *
 * @module
 */

import {
  type ChangeEvent,
  createContext,
  type InputHTMLAttributes,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { Typing } from "../state.ts";

/** How long typing pauses before the words are handed on, in ms. */
export const PAUSE_MS = 500;

/** The field being typed in, kept across the site's reload. */
export interface TypingState {
  readonly typing: Typing | undefined;
  readonly onTyping: (typing: Typing | undefined) => void;
}

export const TypingContext = createContext<TypingState>({
  typing: undefined,
  onTyping: () => undefined,
});

type Box = HTMLInputElement & HTMLTextAreaElement;

/**
 * The props of a typed field's input or textarea.
 *
 * @param field The field's name on its screen, unique there.
 * @param value Its words as the file holds them.
 * @param commit Hands the words on, once typing pauses.
 */
export const useTyped = (field: string, value: string, commit: (words: string) => void) =>
  useTypedField(field, value, commit).props;

/**
 * A typed field's props, with its words as typed and whether they are unsaved: words the file
 * doesn't hold, with no write of them waiting (the write failed, or was refused).
 *
 * @param refocus Whether the field takes the focus back itself after a reload; false where the
 *   panel puts it back (reload.ts).
 */
export const useTypedField = (
  field: string,
  value: string,
  commit: (words: string) => void,
  { refocus = true }: { readonly refocus?: boolean } = {},
) => {
  const { typing, onTyping } = useContext(TypingContext);
  const mine = typing?.field === field ? typing : undefined;
  const [text, setText] = useState(mine?.unsaved ?? value);
  const [written, setWritten] = useState(value);
  const ref = useRef<Box>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Words typed and not handed on yet: typed back to what the file held, they still wait.
  const [waiting, setWaiting] = useState(false);

  // The file changed under the field: its words follow, unless it holds words of its own.
  if (value !== written) {
    setWritten(value);
    if (text === written && !waiting) setText(value);
  }

  const latest = useRef(commit);
  useEffect(() => {
    latest.current = commit;
  }, [commit]);

  // Back where the reload left it, once.
  const back = useRef(mine && { ...mine, file: value });
  useEffect(() => {
    const was = back.current;
    back.current = undefined;
    if (!was || !ref.current) return;
    if (refocus) {
      ref.current.focus();
      ref.current.setSelectionRange(was.start, was.end);
    }
    if (was.unsaved !== undefined && was.unsaved !== was.file) latest.current(was.unsaved);
  }, [refocus]);

  const pending = useRef<{ words: string; at: Typing }>(undefined);
  const flush = useCallback((): void => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const now = pending.current;
    if (!now) return;
    pending.current = undefined;
    setWaiting(false);
    latest.current(now.words);
    onTyping(now.at);
  }, [onTyping]);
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

  const onChange = (e: ChangeEvent<Box>): void => {
    const now = e.target.value;
    setText(now);
    const at = { field, start: e.target.selectionStart ?? 0, end: e.target.selectionEnd ?? 0 };
    pending.current = { words: now, at };
    setWaiting(true);
    onTyping({ ...at, unsaved: now, kept: Date.now() });
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, PAUSE_MS);
  };

  // Left, the field's words are written and it is no longer the one being typed in: the site's
  // reload after the write doesn't put the focus back in it.
  const leave = (): void => {
    flush();
    onTyping(undefined);
  };
  return {
    props: { ref, value: text, onChange, onBlur: leave },
    text,
    unsaved: !waiting && text !== written,
  };
};

/** One typed line, or several with `rows`. */
export const Typed = ({
  field,
  value,
  commit,
  rows,
  ...rest
}: {
  readonly field: string;
  readonly value: string;
  readonly commit: (words: string) => void;
  readonly rows?: number | undefined;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onBlur">) => {
  const typed = useTyped(field, value, commit);
  if (rows)
    return (
      <textarea
        {...(rest as Omit<InputHTMLAttributes<HTMLTextAreaElement>, "value">)}
        rows={rows}
        {...typed}
      />
    );
  return <input type="text" {...rest} {...typed} />;
};
