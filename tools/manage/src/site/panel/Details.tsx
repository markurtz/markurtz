// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Details row: the page's title and summary (where the site shows one), typed in the panel. Each pause in typing writes
 * the file and the site redraws; words typed while the page reloads are kept and written after.
 *
 * @module
 */

import { useCallback, useId, useMemo } from "react";
import { PAUSE_MS, TypingContext, useTypedField } from "./fields/typed.tsx";
import { Tip } from "./kit/parts.tsx";
import { useUnsaved } from "./unsaved.ts";
import { detailsPartsOf, type EditorProps } from "./registry.ts";
import { SUMMARY_SHOWN, WORDS } from "./words.ts";

/** One typed field of the page's top level, written after each pause. */
const TopField = ({
  name,
  label,
  help,
  value,
  multiline,
  long,
  save,
}: {
  readonly name: "title" | "summary";
  readonly label: string;
  readonly help?: string;
  readonly value: string;
  readonly multiline?: boolean;
  /** Says when the words run past what a card holds: the title's. */
  readonly long?: boolean;
} & Pick<EditorProps, "save">) => {
  const id = useId();
  const commit = useCallback(
    (words: string): void => save([{ path: [name], value: words }]),
    [name, save],
  );
  // The field, its caret and the keys typed since a reload are the panel's to put back
  // (reload.ts), if it had the focus as the page went.
  const { props, text, unsaved } = useTypedField(name, value, commit, { refocus: false });
  // Words the file doesn't hold, with no write of them waiting (the write failed, or was refused
  // because the file changed), are told to the panel, so the foot doesn't say Saved over them.
  useUnsaved(unsaved ? 1 : 0);
  const shared = {
    id,
    name,
    ...props,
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
  // The field being typed in, as the frame keeps it, for the typed fields below.
  const typed = useMemo(() => ({ typing, onTyping }), [typing, onTyping]);
  return (
    <TypingContext value={typed}>
      <div className="fields">
        <TopField name="title" label={WORDS.title} long value={page.title} save={save} />
        {summaryHelp === undefined ? null : (
          <TopField
            name="summary"
            label={WORDS.summary}
            help={summaryHelp}
            value={page.summary}
            multiline
            save={save}
          />
        )}
      </div>
      {detailsPartsOf().map(({ id, Part }) => (
        <Part key={id} {...props} />
      ))}
    </TypingContext>
  );
};

export { PAUSE_MS };
