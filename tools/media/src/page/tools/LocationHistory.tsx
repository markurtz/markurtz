// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Location history: the Google Maps Timeline export (or GPX file) places and time zones are
 * suggested from. Settings shows each file with the dates it covers and how many points it holds,
 * or why it can't be read, with Replace and Remove; Choose a file opens the Mac's own picker. Where
 * a place is wanted and no file is set, {@link AddLocationHistory} offers the same picker in place.
 *
 * @module
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { useLocal } from "../album/local.ts";
import { answer, api } from "../api.ts";
import { countText } from "../shared/Progress.tsx";
import { Truncate } from "../shared/Tip.tsx";

/** What the location history files hold, and whether this system has a file picker. */
export const useTimeline = () =>
  useQuery({ queryKey: ["timeline"], queryFn: () => answer(api.timeline.$get()) });

/** A month and year, such as "Mar 2019". */
const monthOf = (ms: number): string =>
  new Date(ms).toLocaleDateString("en-US", { month: "short", year: "numeric" });

/** The dates a file covers: "Mar 2019 to Dec 2026", or one month alone. */
export const spanText = (from: number, to: number): string => {
  const [a, b] = [monthOf(from), monthOf(to)];
  return a === b ? a : `${a} to ${b}`;
};

/**
 * Choosing, replacing and removing location history files: each change is written to the local
 * settings at once, then the files are read again.
 */
export const useTimelineFiles = () => {
  const { read, save } = useLocal();
  const queries = useQueryClient();
  const reread = (): void => void queries.invalidateQueries({ queryKey: ["timeline"] });
  /** Writes the settings' list of files as `change` makes it. */
  const write = (change: (files: readonly string[]) => string[]): Promise<unknown> =>
    save.mutateAsync((was) => ({ ...was, timeline: change(was.timeline) }), { onSuccess: reread });
  const choose = useMutation({
    /** Opens the picker; the file chosen takes the place of `replacing`, or joins the list. */
    mutationFn: async (replacing?: string) => {
      const picked = await answer(api.timeline.pick.$post());
      if (!("path" in picked)) return;
      const { path } = picked;
      await write((files) =>
        replacing === undefined
          ? [...files.filter((f) => f !== path), path]
          : files
              .map((f) => (f === replacing ? path : f))
              .filter((f, i, all) => all.indexOf(f) === i),
      );
    },
  });
  return {
    /** Whether the settings are read, so a change can be written. */
    ready: read.data !== undefined,
    choose,
    add: (path: string) => write((files) => [...files.filter((f) => f !== path), path]),
    remove: (path: string) => write((files) => files.filter((f) => f !== path)),
    /** Why the last change couldn't be written. */
    error: save.error ?? choose.error,
  };
};

/** A path typed in by hand, where there is no picker (off a Mac). */
const TypedPath = (props: { readonly onAdd: (path: string) => Promise<unknown> }) => {
  const [path, setPath] = useState("");
  const id = useId();
  const add = (e: FormEvent): void => {
    e.preventDefault();
    const typed = path.trim();
    if (typed)
      void props.onAdd(typed).then(
        () => setPath(""),
        () => undefined,
      );
  };
  return (
    <form className="typed-path" onSubmit={add}>
      <div className="field">
        <label className="field-label" htmlFor={id}>
          File path
        </label>
        <input
          id={id}
          aria-describedby={`${id}-help`}
          placeholder="~/Downloads/Timeline.json"
          value={path}
          onChange={(e) => setPath(e.target.value)}
        />
        <small id={`${id}-help`} className="field-help">
          There is no file picker on this system: paste the file&apos;s full path.
        </small>
      </div>
      <button type="submit" className="btn btn--sm">
        Add file
      </button>
    </form>
  );
};

/**
 * Settings' Location history: each file, what it covers, Replace and Remove; Choose a file.
 *
 * @param props.focus Whether Settings opened here, so the section takes the focus as it shows.
 */
export const LocationHistory = (props: { readonly focus?: boolean }) => {
  const heading = useRef<HTMLHeadingElement>(null);
  const { focus } = props;
  useEffect(() => {
    if (!focus) return undefined;
    // After the panel has opened, which puts the focus on its first button.
    const later = setTimeout(() => {
      heading.current?.scrollIntoView?.({ block: "start" });
      heading.current?.focus();
    });
    return () => clearTimeout(later);
  }, [focus]);
  const timeline = useTimeline();
  const files = useTimelineFiles();
  const busy = !files.ready || files.choose.isPending;
  const picker = timeline.data?.picker === true;
  const listed = timeline.data?.files ?? [];
  /** A file's name, with its folder's when another file has the same name. */
  const shownName = (f: { readonly path: string; readonly name: string }): string => {
    if (listed.filter((o) => o.name === f.name).length < 2) return f.name;
    const folder = f.path.slice(0, f.path.lastIndexOf("/"));
    return `${f.name} (${folder.slice(folder.lastIndexOf("/") + 1) || "/"})`;
  };
  return (
    <section className="settings-part" aria-labelledby="settings-location">
      <h3 id="settings-location" ref={heading} tabIndex={-1}>
        Location history
      </h3>
      <p className="muted">
        Your Google Maps Timeline export, or a GPX file. Used to suggest places and time zones for
        pictures with no GPS, and to draw your path on the map. It stays on this Mac.
      </p>
      {timeline.isPending && <p className="muted">Reading your location history…</p>}
      {timeline.error && <p className="problem">{timeline.error.message}</p>}
      {listed.length > 0 && (
        <ul className="timeline-files">
          {listed.map((f) => (
            <li key={f.path} data-problem={"problem" in f || undefined}>
              <div className="timeline-file">
                <Truncate className="timeline-name" text={shownName(f)} />
                {"problem" in f ? (
                  <small className="problem">Can&apos;t be read: {f.problem}</small>
                ) : (
                  <Truncate
                    className="muted"
                    text={`${spanText(f.from, f.to)} · ${countText(f.points)} ${f.points === 1 ? "point" : "points"}`}
                  />
                )}
              </div>
              <span className="timeline-actions">
                {picker && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    aria-label={`Replace ${shownName(f)}`}
                    disabled={busy}
                    onClick={() => files.choose.mutate(f.path)}
                  >
                    Replace…
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  aria-label={`Remove ${shownName(f)}`}
                  disabled={busy}
                  onClick={() => void files.remove(f.path).catch(() => undefined)}
                >
                  Remove
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {timeline.data &&
        (picker ? (
          <button
            type="button"
            className={listed.length ? "btn btn--ghost btn--sm" : "btn btn--sm"}
            disabled={busy}
            onClick={() => files.choose.mutate(undefined)}
          >
            {listed.length ? "Add another file…" : "Choose a file…"}
          </button>
        ) : (
          <TypedPath onAdd={files.add} />
        ))}
      {files.error && <p className="callout problem">{files.error.message}</p>}
    </section>
  );
};

/**
 * Where a place or time zone is wanted and no location history is set: a short offer to add it,
 * opening the Mac's file picker (or Settings' path box, elsewhere) in place. Nothing shows once a
 * file is set, or while that is being read.
 */
export const AddLocationHistory = () => {
  const timeline = useTimeline();
  const files = useTimelineFiles();
  if (!timeline.data || timeline.data.files.length > 0) return null;
  return (
    <div className="add-location-history">
      {timeline.data.picker ? (
        <button
          type="button"
          className="btn btn--sm"
          disabled={!files.ready || files.choose.isPending}
          onClick={() => files.choose.mutate(undefined)}
        >
          Add your location history…
        </button>
      ) : (
        <TypedPath onAdd={files.add} />
      )}
      <small className="field-help">
        Your Google Maps Timeline export helps suggest places and time zones for pictures with no
        GPS.
      </small>
      {files.error && <p className="problem">{files.error.message}</p>}
    </div>
  );
};
