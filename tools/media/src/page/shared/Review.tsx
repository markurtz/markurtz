// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { answer, api, type Previewed, thumbUrl, useReread, type Written } from "../api.ts";
import { label, lastName } from "../model.ts";
import { type EditLine, EditsTable } from "../changes/EditsTable.tsx";
import { factName, valueWords } from "../changes/model.ts";
import { Dialog } from "./Dialog.tsx";

/** A preview's changes by file, in the order they came. */
const byFile = (changes: Previewed["changes"]): [string, Previewed["changes"]][] => {
  const files = new Map<string, Previewed["changes"]>();
  for (const c of changes) files.set(c.file, [...(files.get(c.file) ?? []), c]);
  return [...files];
};

/** A preview's changes as the table's lines: a file's name on its first, a key's box on its first. */
const linesOf = (
  preview: Previewed,
  accept: ReadonlySet<string>,
  toggle: (key: string) => void,
): EditLine[] => {
  const boxed = new Set<string>();
  return byFile(preview.changes).flatMap(([file, changes]) =>
    changes.map((c, i) => {
      const first = !boxed.has(c.key);
      boxed.add(c.key);
      return {
        key: `${file}\u0000${i}`,
        ...(i === 0
          ? {
              picture: lastName(file),
              // A picture's own file shows it; its paired files go under it.
              ...(preview.pictures && c.key.startsWith(`${file}\u0000`)
                ? { thumb: thumbUrl(file, "thumb") }
                : {}),
            }
          : {}),
        fact: factName(c.field),
        now: valueWords(c.field, c.from),
        after: valueWords(c.field, c.to),
        ...(preview.choose && first
          ? { check: { checked: accept.has(c.key), onChange: () => toggle(c.key) } }
          : {}),
      };
    }),
  );
};

/** The fields an undo leaves alone, by file. */
const heldBy = (held: Previewed["held"]): [string, string[]][] => {
  const files = new Map<string, string[]>();
  for (const h of held) files.set(h.file, [...(files.get(h.file) ?? []), h.field]);
  return [...files];
};

/**
 * A write's confirmation, as a table of picture, fact, now and after, saying where it writes and
 * how to undo it: the fixer's guesses each with a box to accept it and the reasons behind it.
 * Once written it closes, and the app says what the write did.
 */
export const Review = (props: {
  readonly preview: Previewed;
  readonly onClose: () => void;
  readonly onWritten: (title: string, done: Written) => void;
}) => {
  const { preview } = props;
  const refresh = useReread("files");
  // A key names a change, or the facts that go with it: a place's, or a time and its zone.
  const keys = [...new Set(preview.changes.map((c) => c.key))];
  const [accept, setAccept] = useState<ReadonlySet<string>>(() => new Set(keys));
  const write = useMutation({
    mutationFn: () =>
      answer(
        api.previews[":id"].write.$post({
          param: { id: preview.id },
          json: preview.choose ? { accept: [...accept] } : {},
        }),
      ),
    onSuccess: (done) => {
      refresh();
      props.onWritten(preview.title, done);
      props.onClose();
    },
  });
  const toggle = (key: string): void =>
    setAccept((was) => {
      const next = new Set(was);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const why = (file: string): string[] =>
    preview.guesses
      .filter((g) => g.file === file)
      .map((g) => (g.round ? `Round ${g.round}: ${g.reason}` : g.reason));
  const files = new Set(preview.changes.map((c) => c.file)).size;
  const count = preview.changes.filter((c) => !preview.choose || accept.has(c.key)).length;
  const all = accept.size === keys.length;
  return (
    <Dialog label={preview.title} className="review" onClose={props.onClose}>
      <header>
        <h2>{preview.title}</h2>
        <p className="muted">
          {preview.changes.length === 0
            ? "Nothing would change."
            : `${preview.changes.length} ${preview.changes.length === 1 ? "edit" : "edits"} in ${files} ${files === 1 ? "file" : "files"}`}
          {preview.choose &&
            preview.rounds > 0 &&
            ` · settled in ${preview.rounds} ${preview.rounds === 1 ? "round" : "rounds"}`}
        </p>
        {preview.choose && preview.changes.length > 0 && (
          <label className="select-all">
            <input
              type="checkbox"
              checked={all}
              onChange={() => setAccept(new Set(all ? [] : keys))}
            />
            {preview.pictures ? "Select every picture" : "Accept every guess"}
          </label>
        )}
      </header>
      <div className="review-body">
        {!preview.choose && preview.changes.length > 0 && (
          <p className="review-where">
            Writes into the original files on this Mac. You can undo it from History.
          </p>
        )}
        {preview.changes.length > 0 && (
          <EditsTable choose={preview.choose} lines={linesOf(preview, accept, toggle)} />
        )}
        {byFile(preview.changes).flatMap(([file]) =>
          why(file).map((w) => (
            <small key={`${file} ${w}`} className="review-why">
              {lastName(file)}: {w}
            </small>
          )),
        )}
        {preview.conflicts.map((c) => (
          <p key={`${c.file} ${c.fact}`} className="callout problem">
            {lastName(c.file)}: {c.fact} kept going {c.values.join(", then ")}, so it stays.
          </p>
        ))}
        {/* What is still missing matters to the fixer's guesses, not to an edit by hand. */}
        {preview.choose &&
          !preview.pictures &&
          preview.gaps.map((g) => (
            <p key={g.file} className="muted">
              {lastName(g.file)} still has no {g.facts.join(", ")}.
            </p>
          ))}
        {heldBy(preview.held).map(([file, fields]) => (
          <p key={file} className="callout">
            {lastName(file)}: {fields.map(label).join(", ")} changed since, so{" "}
            {fields.length === 1 ? "it stays" : "they stay"}.
          </p>
        ))}
        {preview.records && preview.records.items.length > 0 && (
          <p className="callout">Records too: {preview.records.items.join(", ")}.</p>
        )}
        {preview.skipped.length > 0 && (
          <p className="muted">Left alone: {preview.skipped.map(lastName).join(", ")}.</p>
        )}
      </div>
      {write.error && <p className="callout problem">{write.error.message}</p>}
      <footer>
        <button type="button" className="btn btn--ghost" onClick={props.onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn--primary"
          disabled={write.isPending || count === 0}
          onClick={() => write.mutate()}
        >
          {write.isPending ? "Saving…" : `Save ${count} ${count === 1 ? "edit" : "edits"}`}
        </button>
      </footer>
    </Dialog>
  );
};
