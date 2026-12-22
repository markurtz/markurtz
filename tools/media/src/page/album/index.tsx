// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The left column: the album open (the switcher in the top bar changes it). At its top the cover,
 * the title, Published or Draft with how many items it has and how many are on the site, and the
 * Sync button saying what it sends; then its parts, each folding: Folders, Details, Links (a
 * client gallery's) and Maintenance, with Delete album at the foot. Folded, it is a narrow rail:
 * the cover, Sync, and how many pictures need attention.
 *
 * @module
 */

import { Fragment, useMemo, useState } from "react";
import { type Album, cloudThumbUrl, type Picture } from "../api.ts";
import { Empty } from "../shared/Empty.tsx";
import { Truncate } from "../shared/Tip.tsx";
import { locationOf } from "../filters/states.ts";
import { useAlbum, useMedia } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import { SyncButton } from "../sync/index.tsx";
import { Details, Links, Maintenance } from "./Details.tsx";
import { DeleteDialog } from "./dialogs.tsx";
import { Folders } from "./Folders.tsx";
import { hide } from "./Switcher.tsx";
import "./album.css";

export { AlbumSwitcher, SECTION_WORDS } from "./Switcher.tsx";

/**
 * How many items an album has, and how many have a copy on the site, whatever the next Sync does
 * with them: "37 items, 1 on the site".
 */
export const itemsLine = (pictures: readonly Picture[], checked = true): string => {
  const items = `${pictures.length.toLocaleString("en-US")} ${pictures.length === 1 ? "item" : "items"}`;
  // Unchecked, what is on the site isn't known.
  if (!checked) return items;
  const site = pictures.filter((p) => locationOf(p) !== "mac").length;
  return `${items}, ${site.toLocaleString("en-US")} on the site`;
};

/** Delete album, at the foot of the column. */
const DeleteAlbum = ({ album }: { readonly album: Album }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="album-delete">
      <button type="button" className="btn btn--ghost btn--sm danger" onClick={() => setOpen(true)}>
        Delete album…
      </button>
      {open && <DeleteDialog album={album} onClose={() => setOpen(false)} />}
    </div>
  );
};

/** The album's head: cover, title, whether it is published, and how many items. */
const Head = ({ album }: { readonly album: Album }) => {
  const media = useMedia();
  const line = useMemo(
    () =>
      media.data
        ? itemsLine(media.data.pictures, media.data.unchecked === undefined)
        : `${album.count} on the site`,
    [media.data, album.count],
  );
  // Public or client, and Published or Draft, belong to the album, never to a picture.
  const kind = album.kind === "gallery" ? "Client gallery" : `Public ${album.kind}`;
  return (
    <header className="album-head">
      {album.cover ? (
        <img
          // A new cover is a new picture: one that failed before stays hidden only for itself.
          key={cloudThumbUrl(album.cover)}
          className="album-cover"
          src={cloudThumbUrl(album.cover)}
          alt=""
          onError={hide}
        />
      ) : (
        <span className="album-cover no-cover" aria-hidden="true" />
      )}
      <h1 className="album-title">
        <Truncate text={album.title} />
      </h1>
      <p className="album-meta">
        <span className="pill kind">{kind}</span>
        <span className="pill" data-status={album.draft ? "draft" : "published"}>
          {album.draft ? "Draft" : "Published"}
        </span>
        <span>{line}</span>
      </p>
    </header>
  );
};

/** The left column, open: the album and its parts. */
export const AlbumColumn = () => {
  const [albumId] = useStore((s) => s.album);
  const album = useAlbum();
  const a = album.data;
  return (
    <nav className="album-column" aria-label="Album">
      {albumId === undefined && <Empty title="No album open.">Choose one at the top.</Empty>}
      {album.error && <p className="callout problem">{album.error.message}</p>}
      {a && (
        // Each album's parts start afresh: a form half filled for one never shows for another.
        <Fragment key={a.id}>
          <Head album={a} />
          <SyncButton />
          <Folders album={a} />
          {!a.empty && a.kind !== "gallery" && <Details album={a} />}
          {a.kind === "gallery" && <Links album={a} />}
          <Maintenance album={a} />
          {(!a.empty || a.attached.length > 0) && <DeleteAlbum album={a} />}
        </Fragment>
      )}
    </nav>
  );
};

/** The left column folded: a narrow rail with the cover, Sync, and how many need attention. */
export const AlbumRail = () => {
  const album = useAlbum();
  return (
    <div className="album-rail">
      {album.data?.cover && (
        <img
          key={cloudThumbUrl(album.data.cover)}
          src={cloudThumbUrl(album.data.cover)}
          alt={album.data.title}
          onError={hide}
        />
      )}
      <SyncButton compact />
      {album.data?.attention ? (
        <span className="attention">
          {album.data.attention}
          <span className="vh"> need attention</span>
        </span>
      ) : null}
    </div>
  );
};
