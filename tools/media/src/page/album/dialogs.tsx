// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Making, renaming, publishing and deleting an album, each in a small dialog that looks first and
 * runs what it showed. New starts as a draft; Delete asks for the album's address typed, and
 * lists what goes.
 *
 * @module
 */

import { ITEMS, type ItemKind } from "@markurtz/media-contract/records";
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { type AlbumRow, answer, api, type SectionId } from "../api.ts";
import { lastName } from "../model.ts";
import { useShell } from "../shell/context.ts";
import { Dialog } from "../shared/Dialog.tsx";
import { useStore } from "../store/store.ts";
import { Listed, type Shown, usePreview } from "../sync/jobs.tsx";
import { IncludeField } from "./Include.tsx";
import { pickFolders } from "./local.ts";

/**
 * The kind a section's New makes. Only pictures' own homes are made here: recipes, posts, papers
 * and talks start as their page's file in the site, and then show up here to sync.
 */
export const KIND_OF: Readonly<Partial<Record<SectionId, string>>> = {
  albums: "album",
  galleries: "gallery",
  projects: "project",
};

/** The kinds New makes. */
const MADE: readonly string[] = Object.values(KIND_OF);

/** Each kind, in words. */
export const KIND_WORDS: Readonly<Record<string, string>> = {
  album: "Album",
  gallery: "Client gallery",
  project: "Project",
  recipe: "Recipe",
  post: "Post",
  talk: "Talk",
  paper: "Paper",
};

/** A short name from a title, as the server makes it: lowercase words joined by dashes. */
export const slugOf = (title: string): string =>
  title
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "");

/** The address a new album gets: its kind's folder and its short name. */
export const addressOf = (kind: string, title: string, name: string): string => {
  const slug = name.trim() || slugOf(title);
  const folder = ITEMS[kind as ItemKind]?.folder;
  return folder && slug ? `${folder}/${slug}` : "";
};

/** A job in a dialog: its form or words, then its preview, closing once it runs. */
const JobDialog = (props: {
  readonly label: string;
  readonly onClose: () => void;
  /** Asks for the preview at once, for a job with nothing to fill in. */
  readonly ask?: () => Promise<Shown>;
  readonly children?: (ask: (make: () => Promise<Shown>) => void, busy: boolean) => ReactNode;
}) => {
  const { tell } = useShell();
  const job = usePreview(tell);
  const { ask } = props;
  /** A job that, once it has run, does its own after and closes the dialog. */
  const closing = (make: () => Promise<Shown>) => async (): Promise<Shown> => {
    const shown = await make();
    return {
      ...shown,
      after: (done) => {
        shown.after?.(done);
        props.onClose();
      },
    };
  };
  // Once, as it opens: not again when React runs the effect twice in development.
  const asked = useRef(false);
  const opened = useEffectEvent(() => {
    if (asked.current || !ask) return;
    asked.current = true;
    job.ask(closing(ask));
  });
  useEffect(() => opened(), []);
  return (
    <Dialog label={props.label} className="album-dialog" onClose={props.onClose}>
      <h2>{props.label}</h2>
      {props.children?.((make) => job.ask(closing(make)), job.busy)}
      {job.busy && <p className="muted">Looking…</p>}
      {job.view}
    </Dialog>
  );
};

/** What a new album starts with, as the dialog's words say it. */
const madeWords = (made: { path: string; draft: boolean; folders: readonly string[] }): string =>
  `Makes ${made.path}${made.draft ? ", as a draft" : ""}${
    made.folders.length
      ? `, fed by ${made.folders.map(lastName).join(", ")}`
      : ". Add a folder to it to send its pictures"
  }.`;

/**
 * A new album: its kind, title, the address it gets (shown as you type), its folders with an
 * optional rule each, starting as a draft. Opened from a section's New.
 */
export const NewAlbumDialog = (props: { readonly kind: string; readonly onClose: () => void }) => {
  const [, store] = useStore((s) => s.album);
  const kinds = useQuery({
    queryKey: ["album-kinds"],
    queryFn: () => answer(api.albums.kinds.$get()),
  });
  const [kind, setKind] = useState(props.kind);
  const [title, setTitle] = useState("");
  const [name, setName] = useState("");
  const [folders, setFolders] = useState<readonly string[]>([]);
  const [select, setSelect] = useState("");
  const [draft, setDraft] = useState(true);
  const types = useQuery({
    queryKey: ["project-types"],
    queryFn: () => answer(api.albums["project-types"].$get()),
    enabled: kind === "project",
  });
  const [type, setType] = useState("");
  const address = addressOf(kind, title, name);
  // An album's facts and a client gallery's photos come from a folder: neither starts without.
  const needsFolder = (kind === "album" || kind === "gallery") && !folders.length;
  const needsType = kind === "project" && !type;
  return (
    <JobDialog label="New" onClose={props.onClose}>
      {(ask, busy) => {
        const submit = (e: FormEvent): void => {
          e.preventDefault();
          ask(async () => {
            const kept = await answer(
              api.albums.new.$post({
                json: {
                  kind,
                  title,
                  ...(name.trim() ? { name: name.trim() } : {}),
                  ...(kind === "gallery" ? {} : { draft }),
                  ...(kind === "project" ? { type } : {}),
                  folders: folders.map((path) => ({
                    path,
                    ...(select.trim() ? { select: select.trim() } : {}),
                  })),
                },
              }),
            );
            return {
              kept,
              body: <p>{madeWords(kept.made)}</p>,
              label: "Create",
              done: `Made ${kept.made.path}`,
              after: () => store.openAlbum(kept.made.path),
            };
          });
        };
        return (
          <form className="cloud-form cloud-edit" onSubmit={submit} aria-label="New album">
            <label>
              Kind
              <select value={kind} onChange={(e) => setKind(e.target.value)}>
                {(kinds.data ?? [kind])
                  .filter((k) => MADE.includes(k))
                  .map((k) => (
                    <option key={k} value={k}>
                      {KIND_WORDS[k] ?? k}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Title
              <input value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label>
              Short name
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="From the title"
              />
            </label>
            <p className="muted address">{address ? `Shown at /${address}` : "Give it a title"}</p>
            {kind === "project" && (
              <label>
                Type
                <select value={type} onChange={(e) => setType(e.target.value)}>
                  <option value="">Choose one</option>
                  {(types.data ?? []).map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="new-folders">
              <span>Folders</span>
              <ul>
                {folders.map((f) => (
                  <li key={f} title={f}>
                    {lastName(f)}{" "}
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      aria-label={`Remove ${lastName(f)}`}
                      onClick={() => setFolders((was) => was.filter((x) => x !== f))}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() =>
                  void pickFolders().then((picked) =>
                    setFolders((was) => [...new Set([...was, ...picked])]),
                  )
                }
              >
                Add folder…
              </button>
            </div>
            {folders.length > 0 && (
              <IncludeField rule={select || undefined} onChange={(rule) => setSelect(rule ?? "")} />
            )}
            {kind !== "gallery" && (
              <label>
                <input
                  type="checkbox"
                  checked={draft}
                  onChange={(e) => setDraft(e.target.checked)}
                />{" "}
                Start as a draft
              </label>
            )}
            {needsFolder && <p className="muted">Add the folder its pictures are in.</p>}
            <button
              type="submit"
              className="btn btn--sm"
              disabled={busy || !address || needsFolder || needsType}
            >
              Create…
            </button>
          </form>
        );
      }}
    </JobDialog>
  );
};

/** Renames an album: its title, and its short name while none of its files is up yet. */
export const RenameDialog = (props: { readonly album: AlbumRow; readonly onClose: () => void }) => {
  const [, store] = useStore((s) => s.album);
  const [title, setTitle] = useState(props.album.title);
  const [name, setName] = useState(lastName(props.album.id));
  return (
    <JobDialog label={`Rename ${props.album.title}`} onClose={props.onClose}>
      {(ask, busy) => (
        <form
          className="cloud-form cloud-edit"
          aria-label="Rename"
          onSubmit={(e) => {
            e.preventDefault();
            ask(async () => {
              const kept = await answer(
                api.albums.rename.$post({ json: { id: props.album.id, title, name } }),
              );
              return {
                kept,
                body: <Listed title="Changes" items={kept.changed.notes} />,
                label: "Rename",
                done: `Renamed ${props.album.title}`,
                after: () => {
                  if (kept.changed.path !== props.album.id) store.openAlbum(kept.changed.path);
                },
              };
            });
          }}
        >
          <label>
            Title
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            Short name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={props.album.count > 0}
              title={props.album.count > 0 ? "Its files are up under this name" : undefined}
            />
          </label>
          <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>
            Save…
          </button>
        </form>
      )}
    </JobDialog>
  );
};

/** Publishes an album, or unpublishes it. */
export const SwitchDialog = (props: { readonly album: AlbumRow; readonly onClose: () => void }) => {
  const draft = !props.album.draft;
  return (
    <JobDialog
      label={draft ? `Unpublish ${props.album.title}` : `Publish ${props.album.title}`}
      onClose={props.onClose}
      ask={async () => ({
        kept: await answer(api.albums.switch.$post({ json: { id: props.album.id, draft } })),
        body: (
          <p>
            {draft
              ? "It leaves every page, search, the sitemap and feeds after the next deploy. Nothing is deleted, and Publish brings it back."
              : "It shows on the site after the next deploy."}
          </p>
        ),
        label: draft ? "Unpublish" : "Publish",
        done: draft ? `Unpublished ${props.album.title}` : `Published ${props.album.title}`,
      })}
    />
  );
};

/** What deleting an album takes, in words. */
const goneWords = (d: {
  files: readonly string[];
  own: readonly string[];
  hosted: number;
  links: readonly string[];
  folders: readonly string[];
}): string[] => [
  ...d.files.map((f) => (f.endsWith("/") ? `The site's folder ${f}` : `The site's file ${f}`)),
  ...(d.own.length ? [`Your own files in it: ${d.own.join(", ")}`] : []),
  ...(d.links.length ? [`Its ${d.links.length} links, revoked`] : []),
  ...(d.hosted
    ? [
        `${d.hosted} files on the host${d.links.length ? ", deleted" : ", deleted at the next clean-up"}`,
      ]
    : []),
  ...d.folders.map((f) => `${lastName(f)}, no longer attached (its files stay)`),
];

/** Deletes an album, once its address is typed: listing its record, web copies and links. */
export const DeleteDialog = (props: { readonly album: AlbumRow; readonly onClose: () => void }) => {
  const [, store] = useStore((s) => s.album);
  return (
    <JobDialog
      label={`Delete ${props.album.title}`}
      onClose={props.onClose}
      ask={async () => {
        const kept = await answer(api.albums.delete.$post({ json: { id: props.album.id } }));
        const lines = goneWords(kept.deleted);
        return {
          kept,
          body: lines.length ? (
            <Listed title="What goes" items={lines} tone="warn" />
          ) : (
            <p>The app forgets it. Nothing on the site or the disk changes.</p>
          ),
          label: "Delete",
          danger: true,
          typed: props.album.id,
          done: `Deleted ${props.album.title}`,
          // Open, it closes: nothing is left to show.
          after: () => store.closeAlbum(props.album.id),
        };
      }}
    />
  );
};
