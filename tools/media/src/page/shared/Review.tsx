// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { answer, api, type Previewed, thumbUrl, type Written } from "../api.ts";
import { label, lastName } from "../model.ts";
import { Dialog } from "./Overlays.tsx";

/** A preview's changes by file, in the order they came. */
const byFile = (changes: Previewed["changes"]): [string, Previewed["changes"]][] => {
  const files = new Map<string, Previewed["changes"]>();
  for (const c of changes) files.set(c.file, [...(files.get(c.file) ?? []), c]);
  return [...files];
};

/** The fields an undo leaves alone, by file. */
const heldBy = (held: Previewed["held"]): [string, string[]][] => {
  const files = new Map<string, string[]>();
  for (const h of held) files.set(h.file, [...(files.get(h.file) ?? []), h.field]);
  return [...files];
};

/** Rereads what a write may have changed: folders, tags and the log. */
export const useRefresh = (): (() => void) => {
  const queries = useQueryClient();
  return () =>
    void queries.invalidateQueries({
      predicate: (q) => ["folder", "tags", "log"].includes(String(q.queryKey[0])),
    });
};

/**
 * A write's preview, field by field: the fixer's guesses each with a box to accept it and the
 * reasons behind it. Once written it closes, and the app says what the write did.
 */
export const Review = (props: {
  readonly preview: Previewed;
  readonly onClose: () => void;
  readonly onWritten: (title: string, done: Written) => void;
}) => {
  const { preview } = props;
  const refresh = useRefresh();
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
            : `${preview.changes.length} ${preview.changes.length === 1 ? "change" : "changes"} in ${files} ${files === 1 ? "file" : "files"}`}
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
        {byFile(preview.changes).map(([file, changes]) => (
          <section key={file}>
            {/* A picture's own file shows it; its paired files go under it. */}
            {preview.pictures && changes[0]?.key.startsWith(`${file}\u0000`) && (
              <img className="review-thumb" src={thumbUrl(file, "thumb")} alt="" />
            )}
            <h3 title={file}>{lastName(file)}</h3>
            <ul className="changes">
              {changes.map((c) => (
                <li key={`${c.key}\u0000${c.field}`}>
                  <label>
                    {preview.choose && (
                      <input
                        type="checkbox"
                        checked={accept.has(c.key)}
                        onChange={() => toggle(c.key)}
                      />
                    )}
                    <span className="field">{label(c.field)}</span>
                    <del>{c.from || "none"}</del>
                    <span aria-hidden="true" className="arrow">
                      →
                    </span>
                    <ins>{c.to || "none"}</ins>
                  </label>
                </li>
              ))}
            </ul>
            {why(file).map((w) => (
              <small key={w}>{w}</small>
            ))}
          </section>
        ))}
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
          {write.isPending ? "Writing…" : `Write ${count} ${count === 1 ? "change" : "changes"}`}
        </button>
      </footer>
    </Dialog>
  );
};
