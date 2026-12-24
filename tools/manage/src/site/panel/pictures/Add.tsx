// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Add pictures: the folders of this machine attached to a page, the folders inside each, which of
 * their files go on it, and one more folder picked.
 *
 * @module
 */

import { useEffect, useId, useRef, useState } from "react";
import type { Attached, Local } from "../../../app/albums/local.ts";
import { Inside, type InsideChange, OldMove } from "../folders.tsx";
import { IncludeField } from "../include.tsx";
import { INCLUDE_WORDS as INCLUDE, PICTURE_WORDS as W } from "../words.ts";
import { changeLocal, media } from "./model.ts";
import { useScreen } from "./screen.ts";

/** What detaching a folder drops besides its pictures: its settings, in words. */
export const dropsOf = (f: Attached): string[] => [
  ...(f.skip.length ? [W.drops.skip(f.skip.length)] : []),
  ...(f.take?.length ? [W.drops.take(f.take.length)] : []),
  ...(f.select === undefined ? [] : [W.drops.select]),
  ...(f.skipFolders?.length ? [W.drops.skipFolders(f.skipFolders.length)] : []),
  ...(f.subfolders === false ? [W.drops.subfolders] : []),
];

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
  // The page's Include rule, and the site's default it takes when it sets none.
  const [rule, setRule] = useState<{
    gallery: boolean;
    recorded?: boolean;
    site?: string;
    select?: string;
  }>();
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
    media<{ gallery: boolean; site?: string; select?: string }>(
      `/albums/rule?${new URLSearchParams({ id: album })}`,
      undefined,
    )
      .then((r) => live && setRule(r))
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
              .map((path) => ({ path, skip: [] })),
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
  /** Sets the page's own rule in its record, or takes it off for the site's default. */
  const setPageRule = (next: string | undefined) =>
    changing(async () => {
      const look = await media<{ id: string }>("/albums/details", {
        id: album,
        set: { select: next ?? "default" },
      });
      await media<unknown>(`/cloud/${look.id}/run`, {});
      return true;
    }, INCLUDE.savedPage(next));
  /** Sets a folder's own rule over the page's, or takes it off. */
  const setFolderRule = (path: string, next: string | undefined) =>
    changing(
      async () => {
        await changeLocal((local) => ({
          ...local,
          albums: {
            ...local.albums,
            [album]: (local.albums[album] ?? []).map((f) => {
              if (f.path !== path) return f;
              const { select: _s, ...rest } = f;
              return next === undefined ? rest : Object.assign(rest, { select: next });
            }),
          },
        }));
        return true;
      },
      INCLUDE.savedFolder(path, next),
    );
  const setInside = (path: string, change: InsideChange) =>
    changing(async () => {
      await changeLocal((local) => ({
        ...local,
        albums: {
          ...local.albums,
          [album]: (local.albums[album] ?? []).map((f) => {
            if (f.path !== path) return f;
            const { subfolders: _s, skipFolders: _k, ...rest } = f;
            return Object.assign(
              rest,
              change.subfolders === false ? { subfolders: false } : {},
              change.skipFolders?.length ? { skipFolders: [...change.skipFolders] } : {},
            );
          }),
        },
      }));
      return true;
    }, W.insideSaved);
  const hid = useId();
  return (
    <section className="pic-add" aria-labelledby={hid}>
      <h3 id={hid} className="live-head" tabIndex={-1} ref={heading}>
        {W.addPictures}
      </h3>
      <p>{W.addHow}</p>
      {rule && !rule.gallery && !rule.recorded ? (
        <p className="quiet">{INCLUDE.unrecorded(rule.site as string)}</p>
      ) : null}
      {rule && !rule.gallery && rule.recorded ? (
        <IncludeField
          page
          rule={rule.select}
          above={rule.site}
          busy={busy}
          onChange={setPageRule}
        />
      ) : null}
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
          {folders.map(({ path: f, ...settings }) => (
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
                  <legend>{W.detachAsk(f, dropsOf({ path: f, ...settings }))}</legend>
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
              {open === f ? (
                <IncludeField
                  rule={settings.select}
                  above={rule?.gallery ? INCLUDE.kinds.every : (rule?.select ?? rule?.site)}
                  busy={busy}
                  onChange={(next) => setFolderRule(f, next)}
                />
              ) : null}
              {open === f ? (
                <Inside
                  folder={{ path: f, ...settings }}
                  busy={busy}
                  onChange={(change) => void setInside(f, change)}
                />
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
        aria-disabled={busy}
        onClick={() => void pick()}
      >
        {W.pickFolder}
      </button>
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
};
