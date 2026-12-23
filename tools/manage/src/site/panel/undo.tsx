// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Undo of a picture edit, from History: Save edits' writes into photo files and its edits of
 * pictures only the site has, each kept in the album's own history. Undo looks first and says
 * what goes back, leaving alone a field changed since; a second press writes it.
 *
 * @module
 */

import { useEffect, useId, useRef, useState } from "react";
import type { HistoryEntry } from "../../app/cloud-edit/routes.ts";
import { MEDIA_API, readJson } from "./api.ts";
import { type CloudPreviewed, type Previewed, shownValue } from "./pictures/model.ts";
import { factWords, UNDO_WORDS as W } from "./words.ts";

/** A media route's answer: a read with no body, else a post. */
const ask = <T,>(path: string, body?: unknown): Promise<T> =>
  readJson<T>(
    path,
    body === undefined ? undefined : { method: "POST", body: JSON.stringify(body) },
    MEDIA_API,
  );

/** An album's edits as History lists them: writes into files and to the site, newest first. */
export const usePictureEdits = (
  album: string | undefined,
  changed: number,
): { edits: readonly HistoryEntry[]; again: () => void } => {
  const [edits, setEdits] = useState<readonly HistoryEntry[]>([]);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (album === undefined) return undefined;
    let live = true;
    ask<HistoryEntry[]>(`/history?${new URLSearchParams({ album })}`).then(
      (all) => live && setEdits(all.filter((e) => e.kind !== "sync")),
      // An album with no history to read shows none: History has its own lines.
      () => live && setEdits([]),
    );
    return () => {
      live = false;
    };
    // Read again for each write heard, and after an undo.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- as above
  }, [album, changed, asked]);
  return { edits, again: () => setAsked((n) => n + 1) };
};

/** What an undo would write: into the files, or on the site. */
type Look =
  | { readonly files: Previewed & { readonly held?: readonly unknown[] } }
  | { readonly cloud: CloudPreviewed }
  | { readonly error: string };

/** The lines an undo's look shows. */
const linesOf = (look: Look): string[] =>
  "files" in look
    ? look.files.changes.map(
        (c) =>
          `${factWords(c.field)} of ${c.file.split("/").at(-1) as string}: ${shownValue(c.from)} → ${shownValue(c.to)}`,
      )
    : "cloud" in look
      ? look.cloud.pictures.flatMap((p) =>
          p.changes.map(
            (c) =>
              `${factWords(c.field)} of ${p.name}: ${shownValue(c.from)} → ${shownValue(c.to)}`,
          ),
        )
      : [];

/** An edit's Undo: a look at what goes back, then the write. */
export const UndoEdit = ({
  entry,
  onDone,
}: {
  readonly entry: HistoryEntry;
  readonly onDone: () => void;
}) => {
  const [look, setLook] = useState<Look | "looking">();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string>();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // Whether the look was open: closed by Keep, the focus goes back to Undo.
  const wasOpen = useRef(false);
  useEffect(() => {
    const opened = look !== undefined && look !== "looking";
    if (opened) box.current?.focus();
    else if (look === undefined && wasOpen.current) button.current?.focus();
    wasOpen.current = opened;
  }, [look]);
  if (entry.undoneBy) return <span className="quiet">{W.undone}</span>;
  if (!entry.undoable) return <span className="quiet">{W.cant}</span>;
  if (said) return <output>{said}</output>;
  const open = async (): Promise<void> => {
    if (look === "looking") return;
    setLook("looking");
    try {
      setLook(
        entry.kind === "cloud"
          ? { cloud: await ask<CloudPreviewed>(`/cloud-edit/undo/${entry.id}`, {}) }
          : { files: await ask<Previewed>(`/log/${entry.id}/undo`, {}) },
      );
    } catch (e) {
      setLook({ error: (e as Error).message });
    }
  };
  const write = async (shown: Look): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      if ("files" in shown) await ask(`/previews/${shown.files.id}/write`, {});
      if ("cloud" in shown) await ask(`/cloud-edit/${shown.cloud.id}/run`, {});
      setSaid(W.done(entry.title));
      onDone();
    } catch (e) {
      setLook({ error: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  if (look === undefined || look === "looking")
    return (
      <button
        ref={button}
        type="button"
        className="action"
        aria-label={W.undoOf(entry.title)}
        aria-disabled={look === "looking"}
        onClick={() => void open()}
      >
        {look ? W.looking : W.undo}
      </button>
    );
  const lines = linesOf(look);
  const held = "files" in look ? (look.files.held?.length ?? 0) : 0;
  return (
    <div className="undo-look" ref={box} tabIndex={-1} aria-labelledby={id}>
      <p id={id}>{"error" in look ? W.refused : W.says(lines.length)}</p>
      {"error" in look ? <p role="alert">{look.error}</p> : null}
      {lines.length ? (
        <ul className="checks" aria-label={W.says(lines.length)}>
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      ) : null}
      {held ? <p className="quiet">{W.heldSince(held)}</p> : null}
      <div className="undo-do">
        {lines.length ? (
          <button
            type="button"
            className="action"
            data-primary
            aria-disabled={busy}
            onClick={() => void write(look)}
          >
            {busy ? W.writing : W.undoN(lines.length)}
          </button>
        ) : null}
        <button type="button" className="action" onClick={() => setLook(undefined)}>
          {W.keep}
        </button>
      </div>
    </div>
  );
};
