// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Settings' Location history: the Timeline exports and GPX files that Places and times reads,
 * each with the dates it covers or why it can't be read. A file is chosen with the Mac's picker,
 * or its path pasted elsewhere; each change is written to the tool's settings at once.
 *
 * @module
 */

import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { changeLocal, media } from "../pictures/model.ts";
import { HISTORY_WORDS as W } from "../words.ts";

/** One file, as the timeline route reads it. */
type TimelineFile =
  | {
      readonly path: string;
      readonly name: string;
      readonly points: number;
      readonly from: number;
      readonly to: number;
    }
  | { readonly path: string; readonly name: string; readonly problem: string };

/** A month and year, such as "Mar 2019". */
const monthOf = (ms: number): string =>
  new Date(ms).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

/** The settings' list of files as `change` makes it. */
const writeFiles = (change: (files: readonly string[]) => string[]): Promise<void> =>
  changeLocal((local) => ({ ...local, timeline: change(local.timeline) }));

/** The Location history screen. */
export const LocationHistory = () => {
  const [read, setRead] = useState<{ files: TimelineFile[]; picker: boolean }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [typed, setTyped] = useState("");
  const id = useId();
  // Whether the screen is still shown: an answer that comes after it closes is let go.
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const again = useCallback(
    (): Promise<void> =>
      media<{ files: TimelineFile[]; picker: boolean }>("/timeline", undefined)
        .then((got) => {
          if (live.current) setRead(got);
          return undefined;
        })
        .catch((e: unknown) => {
          if (live.current) setError((e as Error).message);
        }),
    [],
  );
  useEffect(() => {
    void again();
  }, [again]);

  /** Runs a change, then reads the files again: busy until the list is the new one. */
  const doing = (what: () => Promise<void>): void => {
    setBusy(true);
    setError(undefined);
    what()
      .then(again)
      .catch((e: unknown) => {
        if (live.current) setError((e as Error).message);
      })
      .finally(() => {
        if (live.current) setBusy(false);
      });
  };
  /** Opens the picker: the file chosen takes the place of `replacing`, or joins the list. */
  const choose = (replacing?: string): void =>
    doing(async () => {
      const picked = await media<{ path?: string }>("/timeline/pick", {});
      const { path } = picked;
      if (path === undefined) return;
      await writeFiles((files) =>
        replacing === undefined
          ? [...files.filter((f) => f !== path), path]
          : files
              .map((f) => (f === replacing ? path : f))
              .filter((f, i, all) => all.indexOf(f) === i),
      );
    });
  const add = (e: FormEvent): void => {
    e.preventDefault();
    const path = typed.trim();
    if (!path) return;
    doing(async () => {
      await writeFiles((files) => [...files.filter((f) => f !== path), path]);
      if (live.current) setTyped("");
    });
  };

  const files = read?.files ?? [];
  /** A file's name, with its folder's when another file has the same name. */
  const shown = (f: TimelineFile): string => {
    if (files.filter((o) => o.name === f.name).length < 2) return f.name;
    // A path with no folder (a bare file name) has none to say.
    const folder = f.path.slice(0, Math.max(f.path.lastIndexOf("/"), 0));
    return `${f.name} (${folder.slice(folder.lastIndexOf("/") + 1) || "/"})`;
  };
  return (
    <div className="lh" aria-busy={busy || read === undefined}>
      <p className="quiet">{W.says}</p>
      {read === undefined && !error ? <p className="quiet">{W.reading}</p> : null}
      {read && !files.length ? <p>{W.none}</p> : null}
      {files.length ? (
        <ul className="lh-files" aria-label={W.files}>
          {files.map((f) => (
            <li key={f.path}>
              <span className="lh-name">{shown(f)}</span>
              <span className="quiet">
                {"problem" in f
                  ? W.unread(f.problem)
                  : W.covers(monthOf(f.from), monthOf(f.to), f.points)}
              </span>
              <span className="pic-actions">
                {read?.picker ? (
                  <button
                    type="button"
                    className="action"
                    aria-label={W.replaceOf(shown(f))}
                    disabled={busy}
                    onClick={() => choose(f.path)}
                  >
                    {W.replace}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="action"
                  aria-label={W.removeOf(shown(f))}
                  disabled={busy}
                  onClick={() => doing(() => writeFiles((all) => all.filter((p) => p !== f.path)))}
                >
                  {W.remove}
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {read?.picker ? (
        <button
          type="button"
          className="action"
          data-primary={files.length ? undefined : true}
          disabled={busy}
          onClick={() => choose()}
        >
          {files.length ? W.another : W.choose}
        </button>
      ) : read ? (
        <form onSubmit={add} className="lh-typed">
          <div className="field">
            <label htmlFor={id}>{W.path}</label>
            <input
              id={id}
              value={typed}
              placeholder="~/Downloads/Timeline.json"
              aria-describedby={`${id}-help`}
              onChange={(e) => setTyped(e.target.value)}
            />
            <p id={`${id}-help`} className="field-help">
              {W.pathHelp}
            </p>
          </div>
          <button type="submit" className="action" disabled={busy || !typed.trim()}>
            {W.add}
          </button>
        </form>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
};
