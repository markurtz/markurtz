// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The album switcher, in the top bar: a button naming the album open, opening a list of every
 * album with a search box over it. The list has a section per kind of item, in the site's order
 * (Albums by year, newest first, then Client galleries, Projects, Recipes, Posts, Research and
 * talks), each with New where one can be made here. Each album is one line: its cover, its title
 * cut short with the rest on hover, a dot when it needs attention, and its year and count; its
 * menu renames, publishes or unpublishes, and deletes it. The list only ever scrolls up and down.
 *
 * @module
 */

import { type SyntheticEvent, useMemo, useRef, useState } from "react";
import { type AlbumRow, cloudThumbUrl, SECTIONS, type SectionId } from "../api.ts";
import { DIVIDER, type MenuItem, MenuButton } from "../shared/Menu.tsx";
import { Popover } from "../shared/Popover.tsx";
import { Truncate } from "../shared/Tip.tsx";
import { useAlbum, useAlbums } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import { DeleteDialog, KIND_OF, NewAlbumDialog, RenameDialog, SwitchDialog } from "./dialogs.tsx";

/** Each section of the switcher, in words. */
export const SECTION_WORDS: Readonly<Record<SectionId, string>> = {
  albums: "Albums",
  galleries: "Client galleries",
  projects: "Projects",
  recipes: "Recipes",
  posts: "Posts",
  research: "Research and talks",
};

/** The switcher's width, in pixels: wide enough for most titles, cut cleanly past it. */
export const SWITCHER_WIDTH = 400;

/** Hides a cover the cloud has no copy of to show. */
export const hide = (e: SyntheticEvent<HTMLImageElement>): void => {
  e.currentTarget.hidden = true;
};

/** The albums by section, those matching the words only. */
export const bySection = (rows: readonly AlbumRow[], words: string) => {
  const find = words.trim().toLowerCase();
  const shown = rows.filter(
    (r) => !find || r.title.toLowerCase().includes(find) || r.id.toLowerCase().includes(find),
  );
  return SECTIONS.map((section) => ({
    section,
    rows: shown.filter((r) => r.section === section),
  }));
};

/** A section's rows, the Albums by year under a small heading each. */
const byYear = (rows: readonly AlbumRow[]): [string, AlbumRow[]][] => {
  const out = new Map<string, AlbumRow[]>();
  for (const r of rows) out.set(r.year ?? "", [...(out.get(r.year ?? "") ?? []), r]);
  return [...out];
};

/**
 * What a row says at its end: its year and its count, or that nothing is sent yet. Albums are
 * filed under their year, and those not sent under Not sent yet, so they say neither again.
 */
export const rowEnd = (row: AlbumRow): string => {
  const albums = row.section === "albums";
  if (row.empty) return albums ? "" : "Not synced";
  return [albums ? "" : (row.year ?? ""), row.count.toLocaleString("en-US")]
    .filter(Boolean)
    .join(" · ");
};

/** What a row's menu has open. */
type Open = "rename" | "switch" | "delete";

/** A dialog the list asks for: New in a section, or one of a row's. */
export type Asked =
  | { readonly section: SectionId }
  | { readonly row: AlbumRow; readonly what: Open };

/** A row's menu: what can be done to the album without opening it. */
export const rowMenu = (
  row: AlbumRow,
  open: (what: Open) => void,
): (MenuItem | typeof DIVIDER)[] => {
  // An item nothing has been sent for has no record yet to rename or publish.
  const sent = !row.empty;
  const own = sent && row.kind !== "gallery";
  const items: (MenuItem | typeof DIVIDER)[] = [];
  if (own)
    items.push(
      {
        label: "Rename…",
        help: "Change its title, and its web address until files are sent.",
        onSelect: () => open("rename"),
      },
      row.draft
        ? {
            label: "Publish…",
            help: "Shows it on the site at the next deploy.",
            onSelect: () => open("switch"),
          }
        : {
            label: "Unpublish…",
            help: "Hides it at the next deploy. Nothing is deleted.",
            onSelect: () => open("switch"),
          },
    );
  if (sent || row.folders > 0) {
    if (items.length) items.push(DIVIDER);
    items.push({
      label: "Delete…",
      help: "Shows what will be deleted first.",
      danger: true,
      onSelect: () => open("delete"),
    });
  }
  return items;
};

/** One album's line: open it with a click, or its menu for the rest. */
const Row = (props: {
  readonly row: AlbumRow;
  readonly current: boolean;
  readonly onPicked: () => void;
  readonly onMenu: (row: AlbumRow, what: Open) => void;
}) => {
  const { row } = props;
  const [, store] = useStore((s) => s.album);
  const items = rowMenu(row, (what) => props.onMenu(row, what));
  return (
    <li className="album-row">
      <button
        type="button"
        className="album-open"
        aria-current={props.current || undefined}
        onClick={() => {
          store.openAlbum(row.id);
          props.onPicked();
        }}
      >
        <span className="no-cover">
          {row.cover && <img src={cloudThumbUrl(row.cover)} alt="" loading="lazy" onError={hide} />}
        </span>
        <Truncate text={row.title} className="album-title" />
        {row.attention ? (
          <span className="attention-dot">
            <span className="vh">Needs attention</span>
          </span>
        ) : null}
        <small className="album-end">{rowEnd(row)}</small>
      </button>
      {items.length > 0 ? (
        <MenuButton label={`More for ${row.title}`} className="row-menu" align="end" items={items}>
          <span aria-hidden="true">⋯</span>
        </MenuButton>
      ) : (
        // Keeps every row's end in line, with a menu or without.
        <span className="row-menu" aria-hidden="true" />
      )}
    </li>
  );
};

/**
 * The list: a search box and every album by section.
 *
 * @param onAsk Opens a dialog, which closes the list: the switcher keeps it.
 */
export const AlbumList = (props: {
  readonly onPicked: () => void;
  readonly onAsk: (asked: Asked) => void;
}) => {
  const albums = useAlbums();
  const [current] = useStore((s) => s.album);
  const [words, setWords] = useState("");
  const sections = useMemo(() => bySection(albums.data?.albums ?? [], words), [albums.data, words]);
  const row = (r: AlbumRow) => (
    <Row
      key={r.id}
      row={r}
      current={r.id === current}
      onPicked={props.onPicked}
      onMenu={(of, what) => props.onAsk({ row: of, what })}
    />
  );
  const found = sections.some((s) => s.rows.length);
  return (
    <div className="album-list">
      <input
        type="search"
        aria-label="Find an album"
        placeholder="Find an album, gallery or project"
        value={words}
        onChange={(e) => setWords(e.target.value)}
      />
      {albums.error && <p className="callout problem">{albums.error.message}</p>}
      {albums.data?.problems.map((p) => (
        <p key={p} className="callout problem">
          {p}
        </p>
      ))}
      {albums.isPending && <p className="muted">Loading albums…</p>}
      {words.trim() && !found && <p className="muted">No match for “{words.trim()}”.</p>}
      {sections.map(({ section, rows }) =>
        rows.length || !words.trim() ? (
          <section key={section} aria-label={SECTION_WORDS[section]}>
            <header>
              <h2>{SECTION_WORDS[section]}</h2>
              {KIND_OF[section] !== undefined && (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  aria-label={`New in ${SECTION_WORDS[section]}`}
                  onClick={() => props.onAsk({ section })}
                >
                  New
                </button>
              )}
            </header>
            {section === "albums" ? (
              byYear(rows).map(([year, own]) => (
                <div key={year}>
                  <h3 className="year">{year || "Not synced yet"}</h3>
                  <ul>{own.map(row)}</ul>
                </div>
              ))
            ) : rows.length ? (
              <ul>{rows.map(row)}</ul>
            ) : (
              <p className="muted none">None yet.</p>
            )}
          </section>
        ) : null,
      )}
    </div>
  );
};

/** The dialog the list asked for. */
const AskedDialog = (props: { readonly asked: Asked; readonly onClose: () => void }) => {
  const { asked, onClose } = props;
  if ("section" in asked)
    return <NewAlbumDialog kind={KIND_OF[asked.section] as string} onClose={onClose} />;
  if (asked.what === "rename") return <RenameDialog album={asked.row} onClose={onClose} />;
  if (asked.what === "switch") return <SwitchDialog album={asked.row} onClose={onClose} />;
  return <DeleteDialog album={asked.row} onClose={onClose} />;
};

/** The switcher: a button naming the album open, and the list it opens. */
export const AlbumSwitcher = () => {
  const [albumId] = useStore((s) => s.album);
  const album = useAlbum();
  const anchor = useRef<HTMLButtonElement>(null);
  // With no album open the list opens at once: there is nothing else to do yet.
  const [open, setOpen] = useState(albumId === undefined);
  // An album opened any other way (a link, a key) closes the list too.
  const [was, setWas] = useState(albumId);
  if (was !== albumId) {
    setWas(albumId);
    setOpen(false);
  }
  // A dialog closes the list as it opens, so it is kept here, beside it.
  const [asked, setAsked] = useState<Asked>();
  const close = (): void => setOpen(false);
  const title = album.data?.title ?? (albumId === undefined ? "Choose an album" : albumId);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="album-switch"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {album.data?.cover && (
          <img
            key={cloudThumbUrl(album.data.cover)}
            src={cloudThumbUrl(album.data.cover)}
            alt=""
            onError={hide}
          />
        )}
        <Truncate text={title} />
        <span className="album-switch-caret" aria-hidden="true" />
      </button>
      {open && (
        <Popover
          anchor={anchor}
          label="Albums"
          width={SWITCHER_WIDTH}
          className="switcher"
          onClose={close}
        >
          <AlbumList onPicked={close} onAsk={setAsked} />
        </Popover>
      )}
      {asked && <AskedDialog asked={asked} onClose={() => setAsked(undefined)} />}
    </>
  );
};
