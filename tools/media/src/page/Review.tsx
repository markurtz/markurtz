// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { answer, api, type Previewed, type Written } from "./api.ts";
import { label, lastName } from "./model.ts";
import { Dialog } from "./Overlays.tsx";

/** A preview's changes by file, in the order they came. */
const byFile = (changes: Previewed["changes"]): [string, Previewed["changes"]][] => {
  const files = new Map<string, Previewed["changes"]>();
  for (const c of changes) files.set(c.file, [...(files.get(c.file) ?? []), c]);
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

/** What a write did: the files, what failed, and the folders Lightroom should read again. */
const Done = ({ done }: { readonly done: Written }) => (
  <>
    <p>
      Wrote {done.written} {done.written === 1 ? "file" : "files"}.
    </p>
    {done.failed.length > 0 && (
      <ul className="problems">
        {done.failed.map((f) => (
          <li key={f.file} className="problem">
            {lastName(f.file)}: {f.error}
          </li>
        ))}
      </ul>
    )}
    {done.lightroom.length > 0 && (
      <>
        <p>
          In Lightroom, select these folders and choose Metadata, then Read Metadata from Files:
        </p>
        <ul className="paths">
          {done.lightroom.map((d) => (
            <li key={d} title={d}>
              {d}
            </li>
          ))}
        </ul>
      </>
    )}
  </>
);

/**
 * A write's preview, field by field: the fixer's guesses each with a box to accept it and the
 * reasons behind it; then what the write did, with Undo.
 */
export const Review = (props: { readonly preview: Previewed; readonly onClose: () => void }) => {
  const { preview } = props;
  const refresh = useRefresh();
  const [accept, setAccept] = useState<ReadonlySet<string>>(
    () => new Set(preview.changes.map((c) => c.key)),
  );
  const write = useMutation({
    mutationFn: () =>
      answer(
        api.previews[":id"].write.$post({
          param: { id: preview.id },
          json: preview.choose ? { accept: [...accept] } : {},
        }),
      ),
    onSuccess: refresh,
  });
  const undo = useMutation({
    mutationFn: (id: string) => answer(api.log[":id"].undo.$post({ param: { id } })),
    onSuccess: refresh,
  });
  const done = write.data;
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
  const error = write.error ?? undo.error;
  return (
    <Dialog label={preview.title} className="review" onClose={props.onClose}>
      <h2>{preview.title}</h2>
      {done ? (
        <>
          <Done done={done} />
          {undo.data && <p>Undone.</p>}
        </>
      ) : (
        <>
          {preview.changes.length === 0 && <p className="muted">Nothing would change.</p>}
          {byFile(preview.changes).map(([file, changes]) => (
            <section key={file}>
              <h3 title={file}>{lastName(file)}</h3>
              <ul className="changes">
                {changes.map((c) => (
                  <li key={c.key}>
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
            <p key={`${c.file} ${c.fact}`} className="problem">
              {lastName(c.file)}: {c.fact} kept going {c.values.join(", then ")}, so it stays.
            </p>
          ))}
          {/* What is still missing matters to the fixer's guesses, not to an edit by hand. */}
          {preview.choose &&
            preview.gaps.map((g) => (
              <p key={g.file} className="muted">
                {lastName(g.file)} still has no {g.facts.join(", ")}.
              </p>
            ))}
          {preview.records && preview.records.items.length > 0 && (
            <p>Records too: {preview.records.items.join(", ")}.</p>
          )}
          {preview.skipped.length > 0 && (
            <p className="muted">Left alone: {preview.skipped.map(lastName).join(", ")}.</p>
          )}
        </>
      )}
      {error && <p className="problem">{error.message}</p>}
      <footer>
        {done ? (
          <>
            {done.log !== undefined && !undo.data && (
              <button
                type="button"
                className="btn"
                disabled={undo.isPending}
                onClick={() => undo.mutate(done.log as string)}
              >
                Undo
              </button>
            )}
            <button type="button" className="btn" onClick={props.onClose}>
              Done
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn"
              disabled={
                write.isPending ||
                preview.changes.length === 0 ||
                (preview.choose && accept.size === 0)
              }
              onClick={() => write.mutate()}
            >
              Write
            </button>
            <button type="button" className="btn" onClick={props.onClose}>
              Cancel
            </button>
          </>
        )}
      </footer>
    </Dialog>
  );
};
