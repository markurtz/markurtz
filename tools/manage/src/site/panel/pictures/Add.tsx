// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Add pictures: the folders of this machine attached to a page, the folders inside each, and one
 * more folder picked. Every file in them is listed for the page; which go is ticked on Choose.
 *
 * @module
 */

import { useEffect, useId, useRef, useState } from "react";
import type { Attached, Local } from "../../../app/albums/local.ts";
import { Inside, OldMove } from "../folders.tsx";
import { PICTURE_WORDS as W } from "../words.ts";
import { changeLocal, media } from "./model.ts";
import { useScreen } from "./screen.ts";

/** Add pictures: the folders of this machine's attached to the page, and one more picked. */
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
  // The folder whose settings are open, by its path.
  const [open, setOpen] = useState<string>();
  const heading = useScreen(onBack);
  const pickButton = useRef<HTMLButtonElement>(null);
  const [asked, setAsked] = useState(0);
  // The folder Detach asks about, and the last one detached, with its settings, to put back.
  const [asking, setAsking] = useState<string>();
  const [gone, setGone] = useState<{ folder: Attached; at: number }>();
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
  /** Runs a change of the settings in use, then reads the folders again. */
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
      if (!paths.length) return false;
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
      await changeLocal((local) => {
        const own = local.albums[album] ?? [];
        const at = own.findIndex((f) => f.path === path);
        if (at >= 0) setGone({ folder: own[at] as Attached, at });
        return {
          ...local,
          albums: { ...local.albums, [album]: own.filter((f) => f.path !== path) },
        };
      });
      // Its button goes: the focus waits on Pick a folder.
      pickButton.current?.focus();
      return true;
    }, W.detached(path));
  /** Attaches the last folder detached again, where it was, with every setting it had. */
  const reattach = (back: { folder: Attached; at: number }) =>
    changing(async () => {
      setGone(undefined);
      await changeLocal((local) => {
        const own = (local.albums[album] ?? []).filter((f) => f.path !== back.folder.path);
        return {
          ...local,
          albums: { ...local.albums, [album]: own.toSpliced(back.at, 0, back.folder) },
        };
      });
      return true;
    }, W.reattached(back.folder.path));
  const hid = useId();
  return (
    <section className="pic-add" aria-labelledby={hid}>
      <h3 id={hid} className="live-head" tabIndex={-1} ref={heading}>
        {W.addPictures}
      </h3>
      <p>{W.addHow}</p>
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
                aria-expanded={open === f}
                aria-label={W.insideFor(f)}
                onClick={() => setOpen(open === f ? undefined : f)}
              >
                {W.inside}
              </button>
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
              {open === f ? <Inside folder={{ path: f }} /> : null}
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
        aria-disabled={busy}
        onClick={() => void pick()}
      >
        {W.pickFolder}
      </button>
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
};
