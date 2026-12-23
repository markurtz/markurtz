// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Stage: what making a page's web copies on this machine adds, leaves out and changes, looked at
 * first, then made in one press. Publish uploads them.
 *
 * @module
 */

import { useEffect, useId, useState } from "react";
import type { AlbumSync } from "../../../app/sync/plan.ts";
import { PICTURE_WORDS as W } from "../words.ts";
import { besidesOf, countsOf, heldOf, media } from "./model.ts";
import { useScreen } from "./Details.tsx";

/**
 * Stage: what the next copies are, looked at first, then made on this machine. For a client
 * gallery it is Send: its photos go straight to the client bucket, as they always have.
 */
export const Stage = ({
  album,
  send,
  noAlt,
  onBack,
  onDone,
}: {
  readonly album: string;
  readonly send: boolean;
  /** How many of the pictures waiting have no alt text: drafts, if they go. */
  readonly noAlt: number;
  readonly onBack: () => void;
  readonly onDone: (said: string) => void;
}) => {
  const [look, setLook] = useState<{ id: string; sync: AlbumSync } | { error: string }>();
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState(false);
  const heading = useScreen(onBack);
  const hid = useId();
  useEffect(() => {
    let live = true;
    media<{ id: string; sync: AlbumSync }>("/album-sync/preview", {
      album,
      ...(drafts ? { allowGaps: true } : {}),
    })
      .then((got) => live && setLook(got))
      .catch((e: unknown) => live && setLook({ error: (e as Error).message }));
    return () => {
      live = false;
    };
  }, [album, drafts]);
  const counts = look && "sync" in look ? countsOf(look.sync) : undefined;
  const run = async (id: string): Promise<void> => {
    if (busy || !counts) return;
    setBusy(true);
    try {
      await media<unknown>(`/cloud/${id}/run`, {});
      onDone(send ? W.sent : W.stagedSays(counts, drafts ? noAlt : 0));
    } catch (e) {
      setLook({ error: (e as Error).message });
      setBusy(false);
    }
  };
  const held = look && "sync" in look ? heldOf(look.sync) : [];
  const besides = look && "sync" in look ? besidesOf(look.sync) : [];
  return (
    <section className="pic-stage" aria-labelledby={hid} aria-busy={busy || look === undefined}>
      <h3 id={hid} className="live-head" tabIndex={-1} ref={heading}>
        {send ? W.send : W.stage}
      </h3>
      {look === undefined ? <p className="quiet">{W.looking}</p> : null}
      {look && "error" in look ? <p role="alert">{look.error}</p> : null}
      {counts && look && "id" in look ? (
        <>
          <p>{send ? W.sendSays(counts) : W.stageSays(counts)}</p>
          {held.length ? (
            <>
              <p>{W.heldOut(held.length)}</p>
              <ul className="checks" aria-label={W.heldOut(held.length)}>
                {held.map((h) => (
                  <li key={h.name}>{`${h.name}: ${h.why}`}</li>
                ))}
              </ul>
            </>
          ) : null}
          {held.length || drafts ? (
            <label className="pic-check">
              <input
                type="checkbox"
                checked={drafts}
                onChange={(e) => {
                  setLook(undefined);
                  setDrafts(e.target.checked);
                }}
              />
              {W.asDrafts}
            </label>
          ) : null}
          {look.sync.parts.flatMap((part) =>
            "leftOut" in part && part.leftOut
              ? [
                  <p key={`${part.path}-left`} className="quiet">
                    {W.leftOut(part.leftOut, part.rule)}
                  </p>,
                ]
              : [],
          )}
          {besides.length ? (
            <>
              <p>{W.besides}</p>
              <ul className="checks" aria-label={W.besides}>
                {besides.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </>
          ) : null}
          {look.sync.parts.flatMap((part) =>
            "blocked" in part && part.blocked
              ? [
                  <p key={`${part.path}-blocked`} role="alert">
                    {String(part.blocked)}
                  </p>,
                ]
              : [],
          )}
          <p className="quiet">{send ? W.sendThen : W.stageThen}</p>
          <button
            type="button"
            className="action"
            data-primary
            disabled={counts.add + counts.change + counts.off === 0}
            aria-disabled={busy}
            onClick={() => void run(look.id)}
          >
            {busy ? (send ? W.sending : W.staging) : send ? W.sendNow : W.stageNow}
          </button>
        </>
      ) : null}
    </section>
  );
};
