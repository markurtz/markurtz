// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The album drop-down: a search box, then every album by section (Albums by year, newest first,
 * Client galleries, Projects, Recipes, Posts, Research and talks, Local only folders). Each row
 * has its cover, title, count and a dot when it needs you, and a small menu (open, rename, live
 * or draft, delete); each section has New.
 *
 * @module
 */

import { type SyntheticEvent, useMemo, useState } from "react";
import { type AlbumRow, cloudThumbUrl, SECTIONS, type SectionId } from "../api.ts";
import { useShell } from "../shell/context.ts";
import { useAlbums } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import { DeleteDialog, KIND_OF, NewAlbumDialog, RenameDialog, SwitchDialog } from "./dialogs.tsx";
import { pickFolders, useLocal, withLoose } from "./local.ts";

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

/** What a row's menu has open. */
type Open = "rename" | "switch" | "delete";

/** One album's row: open it with a click, or its menu for the rest. */
const Row = (props: { readonly row: AlbumRow; readonly onPicked: () => void }) => {
  const { row } = props;
  const [, store] = useStore((s) => s.album);
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState<Open>();
  const close = (): void => setOpen(undefined);
  const cloud = row.kind !== "folder";
  const item = (what: Open, words: string) => (
    <li>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          setMenu(false);
          setOpen(what);
        }}
      >
        {words}
      </button>
    </li>
  );
  return (
    <li className="album-row">
      <button
        type="button"
        className="album-open"
        onClick={() => {
          store.openAlbum(row.id);
          props.onPicked();
        }}
      >
        {row.cover ? (
          <img src={cloudThumbUrl(row.cover)} alt="" loading="lazy" onError={hide} />
        ) : (
          <span className="no-cover" />
        )}
        <span className="album-title">{row.title}</span>
        <small>{row.count}</small>
        {row.attention ? <span className="attention-dot" title="Needs you" /> : null}
      </button>
      <button
        type="button"
        className="row-menu"
        aria-label={`More for ${row.title}`}
        aria-haspopup="menu"
        aria-expanded={menu}
        onClick={() => setMenu((m) => !m)}
      >
        ⋯
      </button>
      {menu && (
        <ul role="menu" aria-label={row.title}>
          <li>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                store.openAlbum(row.id);
                props.onPicked();
              }}
            >
              Open
            </button>
          </li>
          {cloud && row.kind !== "gallery" && item("rename", "Rename…")}
          {cloud &&
            row.kind !== "gallery" &&
            item("switch", row.draft ? "Put live…" : "Make a draft…")}
          {item("delete", row.kind === "folder" ? "Forget…" : "Delete…")}
        </ul>
      )}
      {open === "rename" && <RenameDialog album={row} onClose={close} />}
      {open === "switch" && <SwitchDialog album={row} onClose={close} />}
      {open === "delete" && <DeleteDialog album={row} onClose={close} />}
    </li>
  );
};

/** The drop-down: a search box and every album by section, each with New. */
export const AlbumPicker = (props: { readonly onPicked: () => void }) => {
  const albums = useAlbums();
  const { tell } = useShell();
  const { save } = useLocal();
  const [words, setWords] = useState("");
  const [making, setMaking] = useState<SectionId>();
  const sections = useMemo(() => bySection(albums.data?.albums ?? [], words), [albums.data, words]);
  /** Adds Local only folders, picked with the Mac's picker. */
  const addLoose = async (): Promise<void> => {
    const picked = await pickFolders();
    if (picked.length)
      save.mutate((local) => withLoose(local, picked), {
        onSuccess: () =>
          tell({ text: `Added ${picked.length === 1 ? picked[0] : `${picked.length} folders`}` }),
      });
  };
  return (
    <section className="album-picker" aria-label="Albums">
      <input
        type="search"
        aria-label="Find an album"
        placeholder="Find an album"
        value={words}
        // The drop-down opens to find: its box takes the keys at once.
        // oxlint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        onChange={(e) => setWords(e.target.value)}
      />
      {albums.error && <p className="problem">{albums.error.message}</p>}
      {save.error && <p className="problem">{save.error.message}</p>}
      {albums.data?.problems.map((p) => (
        <p key={p} className="problem">
          {p}
        </p>
      ))}
      {sections.map(({ section, rows }) =>
        rows.length || !words.trim() ? (
          <section key={section}>
            <header>
              <h2>{SECTION_WORDS[section]}</h2>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                aria-label={`New in ${SECTION_WORDS[section]}`}
                onClick={() => (section === "local" ? void addLoose() : setMaking(section))}
              >
                New
              </button>
            </header>
            {section === "albums" ? (
              byYear(rows).map(([year, own]) => (
                <div key={year}>
                  {year && <h3 className="year">{year}</h3>}
                  <ul>
                    {own.map((r) => (
                      <Row key={r.id} row={r} onPicked={props.onPicked} />
                    ))}
                  </ul>
                </div>
              ))
            ) : (
              <ul>
                {rows.map((r) => (
                  <Row key={r.id} row={r} onPicked={props.onPicked} />
                ))}
              </ul>
            )}
          </section>
        ) : null,
      )}
      {making !== undefined && making !== "local" && (
        <NewAlbumDialog kind={KIND_OF[making]} onClose={() => setMaking(undefined)} />
      )}
    </section>
  );
};
