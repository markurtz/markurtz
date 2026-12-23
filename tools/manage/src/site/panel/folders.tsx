// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The folders inside an attached folder, on Add pictures: whether they go with it, and a box for
 * each, with how many files it holds. A folder attached by itself goes where it says, so it shows
 * its albums instead of a box. A drive that isn't plugged in has nothing to show.
 *
 * @module
 */

import { type CSSProperties, useEffect, useState } from "react";
import type { Attached } from "../../app/albums/local.ts";
import type { FolderTree, Subfolder } from "../../app/albums/types.ts";
import { MEDIA_API, readJson } from "./api.ts";
import { PICTURE_WORDS as W } from "./words.ts";

/** Whether a folder beneath is left out: by its own path, or by a folder above it. */
export const leftOut = (path: string, skipFolders: readonly string[]): boolean =>
  skipFolders.some((x) => path === x || path.startsWith(`${x}/`));

/**
 * The folders left out once one beneath is turned on or off: turning a folder on takes it and
 * those beneath it off the list.
 */
export const skipWith = (
  skipFolders: readonly string[],
  path: string,
  on: boolean,
): readonly string[] => {
  const rest = skipFolders.filter((x) => x !== path && !x.startsWith(`${path}/`));
  return on ? rest : [...rest, path];
};

/** A folder's settings as they change here: the folders inside, and those left out. */
export type InsideChange = Pick<Attached, "subfolders" | "skipFolders">;

/** The folders inside one attached folder. */
export const Inside = ({
  folder,
  busy,
  onChange,
}: {
  readonly folder: Attached;
  readonly busy: boolean;
  readonly onChange: (change: InsideChange) => void;
}) => {
  const [tree, setTree] = useState<FolderTree | { error: string }>();
  useEffect(() => {
    let live = true;
    readJson<FolderTree>(
      `/albums/tree?${new URLSearchParams({ path: folder.path })}`,
      undefined,
      MEDIA_API,
    )
      .then((t) => live && setTree(t))
      .catch((e: unknown) => live && setTree({ error: (e as Error).message }));
    return () => {
      live = false;
    };
  }, [folder.path]);
  if (!tree) return <p className="quiet">{W.readingInside}</p>;
  if ("error" in tree) return <p role="alert">{tree.error}</p>;
  if (tree.offline) return <p className="quiet">{W.unplugged}</p>;
  const skip = folder.skipFolders ?? [];
  const taken = folder.subfolders !== false;
  const toggle = (s: Subfolder, on: boolean): void => {
    if (!busy) onChange({ subfolders: true, skipFolders: [...skipWith(skip, s.path, on)] });
  };
  return (
    <div className="pic-inside">
      <label className="pic-check">
        <input
          type="checkbox"
          checked={taken}
          aria-disabled={busy}
          onChange={(e) => {
            if (!busy) onChange({ subfolders: e.target.checked, skipFolders: [...skip] });
          }}
        />
        {W.takeInside}
      </label>
      {!taken ? null : tree.subfolders.length ? (
        <ul className="pic-tree" aria-label={W.insideOf(folder.path)}>
          {tree.subfolders.map((s) => {
            const name = s.path.split("/").at(-1) as string;
            const depth = { "--depth": s.path.split("/").length - 1 } as CSSProperties;
            // Left out by a folder above it: that folder's box changes it.
            const above = skip.some((x) => s.path.startsWith(`${x}/`));
            return (
              <li key={s.path} style={depth}>
                {s.attached ? (
                  <span className="quiet">{W.goesBy(name, s.attached)}</span>
                ) : (
                  <label className="pic-check">
                    <input
                      type="checkbox"
                      checked={!leftOut(s.path, skip)}
                      disabled={above}
                      aria-disabled={busy}
                      onChange={(e) => toggle(s, e.target.checked)}
                    />
                    {W.insideLine(name, s.files)}
                  </label>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="quiet">{W.noInside}</p>
      )}
    </div>
  );
};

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
        <>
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
          <button type="button" className="action" onClick={() => setSure(false)}>
            {W.keepWaiting}
          </button>
        </>
      ) : (
        <button type="button" className="action" onClick={() => setSure(true)}>
          {W.moveWithout}
        </button>
      )}
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
};
