// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The album's folders. Each is one line: a dot for its state, its name cut short (the whole path
 * on hover), and under it how many pictures it brings and what the next Sync does with them, or
 * Drive not connected. Clicking the line opens its settings under it, at the column's full width:
 * Include, the Include subfolders switch with a tree of the folders beneath it (a box and a count
 * each), the files excluded by hand, and Remove folder from album. Add folder takes several at
 * once from the Mac's picker.
 *
 * @module
 */

import { type CSSProperties, useMemo, useState } from "react";
import type { Album, AlbumFolder, AlbumId, Picture, Subfolder } from "../api.ts";
import { lastName } from "../model.ts";
import { useShell } from "../shell/context.ts";
import { Switch } from "../shared/Field.tsx";
import { Section } from "../shared/Section.tsx";
import { Truncate, useTip } from "../shared/Tip.tsx";
import { useAlbums, useChecked, useMedia } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import { kindOf, selectionOf, syncOf } from "../filters/states.ts";
import { IncludeField } from "./Include.tsx";
import {
  pickFolders,
  useLocal,
  useTree,
  withFolders,
  withFolderSet,
  withoutFolder,
} from "./local.ts";

/** Whether a path is a folder or inside it. */
const inside = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(folder.endsWith("/") ? folder : `${folder}/`);

/** The pictures a folder brings to the album: those with a file in it. */
export const picturesIn = (pictures: readonly Picture[], folder: string): Picture[] =>
  pictures.filter((p) => p.stack && inside(p.stack.id, folder));

/** Whether a picture has a file on a folder's exclude list. */
const onList = (p: Picture, skip: readonly string[]): boolean => {
  const names = new Set(skip.map((s) => s.toLowerCase()));
  return p.stack?.files.some((f) => names.has(lastName(f.file).toLowerCase())) === true;
};

/**
 * What the next Sync does with a folder's pictures, by state, how many it holds back, and how
 * many the album doesn't take: excluded by hand (on the folder's exclude list), or skipped (by
 * its Include rule, or in a folder inside it that is left out).
 */
export const changesIn = (
  pictures: readonly Picture[],
  album: AlbumId,
  checked = true,
): {
  readonly new: number;
  readonly edited: number;
  readonly removing: number;
  readonly blocked: number;
  readonly skipped: number;
  readonly excluded: number;
} => {
  const n = { new: 0, edited: 0, removing: 0, blocked: 0, skipped: 0, excluded: 0 };
  for (const p of pictures) {
    const sync = syncOf(p, album, checked);
    const kind = kindOf(p, album);
    if (sync === "pending" && kind) n[kind] += 1;
    if (sync === "blocked") n.blocked += 1;
    const selection = selectionOf(p, album, checked);
    if (selection === "skipped" || selection === "excluded") n[selection] += 1;
  }
  return n;
};

/** A count and its noun: "1 picture", "48 pictures". */
export const counted = (n: number, one: string, many = `${one}s`): string =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/**
 * A folder's line under its name: how many pictures, what the next Sync does with them, and how
 * many it holds back.
 */
export const folderLine = (
  folder: Pick<AlbumFolder, "state">,
  pictures: readonly Picture[],
  album: AlbumId,
  checked = true,
): string => {
  if (folder.state === "offline") return "Drive not connected";
  const n = changesIn(pictures, album, checked);
  const next = [
    n.new ? `${n.new} new` : "",
    n.edited ? `${n.edited} edited` : "",
    n.removing ? `${n.removing} removing` : "",
    n.blocked ? `${n.blocked} blocked` : "",
    n.skipped ? `${n.skipped} skipped` : "",
    n.excluded ? `${n.excluded} excluded` : "",
  ].filter(Boolean);
  return [counted(pictures.length, "picture"), ...next].join(" · ");
};

/** A folder's state, for its dot: not connected, changing at the next Sync, or up to date. */
const dotOf = (
  folder: AlbumFolder,
  pictures: readonly Picture[],
  album: AlbumId,
  checked: boolean,
): string => {
  if (folder.state === "offline") return "offline";
  const n = changesIn(pictures, album, checked);
  return n.new + n.edited + n.removing ? "changing" : "ok";
};

/** The pictures of a folder excluded by hand: those with a file on its exclude list. */
export const excludedIn = (pictures: readonly Picture[], folder: AlbumFolder): Picture[] =>
  picturesIn(pictures, folder.path).filter((p) => onList(p, folder.skip));

/** Whether a subfolder is left out by itself or by a folder above it on the list. */
export const leftOut = (path: string, skipFolders: readonly string[]): boolean =>
  skipFolders.some((s) => path === s || path.startsWith(`${s}/`));

/** The folders beneath a folder, each with a box (or where it goes, when attached by itself). */
const Tree = (props: {
  readonly album: Album;
  readonly folder: AlbumFolder;
  readonly onSkip: (skipFolders: readonly string[]) => void;
  readonly busy: boolean;
}) => {
  const { folder } = props;
  const tree = useTree(folder.path, folder.state === "connected");
  const albums = useAlbums();
  const titleOf = (id: AlbumId): string =>
    albums.data?.albums.find((a) => a.id === id)?.title ?? id;
  if (folder.state === "offline")
    return <p className="muted tree-note">Connect the drive to see the folders inside it.</p>;
  if (tree.error) return <p className="callout problem">{tree.error.message}</p>;
  if (!tree.data) return <p className="muted tree-note">Reading folders…</p>;
  if (!tree.data.subfolders.length)
    return <p className="muted tree-note">No folders inside this one.</p>;
  const toggle = (s: Subfolder, on: boolean): void => {
    const rest = folder.skipFolders.filter((x) => x !== s.path && !x.startsWith(`${s.path}/`));
    props.onSkip(on ? rest : [...rest, s.path]);
  };
  return (
    <ul className="tree" aria-label={`Folders inside ${lastName(folder.path)}`}>
      {tree.data.subfolders.map((s) => {
        const depth = s.path.split("/").length - 1;
        const name = lastName(s.path);
        // Left out by a folder above it: its box shows it, but only that folder's box changes it.
        const above = folder.skipFolders.some((x) => s.path.startsWith(`${x}/`));
        const off = leftOut(s.path, folder.skipFolders);
        return (
          <li key={s.path} style={{ "--depth": depth } as CSSProperties}>
            {s.attached ? (
              <span className="tree-row tree-elsewhere">
                <span className="tree-mark" aria-hidden="true">
                  ↳
                </span>
                <Truncate text={name} />
                <small>
                  <Truncate text={`Goes to ${s.attached.map(titleOf).join(", ")}`} />
                </small>
              </span>
            ) : (
              <label className="tree-row">
                <input
                  type="checkbox"
                  checked={!off}
                  disabled={props.busy || above}
                  onChange={(e) => toggle(s, e.target.checked)}
                />
                <Truncate text={name} />
                <small>{s.files.toLocaleString("en-US")}</small>
              </label>
            )}
          </li>
        );
      })}
    </ul>
  );
};

/** A change to a folder's settings, as the page shows it before the save comes back. */
type FolderChange = Partial<Pick<AlbumFolder, "select" | "subfolders" | "skipFolders" | "skip">>;

/** An open folder's settings: Include, subfolders, files excluded by hand, and Remove. */
const FolderSettings = (props: {
  readonly album: Album;
  readonly folder: AlbumFolder;
  readonly pictures: readonly Picture[];
}) => {
  const { album } = props;
  const { save } = useLocal();
  const { tell } = useShell();
  const [, store] = useStore((s) => s.filter);
  // A change shows at once; the album as read again replaces it once the save is written.
  const [shown, setShown] = useState<{ of: AlbumFolder; change: FolderChange }>();
  const folder = shown?.of === props.folder ? { ...props.folder, ...shown.change } : props.folder;
  const name = lastName(folder.path);
  const set = (patch: Parameters<typeof withFolderSet>[3]): void => {
    const change: FolderChange = {
      ...shown?.change,
      ...(patch.subfolders === undefined && "subfolders" in patch
        ? { subfolders: true }
        : patch.subfolders === false
          ? { subfolders: false }
          : {}),
      ...("skipFolders" in patch ? { skipFolders: patch.skipFolders ?? [] } : {}),
    };
    setShown({ of: props.folder, change });
    save.mutate((local) => withFolderSet(local, album.id, folder.path, patch), {
      onError: () => setShown(undefined),
    });
  };
  const excluded = excludedIn(props.pictures, folder);
  return (
    <div className="folder-settings">
      <IncludeField
        key={folder.select ?? ""}
        rule={folder.select}
        albumRule={album.select ?? "every file"}
        disabled={save.isPending}
        onChange={(select) => set({ select })}
      />
      <Switch
        label="Include subfolders"
        help="Files in folders inside this one are part of the album too."
        checked={folder.subfolders}
        disabled={save.isPending}
        onChange={(on) => set({ subfolders: on ? undefined : false })}
      />
      {folder.subfolders && (
        <Tree
          album={album}
          folder={folder}
          busy={save.isPending}
          onSkip={(skipFolders) =>
            set({ skipFolders: skipFolders.length ? [...skipFolders] : undefined })
          }
        />
      )}
      {folder.skip.length > 0 && (
        <p className="folder-excluded">
          <span>{counted(folder.skip.length, "file")} excluded by hand</span>
          <button
            type="button"
            className="link"
            disabled={!excluded.length}
            onClick={() => store.setFilter({ only: excluded.map((p) => p.id) })}
          >
            Show
          </button>
          <button
            type="button"
            className="link"
            disabled={save.isPending}
            onClick={() =>
              save.mutate((local) => withFolderSet(local, album.id, folder.path, { skip: [] }), {
                onSuccess: () =>
                  tell({ text: `Included ${counted(folder.skip.length, "file")} again` }),
              })
            }
          >
            Include all again
          </button>
        </p>
      )}
      {save.error && <p className="callout problem">{save.error.message}</p>}
      <div className="folder-remove">
        <button
          type="button"
          className="btn btn--ghost btn--sm danger"
          aria-describedby={`remove-${album.id}-${folder.path}`}
          disabled={save.isPending}
          onClick={() =>
            save.mutate((local) => withoutFolder(local, album.id, folder.path), {
              onSuccess: () => tell({ text: `Removed ${name} from ${album.title}` }),
            })
          }
        >
          Remove folder from album
        </button>
        <small id={`remove-${album.id}-${folder.path}`} className="field-help">
          The files stay on your Mac.
        </small>
      </div>
    </div>
  );
};

/** One attached folder: its line, and its settings under it when open. */
const FolderRow = (props: {
  readonly album: Album;
  readonly folder: AlbumFolder;
  readonly pictures: readonly Picture[];
}) => {
  const { album, folder } = props;
  const [open, setOpen] = useState(false);
  const own = useMemo(() => picturesIn(props.pictures, folder.path), [props.pictures, folder.path]);
  const checked = useChecked();
  const { props: tip, tip: shown } = useTip<HTMLButtonElement>(folder.path);
  const body = `folder-${album.id}-${folder.path}`.replaceAll(/[^a-z0-9-]/gi, "-");
  return (
    <li className="folder" data-state={folder.state} data-open={open || undefined}>
      <button
        type="button"
        className="folder-line"
        aria-expanded={open}
        aria-controls={body}
        {...tip}
        onClick={() => setOpen((o) => !o)}
      >
        <span
          className="folder-dot"
          data-dot={dotOf(folder, own, album.id, checked)}
          aria-hidden="true"
        />
        <span className="folder-text">
          <span className="truncate folder-name">{lastName(folder.path)}</span>
          <small className="truncate">{folderLine(folder, own, album.id, checked)}</small>
        </span>
        <span className="fold-chevron" aria-hidden="true" />
      </button>
      {shown}
      {open && (
        <div id={body}>
          <FolderSettings album={album} folder={folder} pictures={props.pictures} />
        </div>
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
            text: `Added ${picked.length === 1 ? lastName(picked[0] as string) : counted(picked.length, "folder")} to ${album.title}`,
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
        <p className="muted">No folder yet. Add one to bring its pictures into the album.</p>
      )}
      {save.error && <p className="callout problem">{save.error.message}</p>}
    </Section>
  );
};
