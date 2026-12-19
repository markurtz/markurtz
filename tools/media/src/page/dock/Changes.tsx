// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent } from "react";
import { answer, api, type Change, type CloudPreview } from "../api.ts";
import { ChangesList, useCloudChanges } from "../changes/index.tsx";
import { done } from "../changes/model.ts";
import { refersTo, refOf, useMedia } from "../store/media.ts";
import { useStore } from "../store/store.ts";

/**
 * The cloud edits waiting to be written back into an album's files. An edit stays on the list,
 * so Sync keeps holding its picture, until the files hold its facts (the review wrote it) or it
 * is dropped from the collected changes (the files' value stands: see useDropChange);
 * never when only offered.
 */
export const useWaiting = () => {
  const [album] = useStore((s) => s.album);
  const media = useMedia();
  const queries = useQueryClient();
  const waiting = useQuery({
    queryKey: ["waiting", album],
    queryFn: () => answer(api["cloud-edit"].waiting.$get({ query: { album: album as string } })),
    enabled: album !== undefined,
  });
  // Each edit whose picture's folder is here, as a change to that picture's files.
  const found = (waiting.data ?? []).flatMap((c) => {
    const ref = c.targets[0]?.ref;
    const p = media.data?.pictures.find((x) => x.where === "both" && ref && refersTo(ref, x));
    return p
      ? [{ change: { ...c, targets: c.targets.map((t) => ({ ...t, ref: refOf(p) })) }, p }]
      : [];
  });
  const written = found.filter((f) => done(f.change, f.p)).map((f) => f.change.id);
  const drop = useMutation({
    mutationFn: (ids: readonly string[]) =>
      answer(
        api["cloud-edit"].waiting.drop.$post({
          json: { album: album as string, ids: [...ids] },
        }),
      ),
    onSuccess: () => void queries.invalidateQueries({ queryKey: ["waiting"] }),
  });
  // The ids as one value, to compare lists by; the list itself is what is sent.
  const key = JSON.stringify(written);
  const { mutate, isPending } = drop;
  // Once the files hold an edit, it waits no more. A drop that failed isn't tried again for the
  // same edits: its error shows, and the next change to the list tries again.
  const failedFor = drop.isError ? JSON.stringify(drop.variables) : undefined;
  const send = useEffectEvent((now: string, busy: boolean, failed: string | undefined) => {
    if (!written.length || busy || failed === now) return;
    mutate(written);
  });
  useEffect(() => send(key, isPending, failedFor), [key, isPending, failedFor]);
  return {
    waiting,
    /** The edits whose folder is here, not yet in the files. */
    here: found.filter((f) => !written.includes(f.change.id)).map((f) => f.change),
    /** How many wait for their folder. */
    away: (waiting.data?.length ?? 0) - found.length,
    error: drop.error,
  };
};

/**
 * The Changes drawer: the collected changes by kind, each to accept or drop, with Review changes
 * for the pictures' files; Review cloud changes for those only the cloud can take; and the cloud
 * edits waiting to be written back into files, offered as changes once their pictures' folders
 * are here, and kept waiting till the review has written them.
 */
export const ChangesDrawer = (props: {
  readonly onCloud: (preview: CloudPreview, sent: readonly Change[]) => void;
  readonly waiting: ReturnType<typeof useWaiting>;
}) => {
  const [changes, store] = useStore((s) => s.changes);
  const [album] = useStore((s) => s.album);
  const { cloud } = useCloudChanges();
  const { waiting, here, away } = props.waiting;
  const offered = here.filter((c) => !changes.some((x) => x.id === c.id));
  const review = useMutation({
    mutationFn: async (sent: Change[]) => ({
      sent,
      preview: await answer(
        api["cloud-edit"].preview.$post({
          json: { album: album as string, changes: sent as never },
        }),
      ),
    }),
    onSuccess: ({ preview, sent }) => props.onCloud(preview, sent),
  });
  return (
    <section className="pending-part" aria-label="Changes">
      <ChangesList />
      {cloud.length > 0 && (
        <p className="dock-actions">
          <button
            type="button"
            className="btn btn--sm"
            disabled={review.isPending}
            onClick={() => review.mutate(cloud)}
          >
            Review cloud changes
          </button>
          <small className="muted">
            {cloud.length} {cloud.length === 1 ? "change is" : "changes are"} for pictures only the
            cloud has.
          </small>
        </p>
      )}
      {review.error && <p className="problem">{review.error.message}</p>}
      {waiting.error && <p className="problem">{waiting.error.message}</p>}
      {(waiting.data?.length ?? 0) > 0 && (
        <section className="change-kind">
          <h3>Made in the cloud</h3>
          {offered.length > 0 && (
            <p className="dock-actions">
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => {
                  for (const c of offered) store.addChange(c);
                }}
              >
                Write back {offered.length} to files
              </button>
            </p>
          )}
          {here.length > offered.length && (
            <p className="muted">
              {here.length - offered.length} in the review above: they stay waiting till it writes
              them.
            </p>
          )}
          {away > 0 && <p className="muted">{away} wait for their folder to be here.</p>}
          {props.waiting.error && <p className="problem">{props.waiting.error.message}</p>}
        </section>
      )}
    </section>
  );
};
