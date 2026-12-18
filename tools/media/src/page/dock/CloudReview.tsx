// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { answer, api, type CloudPreview } from "../api.ts";
import { label } from "../model.ts";
import { Dialog } from "../shared/Overlays.tsx";
import { useShell } from "../shell/context.ts";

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

/** Rereads what a cloud write changes: the albums, their media, history and write backs. */
export const useCloudRefresh = (): (() => void) => {
  const queries = useQueryClient();
  return () =>
    void queries.invalidateQueries({
      predicate: (q) =>
        ["albums", "album", "album-media", "history", "waiting"].includes(String(q.queryKey[0])),
    });
};

/**
 * A cloud edit's review: each picture's facts, old and new, and the tags new to the site. Writing
 * changes the record (or the client gallery) and stamps the new facts into the web copies.
 */
export const CloudReview = (props: {
  readonly preview: CloudPreview;
  readonly onClose: () => void;
  readonly onWritten?: (done: CloudDone) => void;
}) => {
  const { preview } = props;
  const { tell } = useShell();
  const refresh = useCloudRefresh();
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
          {count} {count === 1 ? "change" : "changes"} to {preview.pictures.length}{" "}
          {preview.pictures.length === 1 ? "picture" : "pictures"} in the cloud
          {preview.dev && " · dev"}
        </p>
      </header>
      <div className="review-body">
        {preview.pictures.map((p) => (
          <section key={p.entry}>
            <h3>{p.name}</h3>
            <ul className="changes">
              {p.changes.map((c) => (
                <li key={c.field} data-since={c.since}>
                  <span className="field">{label(c.field)}</span>
                  <del>{c.from || "none"}</del>
                  <span aria-hidden="true" className="arrow">
                    →
                  </span>
                  <ins>{c.to || "none"}</ins>
                  {c.since && <small className="problem"> changed since</small>}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {preview.newTags.length > 0 && (
          <p className="callout">New tags for the site: {preview.newTags.join(", ")}.</p>
        )}
        {since && (
          <p className="callout warn">
            Some facts changed since that edit: putting them back drops the later change.
          </p>
        )}
        <p className="muted">
          The record changes here, to commit. Web copies with these facts go up on the host now,
          under new addresses the site uses once it is released; host upkeep cleans the old ones 30
          days after no release uses them.
        </p>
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
          {write.isPending ? "Writing…" : `Write ${count} ${count === 1 ? "change" : "changes"}`}
        </button>
      </footer>
    </Dialog>
  );
};
