// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The album's folders: each with its state (Connected, Offline, or Changed with what changed), its
 * own select rule and skip list, and Add folder, which takes several at once from the Mac's
 * picker.
 *
 * @module
 */

import { type FormEvent, useMemo, useState } from "react";
import type { Album, AlbumFolder, Picture } from "../api.ts";
import { lastName } from "../model.ts";
import { useShell } from "../shell/context.ts";
import { Section } from "../shared/Section.tsx";
import { useMedia } from "../store/media.ts";
import { pickFolders, useLocal, withFolder, withFolders, withoutFolder } from "./local.ts";

/** Whether a path is a folder or inside it. */
const inside = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(folder.endsWith("/") ? folder : `${folder}/`);

/** What changed in a folder against the site: its pictures the next Sync sends or updates. */
export const changesIn = (
  pictures: readonly Picture[],
  folder: string,
): { readonly new: number; readonly changed: number } => {
  let fresh = 0;
  let changed = 0;
  for (const p of pictures)
    if (p.stack && inside(p.stack.id, folder)) {
      if (p.mark === "new") fresh += 1;
      if (p.mark === "changed") changed += 1;
    }
  return { new: fresh, changed };
};

/** A folder's state, in words. */
const stateOf = (f: AlbumFolder, changes: { new: number; changed: number }): string => {
  if (f.state === "offline") return "Offline";
  const parts = [
    changes.new ? `${changes.new} new` : "",
    changes.changed ? `${changes.changed} changed` : "",
  ].filter(Boolean);
  return parts.length ? `Changed · ${parts.join(", ")}` : "Connected";
};

/** One attached folder: its state, then its rule and skip list to change. */
const FolderRow = (props: {
  readonly album: Album;
  readonly folder: AlbumFolder;
  readonly pictures: readonly Picture[];
}) => {
  const { album, folder } = props;
  const { save } = useLocal();
  const { tell } = useShell();
  const [editing, setEditing] = useState(false);
  const [select, setSelect] = useState(folder.select ?? "");
  const [skip, setSkip] = useState(folder.skip.join("\n"));
  const changes = changesIn(props.pictures, folder.path);
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const names = skip
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    save.mutate(
      (local) =>
        withFolder(local, album.id, {
          path: folder.path,
          skip: names,
          ...(select.trim() ? { select: select.trim() } : {}),
        }),
      {
        onSuccess: () => {
          setEditing(false);
          tell({ text: `Saved ${lastName(folder.path)}` });
        },
      },
    );
  };
  return (
    <li data-state={folder.state} title={folder.path}>
      <div className="folder-head">
        <span>{lastName(folder.path)}</span>
        <small>{stateOf(folder, changes)}</small>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          aria-expanded={editing}
          aria-label={`Change ${lastName(folder.path)}`}
          onClick={() => setEditing((was) => !was)}
        >
          ⋯
        </button>
      </div>
      {(folder.select || folder.skip.length > 0) && !editing && (
        <p className="muted folder-rule">
          {folder.select ? `Picked by ${folder.select}` : ""}
          {folder.select && folder.skip.length ? " · " : ""}
          {folder.skip.length ? `${folder.skip.length} skipped` : ""}
        </p>
      )}
      {editing && (
        <form
          className="cloud-form cloud-edit"
          aria-label={`${lastName(folder.path)} rules`}
          onSubmit={submit}
        >
          <label>
            Pick by
            <input
              value={select}
              onChange={(e) => setSelect(e.target.value)}
              placeholder={album.select ?? "The album's rule"}
            />
          </label>
          <label>
            Never send (a file name to a line)
            <textarea rows={3} value={skip} onChange={(e) => setSkip(e.target.value)} />
          </label>
          {save.error && <p className="callout problem">{save.error.message}</p>}
          <div className="form-actions">
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() =>
                save.mutate((local) => withoutFolder(local, album.id, folder.path), {
                  onSuccess: () => tell({ text: `${lastName(folder.path)} is off ${album.title}` }),
                })
              }
            >
              Take it off
            </button>
            <button type="submit" className="btn btn--primary btn--sm">
              Save
            </button>
          </div>
        </form>
      )}
    </li>
  );
};

/** The album's folders, and Add folder. */
export const Folders = ({ album }: { readonly album: Album }) => {
  const media = useMedia();
  const { save } = useLocal();
  const { tell } = useShell();
  const pictures = useMemo(() => media.data?.pictures ?? [], [media.data]);
  const add = async (): Promise<void> => {
    const picked = await pickFolders();
    if (picked.length)
      save.mutate((local) => withFolders(local, album.id, picked), {
        onSuccess: () =>
          tell({
            text: `${picked.length === 1 ? lastName(picked[0] as string) : `${picked.length} folders`} now ${picked.length === 1 ? "feeds" : "feed"} ${album.title}`,
          }),
      });
  };
  return (
    <Section
      id="album.folders"
      title="Folders"
      summary={album.attached.length}
      actions={
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => void add()}>
          Add folder…
        </button>
      }
    >
      {album.attached.length ? (
        <ul className="folders">
          {album.attached.map((f) => (
            <FolderRow key={f.path} album={album} folder={f} pictures={pictures} />
          ))}
        </ul>
      ) : (
        <p className="muted">No folder yet: its pictures are the cloud's only.</p>
      )}
      {save.error && <p className="callout problem">{save.error.message}</p>}
    </Section>
  );
};
