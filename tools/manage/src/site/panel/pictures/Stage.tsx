// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A client gallery's Send: what its photos would add, leave out and change, looked at first, then
 * sent straight to the client bucket in one press.
 *
 * @module
 */

import { useEffect, useId, useState } from "react";
import type { AlbumSync } from "../../../app/sync/plan.ts";
import { PICTURE_WORDS as W } from "../words.ts";
import { besidesOf, countsOf, heldOf, media, replacedOf } from "./model.ts";
import { useScreen } from "./screen.ts";

/** A client gallery's Send: its photos go straight to the client bucket, as they always have. */
export const Send = ({
  album,
  onBack,
  onDone,
}: {
  readonly album: string;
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
      onDone(W.sent);
    } catch (e) {
      setLook({ error: (e as Error).message });
      setBusy(false);
    }
  };
  const held = look && "sync" in look ? heldOf(look.sync) : [];
  const besides = look && "sync" in look ? besidesOf(look.sync) : [];
  const replaced = look && "sync" in look ? replacedOf(look.sync) : [];
  return (
    <section className="pic-stage" aria-labelledby={hid} aria-busy={busy || look === undefined}>
      <h3 id={hid} className="live-head" tabIndex={-1} ref={heading}>
        {W.send}
      </h3>
      {look === undefined ? <p className="quiet">{W.looking}</p> : null}
      {look && "error" in look ? <p role="alert">{look.error}</p> : null}
      {counts && look && "id" in look ? (
        <>
          <p>{W.sendSays(counts)}</p>
          {look.sync.parts.flatMap((part) =>
            "ticked" in part && part.ticked.ticked < part.ticked.of
              ? [<p key={`${part.path}-ticked`}>{W.sendTicked(part.ticked)}</p>]
              : [],
          )}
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
                    {W.leftOut(part.leftOut)}
                  </p>,
                ]
              : [],
          )}
          {replaced.length ? (
            <>
              <p>{W.replacing}</p>
              <ul className="checks" aria-label={W.replacing}>
                {replaced.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </>
          ) : null}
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
          <p className="quiet">{W.sendThen}</p>
          <button
            type="button"
            className="action"
            data-primary
            disabled={counts.add + counts.change + counts.off === 0}
            aria-disabled={busy}
            onClick={() => void run(look.id)}
          >
            {busy ? W.sending : W.sendNow}
          </button>
        </>
      ) : null}
    </section>
  );
};
