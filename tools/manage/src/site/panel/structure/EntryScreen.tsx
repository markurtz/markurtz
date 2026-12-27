// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * An entry's screen, from its row or its line of the table on a list page, in the order its card
 * reads: a preview of its card as the site draws it, then Card (title, year, summary, pinned),
 * Details (the kind's own facts, a short choice as a segmented control), Files (PDFs, slides and
 * links) and Page settings (tags, draft, where it is used, rename, duplicate, delete). Every edit is
 * written to the entry's own page.yaml at once, one after another.
 *
 * @module
 */

import { type ReactNode, useContext, useId, useLayoutEffect, useRef } from "react";
import type { PageView } from "../api.ts";
import { EntryFacts, EntrySave } from "../fields/EntryFacts.tsx";
import { type FieldSpec, valueAt } from "../fields/spec.ts";
import { Typed } from "../fields/typed.tsx";
import { Tip } from "../kit/parts.tsx";
import { detailsPartsOf } from "../registry.ts";
import type { Screen, Typing } from "../state.ts";
import { ENTRY } from "./entry-words.ts";
import { focusHeld } from "./kept.ts";
import { takeMoved } from "./PageRows.tsx";
import { isShort, yearsOf } from "./Table.tsx";

/** The words of a fact on the card: a label's own words, else the value as written. */
const wordsOf = (spec: FieldSpec, value: unknown): string | undefined => {
  if (value === undefined || value === null || value === "" || value === false) return undefined;
  if (spec.type === "switch") return value === true ? spec.label : undefined;
  const text = String(value);
  return spec.choices?.find((c) => c.value === text)?.words ?? text;
};

/**
 * The line over an entry's title on its card: its short facts (one of a few labels, or a
 * switch that is on), in the kind's order, then its years.
 */
export const metaOf = (
  doc: Readonly<Record<string, unknown>>,
  fields: readonly FieldSpec[],
): string[] => [
  ...fields
    .filter((f) => isShort(f) || f.type === "switch")
    .flatMap((f) => wordsOf(f, valueAt(doc, f.path)) ?? []),
  ...[yearsOf(doc["date"], doc["until"])].filter((y) => y !== undefined),
];

/** The entry's card, as the site's list draws it: its short facts, title and summary. */
export const CardPreview = ({
  page,
  fields,
  heading,
  takesFocus = true,
}: {
  readonly page: PageView;
  readonly fields: readonly FieldSpec[];
  /** Its title is the screen's heading, which takes the focus as it is drawn. */
  readonly heading?: boolean | undefined;
  /** Whether the heading takes the focus: not when a row stepped back from takes it instead. */
  readonly takesFocus?: boolean | undefined;
}) => {
  const meta = metaOf(page.doc, fields);
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    // Never from a field or a choice the focus came back to after the site's reload.
    const root = ref.current?.getRootNode();
    const at = root instanceof ShadowRoot || root instanceof Document ? root.activeElement : null;
    // Nor from a control a kept focus is on its way to, or was just handed (a card's menu after a
    // move, the row stepped back from).
    const kept = focusHeld() || takeMoved(page.address) !== undefined;
    if (heading && takesFocus && !kept && !at?.matches("input, textarea, select"))
      ref.current?.focus({ preventScroll: true });
    // oxlint-disable-next-line react/exhaustive-effect-dependencies, react-hooks/exhaustive-deps -- as the heading is drawn
  }, [heading]);
  return (
    <figure className="entry-card" aria-label={ENTRY.preview}>
      {meta.length > 0 ? (
        <p className="entry-card-meta">
          {meta.map((m, i) => (
            // A fact's words may repeat (two labels saying Python): its place keeps it apart.
            // oxlint-disable-next-line react/no-array-index-key -- read only, never reordered
            <span key={`${i}-${m}`}>{m}</span>
          ))}
        </p>
      ) : null}
      {heading ? (
        <h2 className="entry-card-title screen-title" tabIndex={-1} ref={ref}>
          {page.title}
        </h2>
      ) : (
        <b className="entry-card-title">{page.title}</b>
      )}
      {page.summary ? <span className="entry-card-summary">{page.summary}</span> : null}
      {page.doc["pin"] === true ? (
        <span className="entry-card-pin">
          <Tip icon="star" text={ENTRY.pinned} />
        </span>
      ) : null}
    </figure>
  );
};

/** A word field of the card (its title or summary), written as typing pauses. */
const CardWords = ({
  name,
  label,
  value,
  rows,
  tip,
}: {
  readonly name: "title" | "summary";
  readonly label: string;
  readonly value: string;
  readonly rows?: number;
  readonly tip?: string;
}) => {
  const id = useId();
  const save = useContext(EntrySave);
  return (
    <div className="field k-span">
      <div className="field-head">
        <label htmlFor={id}>{label}</label>
        {tip ? <Tip text={tip} /> : null}
      </div>
      <Typed
        id={id}
        name={name}
        field={name}
        value={value}
        rows={rows}
        {...(tip && { "aria-description": tip })}
        commit={(words) => {
          // A title can't be empty; a summary left empty is taken out.
          if (name === "title" && !words.trim()) return;
          save([{ path: [name], value: words.trim() || undefined }]);
        }}
      />
    </div>
  );
};

/** The entry's pin, as a switch: a pinned entry lists first. */
const PinSwitch = ({ on }: { readonly on: boolean }) => {
  const id = useId();
  const save = useContext(EntrySave);
  return (
    <div className="field field-switch">
      <label htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={on}
          aria-checked={on}
          onChange={(e) => save([{ path: ["pin"], value: e.target.checked || undefined }])}
        />
        {ENTRY.pinned}
      </label>
      <Tip text={ENTRY.pinnedTip} />
    </div>
  );
};

/** An entry's page settings past its tags: Draft, where it is used, rename, duplicate, delete. */
const EntrySettings = ({
  page,
  typing,
  onTyping,
  go,
}: {
  readonly page: PageView;
  readonly typing: Typing | undefined;
  readonly onTyping: (typing: Typing | undefined) => void;
  readonly go: (screen: Screen) => void;
}) => {
  const save = useContext(EntrySave);
  const props = {
    page,
    row: { id: "details", kind: "details" as const, text: page.title },
    save,
    typing,
    onTyping,
    go,
  };
  return (
    <div className="entry-settings">
      {detailsPartsOf().map(({ id, Part }) => (
        <Part key={id} {...props} />
      ))}
    </div>
  );
};

/**
 * An entry's form, laid out as its card reads, for any entry by its folder's address: the screen
 * of a card-only entry, and the open entry beside the table at the Full width.
 */
export const EntryForm = ({
  address,
  typing,
  onTyping,
  go,
  heading,
  takesFocus,
  fallback,
}: {
  readonly address: string;
  readonly typing: Typing | undefined;
  readonly onTyping: (typing: Typing | undefined) => void;
  readonly go: (screen: Screen) => void;
  /** The entry's title is the screen's heading. */
  readonly heading?: boolean;
  /** Whether that heading takes the focus as it is drawn (it does unless said). */
  readonly takesFocus?: boolean;
  /** What shows until the entry is read, or when it can't be. */
  readonly fallback?: ReactNode;
}) => (
  <EntryFacts
    address={address}
    fallback={fallback}
    typing={typing}
    onTyping={onTyping}
    layout={(page, fields) => {
      return {
        before: (
          <CardPreview page={page} fields={fields} heading={heading} takesFocus={takesFocus} />
        ),
        groups: [
          {
            id: "card",
            label: ENTRY.card,
            before: (
              <div className="k-cols">
                <CardWords name="title" label={ENTRY.title} value={page.title} />
                <CardWords
                  name="summary"
                  label={ENTRY.summary}
                  value={page.summary}
                  rows={2}
                  tip={ENTRY.summaryTip}
                />
              </div>
            ),
            after: <PinSwitch on={page.doc["pin"] === true} />,
          },
          { id: "details", label: ENTRY.details },
          { id: "files", label: ENTRY.files },
          {
            id: "settings",
            label: ENTRY.settings,
            after: <EntrySettings page={page} typing={typing} onTyping={onTyping} go={go} />,
          },
        ],
      };
    }}
  />
);

/** A card-only entry's screen, by its folder: its card's preview, then its form. */
export const EntryScreen = ({
  folder,
  typing,
  onTyping,
  go,
}: {
  readonly folder: string;
  readonly typing: Typing | undefined;
  readonly onTyping: (typing: Typing | undefined) => void;
  readonly go: (screen: Screen) => void;
}) => (
  <EntryForm
    address={`/${folder}/`}
    typing={typing}
    onTyping={onTyping}
    go={go}
    heading
    fallback={<h2 className="screen-title">{folder}</h2>}
  />
);
