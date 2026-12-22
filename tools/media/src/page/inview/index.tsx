// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The right column with nothing selected: the album overview. On top, Needs attention: a row a
 * kind, with its count and fix, and what is wrong with the album's folders and files. Then To
 * review: the unsaved edits and suggestions, Save all edits, and edits made on the site to copy
 * into the files. Then the quick tags and paint, and In this album: Who, What, Scene, place,
 * camera and day as folded lists with counts. Clicking a row or line selects its pictures (with
 * Shift or Cmd, as well as those selected), which turns the column into their details.
 *
 * @module
 */

import { useQuery } from "@tanstack/react-query";
import { type MouseEvent, useMemo, useState } from "react";
import { answer, api } from "../api.ts";
import { SaveEdits } from "../changes/index.tsx";
import { useWaitingEdits } from "../changes/waiting.ts";
import { lastName } from "../model.ts";
import { asEdited, type Row, rowsOf } from "../panel/attention.ts";
import { AttentionRows, type OnFix } from "../panel/Attention.tsx";
import { StateCounts } from "../panel/States.tsx";
import { touchedOf } from "../select/marks.ts";
import { Section } from "../shared/Section.tsx";
import { Truncate } from "../shared/Tip.tsx";
import { useMedia, useShown } from "../store/media.ts";
import { type Store, useStore } from "../store/store.ts";
import { PaintTags, QuickTags } from "../tags/index.tsx";
import { type Line, partsOf } from "./breakdown.ts";
import "./inview.css";

/** Duplicates: pictures whose pixels another file has too. */
const DUPLICATES: Row["kind"] = {
  id: "duplicates",
  name: "Duplicates",
  help: "The same pixels in more than one file. Keep one and exclude the rest.",
};

/** How many lines a list shows before Show all. */
const FEW = 6;

/** Lines, each a button that selects its pictures. */
const Lines = (props: {
  readonly lines: readonly Line[];
  readonly store: Store;
  readonly all?: boolean;
}) => (
  <ul className="in-view-lines">
    {(props.all ? props.lines : props.lines.slice(0, FEW)).map((l) => (
      <li key={l.key}>
        <button
          type="button"
          title={l.title}
          onClick={(e: MouseEvent) =>
            props.store.select(l.ids, e.shiftKey || e.metaKey || e.ctrlKey)
          }
        >
          <Truncate text={l.words} />
          <small>{l.ids.length}</small>
        </button>
      </li>
    ))}
  </ul>
);

/** One folded list of In this album, with Show all when it is long. */
const Part = (props: {
  readonly title: string;
  readonly lines: readonly Line[];
  readonly store: Store;
}) => {
  const [all, setAll] = useState(false);
  return (
    <details className="in-view-part">
      <summary>
        {props.title} <small>{props.lines.length}</small>
      </summary>
      <Lines lines={props.lines} store={props.store} all={all} />
      {props.lines.length > FEW && (
        <button type="button" className="in-view-more" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${props.lines.length}`}
        </button>
      )}
    </details>
  );
};

/** What is wrong with the album's folders and files, which no picture shows: a line each. */
const useAlbumNotes = (): string[] => {
  const media = useMedia();
  const moved = useQuery({
    queryKey: ["moved"],
    queryFn: () => answer(api.history.moved.$get()),
  });
  const data = media.data;
  return [
    ...(data?.offline ?? []).map((f) => `Drive not connected: ${lastName(f)}`),
    ...(data?.problems ?? []).map((p) => `Can't be read: ${p}`),
    ...(data?.unsure ?? []),
    ...(moved.data?.lines ?? []).map((l) => `Couldn't carry over ${l}`),
  ];
};

/** A To review row: its name, its count, selecting its pictures. */
const ReviewRow = (props: {
  readonly name: string;
  readonly ids: readonly string[];
  readonly store: Store;
  readonly mark: string;
}) => (
  <li>
    <span className={`attention-mark ${props.mark}`} aria-hidden="true" />
    <button type="button" className="row-name" onClick={() => props.store.select(props.ids)}>
      <span className="truncate">{props.name}</span>
      <small>{props.ids.length}</small>
    </button>
  </li>
);

/** To review: the album's unsaved edits and suggestions, Save all edits, and site edits to copy. */
const ToReview = (props: { readonly store: Store }) => {
  const shown = useShown();
  const [changes] = useStore((s) => s.changes);
  const [album] = useStore((s) => s.album);
  const waiting = useWaitingEdits();
  const touched = useMemo(() => touchedOf(changes, shown), [changes, shown]);
  const edited = shown.filter((p) => touched.get(p.id)?.changed).map((p) => p.id);
  const suggested = shown.filter((p) => touched.get(p.id)?.suggestion).map((p) => p.id);
  const elsewhere = changes.filter((c) => c.album !== undefined && c.album !== album).length;
  const offered = waiting.here.filter((c) => !changes.some((x) => x.id === c.id));
  const empty = !changes.length && !(waiting.waiting.data?.length ?? 0);
  return (
    <Section id="overview.review" title="To review">
      {empty && <p className="muted">No unsaved edits or suggestions.</p>}
      <ul className="attention">
        {edited.length > 0 && (
          <ReviewRow name="Unsaved edits" ids={edited} store={props.store} mark="edit" />
        )}
        {suggested.length > 0 && (
          <ReviewRow name="Suggestions" ids={suggested} store={props.store} mark="spark" />
        )}
      </ul>
      {elsewhere > 0 && (
        <p className="muted">
          Also saves {elsewhere} {elsewhere === 1 ? "edit" : "edits"} in other albums.
        </p>
      )}
      {changes.length > 0 && (
        <div>
          <SaveEdits name="Save all edits…" />
        </div>
      )}
      {(waiting.waiting.data?.length ?? 0) > 0 && (
        <div className="site-edits">
          <p>
            <strong>Site edits not in files</strong> <small>{waiting.waiting.data?.length}</small>
          </p>
          <p className="muted">
            Copies edits made on the site into your files once their drive is connected.
          </p>
          {offered.length > 0 && (
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => {
                for (const c of offered) props.store.addChange(c);
              }}
            >
              Copy site edits to files
            </button>
          )}
          {waiting.here.length > offered.length && (
            <p className="muted">{waiting.here.length - offered.length} copied to Unsaved edits.</p>
          )}
          {waiting.away > 0 && <p className="muted">{waiting.away} wait for their drive.</p>}
        </div>
      )}
      {waiting.waiting.error && <p className="problem">{waiting.waiting.error.message}</p>}
      {waiting.error && <p className="problem">{waiting.error.message}</p>}
    </Section>
  );
};

/** The album overview, for the right column with nothing selected. */
export const AlbumOverview = (props: { readonly onFix: OnFix }) => {
  const shown = useShown();
  const media = useMedia();
  const [album, store] = useStore((s) => s.album);
  const [changes] = useStore((s) => s.changes);
  const duplicates = media.data?.duplicates;
  const rows = useMemo(() => {
    const own = rowsOf(asEdited(shown, changes), album);
    // Duplicates are about files, not one picture: each set's pictures in view, as one row.
    const files = new Set((duplicates ?? []).flatMap((d) => d.files));
    const ids = shown.filter((p) => p.stack?.files.some((f) => files.has(f.file))).map((p) => p.id);
    return ids.length ? [...own, { kind: DUPLICATES, ids }] : own;
  }, [shown, changes, album, duplicates]);
  const parts = useMemo(() => partsOf(shown), [shown]);
  const notes = useAlbumNotes();
  if (album === undefined)
    return (
      <section className="in-view" aria-label="Album overview">
        <h2 className="column-title">Album overview</h2>
        <p className="muted">No album open.</p>
      </section>
    );
  const all = media.data?.pictures.length ?? 0;
  return (
    <section className="in-view" aria-label="Album overview">
      <h2 className="column-title">Album overview</h2>
      <p className="muted">
        {shown.length === all
          ? `${all} ${all === 1 ? "picture" : "pictures"}`
          : `${shown.length} of ${all} shown`}
        . Click a row to select them.
      </p>
      <StateCounts pictures={shown} album={album} />
      <Section
        id="overview.needs"
        title="Needs attention"
        {...(rows.length ? { summary: rows.length } : {})}
      >
        {rows.length > 0 ? (
          <AttentionRows rows={rows} onFix={props.onFix} />
        ) : (
          <p className="muted">Nothing shown needs attention.</p>
        )}
        {notes.length > 0 && (
          <ul className="album-notes" aria-label="About the album's files">
            {notes.map((n) => (
              <li key={n}>
                <Truncate text={n} />
              </li>
            ))}
          </ul>
        )}
      </Section>
      <ToReview store={store} />
      <Section id="overview.tags" title="Tags">
        <QuickTags />
        <PaintTags />
      </Section>
      <Section id="overview.album" title="In this album">
        {parts.map((p) => (
          <Part key={p.key} title={p.title} lines={p.lines} store={store} />
        ))}
      </Section>
    </section>
  );
};
