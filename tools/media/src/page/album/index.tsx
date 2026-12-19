// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The left column: the album open. Its name opens the drop-down of every album; under it the
 * cover, what it is, and Sync with a line saying what it would do; then its parts, each folding:
 * Status (each count filters the middle), Folders, Details, Links (a client gallery's) and
 * Upkeep, with Delete at the foot. Folded, it is a narrow rail: the cover, Sync, and how many
 * pictures need you.
 *
 * @module
 */

import { useMemo, useState } from "react";
import { type Album, type AlbumId, cloudThumbUrl, type Picture } from "../api.ts";
import { label } from "../model.ts";
import { Section } from "../shared/Section.tsx";
import { locationOf, syncOf } from "../filters/states.ts";
import { refersTo, useAlbum, useMedia } from "../store/media.ts";
import { type Filter, NO_FILTER, type State, useStore } from "../store/store.ts";
import { SyncButton } from "../sync/index.tsx";
import { Details, Links, Upkeep } from "./Details.tsx";
import { DeleteDialog } from "./dialogs.tsx";
import { Folders } from "./Folders.tsx";
import { AlbumPicker, hide } from "./Picker.tsx";
import "./album.css";

export { AlbumPicker, SECTION_WORDS } from "./Picker.tsx";

/** One line of Status: its name, how many, and the filter it sets. */
interface StatusLine {
  readonly key: string;
  readonly name: string;
  readonly count: number;
  readonly filter: Partial<Filter>;
}

/** A Status line's filter: the pictures with this value of one facet. */
const withValue = (facet: string, value: string): Partial<Filter> => ({
  values: { [facet]: [value] },
});

/** The Status lines of an album's pictures, those with none left out (but the total). */
export const statusLines = (
  pictures: readonly Picture[],
  album: AlbumId | undefined,
  changes: State["changes"],
  checked = true,
): StatusLine[] => {
  const of = (test: (p: Picture) => boolean) => pictures.filter(test);
  const changed = of((p) => changes.some((c) => c.targets.some((t) => refersTo(t.ref, p))));
  const pending = of((p) => syncOf(p, album, checked) === "pending").length;
  const blocked = of((p) => syncOf(p, album, checked) === "blocked").length;
  const siteOnly = of((p) => locationOf(p) === "site").length;
  const lines: StatusLine[] = [
    {
      key: "next",
      name: "Changing at next Sync",
      count: pending,
      filter: withValue("sync", "pending"),
    },
    {
      key: "blocked",
      name: "Blocked",
      count: blocked,
      filter: withValue("sync", "blocked"),
    },
    {
      key: "site-only",
      name: "Site only",
      count: siteOnly,
      filter: withValue("location", "site"),
    },
    {
      key: "changes",
      name: "Unsaved edits",
      count: changed.length,
      filter: { only: changed.map((p) => p.id) },
    },
  ];
  return [
    ...lines.filter((l) => l.count > 0),
    { key: "all", name: "All", count: pictures.length, filter: NO_FILTER },
  ];
};

/** The album's Status: a line per count, each filtering the middle to its pictures. */
const Status = () => {
  const media = useMedia();
  const [album] = useStore((s) => s.album);
  const [changes, store] = useStore((s) => s.changes);
  const lines = useMemo(
    () => statusLines(media.data?.pictures ?? [], album, changes, !media.data?.unchecked),
    [media.data, album, changes],
  );
  return (
    <Section id="album.status" title="Status" summary={media.data?.pictures.length}>
      <ul className="counts">
        {lines.map((l) => (
          <li key={l.key}>
            <button
              type="button"
              onClick={() => (l.key === "all" ? store.clearFilter() : store.setFilter(l.filter))}
            >
              {l.name} <small>{l.count}</small>
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
};

/** What the album is: "Album · Live · 42". */
const kindLine = (a: Album): string =>
  `${label(a.kind)} · ${a.draft ? "Draft" : "Live"} · ${a.count}`;

/** Delete, at the foot of the album. */
const DeleteAlbum = ({ album }: { readonly album: Album }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="album-delete">
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(true)}>
        Delete…
      </button>
      {open && <DeleteDialog album={album} onClose={() => setOpen(false)} />}
    </div>
  );
};

/** The left column, open: the album's name (the drop-down), what it is, and its parts. */
export const AlbumColumn = () => {
  const [albumId] = useStore((s) => s.album);
  const album = useAlbum();
  const [picking, setPicking] = useState(albumId === undefined);
  const a = album.data;
  return (
    <nav className="album-column" aria-label="Album">
      <button
        type="button"
        className="album-name"
        aria-expanded={picking || album.isError}
        onClick={() => setPicking((p) => !p)}
      >
        {a?.title ?? (albumId === undefined ? "Pick an album" : albumId)}
      </button>
      {(picking || album.isError) && <AlbumPicker onPicked={() => setPicking(false)} />}
      {a && (
        <>
          {a.cover && (
            <img className="album-cover" src={cloudThumbUrl(a.cover)} alt="" onError={hide} />
          )}
          <p className="muted">{kindLine(a)}</p>
          <SyncButton />
          <Status />
          <Folders album={a} />
          {!a.empty && a.kind !== "gallery" && <Details album={a} />}
          {a.kind === "gallery" && <Links album={a} />}
          <Upkeep album={a} />
          {(!a.empty || a.attached.length > 0) && <DeleteAlbum album={a} />}
        </>
      )}
    </nav>
  );
};

/** The left column folded: a narrow rail with the cover, Sync, and how many pictures need you. */
export const AlbumRail = () => {
  const album = useAlbum();
  return (
    <div className="album-rail">
      {album.data?.cover && (
        <img src={cloudThumbUrl(album.data.cover)} alt={album.data.title} onError={hide} />
      )}
      <SyncButton compact />
      {album.data?.attention ? (
        <span className="attention" title="Needs you">
          {album.data.attention}
        </span>
      ) : null}
    </div>
  );
};
