// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A client gallery's Send: what its photos would add, change and take off, how many are ticked to
 * go and whether the gallery keeps its "Download all", looked at first, then sent straight to the
 * client bucket in one press. A gallery has no drafts, words to replace or labels to add, so it
 * says none of what an album's Publish does.
 *
 * @module
 */

import { useEffect, useId, useState } from "react";
import type { AlbumSync } from "../../../app/sync/plan.ts";
import { PICTURE_WORDS as W } from "../words.ts";
import { countsOf, media } from "./model.ts";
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
  const heading = useScreen(onBack);
  const hid = useId();
  useEffect(() => {
    let live = true;
    media<{ id: string; sync: AlbumSync }>("/album-sync/preview", { album })
      .then((got) => live && setLook(got))
      .catch((e: unknown) => live && setLook({ error: (e as Error).message }));
    return () => {
      live = false;
    };
  }, [album]);
  const counts = look && "sync" in look ? countsOf(look.sync) : undefined;
  const run = async (id: string): Promise<void> => {
    if (busy || !counts) return;
    setBusy(true);
    try {
      await media<unknown>(`/previews/${id}/run`, {});
      onDone(W.sent);
    } catch (e) {
      setLook({ error: (e as Error).message });
      setBusy(false);
    }
  };
  return (
    <section className="pic-stage" aria-labelledby={hid} aria-busy={busy || look === undefined}>
      <h3 id={hid} className="live-head" tabIndex={-1} ref={heading}>
        {W.send}
      </h3>
      {look === undefined ? <p className="quiet">{W.sendLooking}</p> : null}
      {look && "error" in look ? <p role="alert">{look.error}</p> : null}
      {counts && look && "id" in look ? (
        <>
          <p>{W.sendSays(counts)}</p>
          {look.sync.parts.flatMap((part) =>
            "ticked" in part && part.ticked.ticked < part.ticked.of
              ? [<p key={`${part.path}-ticked`}>{W.sendTicked(part.ticked)}</p>]
              : [],
          )}
          {look.sync.parts.flatMap((part) =>
            "noZip" in part && part.noZip ? [<p key={`${part.path}-zip`}>{W.sendNoZip}</p>] : [],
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
