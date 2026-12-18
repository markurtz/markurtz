// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The collected changes: kept on the server so they outlast the browser, collected from every
 * part of the window, written together through the one review. Also what a source mark opens: a
 * value's old and new and why, with Accept, Put back and Looks right.
 *
 * @module
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import {
  answer,
  api,
  type Change,
  type Collected,
  type FactValue,
  type Picture,
  type Verdict,
} from "../api.ts";
import { SOURCE_WORDS } from "../shared/marks.tsx";
import { useShell } from "../shell/context.ts";
import { nameOf, refersTo, refOf, useMedia } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import {
  conflictsOf,
  done,
  factName,
  isReady,
  type Origin,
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

/**
 * Keeps the server's copy whole: the store's changes with the verdicts and marks given, or those
 * kept now. A failed write is said in a toast; the store still has the changes.
 */
export const useSave = () => {
  const queries = useQueryClient();
  const [, store] = useStore((s) => s.changes);
  const { tell } = useShell();
  const put = useMutation({
    mutationFn: (json: Collected) => answer(api.changes.$put({ json: json as never })),
    onSuccess: (saved) => queries.setQueryData(["changes"], saved),
    onError: (error) =>
      tell({ text: `The changes can't be kept: ${error.message}`, tone: "problem" }),
  });
  return (patch: Partial<Kept> = {}): void => {
    const now = queries.getQueryData<Collected>(["changes"]) ?? { ...NONE, changes: [] };
    const next = { verdicts: now.verdicts, kept: now.kept, ...patch, changes: store.get().changes };
    queries.setQueryData(["changes"], next);
    put.mutate(next);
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
  const media = useMedia();
  const save = useSave();
  const loaded = useRef(false);
  useEffect(() => {
    if (!got.data || loaded.current) return;
    loaded.current = true;
    const have = new Set(store.get().changes.map((c) => c.id));
    for (const c of got.data.changes) if (!have.has(c.id)) store.addChange(c);
    save();
  }, [got.data]);
  useEffect(() => {
    if (loaded.current) save();
  }, [changes]);
  useEffect(() => {
    if (!media.data || !got.data) return;
    const now = { ...got.data, changes: store.get().changes };
    const left = prune(now, media.data.pictures);
    const same =
      left.changes.length === now.changes.length &&
      left.changes.every((c, i) => c === now.changes[i]) &&
      JSON.stringify(left.kept) === JSON.stringify(now.kept);
    if (same) return;
    for (const c of now.changes) {
      const after = left.changes.find((x) => x.id === c.id);
      if (!after) store.dropChange(c.id);
      else if (after !== c) store.addChange(after);
    }
    save({ verdicts: left.verdicts, kept: left.kept });
  }, [media.data]);
  return null;
};

/**
 * Collects a change: one that leaves every picture as its file has it takes out the change it
 * replaces, as typing a value back does.
 */
export const useCollect = () => {
  const [, store] = useStore((s) => s.changes);
  const media = useMedia();
  return (change: Change | undefined): void => {
    if (!change) return;
    const pictures = (media.data?.pictures ?? []).filter((p) => targets(change, p));
    if (pictures.length && pictures.every((p) => done(change, p))) store.dropChange(change.id);
    else store.addChange(change);
  };
};

/** What a source mark's actions do: Accept, Put back and Looks right. */
export const useVerdicts = () => {
  const [, store] = useStore((s) => s.changes);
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
      if (left.length) store.addChange({ ...change, targets: left });
      else store.dropChange(change.id);
    },
    /** Lets a written suggestion's mark go: Mark looked, and it is right. */
    looksRight: (picture: Picture, fact: string): void =>
      save({
        kept: kept.kept.filter((m) => !(m.fact === fact && sameRef(m.ref, refOf(picture)))),
      }),
  };
};

/**
 * Review changes: previews every ready change on the pictures' files in the one review, which
 * writes them together. Pictures only the cloud has are left for cloud editing, and said so.
 */
export const ReviewChanges = () => {
  const [changes] = useStore((s) => s.changes);
  const { verdicts } = useKept();
  const media = useMedia();
  const { review, tell } = useShell();
  const plan = reviewPlan({ changes, verdicts }, media.data?.pictures ?? []);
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
  const run = (): void => {
    if (plan.cloud.length)
      tell({
        text: `${plan.cloud.length} ${plan.cloud.length === 1 ? "picture is" : "pictures are"} only in the cloud: cloud editing writes ${plan.cloud.length === 1 ? "it" : "them"}.`,
      });
    if (plan.edits.length) preview.mutate();
  };
  return (
    <button
      type="button"
      className="btn btn--primary btn--sm"
      disabled={!plan.changes.length || preview.isPending}
      onClick={run}
    >
      Review changes
    </button>
  );
};

/** The changes, each with its pictures, what changed since, and Drop; for the Changes drawer. */
export const ChangesList = () => {
  const [changes, store] = useStore((s) => s.changes);
  const { verdicts } = useKept();
  const media = useMedia();
  const { accept } = useVerdicts();
  const pictures = media.data?.pictures ?? [];
  const conflicts = conflictsOf(changes, pictures);
  if (!changes.length) return <p className="muted">No changes waiting.</p>;
  return (
    <div className="changes-list">
      <ReviewChanges />
      <ul>
        {changes.map((c) => {
          const waiting = !isReady(c, verdicts);
          const own = conflicts.filter((x) => x.change === c);
          return (
            <li key={c.id} data-waiting={waiting || undefined}>
              <span className="change-title">{c.title}</span>
              {c.reason && <small>{c.reason}</small>}
              {waiting && (
                <button type="button" className="link" onClick={() => accept(c)}>
                  Accept
                </button>
              )}
              <button
                type="button"
                className="link"
                aria-label={`Drop ${c.title}`}
                onClick={() => store.dropChange(c.id)}
              >
                Drop
              </button>
              {own.map((x) => (
                <p key={`${x.picture.id}|${x.fact}`} className="callout warn">
                  {nameOf(x.picture)}: {factName(x.fact)} changed since, from{" "}
                  {textOf(x.was) || "none"} to {textOf(x.now) || "none"}.
                </p>
              ))}
            </li>
          );
        })}
      </ul>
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
