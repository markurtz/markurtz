// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Pictures row's model: what a picture's state and name are, the edits held for Save edits
 * and what the row keeps for an album across the site's reloads, and the counts and words its
 * Stage and Save edits looks show. Nothing here draws.
 *
 * @module
 */

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { pathOfFolder } from "@markurtz/media-contract/records";
import type { AlbumMedia, Change, Picture } from "../../../app/albums/types.ts";
import type { Local } from "../../../app/albums/local.ts";
import type { AlbumSync } from "../../../app/sync/plan.ts";
import { MANAGE_API, readJson, reasonOf } from "../api.ts";
import { hearNews } from "../news.ts";
import { PICTURE_WORDS as W } from "../words.ts";
import type { ChooseBar, Stage } from "./stages.ts";
import type { BarState } from "./shape.ts";

/**
 * Where the workspace stands: its views, one picture on a screen of its own (at the Panel width),
 * or Folders (attach and detach folders).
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
    MANAGE_API,
  );

/** A picture's file number on the site, if it has one there. */
export const numberOf = (p: Picture): number | undefined => {
  const n = Number(p.cloud?.ref.entry);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

/** Whether a picture is off the page: it isn't ticked for it. */
export const isOff = (p: Picture): boolean => !p.standing.ticked;

/** A picture's name, as its tile and details say it. */
export const nameOf = (p: Picture): string =>
  p.stack?.files[0]?.name ?? p.cloud?.name ?? p.id.slice(p.id.lastIndexOf("#") + 1);

/** A picture's thumbnail: its own file's, else the site's copy. */
export const thumbOf = (p: Picture): string | undefined => {
  const file = p.stack?.files[0]?.file;
  if (file) return `${MANAGE_API}/thumb?${new URLSearchParams({ file, size: "thumb" })}`;
  return p.cloud
    ? `${MANAGE_API}/albums/thumb?${new URLSearchParams({ album: p.cloud.ref.album, entry: p.cloud.ref.entry })}`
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
  /** The stage shown: Choose, Fill in or Check (an older panel's Publish reads as Check). */
  readonly stage?: Stage | "publish";
  /** Choose's bar: its view, its sort, and its filters. */
  readonly choose?: ChooseBar;
  /** Fill in's bar: which view, its group and sort, and the filters. */
  readonly bar?: BarState;
  /** Fill in's filter was set from Check: it clears as Fill in is left. */
  readonly fromCheck?: boolean;
  /** The picture the focus goes back to as its own screen closes: its page draws for it. */
  readonly back?: string | undefined;
  /** The picture open in place or in the drawer, past the Panel width. */
  readonly open?: string | undefined;
}

const KEPT = "manage.pictures.";

const keptListeners = new Set<() => void>();

const keptCache = new Map<string, Kept>();

/** An edit kept as the machine keeps it. */
type Carried = Readonly<Record<string, unknown>>;

/** An album's edits as the machine keeps them, and which write left them there. */
interface OnDisk {
  readonly held: readonly Held[];
  readonly carried: readonly Carried[];
  readonly version: string;
}

/**
 * An album's edits as kept on this machine: read yet or not, the copy this tab last saw there
 * (its changes are made over it), the edits its web copies carry, and counts of this tab's
 * changes and of its writes the machine took, so an older read never undoes a newer change.
 */
interface Disk {
  loaded: boolean;
  base: OnDisk;
  carried: readonly Carried[];
  changes: number;
  /** How many of this tab's writes the machine has taken. */
  writes: number;
  /** The writes to the machine, one after another. */
  writing: Promise<unknown>;
  /** A read of the machine's copy on its way: everything that asks meanwhile waits on this one. */
  reading?: Promise<void>;
  /** How many of the edits the machine passed over at the last write. */
  passed?: number;
  /** A write failed: it is tried again at the next change or read, and as the tab is left. */
  unsaved: boolean;
}

const disks = new Map<string, Disk>();

/** Nothing on the machine. */
const EMPTY: OnDisk = { held: [], carried: [], version: "" };

/**
 * An album's edits as this tab knows the machine keeps them. Edits the tab kept before a reload
 * and never saw the machine keep are its own from the start, made over the copy it saw then.
 */
const diskOf = (album: string): Disk => {
  let d = disks.get(album);
  if (!d) {
    // oxlint-disable-next-line no-use-before-define -- the tab's own store, read below
    const pending = pendingOf(album);
    d = {
      loaded: false,
      base: pending?.base ?? EMPTY,
      carried: pending?.carried ?? [],
      changes: 0,
      writes: 0,
      writing: Promise.resolve(),
      unsaved: pending !== undefined,
    };
    disks.set(album, d);
  }
  return d;
};

/** What a kept edit is, to tell two apart. */
const keyOf = (x: unknown): string => JSON.stringify(x);

/** How many times each thing is in a list, by what it is. */
const countsIn = (list: readonly unknown[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const x of list) counts.set(keyOf(x), (counts.get(keyOf(x)) ?? 0) + 1);
  return counts;
};

/**
 * Joins this tab's changes to another's: what this tab took away since `base` goes, what it
 * added comes in, and everything else the machine has now stays. The same edit made twice counts
 * twice (words changed and then changed back are two edits, and the last one must stay last), so
 * each is told apart by how many of it there are, not only by what it is.
 */
export const joined = <T>(base: readonly T[], mine: readonly T[], now: readonly T[]): T[] => {
  const was = countsIn(base);
  const kept = countsIn(mine);
  // As many of each as this tab took away go, from the front.
  const going = new Map(
    [...was].map(([k, n]): [string, number] => [k, Math.max(0, n - (kept.get(k) ?? 0))]),
  );
  const out = now.filter((x) => {
    const left = going.get(keyOf(x)) ?? 0;
    going.set(keyOf(x), left - 1);
    return left <= 0;
  });
  // Each one this tab added comes in, in its order, unless the machine already has that many.
  const there = countsIn(out);
  const seen = new Map<string, number>();
  for (const x of mine) {
    const k = keyOf(x);
    const nth = (seen.get(k) ?? 0) + 1;
    seen.set(k, nth);
    if (nth > (was.get(k) ?? 0) && nth > (there.get(k) ?? 0)) out.push(x);
  }
  return out;
};

/** The machine's answer to a read, made safe. */
const onDiskOf = (got: Partial<OnDisk> | undefined): OnDisk => ({
  held: Array.isArray(got?.held) ? got.held : [],
  carried: Array.isArray(got?.carried) ? got.carried : [],
  version: typeof got?.version === "string" ? got.version : "",
});

/** Tells every view of the row that what it keeps changed. */
const heard = (): void => {
  for (const listener of keptListeners) listener();
};

/** Where a tab keeps the edits it hasn't yet seen the machine keep, until it has. */
const PENDING = "manage.pending.";

/** This tab's edits for an album not yet kept on the machine, and the copy they were made over. */
interface Pending {
  readonly base?: OnDisk;
  readonly held: readonly Held[];
  readonly carried: readonly Carried[];
}

/** This tab's edits for an album not yet kept on the machine, as this tab last had them. */
const pendingOf = (album: string): Pending | undefined => {
  try {
    const raw = sessionStorage.getItem(PENDING + album);
    return raw ? (JSON.parse(raw) as Pending) : undefined;
  } catch {
    return undefined;
  }
};

/** Keeps, or forgets, this tab's edits not yet kept on the machine. */
const setPending = (album: string, body?: Pending) => {
  try {
    if (body) sessionStorage.setItem(PENDING + album, JSON.stringify(body));
    else sessionStorage.removeItem(PENDING + album);
  } catch {
    // The machine's copy alone, then.
  }
};

/** A refusal: another tab wrote first, and this is what the machine keeps now. */
class Moved extends Error {
  readonly now: OnDisk;
  constructor(now: OnDisk) {
    super("another tab wrote first");
    this.now = now;
  }
}

/**
 * Writes this tab's edits over the copy it last saw; another tab's write since is refused. Answers
 * the copy's new version, and how many of the edits the machine couldn't read and so passed over.
 */
const putHeld = async (album: string, body: Omit<OnDisk, "version">, over: string) => {
  const text = JSON.stringify({ album, ...body, over });
  const res = await fetch(`${MANAGE_API}/held`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: text,
    // A write on its way as the tab closes or reloads still reaches the machine, where the
    // browser allows a body this size to outlive its page.
    keepalive: text.length < KEEPALIVE_MOST,
  });
  if (res.status === 409) throw new Moved(onDiskOf((await res.json()) as Partial<OnDisk>));
  if (!res.ok) throw new Error(await reasonOf(res));
  return (await res.json()) as { version: string; passed?: number };
};

/** The most a write may hold for the browser to finish it after its page is gone (64 KiB in all). */
const KEEPALIVE_MOST = 60_000;

/** How many times a write joins another tab's and tries again before it says so. */
const TRIES = 5;

/** What hears that the machine kept an album's edits: Changes, to count them again. */
const keptHearers = new Set<() => void>();

/** Hears, for the page's life, each time the machine keeps an album's edits. */
export const onHeldKept = (hear: () => void): void => {
  keptHearers.add(hear);
};

/**
 * Keeps an album's edits on this machine, after any write before it. Another tab's write in
 * between is read and joined to this tab's changes, then written again; a refusal is said.
 */
const writeDisk = (album: string): void => {
  const d = diskOf(album);
  // Until the machine has them, the tab keeps them too: a reload in the meantime loses none.
  setPending(album, { base: d.base, held: keptOf(album).held, carried: d.carried });
  const send = async (): Promise<void> => {
    for (let n = 1; ; n += 1) {
      const at = d.changes;
      const body = { held: keptOf(album).held, carried: d.carried };
      try {
        // oxlint-disable-next-line no-await-in-loop -- tried again only once refused
        const { version, passed = 0 } = await putHeld(album, body, d.base.version);
        d.base = { ...body, version };
        d.writes += 1;
        d.unsaved = false;
        if (d.changes === at) setPending(album);
        // Said when their number changes, not again at every write after.
        if (passed && passed !== d.passed)
          // oxlint-disable-next-line no-use-before-define -- the row's own store, set below
          keep(album, (k) => ({ ...k, said: W.passedOver(passed) }), false);
        d.passed = passed;
        for (const hear of keptHearers) hear();
        return;
      } catch (error) {
        if (!(error instanceof Moved) || n >= TRIES) throw error;
        const { now } = error;
        const mine = keptOf(album);
        const held = joined(d.base.held, mine.held, now.held);
        d.carried = joined(d.base.carried, d.carried, now.carried);
        d.base = now;
        keptCache.set(album, { ...mine, held });
        setPending(album, { base: now, held, carried: d.carried });
        heard();
      }
    }
  };
  d.writing = d.writing.then(send).catch((error: unknown) => {
    // The tab keeps them, and the write is tried again: see {@link Disk.unsaved}.
    d.unsaved = true;
    // oxlint-disable-next-line no-use-before-define -- the row's own store, set below
    keep(album, (k) => ({ ...k, said: W.notKept((error as Error).message) }), false);
  });
};

/**
 * One read of an album's edits from this machine, joined to this tab's: what the tab took away
 * since the copy it last saw goes, what it added stays, and the rest is the machine's. So the
 * tab's own edits outlive any read, whether they were made before the first read came, kept
 * over a reload, or left unwritten by a write that failed. A read the tab's own write overtook
 * is older than what the tab has, and is made again.
 */
const readDisk = async (album: string, d: Disk): Promise<void> => {
  for (let n = 1; n <= TRIES; n += 1) {
    const wrote = d.writes;
    let now: OnDisk;
    try {
      now = onDiskOf(
        // oxlint-disable-next-line no-await-in-loop -- read again only once overtaken
        await media<Partial<OnDisk>>(`/held?${new URLSearchParams({ album })}`, undefined, "GET"),
      );
    } catch {
      // Not read, so not loaded: the tab keeps its edits itself (see `keep`) until a read comes.
      return;
    }
    if (d.writes !== wrote) continue;
    const mine = keptOf(album);
    const held = joined(d.base.held, mine.held, now.held);
    const carried = joined(d.base.carried, d.carried, now.carried);
    d.loaded = true;
    d.base = now;
    d.carried = carried;
    if (keyOf(held) !== keyOf(mine.held)) keptCache.set(album, { ...mine, held });
    if (keyOf(held) !== keyOf(now.held) || keyOf(carried) !== keyOf(now.carried)) {
      // The joined edits are a change of this tab's, like any other: written, and kept till then.
      d.changes += 1;
      writeDisk(album);
    } else {
      d.unsaved = false;
      setPending(album);
    }
    heard();
    return;
  }
};

/**
 * Reads an album's edits from this machine, so a closed tab, a crash or another tab loses none,
 * and again as the tab comes back to the front. Everything that asks while a read is on its way
 * shares that read, so two can't finish out of order.
 */
export const loadHeld = (album: string): Promise<void> => {
  const d = diskOf(album);
  d.reading ??= readDisk(album, d).finally(() => {
    delete d.reading;
  });
  return d.reading;
};

/** What the row kept for an album, or a fresh grid. Read only: see {@link useAlbumKept} for the load. */
const keptOf = (album: string): Kept => {
  const cached = keptCache.get(album);
  if (cached) return cached;
  // Edits this tab kept and never saw the machine keep are the tab's from the start.
  let kept: Kept = { view: { name: "work" }, held: pendingOf(album)?.held ?? [] };
  try {
    const raw = sessionStorage.getItem(KEPT + album);
    if (raw) kept = { ...(JSON.parse(raw) as Kept), held: kept.held };
  } catch {
    // Storage that can't be read keeps nothing: the grid, fresh.
  }
  keptCache.set(album, kept);
  return kept;
};

/**
 * A change of this tab's to an album's edits: written to the machine once its copy has been read.
 * Until then the tab keeps them itself, over the copy it last saw, and asks for the read again,
 * so a reload before the machine could be read loses nothing.
 */
const heldChanged = (album: string, held: readonly Held[]): void => {
  const d = diskOf(album);
  d.changes += 1;
  if (d.loaded) writeDisk(album);
  else {
    setPending(album, { base: d.base, held, carried: d.carried });
    void loadHeld(album);
  }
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
  if (write && next.held !== before.held) heldChanged(album, next.held);
  heard();
};

/** The edits an album's web copies carry, as this machine keeps them. */
export const carriedFor = (album: string): readonly Carried[] => {
  const d = diskOf(album);
  if (!d.loaded) void loadHeld(album);
  return d.carried;
};

/** Keeps the edits an album's web copies carry, on this machine. */
export const keepCarried = (album: string, carried: readonly Carried[]): void => {
  const d = diskOf(album);
  if (keyOf(d.carried) === keyOf(carried)) return;
  d.carried = carried;
  heldChanged(album, keptOf(album).held);
};

/**
 * As the tab comes to the front, reads every album's edits again: another tab may have changed
 * them. As it is left (hidden, closed or reloaded), writes again what an earlier write failed to.
 */
const again = (): void => {
  if (document.visibilityState === "visible") {
    for (const album of disks.keys()) void loadHeld(album);
    return;
  }
  for (const [album, d] of disks) if (d.loaded && d.unsaved) writeDisk(album);
};

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", again);
  globalThis.addEventListener("pagehide", again);
}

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

/**
 * What the row keeps for an album, followed as it changes. Following it is what first reads the
 * album's edits from this machine: once the row is on the page, never while it is being drawn.
 */
export const useAlbumKept = (album: string): Kept => {
  const follow = useCallback(
    (listener: () => void) => {
      keptListeners.add(listener);
      if (!diskOf(album).loaded) void loadHeld(album);
      return () => keptListeners.delete(listener);
    },
    [album],
  );
  return useSyncExternalStore(follow, () => keptOf(album));
};

/** Whether an album's views show, rather than one of its screens (a picture, Folders). */
export const useOnGrid = (album: string): boolean => useAlbumKept(album).view.name === "work";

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
      // A plain keyword is named with no group in front.
      const cut = tag.indexOf("|");
      const g = cut < 0 ? "keywords" : tag.slice(0, cut);
      const name = tag.slice(cut + 1);
      const list = (next[g] as readonly string[] | undefined) ?? [];
      next[g] = edit.add?.includes(tag)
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

/** A picture as the ticked list names it: its fingerprint first, then each of its own files. */
export interface TickRef {
  readonly fingerprint?: string;
  readonly name: string;
  readonly file?: string;
}

/** The pictures' refs for the ticked list: each file of a picture's own here, or its name on the site. */
export const tickRefs = (pictures: readonly Picture[]): TickRef[] =>
  pictures.flatMap((p) => {
    const fp = p.fingerprint ? { fingerprint: p.fingerprint } : {};
    const files = (p.stack?.files ?? []).filter((f) => f.kind !== "source");
    if (!files.length) return [Object.assign({ name: p.cloud?.name ?? nameOf(p) }, fp)];
    // A file edited since it went up has other pixels than the site's copy: the site's goes with
    // it, so a tick or an untick is of the picture, whichever the list knows it by.
    const sites =
      p.cloud?.fingerprint && p.cloud.fingerprint !== p.fingerprint
        ? [{ fingerprint: p.cloud.fingerprint, name: p.cloud.name }]
        : [];
    return [
      ...files.map((f) =>
        Object.assign({ name: f.file.slice(f.file.lastIndexOf("/") + 1), file: f.file }, fp),
      ),
      ...sites,
    ];
  });

/** A refusal of a tick: the list moved since it was read. */
interface TickRefused {
  readonly stamp: string;
}

/**
 * Ticks pictures for the site, or unticks them: the album's ticked list, which is all that goes
 * up, changes over the version read. Another window's change since is read and the tick made
 * over it once more. Answers the list's new version.
 */
export const tickPictures = async (
  album: string,
  stamp: string,
  pictures: readonly Picture[],
  on: boolean,
): Promise<string> => {
  const refs = tickRefs(pictures);
  const send = (over: string) =>
    fetch(`${MANAGE_API}/albums/ticked`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ album, stamp: over, ...(on ? { on: refs } : { off: refs }) }),
    });
  // Another tab's tick in between is joined by sending again over its stamp, as many times as
  // an edit's write tries.
  let res = await send(stamp);
  for (let n = 1; res.status === 409 && n < TRIES; n += 1)
    // oxlint-disable-next-line no-await-in-loop -- each try goes over the last answer's stamp
    res = await send(((await res.json()) as TickRefused).stamp);
  if (!res.ok) throw new Error(await reasonOf(res));
  return ((await res.json()) as { stamp: string }).stamp;
};

/** Changes the local settings, over the version read. */
export const changeLocal = async (change: (local: Local) => Local): Promise<void> => {
  const { local, stamp } = await media<{ local: Local; stamp: string }>("/local", undefined);
  await media<unknown>("/local", { local: change(local), stamp }, "PUT");
};

/** How long the page waits after a library folder changes before it reads its pictures again,
 * so a folder filling up (Lightroom exporting) is read once it pauses, in ms. */
export const NEWS_SETTLE_MS = 500;

/** No picture waits. */
const NONE_WAIT: ReadonlySet<number> = new Set();

/**
 * The numbers of the page's pictures whose web copies wait on this machine for Publish, read again
 * with the pictures (`read` is theirs as last read). A client gallery stages nothing: `on` is off.
 */
export const useWaiting = (album: string, read: unknown, on: boolean): ReadonlySet<number> => {
  const [waiting, setWaiting] = useState<{ of: string; numbers: ReadonlySet<number> }>();
  useEffect(() => {
    if (!on || read === undefined) return undefined;
    let live = true;
    readJson<{ numbers: readonly number[] }>(`/staged?${new URLSearchParams({ page: album })}`)
      .then((got) => live && setWaiting({ of: album, numbers: new Set(got.numbers) }))
      // Unknown, it says nothing: the pictures stand as the album's read has them.
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [album, read, on]);
  return on && waiting?.of === album ? waiting.numbers : NONE_WAIT;
};

/** The page's pictures, read again on each write and as files come and go in the library. */
export const usePictures = (
  album: string,
  changed: string,
): {
  readonly media: AlbumMedia | undefined;
  readonly error: string | undefined;
  readonly again: () => void;
} => {
  // Kept with the album it is of: another album's pictures never stand in while this one's load.
  const [state, setState] = useState<{ of?: string; media?: AlbumMedia; error?: string }>({});
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let live = true;
    // A read the page no longer wants stops, so the app stops reading for it.
    const gone = new AbortController();
    readJson<AlbumMedia>(
      `/albums/media?${new URLSearchParams({ id: album })}`,
      { signal: gone.signal },
      MANAGE_API,
    )
      .then((got) => live && setState({ of: album, media: got }))
      .catch((error: unknown) => live && setState({ of: album, error: (error as Error).message }));
    return () => {
      live = false;
      gone.abort();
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
  const askAgain = useCallback(() => setAsked((n) => n + 1), []);
  const own = state.of === album ? state : {};
  return { media: own.media, error: own.error, again: askAgain };
};

/** Whether a picture's line goes in a Stage: nothing holds it back. */
const going = (l: AlbumSync["send"][number]): boolean => !l.held?.length;

/** What a Stage would do, in counts: the pictures it adds, changes and takes off. */
export const countsOf = (sync: AlbumSync) => ({
  add: sync.send.filter(going).length,
  change: sync.update.filter(going).length,
  off: sync.remove.length,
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

/**
 * The edits waiting once some of them were written: those written go, what is left of them
 * (the files that failed) stays, and so does every edit that joined the list since they were
 * looked at, from another window or from the site.
 */
export const heldWithout = (
  now: readonly Held[],
  written: readonly Held[],
  left: readonly Held[],
): Held[] => {
  const gone = new Set(written.map(keyOf));
  return [...left, ...now.filter((h) => !gone.has(keyOf(h)))];
};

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

/** What edits waiting would write, looked at first: into files, and on the site's own copies. */
export interface HeldPreview {
  readonly files?: Previewed;
  readonly cloud?: CloudPreviewed;
}

/**
 * Previews the edits waiting for an album: those to files, and those to pictures only the site
 * has. Nothing is written.
 */
export const previewHeld = async (album: string, held: readonly Held[]): Promise<HeldPreview> => {
  const title = held.length === 1 ? (held[0] as Held).title : W.editsOf(held.length);
  // Each edit's files alone: the site's copies go to the cloud-edit routes.
  const edits = held.flatMap(({ edit }) => {
    const { files, set, clear, add, remove } = edit;
    return files.length
      ? [
          {
            files,
            ...(set ? { set } : {}),
            ...(clear ? { clear } : {}),
            ...(add ? { add } : {}),
            ...(remove ? { remove } : {}),
          },
        ]
      : [];
  });
  const changes = cloudChanges(held);
  const [files, cloud] = await Promise.all([
    edits.length ? media<Previewed>("/edits", { title, edits }) : undefined,
    changes.length ? media<CloudPreviewed>("/cloud-edit/preview", { album, changes }) : undefined,
  ]);
  return { ...(files ? { files } : {}), ...(cloud ? { cloud } : {}) };
};

/**
 * Writes the edits a preview showed: into the files, then on the site's own copies. Only the
 * edits looked at are written, so only those come off the waiting list: one that joined it since
 * (from another window, or made on the site) stays, and is written another time.
 *
 * @param held The edits the preview was made from.
 * @param onHeld Changes the waiting list from what it is now, as each step lands.
 * @returns What the file write said, and the web copies the site couldn't stamp.
 * @throws What a step threw; what was written before it has come off the list already.
 */
export const writeHeld = async (
  album: string,
  shown: HeldPreview,
  held: readonly Held[],
  onHeld: (change: (now: readonly Held[]) => readonly Held[]) => void,
): Promise<{ answer: WriteAnswer; site: readonly string[] }> => {
  let mine = held;
  const took = (left: readonly Held[]): void => {
    const written = mine;
    onHeld((now) => heldWithout(now, written, left));
    mine = left;
  };
  let answer: WriteAnswer = {
    written: shown.files ? new Set(shown.files.changes.map((c) => c.file)).size : 0,
    failed: [],
  };
  let site: readonly string[] = [];
  if (shown.files) {
    answer = (await media<{ done: WriteAnswer }>(`/previews/${shown.files.id}/run`, {})).done;
    // What went into the files waits no more, whatever happens on the site next: it comes off
    // here and off the site's waiting list at once, so a later failure can't bring it back.
    const before = mine;
    took(heldAfter(mine, new Set(answer.failed.map((f) => f.file)), false));
    const still = new Set(mine.flatMap((h) => (h.waiting ? [h.waiting] : [])));
    await dropWaiting(
      album,
      before.filter((h) => h.waiting && !still.has(h.waiting)),
    );
  }
  if (shown.cloud) {
    const { done } = await media<{ done: { failed: readonly string[] } }>(
      `/previews/${shown.cloud.id}/run`,
      {},
    );
    site = done.failed;
    // Each edit left waits for its files alone: those are all that failed.
    took(heldAfter(mine, new Set(mine.flatMap((h) => h.edit.files)), true));
  }
  return { answer, site };
};
