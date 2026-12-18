// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation, useQuery } from "@tanstack/react-query";
import { answer, api, type AlbumId, type Change, type CloudPreview } from "../api.ts";
import { label } from "../model.ts";
import { refersTo, refOf, useMedia } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import { partsOf } from "../tags/model.ts";

/** What a change changes, as its kind: the facts it sets, and the tag groups it adds to or takes from. */
export const kindOf = (c: Change): string =>
  [
    ...new Set([
      ...Object.keys(c.set),
      ...[...c.add, ...c.remove].map((t) => partsOf(t)?.group ?? "tags"),
    ]),
  ]
    .map(label)
    .join(", ");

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
 * The Changes drawer: the collected changes by kind, each to drop; Review cloud changes for those
 * only the cloud can take; and the cloud edits waiting to be written back into files, offered as
 * changes once their pictures' folders are here.
 */
export const ChangesDrawer = (props: { readonly onCloud: (preview: CloudPreview) => void }) => {
  const [changes, store] = useStore((s) => s.changes);
  const [album] = useStore((s) => s.album);
  const media = useMedia();
  const kinds = new Map<string, Change[]>();
  for (const c of changes) kinds.set(kindOf(c), [...(kinds.get(kindOf(c)) ?? []), c]);
  const cloud = changes.flatMap((c) => cloudPart(c, album) ?? []);
  const waiting = useQuery({
    queryKey: ["waiting", album],
    queryFn: () => answer(api["cloud-edit"].waiting.$get({ query: { album: album as string } })),
    enabled: album !== undefined && !album.startsWith("/"),
  });
  const here = (waiting.data ?? []).flatMap((c) => {
    const ref = c.targets[0]?.ref;
    const p = media.data?.pictures.find((x) => x.where === "both" && ref && refersTo(ref, x));
    return p ? [{ ...c, targets: c.targets.map((t) => ({ ...t, ref: refOf(p) })) }] : [];
  });
  const review = useMutation({
    mutationFn: () =>
      answer(
        api["cloud-edit"].preview.$post({
          json: { album: album as string, changes: cloud as never },
        }),
      ),
    onSuccess: props.onCloud,
  });
  const take = useMutation({
    mutationFn: () =>
      answer(
        api["cloud-edit"].waiting.drop.$post({
          json: { album: album as string, ids: here.map((c) => c.id) },
        }),
      ),
    onSuccess: () => {
      for (const c of here) store.addChange(c);
      void waiting.refetch();
    },
  });
  return (
    <section className="dock-drawer" aria-label="Changes">
      {changes.length === 0 && <p className="muted">No changes waiting.</p>}
      {[...kinds].map(([kind, own]) => (
        <section key={kind} className="change-kind">
          <h3>
            {kind} <small>{own.length}</small>
          </h3>
          <ul>
            {own.map((c) => (
              <li key={c.id}>
                {c.title}
                {c.reason && <small className="muted"> · {c.reason}</small>}
                <button type="button" className="link" onClick={() => store.dropChange(c.id)}>
                  Drop
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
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
          {here.length > 0 && (
            <p className="dock-actions">
              <button
                type="button"
                className="btn btn--sm"
                disabled={take.isPending}
                onClick={() => take.mutate()}
              >
                Write back {here.length} to files
              </button>
            </p>
          )}
          {(waiting.data?.length ?? 0) > here.length && (
            <p className="muted">
              {(waiting.data?.length ?? 0) - here.length} wait for their folder to be here.
            </p>
          )}
          {take.error && <p className="problem">{take.error.message}</p>}
        </section>
      )}
    </section>
  );
};
