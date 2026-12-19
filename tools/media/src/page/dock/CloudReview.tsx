// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation } from "@tanstack/react-query";
import { answer, api, type CloudPreview, useReread } from "../api.ts";
import { factName, valueWords } from "../changes/model.ts";
import { EditsTable } from "../changes/EditsTable.tsx";
import { Dialog } from "../shared/Dialog.tsx";
import { useShell } from "../shell/context.ts";
import { Host } from "../sync/jobs.tsx";

/** What a cloud write did. */
export interface CloudDone {
  readonly title: string;
  readonly written: number;
  readonly stamped: number;
  readonly failed: readonly string[];
  /** The files whose copies keep their old facts, by entry, to stamp again. */
  readonly unstamped: readonly string[];
  readonly log?: string;
}

/**
 * A site edit's confirmation: each picture's facts, now and after, as a table, and the tags new to
 * the site. Writing changes the record (or the client gallery) and stamps the new facts into the
 * web copies.
 */
export const CloudReview = (props: {
  readonly preview: CloudPreview;
  readonly onClose: () => void;
  readonly onWritten?: (done: CloudDone) => void;
}) => {
  const { preview } = props;
  const { tell } = useShell();
  const refresh = useReread("cloud");
  const count = preview.pictures.reduce((n, p) => n + p.changes.length, 0);
  const since = preview.pictures.some((p) => p.changes.some((c) => c.since));
  /** Says what a write did, offering to stamp again the copies it couldn't. */
  const told = (done: CloudDone): void => {
    tell({
      text: `${done.title}: ${done.written} ${done.written === 1 ? "picture" : "pictures"} changed${done.stamped ? `, ${done.stamped} web ${done.stamped === 1 ? "copy" : "copies"} stamped` : ""}.`,
      ...(done.failed.length
        ? { tone: "problem" as const, more: `Not stamped: ${done.failed.join("; ")}` }
        : {}),
      ...(done.unstamped.length
        ? {
            action: {
              label: "Stamp again",
              run: () => again.mutate(done.unstamped),
            },
          }
        : {}),
    });
  };
  const again = useMutation({
    mutationFn: (entries: readonly string[]) =>
      answer(
        api["cloud-edit"].stamp.$post({ json: { album: preview.album, entries: [...entries] } }),
      ) as Promise<CloudDone>,
    onSuccess: (done) => {
      refresh();
      told(done);
    },
    onError: (error) => tell({ text: error.message, tone: "problem" }),
  });
  const write = useMutation({
    mutationFn: () =>
      answer(
        api["cloud-edit"][":id"].run.$post({ param: { id: preview.id } }),
      ) as Promise<CloudDone>,
    onSuccess: (done) => {
      refresh();
      told(done);
      props.onWritten?.(done);
      props.onClose();
    },
  });
  return (
    <Dialog label={preview.title} className="review" onClose={props.onClose}>
      <header>
        <h2>{preview.title}</h2>
        <p className="muted">
          {count} {count === 1 ? "edit" : "edits"} to {preview.pictures.length}{" "}
          {preview.pictures.length === 1 ? "picture" : "pictures"} on the site{" "}
          <Host dev={preview.dev} />
        </p>
      </header>
      <div className="review-body">
        <p className="review-where">
          Writes into the album's site record, ready to commit, and puts web copies with these facts
          on the site's storage now. You can undo it from History.
        </p>
        <EditsTable
          lines={preview.pictures.flatMap((p) =>
            p.changes.map((c, i) => ({
              key: `${p.entry}\u0000${c.field}`,
              ...(i === 0 ? { picture: p.name } : {}),
              fact: factName(c.field),
              now: valueWords(c.field, c.from),
              after: valueWords(c.field, c.to),
              ...(c.since ? { note: <small className="problem"> changed since</small> } : {}),
            })),
          )}
        />
        {preview.newTags.length > 0 && (
          <p className="callout">New tags for the site: {preview.newTags.join(", ")}.</p>
        )}
        {since && (
          <p className="callout warn">
            Some facts changed since that edit: putting them back drops the later change.
          </p>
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
          disabled={write.isPending}
          onClick={() => write.mutate()}
        >
          {write.isPending ? "Saving…" : `Save ${count} ${count === 1 ? "edit" : "edits"}`}
        </button>
      </footer>
    </Dialog>
  );
};
