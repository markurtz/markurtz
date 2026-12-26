// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The folder settings from the old .env, on Folders, while they wait to move.
 *
 * @module
 */

import { useEffect, useRef, useState } from "react";
import { MEDIA_API, readJson } from "./api.ts";
import { useEscape } from "./kit/parts.tsx";
import { PICTURE_WORDS as W } from "./words.ts";

/**
 * The folder settings from the old .env, while they wait to move: a library folder they name
 * wasn't plugged in at launch, and nothing can be attached until they move. Plugging the folders
 * in and launching again moves them whole; Move without them leaves those folders' settings
 * behind, once confirmed.
 */
export const OldMove = ({
  waits,
  onMoved,
}: {
  readonly waits: readonly string[];
  readonly onMoved: (said: string) => void;
}) => {
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // The question opens on its safe answer and closes on Escape, the focus back where it was asked.
  const box = useRef<HTMLDivElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const asked = useRef(false);
  useEscape(box, () => setSure(false));
  useEffect(() => {
    if (sure) keep.current?.focus();
    else if (asked.current) opener.current?.focus();
    asked.current = sure;
  }, [sure]);
  const move = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const done = await readJson<{ dropped: readonly string[]; report: string }>(
        "/local/move",
        { method: "POST", body: JSON.stringify({ without: true }) },
        MEDIA_API,
      );
      onMoved(W.movedOld(done.dropped.length, done.report));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <section className="pic-old" aria-label={W.oldWaits}>
      <p>{W.oldWaits}</p>
      <ul className="checks" aria-label={W.oldMissing}>
        {waits.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
      <p className="quiet">{W.oldHow}</p>
      {sure ? (
        <div ref={box} style={{ display: "contents" }}>
          <p>{W.oldSure}</p>
          <button
            type="button"
            className="action"
            data-danger
            aria-disabled={busy}
            onClick={() => void move()}
          >
            {W.moveWithout}
          </button>
          <button type="button" className="action" ref={keep} onClick={() => setSure(false)}>
            {W.keepWaiting}
          </button>
        </div>
      ) : (
        <button type="button" className="action" ref={opener} onClick={() => setSure(true)}>
          {W.moveWithout}
        </button>
      )}
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
};
