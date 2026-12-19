// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The collected changes: kept on the server so they outlast the browser, collected from every
 * part of the window, written together through the one review. Also what a source mark opens: a
 * value's old and new and why, with Accept, Put back and Looks right.
 *
 * @module
 */

import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  type AlbumId,
  answer,
  api,
  type Change,
  type CloudPreview,
  type Collected,
  type FactValue,
  type Picture,
  type Stamped,
  type Verdict,
} from "../api.ts";
import { MADE_IN_CLOUD } from "../../app/albums/types.ts";
import { STALE } from "../../app/changes/types.ts";
import { CloudReview } from "../dock/CloudReview.tsx";
import { SOURCE_WORDS } from "../shared/marks.tsx";
import { useShell } from "../shell/context.ts";
import { nameOf, refersTo, refOf, useChangedMedia, useMedia } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import {
  afterCloud,
  cloudPart,
  conflictsOf,
  done,
  factName,
  isReady,
  kindOf,
  namedOf,
  tagTitle,
  type Origin,
  problemOf,
  prune,
  reviewPlan,
  sameRef,
  targets,
  textOf,
} from "./model.ts";
import "./changes.css";

/** What the server keeps beside the changes: the verdicts and the marks of written values. */
export type Kept = Omit<Collected, "changes">;

/** Nothing kept yet. */
const NONE: Kept = { verdicts: {}, kept: [] };

/** The collected changes as the server keeps them. */
export const useCollected = () =>
  useQuery({ queryKey: ["changes"], queryFn: () => answer(api.changes.$get()) });

/** What the server keeps beside the changes, or nothing before it is read. */
export const useKept = (): Kept => {
  const got = useCollected();
  return got.data ? { verdicts: got.data.verdicts, kept: got.data.kept } : NONE;
};

/** Each query cache's saves, one after another, so each is made from the last one's stamp. */
const queues = new WeakMap<QueryClient, Promise<void>>();

/** Marks kept, ours over theirs where both mark one picture's fact. */
const joinKept = (theirs: Kept["kept"], ours: Kept["kept"]): Kept["kept"] => [
  ...theirs.filter((t) => !ours.some((o) => o.fact === t.fact && sameRef(o.ref, t.ref))),
  ...ours,
];

/**
 * Keeps the server's copy whole: the store's changes with the verdicts and marks given, or those
 * kept now. Saves go one at a time. When another window kept changes since this one read them,
 * theirs join this window's (this window's win where both have one) and the save is made again.
 * A failed save is said in a toast; the store still has the changes.
 */
export const useSave = () => {
  const queries = useQueryClient();
  const [, store] = useStore((s) => s.changes);
  const { tell } = useShell();
  const put = async (json: Stamped): Promise<void> => {
    queries.setQueryData(["changes"], await answer(api.changes.$put({ json: json as never })));
  };
  const save = async (patch: Partial<Kept>): Promise<void> => {
    const now = queries.getQueryData<Stamped>(["changes"]) ?? {
      ...NONE,
      changes: [],
      stamp: "none",
    };
    const next = { verdicts: now.verdicts, kept: now.kept, ...patch };
    // What this window last kept: a change there and gone from the store now was dropped here.
    const known = new Set(now.changes.map((c) => c.id));
    queries.setQueryData(["changes"], { ...next, changes: store.get().changes, stamp: now.stamp });
    try {
      await put({ ...next, changes: store.get().changes, stamp: now.stamp });
    } catch (error) {
      if (!(error as Error).message.startsWith(STALE)) throw error;
      const theirs = await answer(api.changes.$get());
      const have = new Set(store.get().changes.map((c) => c.id));
      for (const c of theirs.changes) if (!have.has(c.id) && !known.has(c.id)) store.addChange(c);
      await put({
        verdicts: { ...theirs.verdicts, ...next.verdicts },
        kept: joinKept(theirs.kept, next.kept),
        changes: store.get().changes,
        stamp: theirs.stamp,
      });
    }
  };
  return (patch: Partial<Kept> = {}): void => {
    const queued = (queues.get(queries) ?? Promise.resolve())
      .then(() => save(patch))
      .catch((error: unknown) =>
        tell({ text: `The changes can't be kept: ${(error as Error).message}`, tone: "problem" }),
      );
    queues.set(queries, queued);
  };
};

/**
 * Keeps the store's changes and the server's copy as one, and takes out what a write has done.
 * On launch the server's changes join the browser's; then every change is written back. Each time
 * the album is read again, each picture that already has what a change asks leaves it, with its
 * mark kept (Saved, or the suggestion's reason).
 */
export const ChangesKeeper = () => {
  const [changes, store] = useStore((s) => s.changes);
  const got = useCollected();
  const media = useChangedMedia();
  const save = useSave();
  const loaded = useRef(false);
  const { tell } = useShell();
  // What each effect does reads the latest store and helpers; it runs when its own data changes.
  const warn = useEffectEvent((error: Error) =>
    tell({
      text: `The changes kept on this computer can't be read, so none are kept now: ${error.message}`,
      tone: "problem",
    }),
  );
  useEffect(() => {
    if (got.error) warn(got.error);
  }, [got.error]);
  const join = useEffectEvent((theirs: readonly Change[]) => {
    if (loaded.current) return;
    loaded.current = true;
    const have = new Set(store.get().changes.map((c) => c.id));
    for (const c of theirs) if (!have.has(c.id)) store.addChange(c);
    save();
  });
  useEffect(() => {
    if (got.data) join(got.data.changes);
  }, [got.data]);
  const keep = useEffectEvent((now: readonly Change[]) => {
    // Only the latest: a change made since is saved by its own turn.
    if (loaded.current && now === store.get().changes) save();
  });
  useEffect(() => keep(changes), [changes]);
  const tidy = useEffectEvent((pictures: readonly Picture[], kept: Kept) => {
    const now = { ...kept, changes: store.get().changes };
    const left = prune(now, pictures);
    const same =
      left.changes.length === now.changes.length &&
      left.changes.every((c, i) => c === now.changes[i]) &&
      JSON.stringify(left.kept) === JSON.stringify(now.kept) &&
      JSON.stringify(left.verdicts) === JSON.stringify(now.verdicts);
    if (same) return;
    for (const c of now.changes) {
      const after = left.changes.find((x) => x.id === c.id);
      if (!after) store.dropChange(c.id);
      else if (after !== c) store.replaceChange(after);
    }
    save({ verdicts: left.verdicts, kept: left.kept });
  });
  useEffect(() => {
    if (media.read && got.data) tidy(media.pictures, got.data);
  }, [media.read, media.pictures, got.data]);
  return null;
};

/**
 * Collects a change: one that leaves every picture as its file has it takes out the change it
 * replaces, as typing a value back does. A value the files can't take is refused at once, named
 * by the pictures' files, so the review never meets it.
 */
export const useCollect = () => {
  const [, store] = useStore((s) => s.changes);
  const [album] = useStore((s) => s.album);
  const media = useMedia();
  const { tell } = useShell();
  return (change: Change | undefined): void => {
    if (!change) return;
    const pictures = (media.data?.pictures ?? []).filter((p) => targets(change, p));
    const problem = problemOf(change);
    if (problem) {
      tell({ text: `${namedOf(pictures)}: ${problem}.`, tone: "problem" });
      return;
    }
    if (pictures.length && pictures.every((p) => done(change, p))) {
      store.dropChange(change.id);
      // Taking a tag off pictures it was just added to takes them out of those adds too.
      for (const c of store.get().changes) {
        const undoes =
          !Object.keys(c.set).length &&
          c.add.length + c.remove.length === 1 &&
          (change.remove.includes(c.add[0] as string) ||
            change.add.includes(c.remove[0] as string));
        if (!undoes) continue;
        const left = c.targets.filter((t) => !pictures.some((p) => refersTo(t.ref, p)));
        if (!left.length) store.dropChange(c.id);
        else if (left.length < c.targets.length)
          store.replaceChange({
            ...c,
            title: tagTitle(
              (c.add[0] ?? c.remove[0]) as string,
              c.add.length ? "add" : "remove",
              (media.data?.pictures ?? []).filter((p) => left.some((t) => refersTo(t.ref, p))),
            ),
            targets: left,
          });
      }
    } else store.addChange(change.album === undefined && album ? { ...change, album } : change);
  };
};

/**
 * Drops a collected change. A cloud edit offered back for the files is dropped from its album's
 * waiting list too, whichever album is open, so Sync stops holding its picture: the files' value
 * stands.
 */
export const useDropChange = () => {
  const [, store] = useStore((s) => s.changes);
  const queries = useQueryClient();
  const { tell } = useShell();
  return (change: Change): void => {
    store.dropChange(change.id);
    const album = change.targets.find((t) => t.ref.cloud)?.ref.cloud?.album;
    if (change.reason !== MADE_IN_CLOUD || album === undefined) return;
    answer(api["cloud-edit"].waiting.drop.$post({ json: { album, ids: [change.id] } })).then(
      () => void queries.invalidateQueries({ queryKey: ["waiting"] }),
      (error: unknown) =>
        tell({
          text: `${change.title} still waits to be written back: ${(error as Error).message}`,
          tone: "problem",
        }),
    );
  };
};

/**
 * Lets the verdicts on some changes go, so each waits for a new one: for a suggestion that now
 * says something else. It reads the kept verdicts when called, without watching them.
 */
export const useForgetVerdicts = () => {
  const queries = useQueryClient();
  const save = useSave();
  return (ids: readonly string[]): void => {
    const verdicts = { ...queries.getQueryData<Stamped>(["changes"])?.verdicts };
    const had = ids.filter((id) => verdicts[id] !== undefined);
    for (const id of had) delete verdicts[id];
    if (had.length) save({ verdicts });
  };
};

/** What a source mark's actions do: Accept, Put back and Looks right. */
export const useVerdicts = () => {
  const [, store] = useStore((s) => s.changes);
  const dropChange = useDropChange();
  const kept = useKept();
  const save = useSave();
  const verdict = (id: string, v: Verdict): void =>
    save({ verdicts: { ...kept.verdicts, [id]: v } });
  return {
    /** Takes a suggestion: it goes to the review, and keeps its mark once written. */
    accept: (change: Change): void => verdict(change.id, "accepted"),
    /** Takes a suggestion as right: it goes to the review, and drops its mark once written. */
    check: (change: Change): void => verdict(change.id, "checked"),
    /** Takes a picture out of a change: its value goes back to the file's. */
    putBack: (change: Change, picture: Picture): void => {
      const left = change.targets.filter((t) => !refersTo(t.ref, picture));
      if (left.length) store.replaceChange({ ...change, targets: left });
      else dropChange(change);
    },
    /** Lets a written suggestion's mark go: Mark looked, and it is right. */
    looksRight: (picture: Picture, fact: string): void =>
      save({
        kept: kept.kept.filter((m) => !(m.fact === fact && sameRef(m.ref, refOf(picture)))),
      }),
  };
};

/**
 * The changes a cloud review can take: the ready ones, each cut to its pictures only the cloud has
 * in this album, so a change waiting for a verdict or held back for a bad value is never sent; and
 * what to do once the review wrote them, which takes out only what was sent.
 */
export const useCloudChanges = (): {
  /** The album whose cloud review comes next. */
  readonly album: AlbumId | undefined;
  readonly cloud: Change[];
  readonly taken: (sent: readonly Change[]) => void;
} => {
  const [changes, store] = useStore((s) => s.changes);
  const [open] = useStore((s) => s.album);
  const { verdicts } = useKept();
  const media = useChangedMedia();
  const ready = reviewPlan({ changes, verdicts }, media.pictures).changes;
  // One album's cloud review at a time: the open album's first, then the others in turn.
  const albums = [...new Set(ready.flatMap((c) => c.targets.map((t) => t.ref.cloud?.album)))];
  const album = albums.includes(open) ? open : albums.find((a) => a !== undefined);
  return {
    album,
    cloud: ready.flatMap((c) => cloudPart(c, album) ?? []),
    taken: (sent) => {
      const now = store.get().changes;
      const left = afterCloud(now, sent);
      for (const c of now) {
        if (!sent.some((s) => s.id === c.id)) continue;
        const kept = left.find((x) => x.id === c.id);
        if (kept) store.replaceChange(kept);
        else store.dropChange(c.id);
      }
    },
  };
};

/**
 * Review changes: previews every ready change on the pictures' files in the one review, which
 * writes them together. Pictures only the cloud has go to the cloud review instead: at once when no
 * file is changed, or on the next Review changes once the files' review is written.
 */
export const ReviewChanges = () => {
  const [changes] = useStore((s) => s.changes);
  const { verdicts } = useKept();
  const media = useChangedMedia();
  const { review, tell } = useShell();
  const { album, cloud, taken } = useCloudChanges();
  const [cloudShown, setCloudShown] = useState<{ preview: CloudPreview; sent: Change[] }>();
  const plan = reviewPlan({ changes, verdicts }, media.pictures);
  const preview = useMutation({
    mutationFn: () => {
      const n = plan.edits.length;
      return answer(
        api.edits.$post({
          json: {
            title: `Changes to ${n} ${n === 1 ? "picture" : "pictures"}`,
            edits: plan.edits as never,
          },
        }),
      );
    },
    onSuccess: (previewed) => review(previewed),
    onError: (error) => tell({ text: error.message, tone: "problem" }),
  });
  const cloudPreview = useMutation({
    mutationFn: async (sent: Change[]) => ({
      sent,
      preview: await answer(
        api["cloud-edit"].preview.$post({
          json: { album: album as string, changes: sent as never },
        }),
      ),
    }),
    onSuccess: setCloudShown,
    onError: (error) => tell({ text: error.message, tone: "problem" }),
  });
  const run = (): void => {
    for (const { change, problem } of plan.bad)
      tell({ text: `${change.title} waits: ${problem}.`, tone: "problem" });
    const since = conflictsOf(plan.changes, media.pictures);
    if (since.length)
      tell({
        text: `${since.length} ${since.length === 1 ? "value was" : "values were"} changed in the files since ${since.length === 1 ? "it was" : "they were"} edited: ${since.map((c) => `${nameOf(c.picture)} ${factName(c.fact)}`).join(", ")}. The review writes over ${since.length === 1 ? "it" : "them"}.`,
      });
    if (plan.edits.length) {
      if (plan.cloud.length)
        tell({
          text: `${plan.cloud.length} ${plan.cloud.length === 1 ? "picture is" : "pictures are"} only in the cloud: Review changes again for ${plan.cloud.length === 1 ? "it" : "them"} once the files are written.`,
        });
      preview.mutate();
    } else if (cloud.length) cloudPreview.mutate(cloud);
  };
  return (
    <>
      <button
        type="button"
        className="btn btn--primary btn--sm"
        disabled={
          (!plan.changes.length && !plan.bad.length) || preview.isPending || cloudPreview.isPending
        }
        onClick={run}
      >
        Review changes
      </button>
      {cloudShown && (
        <CloudReview
          key={cloudShown.preview.id}
          preview={cloudShown.preview}
          onClose={() => setCloudShown(undefined)}
          onWritten={() => taken(cloudShown.sent)}
        />
      )}
    </>
  );
};

/**
 * The collected changes by kind, with Review changes for the pictures' files: each change can be
 * dropped, a waiting suggestion accepted, and a value changed in the files since is said. A cloud
 * edit offered back says what dropping it means.
 */
/** An album as the list names it: the last part of its address. */
const albumName = (album: AlbumId): string => album.slice(album.lastIndexOf("/") + 1);

export const ChangesList = () => {
  const [changes] = useStore((s) => s.changes);
  const [open] = useStore((s) => s.album);
  const dropChange = useDropChange();
  const { verdicts } = useKept();
  const { pictures } = useChangedMedia();
  const { accept } = useVerdicts();
  const conflicts = conflictsOf(changes, pictures);
  if (!changes.length) return <p className="muted">No changes waiting.</p>;
  const kinds = new Map<string, Change[]>();
  for (const c of changes) kinds.set(kindOf(c), [...(kinds.get(kindOf(c)) ?? []), c]);
  return (
    <div className="changes-list">
      <ReviewChanges />
      {[...kinds].map(([kind, own]) => (
        <section key={kind} className="change-kind">
          <h3>
            {kind} <small>{own.length}</small>
          </h3>
          <ul>
            {own.map((c) => {
              const waiting = !isReady(c, verdicts);
              return (
                <li key={c.id} data-waiting={waiting || undefined}>
                  <span className="change-title">{c.title}</span>
                  {c.reason && <small>· {c.reason}</small>}
                  {c.album !== undefined && c.album !== open && (
                    <small className="change-album" title={c.album}>
                      · in {albumName(c.album)}
                    </small>
                  )}
                  {waiting && (
                    <button type="button" className="link" onClick={() => accept(c)}>
                      Accept
                    </button>
                  )}
                  <button
                    type="button"
                    className="link"
                    aria-label={`Drop ${c.title}`}
                    onClick={() => dropChange(c)}
                  >
                    Drop
                  </button>
                  {c.reason === MADE_IN_CLOUD && (
                    <small className="change-note">
                      Dropping it puts the files' value back on the site at the next Sync.
                    </small>
                  )}
                  {conflicts
                    .filter((x) => x.change === c)
                    .map((x) => (
                      <p key={`${x.picture.id}|${x.fact}`} className="callout warn">
                        {nameOf(x.picture)}: {factName(x.fact)} changed since, from{" "}
                        {textOf(x.was) || "none"} to {textOf(x.now) || "none"}.
                      </p>
                    ))}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
};

/**
 * What a source mark opens: the value as the file has it and as shown, why, and what can be done:
 * Accept a waiting suggestion, Put back a change, say Looks right.
 */
export const MarkDetail = (props: {
  readonly picture: Picture;
  readonly fact: string;
  readonly origin: Origin;
  readonly value: FactValue;
  readonly was: FactValue;
  readonly onClose: () => void;
}) => {
  const { verdicts } = useKept();
  const act = useVerdicts();
  const { change } = props.origin;
  const waiting = change !== undefined && !isReady(change, verdicts);
  const run = (f: () => void) => () => {
    f();
    props.onClose();
  };
  return (
    <section className="mark-detail" aria-label={`Where ${factName(props.fact)} came from`}>
      <p>
        <strong>{SOURCE_WORDS[props.origin.source]}</strong>
        {props.origin.reason && <span>: {props.origin.reason}</span>}
      </p>
      <dl>
        <div>
          <dt>Before</dt>
          <dd>{textOf(props.was) || "none"}</dd>
        </div>
        <div>
          <dt>Now</dt>
          <dd>{textOf(props.value) || "none"}</dd>
        </div>
      </dl>
      <div className="form-actions">
        {waiting && (
          <button type="button" className="btn btn--sm" onClick={run(() => act.accept(change))}>
            Accept
          </button>
        )}
        {change && (
          <button
            type="button"
            className="btn btn--sm"
            onClick={run(() => act.putBack(change, props.picture))}
          >
            Put back
          </button>
        )}
        {props.origin.source === "suggested" && (
          <button
            type="button"
            className="btn btn--sm"
            onClick={run(() =>
              change ? act.check(change) : act.looksRight(props.picture, props.fact),
            )}
          >
            Looks right
          </button>
        )}
        <button type="button" className="btn btn--ghost btn--sm" onClick={props.onClose}>
          Close
        </button>
      </div>
    </section>
  );
};
