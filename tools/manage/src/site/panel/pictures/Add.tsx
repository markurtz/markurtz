// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Folders: the folders of this machine attached to a page, and one more picked. Every file in an
 * attached folder, and in the folders inside it, is listed in Choose; only what is ticked there
 * goes up. Detach asks first, and the folder can be attached again.
 *
 * @module
 */

import { useEffect, useId, useRef, useState } from "react";
import type { Attached, Local } from "../../../app/albums/local.ts";
import { OldMove } from "../folders.tsx";
import { PICTURE_WORDS as W } from "../words.ts";
import { changeLocal, media } from "./model.ts";
import { useScreen } from "./screen.ts";
import { WORKSPACE_WORDS } from "./words.ts";

const FOLDERS = WORKSPACE_WORDS.foldersScreen;

/** Folders: the folders of this machine attached to the page, and one more picked. */
export const Add = ({
  album,
  onBack,
  onDone,
}: {
  readonly album: string;
  readonly onBack: () => void;
  readonly onDone: (said?: string) => void;
}) => {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [folders, setFolders] = useState<readonly Attached[]>();
  const [waits, setWaits] = useState<readonly string[] | null>(null);
  const heading = useScreen(onBack);
  const pickButton = useRef<HTMLButtonElement>(null);
  const [asked, setAsked] = useState(0);
  // The folder Detach asks about, and the last one detached, with its settings, to put back.
  const [asking, setAsking] = useState<string>();
  const [gone, setGone] = useState<{ folder: Attached; at: number }>();
  // Another album's question, undo and failure are not this one's.
  const [of, setOf] = useState(album);
  if (of !== album) {
    setOf(album);
    setAsking(undefined);
    setGone(undefined);
    setError(undefined);
  }
  // Escape in the question keeps the folder, before the screen's own Escape steps back.
  const askRef = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    const ask = askRef.current;
    if (!ask) return;
    const keep = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setAsking(undefined);
    };
    ask.addEventListener("keydown", keep);
    return () => ask.removeEventListener("keydown", keep);
    // The question's box is a new one each time it opens.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- as above
  }, [asking]);
  useEffect(() => {
    let live = true;
    media<{ local: Local; waits?: readonly string[] | null }>("/local", undefined)
      .then(({ local, waits: old }) => {
        /* v8 ignore next -- the answer after the screen was left */
        if (!live) return undefined;
        setFolders(local.albums[album] ?? []);
        setWaits(old ?? null);
        return undefined;
      })
      .catch((e: unknown) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- read again after a change
  }, [album, asked]);
  /** Makes one change, says so once it is made, and answers whether it was. */
  const changing = async (change: () => Promise<boolean>, said: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setError(undefined);
    try {
      if (!(await change())) return false;
      onDone(said);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
      setAsked((n) => n + 1);
    }
  };
  const pick = () =>
    changing(async () => {
      const { paths } = await media<{ paths: string[] }>("/pick-folders", {});
      // Nothing picked, or only folders attached already: nothing to write or to say.
      if (!paths.some((path) => !(folders ?? []).some((f) => f.path === path))) return false;
      await changeLocal((local) => ({
        ...local,
        albums: {
          ...local.albums,
          [album]: [
            ...(local.albums[album] ?? []),
            ...paths
              .filter((path) => !(local.albums[album] ?? []).some((f) => f.path === path))
              .map((path) => ({ path })),
          ],
        },
      }));
      return true;
    }, W.attached);
  const detach = (path: string) =>
    changing(async () => {
      setAsking(undefined);
      let left: { folder: Attached; at: number } | undefined;
      await changeLocal((local) => {
        const own = local.albums[album] ?? [];
        const at = own.findIndex((f) => f.path === path);
        left = at >= 0 ? { folder: own[at] as Attached, at } : undefined;
        return {
          ...local,
          albums: { ...local.albums, [album]: own.filter((f) => f.path !== path) },
        };
      });
      // Offered back only once it is detached: a write refused leaves it attached.
      setGone(left);
      // Its button goes: the focus waits on Pick a folder.
      pickButton.current?.focus();
      return true;
    }, W.detached(path));
  /** Attaches the last folder detached again, where it was, with every setting it had. */
  const reattach = (back: { folder: Attached; at: number }) =>
    changing(async () => {
      await changeLocal((local) => {
        const own = (local.albums[album] ?? []).filter((f) => f.path !== back.folder.path);
        return {
          ...local,
          albums: { ...local.albums, [album]: own.toSpliced(back.at, 0, back.folder) },
        };
      });
      // The offer goes once the folder is back: a write refused keeps it, to try again.
      setGone(undefined);
      return true;
    }, W.reattached(back.folder.path));
  const hid = useId();
  return (
    <section className="pic-add" aria-labelledby={hid}>
      <h3 id={hid} className="live-head" tabIndex={-1} ref={heading}>
        {FOLDERS.head}
      </h3>
      <p className="quiet">{FOLDERS.how}</p>
      {waits?.length ? (
        <OldMove
          waits={waits}
          onMoved={(said) => {
            onDone(said);
            setAsked((n) => n + 1);
          }}
        />
      ) : null}
      {folders === undefined ? null : folders.length ? (
        <ul className="live-lines" aria-label={W.folders}>
          {folders.map(({ path: f }) => (
            <li key={f} className="live-line pic-folder">
              <span className="pic-path">{f}</span>
              <button
                type="button"
                className="action"
                aria-label={W.detachOf(f)}
                aria-disabled={busy}
                aria-expanded={asking === f}
                onClick={() => setAsking(asking === f ? undefined : f)}
              >
                {W.detach}
              </button>
              {asking === f ? (
                <fieldset className="live-ask" ref={askRef}>
                  <legend>{W.detachAsk(f)}</legend>
                  <div className="live-actions">
                    <button
                      type="button"
                      className="action"
                      data-danger=""
                      aria-disabled={busy}
                      onClick={() => void detach(f)}
                    >
                      {W.detach}
                    </button>
                    <button
                      type="button"
                      className="action"
                      // oxlint-disable-next-line jsx-a11y/no-autofocus -- the question opens to be answered
                      autoFocus
                      onClick={() => setAsking(undefined)}
                    >
                      {W.keepFolder}
                    </button>
                  </div>
                </fieldset>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="quiet">{W.noFolders}</p>
      )}
      {gone ? (
        <p className="pic-undo">
          {W.detached(gone.folder.path)}{" "}
          <button
            type="button"
            className="action"
            aria-disabled={busy}
            onClick={() => void reattach(gone)}
          >
            {W.undoDetach(gone.folder.path)}
          </button>
        </p>
      ) : null}
      <button
        type="button"
        className="action"
        data-primary
        ref={pickButton}
        // An old settings move waiting blocks the write: no folder is asked for until it is made.
        aria-disabled={busy || Boolean(waits?.length)}
        onClick={() => {
          if (!waits?.length) void pick();
        }}
      >
        {W.pickFolder}
      </button>
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
};
