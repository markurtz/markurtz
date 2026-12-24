// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Pictures row's model: what a picture's state and name are, the edits held for Save edits
 * and what the row keeps for an album across the site's reloads, and the counts and words its
 * Stage and Save edits looks show. Nothing here draws.
 *
 * @module
 */

import { useEffect, useState, useSyncExternalStore } from "react";
import { pathOfFolder } from "@markurtz/media-contract/records";
import type { AlbumMedia, Change, Picture } from "../../../app/albums/types.ts";
import type { Local } from "../../../app/albums/local.ts";
import type { AlbumSync } from "../../../app/sync/plan.ts";
import { MEDIA_API, readJson } from "../api.ts";
import { hearNews } from "../news.ts";
import { PICTURE_WORDS as W } from "../words.ts";
import type { Stage } from "./Bar.tsx";
import type { BarState } from "./shape.ts";

/**
 * Where the workspace stands: its views, one picture on a screen of its own (at the Panel width),
 * or Folders (attach folders and set the Include rule).
 */
export type View =
  | { readonly name: "work" }
  | { readonly name: "one"; readonly id: string }
  | { readonly name: "add" };

/** A media route's answer, or its reason as an error. */
export const media = <T>(path: string, body?: unknown, method = "POST"): Promise<T> =>
  readJson<T>(
    path,
    body === undefined ? undefined : { method, body: JSON.stringify(body) },
    MEDIA_API,
  );

/** A picture's file number on the site, if it has one there. */
export const numberOf = (p: Picture): number | undefined => {
  const n = Number(p.cloud?.ref.entry);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

/** Whether a picture is off the page: its file is on its folder's skip list. */
export const isOff = (p: Picture): boolean => p.outOf === "skip";

/** A picture's name, as its tile and details say it. */
export const nameOf = (p: Picture): string =>
  p.stack?.files[0]?.name ?? p.cloud?.name ?? p.id.slice(p.id.lastIndexOf("#") + 1);

/** A picture's thumbnail: its own file's, else the site's copy. */
export const thumbOf = (p: Picture): string | undefined => {
  const file = p.stack?.files[0]?.file;
  if (file) return `${MEDIA_API}/thumb?${new URLSearchParams({ file, size: "thumb" })}`;
  return p.cloud
    ? `${MEDIA_API}/albums/thumb?${new URLSearchParams({ album: p.cloud.ref.album, entry: p.cloud.ref.entry })}`
    : undefined;
};

/** The album a page is: its page path, the folder less a post's month; Home's is `home`. */
export const albumOf = (folder: string): string => pathOfFolder(folder);

/** Where client galleries are, by their addresses. */
export const GALLERIES = "studio/clients/";

/** A picture's copy on the site, for a picture with no files here. */
export interface CloudRef {
  readonly album: string;
  readonly entry: string;
}

/**
 * One edit to some pictures: to their files, as the media routes take it, and to the site's
 * copies of those with no folder here, which Save edits writes on the site instead.
 */
export interface FileEdit {
  readonly files: readonly string[];
  readonly cloud?: readonly CloudRef[];
  readonly set?: Readonly<Record<string, string>>;
  readonly clear?: readonly string[];
  readonly add?: readonly string[];
  readonly remove?: readonly string[];
}

/** An edit waiting for Save edits: its words, and what it does to which files. */
export interface Held {
  readonly title: string;
  readonly edit: FileEdit;
  /** For an edit made on the site while its folder was away: its id in the album's waiting list. */
  readonly waiting?: string;
}

/** The tag groups a cloud edit sets whole, which go into files as tags added and taken away. */
const WHOLE_TAGS = new Set(["who", "what", "scene"]);

/**
 * An edit made on the site while its picture's folder was away, as an edit of the picture's files
 * now it is here: each fact set, a fact emptied cleared, and a tag group's new list the tags added
 * and taken away from the files' own.
 */
export const heldOfWaiting = (change: Change, picture: Picture): Held => {
  const files = picture.stack?.files.map((f) => f.file) ?? [];
  const set: Record<string, string> = {};
  const clear: string[] = [];
  const add: string[] = [];
  const remove: string[] = [];
  for (const [fact, value] of Object.entries(change.set)) {
    if (WHOLE_TAGS.has(fact)) {
      const now = new Set((value as readonly string[] | undefined) ?? []);
      const had = new Set(
        ((picture.facts as unknown as Record<string, readonly string[] | undefined>)[fact] ??
          []) as readonly string[],
      );
      for (const t of now) if (!had.has(t)) add.push(`${fact}|${t}`);
      for (const t of had) if (!now.has(t)) remove.push(`${fact}|${t}`);
    } else if (value === undefined || value === null || value === "") clear.push(fact);
    else set[fact] = String(value);
  }
  return {
    title: change.title,
    waiting: change.id,
    edit: {
      files,
      ...(Object.keys(set).length ? { set } : {}),
      ...(clear.length ? { clear } : {}),
      ...(add.length ? { add } : {}),
      ...(remove.length ? { remove } : {}),
    },
  };
};

/** The picture here a waiting edit is for: one whose site copy it names, with its files here. */
export const waitingFor = (change: Change, pictures: readonly Picture[]): Picture | undefined => {
  const ref = change.targets[0]?.ref.cloud;
  return ref
    ? pictures.find(
        (p) =>
          p.stack !== undefined &&
          p.cloud?.ref.album === ref.album &&
          p.cloud.ref.entry === ref.entry,
      )
    : undefined;
};

/** Takes edits off the album's waiting list: written into the files now, or discarded. */
export const dropWaiting = async (album: string, held: readonly Held[]): Promise<void> => {
  const ids = held.flatMap((h) => (h.waiting ? [h.waiting] : []));
  if (ids.length) await media<unknown>("/cloud-edit/waiting/drop", { album, ids });
};

/**
 * What the row keeps over the site's reloads, by album: where it stood, what it said last, and
 * the edits waiting for Save edits. A reload follows each write of a page file.
 */
interface Kept {
  readonly view: View;
  readonly said?: string | undefined;
  readonly held: readonly Held[];
  /** The stage shown: Choose, Fill in or Publish. */
  readonly stage?: Stage;
  /** The views' bar: which view, its group and sort, and the filters. */
  readonly bar?: BarState;
  /** The picture open in place or in the drawer, past the Panel width. */
  readonly open?: string | undefined;
}

const KEPT = "manage.pictures.";

const keptListeners = new Set<() => void>();

const keptCache = new Map<string, Kept>();

/** What the row kept for an album, or a fresh grid. */
const keptOf = (album: string): Kept => {
  const cached = keptCache.get(album);
  if (cached) return cached;
  let kept: Kept = { view: { name: "work" }, held: [] };
  try {
    const raw = sessionStorage.getItem(KEPT + album);
    if (raw) kept = JSON.parse(raw) as Kept;
  } catch {
    // Storage that can't be read keeps nothing: the grid, fresh.
  }
  keptCache.set(album, kept);
  return kept;
};

/** Keeps a change to what the row keeps for an album. */
export const keep = (album: string, change: (k: Kept) => Kept): void => {
  const next = change(keptOf(album));
  keptCache.set(album, next);
  try {
    sessionStorage.setItem(KEPT + album, JSON.stringify(next));
  } catch {
    // Kept for this page's life alone.
  }
  for (const heard of keptListeners) heard();
};

/**
 * Forgets what every album's workspace kept, as a test starts afresh; `reload` keeps the stored part,
 * as a page load does.
 */
export const forgetKept = (reload = false): void => {
  keptCache.clear();
  if (reload) return;
  try {
    sessionStorage.clear();
  } catch {
    // Nothing kept there.
  }
};

/** The edits waiting in an album's workspace for Publish, as this tab kept them. */
export const heldFor = (album: string): readonly Held[] => keptOf(album).held;

/** What the row keeps for an album, followed as it changes. */
export const useKept = (album: string): Kept =>
  useSyncExternalStore(
    (heard) => {
      keptListeners.add(heard);
      return () => keptListeners.delete(heard);
    },
    () => keptOf(album),
  );

/** Whether an album's views show, rather than one of its screens (a picture, Folders). */
export const useOnGrid = (album: string): boolean => useKept(album).view.name === "work";

/** A picture's facts with the edits waiting applied, as its details show them. */
export const withHeld = (p: Picture, held: readonly Held[]): Picture => {
  const files = new Set(p.stack?.files.map((f) => f.file) ?? []);
  const ref = p.stack ? undefined : p.cloud?.ref;
  const mine = (edit: FileEdit): boolean =>
    edit.files.some((f) => files.has(f)) ||
    (ref !== undefined &&
      (edit.cloud ?? []).some((c) => c.album === ref.album && c.entry === ref.entry));
  let facts = p.facts;
  for (const { edit } of held) {
    if (!mine(edit)) continue;
    const next: Record<string, unknown> = { ...facts };
    for (const [k, v] of Object.entries(edit.set ?? {})) next[k] = v;
    for (const k of edit.clear ?? []) delete next[k];
    for (const tag of [...(edit.add ?? []), ...(edit.remove ?? [])]) {
      const [g, ...rest] = tag.split("|");
      const name = rest.join("|");
      const list = (next[g as string] as readonly string[] | undefined) ?? [];
      next[g as string] = edit.add?.includes(tag)
        ? [...list.filter((t) => t !== name), name]
        : list.filter((t) => t !== name);
    }
    facts = next as unknown as Picture["facts"];
  }
  return facts === p.facts ? p : { ...p, facts };
};

/** The covers once a picture is set as the cover, added to them, taken off, or shown first. */
export const coversWith = (
  covers: readonly number[],
  n: number,
  how: "only" | "add" | "off" | "first",
): number[] => {
  const others = covers.filter((c) => c !== n);
  if (how === "only") return [n];
  if (how === "add") return [...others, n];
  if (how === "first") return [n, ...others];
  return others;
};

/**
 * The local settings with a picture's files on, or off, their folder's skip list. Ticked on, the
 * files of `take` (pictures the Include rule leaves out) go on its take list too, so they go
 * whatever the rule says; left off, they come off it.
 */
export const skipped = (
  local: Local,
  album: string,
  files: readonly string[],
  off: boolean,
  take: readonly string[] = [],
): Local => {
  const folders = local.albums[album] ?? [];
  return {
    ...local,
    albums: {
      ...local.albums,
      [album]: folders.map((f) => {
        const names = files
          .filter((file) => file.startsWith(`${f.path}/`))
          .map((file) => file.slice(f.path.length + 1));
        if (!names.length) return f;
        const skip = new Set(f.skip);
        const taken = new Set(f.take);
        for (const name of names) {
          if (off) {
            skip.add(name);
            taken.delete(name);
          } else {
            skip.delete(name);
            if (take.includes(`${f.path}/${name}`)) taken.add(name);
          }
        }
        const { take: _take, ...rest } = f;
        return Object.assign(
          rest,
          { skip: [...skip].toSorted() },
          taken.size ? { take: [...taken].toSorted() } : {},
        );
      }),
    },
  };
};

/** Changes the local settings, over the version read. */
export const changeLocal = async (change: (local: Local) => Local): Promise<void> => {
  const { local, stamp } = await media<{ local: Local; stamp: string }>("/local", undefined);
  await media<unknown>("/local", { local: change(local), stamp }, "PUT");
};

/** How long the page waits after a library folder changes before it reads its pictures again,
 * so a folder filling up (Lightroom exporting) is read once it pauses, in ms. */
export const NEWS_SETTLE_MS = 500;

/** The page's pictures, read again on each write and as files come and go in the library. */
export const usePictures = (
  album: string,
  changed: string,
): {
  readonly media: AlbumMedia | undefined;
  readonly error: string | undefined;
  readonly again: () => void;
} => {
  const [state, setState] = useState<{ media?: AlbumMedia; error?: string }>({});
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let live = true;
    readJson<AlbumMedia>(
      `/albums/media?${new URLSearchParams({ id: album })}`,
      undefined,
      MEDIA_API,
    )
      .then((got) => live && setState({ media: got }))
      .catch((error: unknown) => live && setState({ error: (error as Error).message }));
    return () => {
      live = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- read again on each write
  }, [album, changed, asked]);
  // A file added to, changed in or gone from a folder (or a folder gone or back) shows without a
  // reload. The tool tells of every library folder; reading this album again is cheap.
  useEffect(() => {
    let wait: ReturnType<typeof setTimeout> | undefined;
    const soon = (): void => {
      clearTimeout(wait);
      wait = setTimeout(() => setAsked((n) => n + 1), NEWS_SETTLE_MS);
    };
    const stops = [hearNews("changed", soon), hearNews("library", soon)];
    return () => {
      clearTimeout(wait);
      for (const stop of stops) stop();
    };
  }, []);
  return { media: state.media, error: state.error, again: () => setAsked((n) => n + 1) };
};

/** Whether a picture's line goes in a Stage: nothing holds it back. */
const going = (l: AlbumSync["send"][number]): boolean => !l.held?.length;

/** What a Stage would do, in counts: the pictures it adds, changes and takes off. */
export const countsOf = (sync: AlbumSync) => ({
  add: sync.send.filter(going).length,
  change: sync.update.filter(going).length,
  off: sync.remove.length,
});

/** The pictures a Stage leaves out, and why, by their names. */
export const heldOf = (sync: AlbumSync): { name: string; why: string }[] =>
  [...sync.send, ...sync.update].flatMap((l) =>
    l.held?.length ? [{ name: l.name, why: l.held.join(", ") }] : [],
  );

/** A stored tag (`scene|Harbor`) as the panel words it: `Scene: Harbor`. */
const tagWords = (tag: string): string => {
  const [g = "", ...rest] = tag.split("|");
  const group = (W.group as Readonly<Record<string, string>>)[g] ?? g;
  return rest.length ? `${group}: ${rest.join("|")}` : tag;
};

/** What a Stage changes beyond the pictures: new labels, Toolkit's gear, the page's facts. */
export const besidesOf = (sync: AlbumSync): string[] =>
  sync.parts.flatMap((part) => {
    if (!("newTags" in part)) return [];
    const facts = Object.entries(part.albumFacts ?? {});
    return [
      ...(part.newTags.length ? [W.newTags(part.newTags.map(tagWords))] : []),
      ...part.newGear.map(W.newGear),
      ...(facts.length
        ? [W.pageFacts(facts.map(([k, v]) => (v === null ? `${k} cleared` : `${k}: ${v}`)))]
        : []),
    ];
  });

/** What Save edits would write into the photo files, as the media routes preview it. */
export interface Previewed {
  readonly id: string;
  readonly changes: readonly {
    readonly file: string;
    readonly field: string;
    readonly from?: unknown;
    readonly to?: unknown;
  }[];
  readonly conflicts?: readonly {
    readonly file: string;
    readonly fact: string;
    readonly values: readonly string[];
  }[];
}

/** A Save edits write's answer: the files written, and each one exiftool couldn't write. */
export interface WriteAnswer {
  readonly written: number;
  readonly failed: readonly { readonly file: string; readonly error: string }[];
}

/** Whether a write failed for a file: on it, or on its Lightroom sidecar. */
const failedFor = (file: string, failed: ReadonlySet<string>): boolean =>
  failed.has(file) ||
  failed.has(`${file}.xmp`) ||
  failed.has(`${file.replace(/\.[^./]*$/, "")}.xmp`);

/**
 * The held edits still waiting after a write: of each, the files that failed, and its pictures on
 * the site unless their edit ran. One with nothing left goes.
 */
export const heldAfter = (
  held: readonly Held[],
  failed: ReadonlySet<string>,
  cloudRan: boolean,
): Held[] =>
  held.flatMap((h) => {
    const files = h.edit.files.filter((f) => failedFor(f, failed));
    const cloud = cloudRan ? [] : (h.edit.cloud ?? []);
    if (!files.length && !cloud.length) return [];
    const { cloud: _c, ...edit } = h.edit;
    return [{ ...h, edit: cloud.length ? { ...edit, files, cloud } : { ...edit, files } }];
  });

/** A value in a Save edits preview, in words. */
export const shownValue = (v: unknown): string =>
  v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)
    ? W.nothing
    : Array.isArray(v)
      ? v.join(", ")
      : String(v);

/** The site's preview of an edit to pictures it alone has. */
export interface CloudPreviewed {
  readonly id: string;
  readonly pictures: readonly {
    readonly entry: string;
    readonly name: string;
    readonly changes: readonly {
      readonly field: string;
      readonly from: string;
      readonly to: string;
    }[];
  }[];
}

/** The held edits to pictures the site alone has, as the cloud-edit routes take them. */
export const cloudChanges = (held: readonly Held[]) =>
  held.flatMap((h, i) =>
    h.edit.cloud?.length
      ? [
          {
            id: `held-${i}`,
            title: h.title,
            // A fact cleared is set empty: the site drops it.
            set: {
              ...h.edit.set,
              ...Object.fromEntries((h.edit.clear ?? []).map((f) => [f, ""])),
            },
            add: [...(h.edit.add ?? [])],
            remove: [...(h.edit.remove ?? [])],
            targets: h.edit.cloud.map((cloud) => ({ ref: { files: [], cloud }, was: {} })),
            source: "edit" as const,
          },
        ]
      : [],
  );
