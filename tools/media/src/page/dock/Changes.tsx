// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { answer, api, type AlbumId, type Change, type CloudPreview } from "../api.ts";
import { ChangesList } from "../changes/index.tsx";
import { done } from "../changes/model.ts";
import { refersTo, refOf, useMedia } from "../store/media.ts";
import { useStore } from "../store/store.ts";

/** The part of a change that only the cloud can take: its targets with no file here, in this album. */
export const cloudPart = (c: Change, album: AlbumId | undefined): Change | undefined => {
  const targets = c.targets.filter((t) => !t.ref.files.length && t.ref.cloud?.album === album);
  return targets.length ? { ...c, targets } : undefined;
};

/** The changes in the store's waiting list that a cloud write took: their cloud targets gone. */
export const afterCloud = (changes: readonly Change[], album: AlbumId | undefined): Change[] =>
  changes.flatMap((c) => {
    const left = c.targets.filter((t) => t.ref.files.length || t.ref.cloud?.album !== album);
    return left.length ? [{ ...c, targets: left }] : [];
  });

/**
 * The cloud edits waiting to be written back into an album's files. An edit stays on the list,
 * so Sync keeps holding its picture, until the files hold its facts (the review wrote it) or it
 * is dropped from the collected changes (the files' value stands); never when only offered.
 */
export const useWaiting = () => {
  const [album] = useStore((s) => s.album);
  const [changes] = useStore((s) => s.changes);
  const offered = useRef(new Set<string>());
  const media = useMedia();
  const waiting = useQuery({
    queryKey: ["waiting", album],
    queryFn: () => answer(api["cloud-edit"].waiting.$get({ query: { album: album as string } })),
    enabled: album !== undefined && !album.startsWith("/"),
  });
  // Each edit whose picture's folder is here, as a change to that picture's files.
  const found = (waiting.data ?? []).flatMap((c) => {
    const ref = c.targets[0]?.ref;
    const p = media.data?.pictures.find((x) => x.where === "both" && ref && refersTo(ref, x));
    return p
      ? [{ change: { ...c, targets: c.targets.map((t) => ({ ...t, ref: refOf(p) })) }, p }]
      : [];
  });
  const collected = new Set(changes.map((c) => c.id));
  const known = new Set(found.map((f) => f.change.id));
  // Offered edits that left the collected changes: written, or dropped.
  const left = [...offered.current].filter((id) => !collected.has(id) && known.has(id));
  for (const id of collected) if (known.has(id)) offered.current.add(id);
  const written = [
    ...new Set([...found.filter((f) => done(f.change, f.p)).map((f) => f.change.id), ...left]),
  ];
  const drop = useMutation({
    mutationFn: (ids: readonly string[]) =>
      answer(
        api["cloud-edit"].waiting.drop.$post({
          json: { album: album as string, ids: [...ids] },
        }),
      ),
    onSuccess: () => void waiting.refetch(),
  });
  const key = written.join(" ");
  useEffect(() => {
    if (!key || drop.isPending) return;
    for (const id of written) offered.current.delete(id);
    drop.mutate(written);
  }, [key]);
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
  readonly onCloud: (preview: CloudPreview) => void;
  readonly waiting: ReturnType<typeof useWaiting>;
}) => {
  const [changes, store] = useStore((s) => s.changes);
  const [album] = useStore((s) => s.album);
  const cloud = changes.flatMap((c) => cloudPart(c, album) ?? []);
  const { waiting, here, away } = props.waiting;
  const offered = here.filter((c) => !changes.some((x) => x.id === c.id));
  const review = useMutation({
    mutationFn: () =>
      answer(
        api["cloud-edit"].preview.$post({
          json: { album: album as string, changes: cloud as never },
        }),
      ),
    onSuccess: props.onCloud,
  });
  return (
    <section className="dock-drawer" aria-label="Changes">
      <ChangesList />
      {cloud.length > 0 && (
        <p className="dock-actions">
          <button
            type="button"
            className="btn btn--sm"
            disabled={review.isPending}
            onClick={() => review.mutate()}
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
