// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The left column: the album open, picked from a drop-down of every album by section, then its
 * cover, kind, Sync, folders and status counts. Folded, it is a narrow rail.
 *
 * @module
 */

import { type SyntheticEvent, useMemo, useState } from "react";
import { type AlbumRow, cloudThumbUrl, SECTIONS, type SectionId } from "../api.ts";
import { CloudPanel } from "../Cloud.tsx";
import { useShell } from "../shell/context.ts";
import { Section } from "../shared/Section.tsx";
import { useAlbum, useAlbums, useMedia, statusOf } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import { GROUPS, label } from "../model.ts";

/** Hides a cover the cloud has no copy of to show (a host not reached, a copy not made). */
const hide = (e: SyntheticEvent<HTMLImageElement>): void => {
  e.currentTarget.hidden = true;
};

/** Each section of the drop-down, in words. */
export const SECTION_WORDS: Readonly<Record<SectionId, string>> = {
  albums: "Albums",
  galleries: "Client galleries",
  projects: "Projects",
  recipes: "Recipes",
  posts: "Posts",
  research: "Research and talks",
  local: "Local only",
};

/** The albums by section, those matching the words only. */
const bySection = (rows: readonly AlbumRow[], words: string) => {
  const find = words.trim().toLowerCase();
  const shown = rows.filter(
    (r) => !find || r.title.toLowerCase().includes(find) || r.id.toLowerCase().includes(find),
  );
  return SECTIONS.map((section) => ({
    section,
    rows: shown.filter((r) => r.section === section),
  })).filter((s) => s.rows.length);
};

/** The drop-down: a search box and every album by section, each with its count. */
export const AlbumPicker = (props: { readonly onPicked?: () => void }) => {
  const albums = useAlbums();
  const [, store] = useStore((s) => s.album);
  const [words, setWords] = useState("");
  const sections = useMemo(() => bySection(albums.data?.albums ?? [], words), [albums.data, words]);
  return (
    <section className="album-picker" aria-label="Albums">
      <input
        type="search"
        aria-label="Find an album"
        placeholder="Find an album"
        value={words}
        onChange={(e) => setWords(e.target.value)}
      />
      {albums.error && <p className="problem">{albums.error.message}</p>}
      {albums.data?.problems.map((p) => (
        <p key={p} className="problem">
          {p}
        </p>
      ))}
      {sections.map(({ section, rows }) => (
        <section key={section}>
          <h2>{SECTION_WORDS[section]}</h2>
          <ul>
            {rows.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => {
                    store.openAlbum(r.id);
                    props.onPicked?.();
                  }}
                >
                  <span>{r.title}</span>
                  <small>{r.count}</small>
                  {r.attention ? <span className="attention-dot" title="Needs you" /> : null}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
};

/** The left column, open: the album's name (the drop-down), what it is, and its parts. */
export const AlbumColumn = () => {
  const [albumId] = useStore((s) => s.album);
  const [, store] = useStore((s) => s.filter);
  const [picking, setPicking] = useState(albumId === undefined);
  const album = useAlbum();
  const media = useMedia();
  const { tell } = useShell();
  const counts = useMemo(() => {
    const out = new Map<string, number>();
    for (const p of media.data?.pictures ?? []) {
      const s = statusOf(p, albumId);
      if (s) out.set(s, (out.get(s) ?? 0) + 1);
    }
    return out;
  }, [media.data, albumId]);
  const connected = album.data?.attached.find((f) => f.state === "connected")?.path;
  return (
    <nav className="album-column" aria-label="Album">
      <button
        type="button"
        className="album-name"
        aria-expanded={picking}
        onClick={() => setPicking((p) => !p)}
      >
        {album.data?.title ?? (albumId === undefined ? "Pick an album" : albumId)}
      </button>
      {picking && <AlbumPicker onPicked={() => setPicking(false)} />}
      {album.data && (
        <>
          {album.data.cover && (
            <img
              className="album-cover"
              src={cloudThumbUrl(album.data.cover)}
              alt=""
              onError={hide}
            />
          )}
          <p className="muted">
            {label(album.data.kind)} · {album.data.draft ? "Draft" : "Live"} · {album.data.count}
          </p>
          <Section id="album.status" title="Status" summary={media.data?.pictures.length}>
            <ul className="counts">
              {GROUPS.flatMap((g) => g.statuses)
                .filter((s) => counts.get(s))
                .map((s) => (
                  <li key={s}>
                    <button type="button" onClick={() => store.setFilter({ status: s })}>
                      {label(s)} <small>{counts.get(s)}</small>
                    </button>
                  </li>
                ))}
            </ul>
          </Section>
          <Section id="album.folders" title="Folders" summary={album.data.attached.length}>
            <ul className="folders">
              {album.data.attached.map((f) => (
                <li key={f.path} title={f.path} data-state={f.state}>
                  {f.path.slice(f.path.lastIndexOf("/") + 1)}{" "}
                  <small>{f.state === "connected" ? "Connected" : "Offline"}</small>
                </li>
              ))}
            </ul>
          </Section>
          <CloudPanel
            folder={connected}
            item={album.data.kind === "folder" ? "" : album.data.id}
            onTell={tell}
          />
        </>
      )}
    </nav>
  );
};

/** The left column folded: a narrow rail with the cover and how many pictures need Mark. */
export const AlbumRail = () => {
  const album = useAlbum();
  return (
    <div className="album-rail">
      {album.data?.cover && (
        <img src={cloudThumbUrl(album.data.cover)} alt={album.data.title} onError={hide} />
      )}
      {album.data?.attention ? <span className="attention">{album.data.attention}</span> : null}
    </div>
  );
};
