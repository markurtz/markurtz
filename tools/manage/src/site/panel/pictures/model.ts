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
import { PICTURE_WORDS as W } from "../words.ts";
import type { Stage } from "./Bar.tsx";
import { blockWords, type BarState } from "./shape.ts";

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
 * the edits waiting for Publish. A reload follows each write of a page file. Where it stood is
 * this tab's own; the edits waiting are kept on this machine (see {@link loadHeld}).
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

/** An edit kept as the machine keeps it. */
type Carried = Readonly<Record<string, unknown>>;

/**
 * An album's edits as kept on this machine: read yet or not, the edits its web copies carry,
 * and a count of this tab's changes, so an older read never undoes a newer change.
 */
interface Disk {
  loaded: boolean;
  carried: readonly Carried[];
  changes: number;
  /** The writes to the machine, one after another. */
  writing: Promise<unknown>;
}

const disks = new Map<string, Disk>();

/** An album's edits as this tab knows the machine keeps them. */
const diskOf = (album: string): Disk => {
  let d = disks.get(album);
  if (!d) {
    d = { loaded: false, carried: [], changes: 0, writing: Promise.resolve() };
    disks.set(album, d);
  }
  return d;
};

/** What a kept edit is, to tell two apart. */
const keyOf = (x: unknown): string => JSON.stringify(x);

/** Tells every view of the row that what it keeps changed. */
const heard = (): void => {
  for (const listener of keptListeners) listener();
};

/** Where a tab keeps the edits it hasn't yet seen the machine keep, until it has. */
const PENDING = "manage.pending.";

/** This tab's edits for an album not yet kept on the machine, as this tab last had them. */
const pendingOf = (album: string): { held: Held[]; carried: Carried[] } | undefined => {
  try {
    const raw = sessionStorage.getItem(PENDING + album);
    return raw ? (JSON.parse(raw) as { held: Held[]; carried: Carried[] }) : undefined;
  } catch {
    return undefined;
  }
};

/** Keeps, or forgets, this tab's edits not yet kept on the machine. */
const setPending = (
  album: string,
  body?: { held: readonly Held[]; carried: readonly Carried[] },
) => {
  try {
    if (body) sessionStorage.setItem(PENDING + album, JSON.stringify(body));
    else sessionStorage.removeItem(PENDING + album);
  } catch {
    // The machine's copy alone, then.
  }
};

/** Keeps an album's edits on this machine, after any write before it; a refusal is said. */
const writeDisk = (album: string): void => {
  const d = diskOf(album);
  const body = { held: keptOf(album).held, carried: d.carried };
  // Until the machine has them, the tab keeps them too: a reload in the meantime loses none.
  setPending(album, body);
  const at = d.changes;
  d.writing = d.writing
    .then(() => media<unknown>("/held", { album, ...body }, "PUT"))
    .then(() => {
      if (diskOf(album).changes === at) setPending(album);
      return undefined;
    })
    .catch((error: unknown) =>
      // oxlint-disable-next-line no-use-before-define -- the row's own store, set below
      keep(album, (k) => ({ ...k, said: W.notKept((error as Error).message) }), false),
    );
};

/**
 * Reads an album's edits from this machine, so a closed tab, a crash or another tab loses none.
 * Read first, the edits this tab made before the read came are kept beside them; read again (as
 * the tab comes back to the front), the machine's win unless this tab changed them since.
 */
export const loadHeld = async (album: string): Promise<void> => {
  const d = diskOf(album);
  const since = d.changes;
  let got: { held?: Held[]; carried?: Carried[] };
  try {
    got = await media<{ held?: Held[]; carried?: Carried[] }>(
      `/held?${new URLSearchParams({ album })}`,
      undefined,
      "GET",
    );
  } catch {
    // Not read: this tab's own edits stand, and are written as they change.
    d.loaded = true;
    return;
  }
  const held = Array.isArray(got.held) ? got.held : [];
  const carried = Array.isArray(got.carried) ? got.carried : [];
  const first = !d.loaded;
  d.loaded = true;
  if (!first && d.changes !== since) return;
  const mine = keptOf(album);
  if (first) {
    // A write this tab made that the machine may not have yet is this tab's latest: it stands.
    const pending = pendingOf(album);
    const base = pending ?? { held, carried };
    const known = new Set(base.held.map(keyOf));
    const added = mine.held.filter((h) => !known.has(keyOf(h)));
    const knownCarried = new Set(base.carried.map(keyOf));
    const more = d.carried.filter((c) => !knownCarried.has(keyOf(c)));
    d.carried = [...base.carried, ...more];
    keptCache.set(album, { ...mine, held: [...base.held, ...added] });
    if (pending || added.length || more.length) writeDisk(album);
  } else {
    d.carried = carried;
    keptCache.set(album, { ...mine, held });
  }
  heard();
};

/** What the row kept for an album, or a fresh grid. */
const keptOf = (album: string): Kept => {
  const cached = keptCache.get(album);
  if (cached) return cached;
  let kept: Kept = { view: { name: "work" }, held: [] };
  try {
    const raw = sessionStorage.getItem(KEPT + album);
    if (raw) kept = { ...(JSON.parse(raw) as Kept), held: [] };
  } catch {
    // Storage that can't be read keeps nothing: the grid, fresh.
  }
  keptCache.set(album, kept);
  if (!diskOf(album).loaded) void loadHeld(album);
  return kept;
};

/**
 * Keeps a change to what the row keeps for an album; a change to the edits waiting is kept on
 * this machine too (`write` false only for the row's own words about a write that failed).
 */
export const keep = (album: string, change: (k: Kept) => Kept, write = true): void => {
  const before = keptOf(album);
  const next = change(before);
  keptCache.set(album, next);
  try {
    const { held: _held, ...here } = next;
    sessionStorage.setItem(KEPT + album, JSON.stringify(here));
  } catch {
    // Kept for this page's life alone.
  }
  if (write && next.held !== before.held) {
    const d = diskOf(album);
    d.changes += 1;
    if (d.loaded) writeDisk(album);
  }
  heard();
};

/** The edits an album's web copies carry, as this machine keeps them. */
export const carriedFor = (album: string): readonly Carried[] => {
  keptOf(album);
  return diskOf(album).carried;
};

/** Keeps the edits an album's web copies carry, on this machine. */
export const keepCarried = (album: string, carried: readonly Carried[]): void => {
  const d = diskOf(album);
  if (keyOf(d.carried) === keyOf(carried)) return;
  d.carried = carried;
  d.changes += 1;
  if (d.loaded) writeDisk(album);
};

/** Reads every album's edits again as the tab comes to the front: another tab may have changed them. */
const again = (): void => {
  if (document.visibilityState !== "visible") return;
  for (const [album, d] of disks) if (d.loaded) void loadHeld(album);
};

if (typeof document !== "undefined") document.addEventListener("visibilitychange", again);

/**
 * Forgets what every album's workspace kept, as a test starts afresh; `reload` keeps the stored part,
 * as a page load does.
 */
export const forgetKept = (reload = false): void => {
  keptCache.clear();
  disks.clear();
  if (reload) return;
  try {
    sessionStorage.clear();
  } catch {
    // Nothing kept there.
  }
};

/** The edits waiting in an album's workspace for Publish, as this machine keeps them. */
export const heldFor = (album: string): readonly Held[] => keptOf(album).held;

/** What the row keeps for an album, followed as it changes. */
export const useKept = (album: string): Kept =>
  useSyncExternalStore(
    (listener) => {
      keptListeners.add(listener);
      return () => keptListeners.delete(listener);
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

/** The page's pictures, read again on each write. */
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
    l.held?.length ? [{ name: l.name, why: blockWords(l.held) }] : [],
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
