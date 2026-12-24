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
import { MEDIA_API, readJson, reasonOf } from "../api.ts";
import { hearNews } from "../news.ts";
import { PICTURE_WORDS as W } from "../words.ts";
import type { ChooseBar, Stage } from "./stages.ts";
import { blockWords, type BarState } from "./shape.ts";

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
    MEDIA_API,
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
 * (its changes are made over it), the edits its web copies carry, and a count of this tab's
 * changes, so an older read never undoes a newer change.
 */
interface Disk {
  loaded: boolean;
  base: OnDisk;
  carried: readonly Carried[];
  changes: number;
  /** The writes to the machine, one after another. */
  writing: Promise<unknown>;
}

const disks = new Map<string, Disk>();

/** Nothing on the machine. */
const EMPTY: OnDisk = { held: [], carried: [], version: "" };

/** An album's edits as this tab knows the machine keeps them. */
const diskOf = (album: string): Disk => {
  let d = disks.get(album);
  if (!d) {
    d = { loaded: false, base: EMPTY, carried: [], changes: 0, writing: Promise.resolve() };
    disks.set(album, d);
  }
  return d;
};

/** What a kept edit is, to tell two apart. */
const keyOf = (x: unknown): string => JSON.stringify(x);

/**
 * Joins this tab's changes to another's: what this tab took away since `base` goes, what it
 * added comes in, and everything else the machine has now stays.
 */
export const joined = <T>(base: readonly T[], mine: readonly T[], now: readonly T[]): T[] => {
  const was = new Set(base.map(keyOf));
  const kept = new Set(mine.map(keyOf));
  const gone = new Set([...was].filter((k) => !kept.has(k)));
  const out = now.filter((x) => !gone.has(keyOf(x)));
  const there = new Set(out.map(keyOf));
  for (const x of mine) if (!was.has(keyOf(x)) && !there.has(keyOf(x))) out.push(x);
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

/** Writes this tab's edits over the copy it last saw; another tab's write since is refused. */
const putHeld = async (album: string, body: Omit<OnDisk, "version">, over: string) => {
  const res = await fetch(`${MEDIA_API}/held`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ album, ...body, over }),
  });
  if (res.status === 409) throw new Moved(onDiskOf((await res.json()) as Partial<OnDisk>));
  if (!res.ok) throw new Error(await reasonOf(res));
  return ((await res.json()) as { version: string }).version;
};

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
        const version = await putHeld(album, body, d.base.version);
        d.base = { ...body, version };
        if (d.changes === at) setPending(album);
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
  d.writing = d.writing.then(send).catch((error: unknown) =>
    // oxlint-disable-next-line no-use-before-define -- the row's own store, set below
    keep(album, (k) => ({ ...k, said: W.notKept((error as Error).message) }), false),
  );
};

/**
 * Reads an album's edits from this machine, so a closed tab, a crash or another tab loses none.
 * Read first, the edits this tab made before the read came, and any it kept but never saw the
 * machine keep, are joined to the machine's; read again (as the tab comes back to the front),
 * the machine's win unless this tab changed them since.
 */
export const loadHeld = async (album: string): Promise<void> => {
  const d = diskOf(album);
  const since = d.changes;
  let now: OnDisk;
  try {
    now = onDiskOf(
      await media<Partial<OnDisk>>(`/held?${new URLSearchParams({ album })}`, undefined, "GET"),
    );
  } catch {
    // Not read: this tab's own edits stand, and are written as they change.
    d.loaded = true;
    return;
  }
  const first = !d.loaded;
  d.loaded = true;
  if (!first && d.changes !== since) return;
  const mine = keptOf(album);
  if (first) {
    // Edits this tab kept that the machine may not have: joined to what it has now.
    const pending = pendingOf(album);
    const base = pending?.base ?? EMPTY;
    let held = pending ? joined(base.held, pending.held, now.held) : [...now.held];
    let carried = pending ? joined(base.carried, pending.carried, now.carried) : [...now.carried];
    held = joined([], mine.held, held);
    carried = joined([], d.carried, carried);
    d.base = now;
    d.carried = carried;
    keptCache.set(album, { ...mine, held });
    if (keyOf(held) !== keyOf(now.held) || keyOf(carried) !== keyOf(now.carried)) writeDisk(album);
    else setPending(album);
  } else {
    d.base = now;
    d.carried = now.carried;
    keptCache.set(album, { ...mine, held: now.held });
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
    fetch(`${MEDIA_API}/albums/ticked`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ album, stamp: over, ...(on ? { on: refs } : { off: refs }) }),
    });
  let res = await send(stamp);
  if (res.status === 409) res = await send(((await res.json()) as TickRefused).stamp);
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
  const [state, setState] = useState<{ media?: AlbumMedia; error?: string }>({});
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let live = true;
    // A read the page no longer wants stops, so the app stops reading for it.
    const gone = new AbortController();
    readJson<AlbumMedia>(
      `/albums/media?${new URLSearchParams({ id: album })}`,
      { signal: gone.signal },
      MEDIA_API,
    )
      .then((got) => live && setState({ media: got }))
      .catch((error: unknown) => live && setState({ error: (error as Error).message }));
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

/** The site's words a Stage replaces with the files' own, each in words. */
export const replacedOf = (sync: AlbumSync): string[] =>
  [...sync.send, ...sync.update].flatMap((l) =>
    (l.replaces ?? []).map((r) =>
      W.replaced(l.name, W.wordField[r.field] ?? r.field, r.site, r.file),
    ),
  );

/** A stored tag (`scene|Harbor`) as the panel words it: `Scene: Harbor`. */
const tagWords = (tag: string): string => {
  const [g = "", ...rest] = tag.split("|");
  const group = (W.group as Readonly<Record<string, string>>)[g] ?? g;
  return rest.length ? `${group}: ${rest.join("|")}` : tag;
};

/** What a Stage changes beyond the pictures: new labels and the page's empty facts. */
export const besidesOf = (sync: AlbumSync): string[] =>
  sync.parts.flatMap((part) => {
    if (!("newTags" in part)) return [];
    const facts = Object.entries(part.albumFacts ?? {});
    return [
      ...(part.newTags.length ? [W.newTags(part.newTags.map(tagWords))] : []),
      ...(facts.length ? [W.pageFacts(facts.map(([k, v]) => `${k}: ${v}`))] : []),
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
