// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The pictures ticked for each album and client gallery: the only ones that go up. Kept on this
 * machine beside the local settings (`ticked/<item>.json`, never committed), one list per item,
 * each picture by its fingerprint and its file. The manager never ticks or unticks one by itself:
 * a file new to a folder isn't on the list, and a ticked file gone from its folder stays on it.
 *
 * An item with no list yet starts from what its page has now: every picture on the site is
 * ticked and the rest are not (how it stood under the old Include rule). That first list is only
 * read, never written: a look at what a send would do writes nothing, and the list is kept from
 * the first tick, untick or send.
 *
 * Each write names the stamp it was made over, so two tabs never write over each other.
 *
 * @module
 */

import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { itemOf, localDir, readRecord } from "../catalog/records.ts";
import { writeWhole } from "../shared/yaml.ts";

/** One ticked picture: its pixels' fingerprint when known, its file name, its file here. */
export interface TickedEntry {
  readonly fingerprint?: string | undefined;
  readonly name: string;
  /** Its file on this machine, when ticked here; a picture first ticked on the site has none. */
  readonly file?: string | undefined;
}

/** An item's ticked pictures. */
export interface TickedList {
  readonly version: 1;
  /** Which write left it; empty for a list never written. */
  readonly stamp: string;
  readonly ticked: readonly TickedEntry[];
  /** Where the list began: moved from what the page had, or new (an item with nothing yet). */
  readonly from: "moved" | "new";
  /**
   * Where a list that couldn't be read was put, on the read that found it: this one starts again
   * from the page, and that file still holds whatever ticks it had.
   */
  readonly aside?: string;
}

/** A file as sync and the album read it: none for a picture known only by the site's name. */
export interface TickedFile {
  readonly file?: string | undefined;
  readonly name?: string | undefined;
  readonly fingerprint?: string | undefined;
}

/** The folder the lists are kept in, beside the local settings. */
export const tickedDir = (): string => join(localDir(), "ticked");

/** An item's list's file: its page path made safe as a file name. */
const tickedFile = (item: string): string =>
  join(tickedDir(), `${encodeURIComponent(itemOf(item).path)}.json`);

/** The pictures an item's page has now, as a first list. */
const onThePage = (item: string): TickedEntry[] =>
  (readRecord(itemOf(item).path)?.files ?? []).map((f) => ({
    fingerprint: f.fingerprint,
    name: f.name,
  }));

/** Writes a list whole: written aside and flushed, then moved in place. */
const put = (item: string, list: Omit<TickedList, "stamp" | "version">): TickedList => {
  const out: TickedList = { version: 1, stamp: randomUUID(), ...list };
  writeWhole(tickedFile(item), `${JSON.stringify(out)}\n`);
  return out;
};

/** Whether a value read is a ticked entry. */
const isEntry = (e: unknown): e is TickedEntry =>
  typeof (e as TickedEntry | null)?.name === "string" &&
  ["string", "undefined"].includes(typeof (e as TickedEntry).fingerprint) &&
  ["string", "undefined"].includes(typeof (e as TickedEntry).file);

/** A first list's stamp: the same for the same pictures, so a write over it finds it unchanged. */
const seedStamp = (ticked: readonly TickedEntry[]): string =>
  `page-${createHash("sha256")
    .update(JSON.stringify(ticked.map((e) => [e.fingerprint ?? "", e.name]).toSorted()))
    .digest("hex")
    .slice(0, 16)}`;

/** The items whose list was moved aside and whose pictures weren't told of yet: see {@link tellAside}. */
const asides = new Set<string>();

/**
 * Whether an item's list was moved aside since this last answered yes: whichever read of the list
 * met the broken file, the page's pictures are the ones to say so, once.
 */
export const tellAside = (item: string): boolean => asides.delete(itemOf(item).path);

/**
 * An item's ticked pictures. An item with no list kept starts from what its page has (or `seed`,
 * for a client gallery, whose photos the caller has read), and nothing is written for it. A file
 * that can't be read as a list is moved aside, named in the answer, and the list starts again.
 */
export const readTicked = (item: string, seed?: () => readonly TickedEntry[]): TickedList => {
  const file = tickedFile(item);
  let aside: string | undefined;
  if (existsSync(file)) {
    let got: Partial<TickedList> | null = null;
    try {
      got = JSON.parse(readFileSync(file, "utf8")) as Partial<TickedList> | null;
    } catch {
      // Not a list: moved aside below.
    }
    if (Array.isArray(got?.ticked))
      return {
        version: 1,
        stamp: typeof got.stamp === "string" ? got.stamp : "old",
        ticked: got.ticked.filter(isEntry),
        from: got.from === "new" ? "new" : "moved",
      };
    aside = `${file}.unreadable-${Date.now()}`;
    renameSync(file, aside);
    asides.add(itemOf(item).path);
    console.warn(
      `${itemOf(item).path}'s ticked list couldn't be read, so it starts again from its page. The file is kept as ${aside}`,
    );
  }
  const first = seed ? [...seed()] : onThePage(item);
  return {
    version: 1,
    stamp: first.length ? seedStamp(first) : "",
    ticked: first,
    from: first.length ? "moved" : "new",
    ...(aside === undefined ? {} : { aside }),
  };
};

/**
 * An item's list's version as kept, read without starting one: none while it has none, "old"
 * for one that can't be read.
 */
export const tickedStamp = (item: string): string => {
  const file = tickedFile(item);
  if (!existsSync(file)) return "";
  try {
    const got = JSON.parse(readFileSync(file, "utf8")) as { stamp?: unknown } | null;
    return typeof got?.stamp === "string" ? got.stamp : "old";
  } catch {
    return "old";
  }
};

/** No fingerprints: what a caller that hasn't read the item's folders knows of them. */
const NONE_HERE: ReadonlySet<string> = new Set();

/**
 * Whether an entry names a file: by fingerprint, by its file here, else by its name. The name
 * decides only while the entry's own picture can't be told apart by its pixels: two cameras, or a
 * counter that rolled over, give two pictures one name.
 *
 * @param here The fingerprints of the files in the item's folders.
 */
const names = (e: TickedEntry, f: TickedFile, here: ReadonlySet<string> = NONE_HERE): boolean => {
  if (e.fingerprint && f.fingerprint && e.fingerprint === f.fingerprint) return true;
  if (e.file !== undefined && f.file !== undefined) return e.file === f.file;
  // The entry is known by its pixels, and this file's aren't those (or aren't known yet). A
  // file here is then another picture while the entry's own is in the folders too, and so is a
  // file of the site's of other pixels. Only with the entry's own gone is a file of its name
  // the same picture, edited since.
  if (e.fingerprint && f.file !== undefined && here.has(e.fingerprint)) return false;
  if (e.fingerprint && f.fingerprint && f.file === undefined) return false;
  // The entry is known by its file here, and this is the site's file of pixels a file in the
  // folders has: that file answers for itself, by its place, whichever it is.
  if (!e.fingerprint && e.file !== undefined && f.file === undefined && f.fingerprint)
    if (here.has(f.fingerprint)) return false;
  const name = f.name ?? (f.file === undefined ? undefined : basename(f.file));
  return name !== undefined && e.name.toLowerCase() === name.toLowerCase();
};

/**
 * Whether two entries name one picture: by fingerprint, by file here, else by name. Two known
 * by different pixels are two pictures, whatever their names: unticking one never takes the
 * other. One known only by its pixels and one known only by its file here are one picture by
 * name, unless a file in the folders has those pixels: that file is the first one's, and two
 * folders can hold two pictures of one name.
 *
 * @param here The fingerprints of the files in the item's folders.
 */
const same = (a: TickedEntry, b: TickedEntry, here: ReadonlySet<string> = NONE_HERE): boolean => {
  if (a.fingerprint && b.fingerprint) {
    if (a.fingerprint === b.fingerprint) return true;
    return a.file !== undefined && a.file === b.file;
  }
  if (a.file !== undefined && b.file !== undefined) return a.file === b.file;
  const [byPixels, other] = a.fingerprint ? [a, b] : [b, a];
  if (byPixels.fingerprint && byPixels.file === undefined && other.file !== undefined)
    if (here.has(byPixels.fingerprint)) return false;
  return a.name.toLowerCase() === b.name.toLowerCase();
};

/**
 * Whether a file is ticked on a list.
 *
 * @param here The fingerprints of the files in the item's folders.
 */
export const isTicked = (
  list: Pick<TickedList, "ticked">,
  f: TickedFile,
  here?: ReadonlySet<string>,
): boolean => list.ticked.some((e) => names(e, f, here));

/**
 * A test for an item's files, read once: whether each is ticked. A file the site has under a name
 * that is ticked stays ticked by its pixels, so one renamed or moved since is still the same.
 *
 * @param sent What the site has of the item, each by its name and fingerprint; left out, its
 *   record's files.
 * @param here The fingerprints of the files in the item's folders: a ticked picture that is
 *   among them is never taken for another file of its name.
 */
export const tickedTest = (
  item: string,
  seed: (() => readonly TickedEntry[]) | undefined,
  sent: readonly { readonly name: string; readonly fingerprint?: string | undefined }[] | undefined,
  here: ReadonlySet<string>,
): ((f: TickedFile) => boolean) => {
  const list = readTicked(item, seed);
  const has =
    sent ??
    (readRecord(itemOf(item).path)?.files ?? []).map((f) => ({
      name: f.name,
      fingerprint: f.fingerprint,
    }));
  const prints = new Set(
    has.flatMap((s) =>
      s.fingerprint && isTicked(list, { name: s.name, fingerprint: s.fingerprint }, here)
        ? [s.fingerprint]
        : [],
    ),
  );
  return (f) =>
    isTicked(list, f, here) || (f.fingerprint !== undefined && prints.has(f.fingerprint));
};

/** The fingerprints of some files, as the ticked test takes those in an item's folders. */
export const printsOf = (
  files: readonly { readonly fingerprint?: string | undefined }[],
): ReadonlySet<string> => new Set(files.flatMap((f) => (f.fingerprint ? [f.fingerprint] : [])));

/** A write's answer: kept, at its new stamp, or refused as made over an older one. */
export type TickedWrite =
  | { readonly kept: true; readonly stamp: string }
  | { readonly kept: false; readonly now: TickedList };

/**
 * Ticks some pictures and unticks others, over the list read at `over`; refused, changing
 * nothing, when the list has been written since.
 *
 * @param from A client gallery's photos (`seed`), which its first list starts from (see
 *   {@link readTicked}), and the fingerprints of the files in the item's folders (`here`), which
 *   keep an entry known by its pixels apart from another folder's file of its name.
 */
export const writeTicked = (
  item: string,
  change: { readonly on?: readonly TickedEntry[]; readonly off?: readonly TickedEntry[] },
  over: string,
  from: {
    readonly seed?: (() => readonly TickedEntry[]) | undefined;
    readonly here?: ReadonlySet<string> | undefined;
  } = {},
): TickedWrite => {
  const here = from.here ?? NONE_HERE;
  const now = readTicked(item, from.seed);
  if (now.stamp !== over) return { kept: false, now };
  const off = [...(change.off ?? []), ...(change.on ?? [])];
  // Each ticked again comes in fresh, so a file renamed or moved is named as it is now.
  const kept = now.ticked.filter((e) => !off.some((o) => same(e, o, here)));
  const on = (change.on ?? []).filter((e, i, all) => all.findIndex((o) => same(o, e, here)) === i);
  const out = put(item, { ticked: [...kept, ...on], from: now.from });
  return { kept: true, stamp: out.stamp };
};

/**
 * Ticks and unticks pictures as an undo in Changes puts a page's record back: a picture that
 * comes back onto the page is ticked again, so the next send doesn't take it off; one the undo
 * takes off the page is unticked, so the next send doesn't put it up. Written over the list as it
 * is, whatever its stamp: the undo is the newest word. An item with no list yet starts from its
 * page, which the undo has already put right.
 *
 * @param item The item's page path.
 */
export const tickAsUndone = (
  item: string,
  change: { readonly on?: readonly TickedEntry[]; readonly off?: readonly TickedEntry[] },
): void => {
  writeTicked(item, change, readTicked(item).stamp);
};

/**
 * Notes the fingerprints of ticked files as a sync sends them, on the entries that lack one, so a
 * file renamed or moved later is still known by its pixels. It ticks nothing new.
 */
export const notePrints = (
  item: string,
  sent: readonly TickedFile[],
  seed?: () => readonly TickedEntry[],
): void => {
  const now = readTicked(item, seed);
  let changed = false;
  const ticked = now.ticked.map((e) => {
    if (e.fingerprint) return e;
    const f = sent.find((s) => s.fingerprint && names(e, s));
    if (!f?.fingerprint) return e;
    changed = true;
    return { ...e, fingerprint: f.fingerprint };
  });
  if (changed) put(item, { ticked, from: now.from });
};

/** Moves an item's list with the item, when its page path changes. */
export const moveTicked = (from: string, to: string): void => {
  const was = tickedFile(from);
  if (existsSync(was)) renameSync(was, tickedFile(to));
};

/** Forgets an item's list, when the item is deleted. */
export const dropTicked = (item: string): void => rmSync(tickedFile(item), { force: true });
