// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Save edits: the edits waiting, previewed file by file, then written in one press; what didn't
 * write stays held.
 *
 * @module
 */

import { useEffect, useId, useRef, useState } from "react";
import { factWords, PICTURE_WORDS as W } from "../words.ts";
import {
  cloudChanges,
  type CloudPreviewed,
  dropWaiting,
  GALLERIES,
  type Held,
  heldAfter,
  media,
  type Previewed,
  shownValue,
  type WriteAnswer,
} from "./model.ts";
import { useScreen } from "./screen.ts";
import { WORKSPACE_WORDS as SAVE } from "./words.ts";

/** A preview's changes by the fact they change, in the order each first comes. */
export const byField = <T extends { readonly field: string }>(
  changes: readonly T[],
): [string, T[]][] => {
  const out = new Map<string, T[]>();
  for (const c of changes) out.set(c.field, [...(out.get(c.field) ?? []), c]);
  return [...out];
};

/**
 * Save edits: what the edits waiting write, looked at first. Edits to files go into them; edits
 * to pictures only the site has are written on the site, and into their files once attached.
 */
export const Save = ({
  album,
  held,
  onBack,
  onDone,
  onHeld,
}: {
  readonly album: string;
  readonly held: readonly Held[];
  readonly onBack: () => void;
  readonly onDone: (said: string) => void;
  /** The edits still waiting, once a write has taken some off. */
  readonly onHeld: (left: readonly Held[]) => void;
}) => {
  const [look, setLook] = useState<
    { files?: Previewed; cloud?: CloudPreviewed } | { error: string }
  >();
  // The files a write couldn't write, and how many it did.
  const [failures, setFailures] = useState<{ failed: WriteAnswer["failed"]; written: number }>();
  const [busy, setBusy] = useState(false);
  const heading = useScreen(onBack);
  const hid = useId();
  // The edits as the screen opened: Save writes what it previewed.
  const asked = useRef({
    title: held.length === 1 ? (held[0] as Held).title : W.editsOf(held.length),
    // Each edit's files alone: the site's copies go to the cloud-edit routes.
    edits: held.flatMap(({ edit }) => {
      const { files, set, clear, add, remove } = edit;
      return files.length
        ? [
            {
              files,
              ...(set ? { set } : {}),
              ...(clear ? { clear } : {}),
              ...(add ? { add } : {}),
              ...(remove ? { remove } : {}),
            },
          ]
        : [];
    }),
    changes: cloudChanges(held),
  });
  useEffect(() => {
    let live = true;
    const { title, edits, changes } = asked.current;
    Promise.all([
      edits.length ? media<Previewed>("/edits", { title, edits }) : undefined,
      changes.length ? media<CloudPreviewed>("/cloud-edit/preview", { album, changes }) : undefined,
    ])
      .then(
        ([files, cloud]) =>
          live && setLook({ ...(files ? { files } : {}), ...(cloud ? { cloud } : {}) }),
      )
      .catch((e: unknown) => live && setLook({ error: (e as Error).message }));
    return () => {
      live = false;
    };
  }, [album]);
  const shown = look && !("error" in look) ? look : undefined;
  const files = shown?.files ? new Set(shown.files.changes.map((c) => c.file)).size : 0;
  const onSite = shown?.cloud?.pictures.length ?? 0;
  const write = async (): Promise<void> => {
    if (busy || !shown) return;
    setBusy(true);
    let left: readonly Held[] = held;
    let answer: WriteAnswer = { written: files, failed: [] };
    try {
      if (shown.files) {
        answer = await media<WriteAnswer>(`/previews/${shown.files.id}/write`, {});
        // What went into the files waits no more, whatever happens on the site next.
        left = heldAfter(held, new Set(answer.failed.map((f) => f.file)), false);
        onHeld(left);
      }
      if (shown.cloud) {
        await media<unknown>(`/cloud-edit/${shown.cloud.id}/run`, {});
        // Each edit left waits for its files alone: those are all that failed.
        left = heldAfter(left, new Set(left.flatMap((h) => h.edit.files)), true);
      }
      // An edit made on the site leaves its waiting list once its files hold it.
      const still = new Set(left.flatMap((h) => (h.waiting ? [h.waiting] : [])));
      await dropWaiting(
        album,
        held.filter((h) => !h.waiting || !still.has(h.waiting)),
      );
      if (answer.failed.length) {
        onHeld(left);
        setFailures({ failed: answer.failed, written: answer.written });
        setBusy(false);
        return;
      }
      onDone(onSite ? W.savedBoth(files, onSite) : W.savedSays(files));
    } catch (e) {
      setLook({ error: (e as Error).message });
      setBusy(false);
    }
  };
  const nothing = !shown?.files?.changes.length && !onSite;
  return (
    <section className="pic-stage" aria-labelledby={hid} aria-busy={busy || look === undefined}>
      <h3 id={hid} className="live-head" tabIndex={-1} ref={heading}>
        {W.saveEdits}
      </h3>
      {look === undefined ? <p className="quiet">{W.looking}</p> : null}
      {look && "error" in look ? <p role="alert">{look.error}</p> : null}
      {failures ? (
        <div role="alert">
          <p>{W.failedHead(failures.failed.length, failures.written)}</p>
          <ul className="checks">
            {failures.failed.map((f) => (
              <li key={f.file}>{W.failedOf(f.file.split("/").at(-1) as string, f.error)}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {shown?.files && !failures ? (
        <>
          <p>{W.saveSays(files)}</p>
          <ul className="checks pw-save-groups" aria-label={W.saveSays(files)}>
            {byField(shown.files.changes).map(([field, lines]) => (
              <li key={field}>
                <b>{SAVE.fieldOn(factWords(field), new Set(lines.map((c) => c.file)).size)}</b>
                <ul>
                  {lines.map((c) => (
                    <li key={`${c.file}\u0000${c.field}`}>
                      {`${c.file.split("/").at(-1) as string}: ${shownValue(c.from)} → ${shownValue(c.to)}`}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          {shown.files.conflicts?.length ? (
            <>
              <p>{W.conflictsHead}</p>
              <ul className="checks" aria-label={W.conflictsHead}>
                {shown.files.conflicts.map((c) => (
                  <li key={`${c.file}\u0000${c.fact}`}>
                    {W.conflictOf(
                      factWords(c.fact),
                      c.file.split("/").at(-1) as string,
                      c.values.map((v) => shownValue(v)),
                    )}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <p className="quiet">{W.saveThen}</p>
        </>
      ) : null}
      {shown?.cloud ? (
        <>
          <p>{W.saveOnSite(onSite)}</p>
          <ul className="checks" aria-label={W.saveOnSite(onSite)}>
            {shown.cloud.pictures.flatMap((p) =>
              p.changes.map((c) => (
                <li key={`${p.entry}\u0000${c.field}`}>
                  {`${factWords(c.field)} of ${p.name}: ${shownValue(c.from)} → ${shownValue(c.to)}`}
                </li>
              )),
            )}
          </ul>
          <p className="quiet">{W.saveOnSiteThen(album.startsWith(GALLERIES))}</p>
        </>
      ) : null}
      {shown && !failures ? (
        <button
          type="button"
          className="action"
          data-primary
          disabled={nothing}
          aria-disabled={busy}
          onClick={() => void write()}
        >
          {busy ? W.saving : onSite ? W.writeBoth(files, onSite) : W.writeN(files)}
        </button>
      ) : null}
    </section>
  );
};
